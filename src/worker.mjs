// Runs inside Orca: gives the pages the calendar, watches the file for agents' changes, keeps the
// status bar current, tells you when an agent asks for something, and tells the agent your answer.
import { watch } from 'node:fs'
import { mkdir, readFile, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAppleSync } from './apple.mjs'
import { applyPatch, localToday, toDay } from './core.mjs'
import { runOrca } from './orca.mjs'
import { calendarHome, changeCalendar, readCalendar, writeWhole } from './store.mjs'
import { createTeller } from './tell.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
let stop = () => {}

/** The full page is a custom editor, and an editor needs a file to open. This one holds no plans. */
const pageFile = () => join(calendarHome(), 'Calendar', 'Calendar.agentcal')

async function writeIfChanged(path, text) {
  if ((await readFile(path, 'utf8').catch(() => null)) !== text) await writeWhole(path, text)
}

async function prepareHome() {
  await mkdir(dirname(pageFile()), { recursive: true, mode: 0o700 })
  await writeIfChanged(
    pageFile(),
    'Open this file in Orca to see the calendar. The plans are in ../calendar.json.\n'
  )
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

async function openPage(orca) {
  await prepareHome()
  const folder = await realpath(dirname(pageFile()))
  const { workspaces } = await orca.host.call('workspace.list')
  for (const workspace of workspaces) {
    if (workspace.hostId !== null && workspace.hostId !== 'local') continue
    if ((await realpath(workspace.path).catch(() => null)) !== folder) continue
    await orca.host.call('workspace.open', { workspaceId: workspace.id })
    await orca.host.call('editor.open', { workspaceId: workspace.id, path: 'Calendar.agentcal' })
    return
  }
  // The first time, Orca's own command adds the folder and opens the page.
  const { error } = await runOrca(['plugin', 'open', pluginKey(), '--editor', join(folder, 'Calendar.agentcal')])
  if (error) throw error
}

export default async function activate(orca) {
  await prepareHome()
  let doc = await readCalendar().catch((error) => (orca.log(error.message), null))
  let asked = new Set(Object.keys(doc?.requests ?? {}))

  const showStatus = () => {
    if (!doc || !orca.host.has('statusBar.update')) return
    orca.host.call('statusBar.update', { id: 'next', ...statusFor(doc, localToday()) }).catch(() => {})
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
    if (changed) orca.panels.post('calendar.changed', { rev: next.rev })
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
  orca.panels.handle('apple.status', async () => apple.status())
  orca.panels.handle('apple.retry', async () => {
    apple.retry()
    return null
  })
  orca.panels.handle('calendar.open', () => openPage(orca).then(() => null))
  orca.commands.register('open', async () => {
    try {
      await openPage(orca)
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
