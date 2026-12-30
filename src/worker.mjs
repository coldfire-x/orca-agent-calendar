// Runs inside Orca: gives the pages the calendar, watches the file for agents' changes, keeps the
// status bar current, tells you when an agent asks for something, and tells the agent your answer.
import { watch } from 'node:fs'
import { mkdir, readFile, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAppleSync } from './apple.mjs'
import { applyPatch, emptyDoc, localToday, toDay } from './core.mjs'
import { runOrca } from './orca.mjs'
import { calendarHome, changeCalendar, hostInfo, pageFile, readCalendar, syncPage, writeWhole } from './store.mjs'
import { createTeller } from './tell.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
let stop = () => {}

async function writeIfChanged(path, text) {
  if ((await readFile(path, 'utf8').catch(() => null)) !== text) await writeWhole(path, text)
}

async function prepareHome() {
  await mkdir(dirname(pageFile()), { recursive: true, mode: 0o700 })
  await syncPage(await readCalendar().catch(() => emptyDoc()))
  // The manifest cannot name the folder Orca installs a plugin in, so agents start this file,
  // which points to the server inside the plugin.
  const server = new URL('./mcp.mjs', import.meta.url).href
  await writeIfChanged(
    join(calendarHome(), 'server.mjs'),
    `import { serve } from ${JSON.stringify(server)}\nserve()\n`
  )
}

export function statusFor(doc, today) {
  const open = Object.values(doc.requests).filter((r) => r.status === 'open').length
  if (open)
    return {
      text: open === 1 ? '1 request' : `${open} requests`,
      tone: 'warning',
      tooltip: 'An agent is waiting for your answer'
    }
  const next = Object.values(doc.items)
    .filter((i) => i.kind === 'release' && i.state === 'planned' && toDay(i.start) >= today)
    .sort((a, b) => (a.start < b.start ? -1 : 1))[0]
  if (!next) return { text: 'Calendar', tone: 'neutral', tooltip: 'Open the calendar' }
  const days = toDay(next.start) - today
  const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
  const title = next.title.length > 24 ? next.title.slice(0, 23) + '…' : next.title
  return {
    text: `${title} ${when}`,
    tone: days <= 1 ? 'accent' : 'neutral',
    tooltip: 'Next release. Click to open the calendar'
  }
}

const pluginKey = () =>
  root
    .split(/[\\/]/)
    .reverse()
    .find((part) => part.endsWith('.agent-calendar')) ?? 'local.agent-calendar'

const isRemoteCalendar = (workspace) =>
  Boolean(workspace.hostId && workspace.hostId !== 'local') &&
  (/[\\/]\.agent-calendar[\\/]Calendar\/?$/i.test(workspace.path) ||
    (workspace.kind === 'folder' &&
      workspace.name === 'Calendar' &&
      /(?:^|[\\/])Calendar\/?$/.test(workspace.path)))

async function hostNames() {
  const { stdout } = await runOrca(['host', 'list', '--json'])
  const names = {}
  try {
    for (const host of JSON.parse(stdout)?.result?.hosts ?? []) {
      if (host.kind === 'environment') names[`runtime:${host.id}`] = host.name
      else if (host.kind === 'ssh') names[`ssh:${host.id}`] = host.name
      else if (host.id) names[host.id] = host.name
    }
  } catch {}
  return names
}

export async function listPlaces(orca) {
  const host = await hostInfo()
  const { workspaces = [] } = await orca.host.call('workspace.list').catch(() => ({}))
  const remotes = workspaces.filter(isRemoteCalendar)
  const names = remotes.length ? await hostNames() : {}
  return {
    host,
    places: [
      { id: 'local', name: 'This Mac', local: true },
      ...remotes.map((w) => ({
        id: w.id,
        hostId: w.hostId,
        name: names[w.hostId] || w.hostId.replace(/^(?:runtime|ssh):/, ''),
        local: false
      }))
    ]
  }
}

async function ensureFolderRegistered(orca) {
  const folder = await realpath(dirname(pageFile()))
  const { workspaces = [] } = await orca.host.call('workspace.list').catch(() => ({}))
  for (const workspace of workspaces) {
    if (workspace.hostId !== null && workspace.hostId !== 'local') continue
    if ((await realpath(workspace.path).catch(() => null)) === folder) return folder
  }
  await runOrca(['repo', 'add', '--path', folder, '--kind', 'folder', '--json'])
  return folder
}

async function openPanel() {
  await runOrca(['plugin', 'open', pluginKey(), '--panel', 'calendar'])
}

async function openPage(orca, target) {
  const workspaceId = typeof target === 'object' && target ? target.workspaceId : target
  if (typeof workspaceId === 'string' && workspaceId && workspaceId !== 'local') {
    await orca.host.call('workspace.open', { workspaceId })
    await orca.host.call('editor.open', { workspaceId, path: 'Calendar.agentcal' })
    return false
  }
  await prepareHome()
  const folder = await realpath(dirname(pageFile()))
  const { workspaces } = await orca.host.call('workspace.list')
  for (const workspace of workspaces) {
    if (workspace.hostId !== null && workspace.hostId !== 'local') continue
    if ((await realpath(workspace.path).catch(() => null)) !== folder) continue
    await orca.host.call('workspace.open', { workspaceId: workspace.id })
    await orca.host.call('editor.open', { workspaceId: workspace.id, path: 'Calendar.agentcal' })
    return false
  }
  // The first time on desktop, Orca's own command adds the folder and opens the page.
  const { error, stdout } = await runOrca([
    'plugin',
    'open',
    pluginKey(),
    '--editor',
    join(folder, 'Calendar.agentcal')
  ])
  if (error) {
    // A headless `orca serve` has no window to open an editor in; register the folder so paired desktops see it.
    if (/no window|orca serve|desktop/i.test(`${error.message}\n${stdout}`)) {
      await ensureFolderRegistered(orca)
      return true
    }
    throw error
  }
  return false
}

export default async function activate(orca) {
  stop()
  await prepareHome()
  let doc = await readCalendar().catch((error) => (orca.log(error.message), null))
  let asked = new Set(Object.keys(doc?.requests ?? {}))
  let serverChecked = false
  const checkHeadless = (error) => {
    if (serverChecked || (error && error.code !== 'not_permitted')) return
    serverChecked = true
    ensureFolderRegistered(orca).catch((e) => orca.log(`repo add: ${e.message}`))
  }

  const showStatus = () => {
    if (!orca.host.has('statusBar.update')) {
      checkHeadless()
      return
    }
    if (!doc) return
    orca.host.call('statusBar.update', { id: 'next', ...statusFor(doc, localToday()) }).catch(checkHeadless)
  }
  const apple = createAppleSync({
    log: (message) => orca.log(message),
    report: (status) => orca.panels.post('apple.status', status)
  })
  const teller = createTeller({
    log: (message) => orca.log(message),
    failed: (name, reason) => {
      orca.log(`${name} was not told: ${reason}`)
      if (!doc?.settings.notify) return
      orca.host
        .call('notifications.show', {
          title: `${name} could not be told your answer`,
          body: 'It will see the answer when it next reads the calendar.'
        })
        .catch(() => {})
    }
  })
  const seen = (next) => {
    const changed = next.rev !== doc?.rev
    doc = next
    if (changed) {
      syncPage(next).catch((error) => orca.log(error.message))
      orca.panels.post('calendar.changed', { rev: next.rev })
    }
    for (const request of Object.values(next.requests)) {
      if (asked.has(request.id) || request.status !== 'open' || !next.settings.notify) continue
      const name = next.people[request.by]?.name ?? request.by
      orca.host.call('notifications.show', { title: `${name} asks`, body: request.title }).catch(() => {})
    }
    asked = new Set(Object.keys(next.requests))
    showStatus()
    apple.update(next)
    teller.update(next)
  }
  const refresh = () => readCalendar().then(seen, (error) => orca.log(error.message))

  orca.panels.handle('calendar.get', async () => {
    const next = await readCalendar()
    seen(next)
    return next
  })
  orca.panels.handle('calendar.apply', async (patch) => {
    const { doc: next } = await changeCalendar((current) => applyPatch(current, patch))
    seen(next)
    return next
  })
  orca.panels.handle('calendar.places', () => listPlaces(orca))
  orca.panels.handle('apple.status', async () => apple.status())
  orca.panels.handle('apple.retry', async () => {
    apple.retry()
    return null
  })
  orca.panels.handle('calendar.open', (target) => openPage(orca, target).then(() => null))
  orca.commands.register('open', async () => {
    try {
      const headless = await openPage(orca)
      if (!headless) await openPanel()
      return 'Calendar opened'
    } catch (error) {
      orca.log(`open: ${error.message}`)
      return `Open this file in Orca to see the calendar: ${pageFile()}`
    }
  })

  let soon
  const watcher = watch(calendarHome(), (_event, name) => {
    if (name && name !== 'calendar.json') return
    clearTimeout(soon)
    soon = setTimeout(refresh, 60)
  })
  watcher.on('error', (error) => orca.log(`watch: ${error.message}`))
  // Some file systems never report changes, and "in 3 days" goes stale at midnight.
  const poll = setInterval(refresh, 30_000)
  stop = () => {
    clearTimeout(soon)
    clearInterval(poll)
    apple.stop()
    teller.stop()
    watcher.close()
  }
  showStatus()
  if (doc) teller.update(doc)
}

export const deactivate = () => stop()
