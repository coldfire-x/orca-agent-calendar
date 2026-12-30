// The worker as Orca starts it, with a stand-in for Orca itself and for the `orca` command.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { addItems, addRelease, changeItems, emptyDoc, parsePage, rulesFor, toDay } from '../src/core.mjs'
import { changeCalendar, readCalendar } from '../src/store.mjs'
import activate, { deactivate, statusFor } from '../src/worker.mjs'
import { standInOrca } from './stand-in.mjs'

const home = await realpath(await mkdtemp(join(tmpdir(), 'agent-calendar-worker-')))
const data = join(home, 'data')
process.env.AGENT_CALENDAR_HOME = data
const command = await standInOrca(home)

const handlers = {}
const commands = {}
let calls = []
let posts = []
let logs = []
let workspaces = []
const orca = {
  log: (message) => logs.push(message),
  host: {
    has: () => true,
    call: async (method, params) => (calls.push([method, params]), { workspaces })
  },
  commands: { register: (name, run) => (commands[name] = run) },
  panels: {
    handle: (name, run) => (handlers[name] = run),
    post: (event, payload) => posts.push([event, payload])
  }
}
const until = async (what, look) => {
  for (let i = 0; i < 200; i++) {
    const found = await look()
    if (found) return found
    await wait(50)
  }
  assert.fail(`never happened: ${what}`)
}
const notified = (title) => calls.find(([m, p]) => m === 'notifications.show' && p.title === title)
/** An agent asks to move the human's task, as its own process would. */
const ask = (title, reply) =>
  changeCalendar((doc) => {
    const [item] = addItems(doc, [{ title: 'Record video', start: '2027-01-05', who: 'you' }], 'release-bot')
    doc.people['release-bot'] = { name: 'release-bot', kind: 'bot' }
    const { request } = changeItems(
      doc,
      [{ id: item.id, start: '2027-01-06' }],
      { by: 'release-bot', title, why: 'Later' },
      rulesFor('none')
    )
    if (reply) request.reply = reply
    return request
  })

before(() => activate(orca))
beforeEach(() => {
  calls = []
  posts = []
  logs = []
})
after(async () => {
  deactivate()
  await rm(home, { recursive: true, force: true, maxRetries: 5 })
})

test('starting makes the page file and the file agents start their tools from', async () => {
  assert.match(await readFile(join(data, 'server.mjs'), 'utf8'), /src\/mcp\.mjs"\nserve\(\)/)
  const page = parsePage(await readFile(join(data, 'Calendar', 'Calendar.agentcal'), 'utf8'))
  assert.ok(page?.host?.id)
  assert.ok(page?.host?.name)
  assert.deepEqual(page.doc.items, {})
  assert.deepEqual(Object.keys(handlers).sort(), [
    'apple.retry',
    'apple.status',
    'calendar.apply',
    'calendar.get',
    'calendar.open',
    'calendar.places'
  ])
  assert.deepEqual(Object.keys(commands), ['open'])
})

test('the page reads and saves the calendar, and mirrors changes into Calendar.agentcal', async () => {
  const got = await handlers['calendar.get']()
  assert.deepEqual(got.items, {})
  const saved = await handlers['calendar.apply']({ projects: { p1: { name: 'Atlas', color: '#30c465' } } })
  assert.equal(saved.projects.p1.name, 'Atlas')
  assert.equal((await readCalendar()).projects.p1.name, 'Atlas')
  const mirrored = parsePage(await readFile(join(data, 'Calendar', 'Calendar.agentcal'), 'utf8'))
  assert.equal(mirrored.doc.projects.p1.name, 'Atlas')
  const { host } = await handlers['calendar.places']()
  assert.equal(mirrored.host.id, host.id)
  await assert.rejects(handlers['calendar.apply']({ items: { a: { id: 'a', start: 'soon' } } }), /2027-01-31/)
})

test("an agent's request reaches the page, the status bar and you, once", async () => {
  await ask('A day later?')
  await until('a notification', () => notified('release-bot asks'))
  assert.ok(posts.some(([event]) => event === 'calendar.changed'))
  assert.ok(calls.some(([m, p]) => m === 'statusBar.update' && p.text === '1 request'))
  await handlers['calendar.get']()
  assert.equal(calls.filter(([m]) => m === 'notifications.show').length, 1)
})

test('notifications can be turned off', async () => {
  await handlers['calendar.apply']({ settings: { notify: false } })
  const { result } = await ask('Quiet?')
  await until('the change', () => posts.some(([event]) => event === 'calendar.changed'))
  await handlers['calendar.get']()
  assert.equal(calls.filter(([m]) => m === 'notifications.show').length, 0)
  assert.equal((await readCalendar()).requests[result.id].status, 'open')
  await handlers['calendar.apply']({ settings: { notify: true } })
})

test('your answer goes to the agent that asked; you hear when it cannot', async () => {
  const good = (await ask('Reach me?', { chat: 'here' })).result
  const lost = (await ask('Lost?', { chat: 'gone' })).result
  const answer = (request, status) => ({ [request.id]: { ...request, status } })
  await handlers['calendar.apply']({ requests: { ...answer(good, 'accepted'), ...answer(lost, 'declined') } })
  await until('a notification', () => notified('release-bot could not be told your answer'))
  const sent = await until('both messages', async () => {
    const list = (await command.calls()).filter((args) => args[1] === 'send')
    return list.length >= 2 && list
  })
  const toHere = sent.filter((args) => args[3] === 'orca_session_id:here')
  assert.equal(toHere.length, 1)
  assert.match(toHere[0][5], /The human accepted ["']Reach me\?["']\. Dates now: Record video: 2027-01-05\./)
  assert.ok(logs.some((line) => /release-bot was not told/.test(line)))
})

test('the full calendar opens locally or on a remote Orca instance, and lists paired remote calendars', async () => {
  workspaces = [
    { id: 'far-ssh', hostId: 'ssh:box', kind: 'folder', name: 'Calendar', path: '/home/dev/.agent-calendar/Calendar' },
    { id: 'far-srv', hostId: 'runtime:gpu', kind: 'folder', name: 'Calendar', path: '/root/.agent-calendar/Calendar' },
    { id: 'other', hostId: 'runtime:gpu', kind: 'worktree', name: 'app', path: '/root/app' },
    { id: 'w1', hostId: 'local', kind: 'folder', name: 'Calendar', path: join(data, 'Calendar') }
  ]
  const listed = await handlers['calendar.places']()
  assert.deepEqual(
    listed.places.map((p) => [p.id, p.name, p.local]),
    [
      ['local', 'This Mac', true],
      ['far-ssh', 'build-box', false],
      ['far-srv', 'gpu-server', false]
    ]
  )
  assert.equal(await commands.open(), 'Calendar opened')
  assert.deepEqual(calls.at(-1), ['editor.open', { workspaceId: 'w1', path: 'Calendar.agentcal' }])
  assert.deepEqual((await command.calls()).at(-1), ['plugin', 'open', 'local.agent-calendar', '--panel', 'calendar'])

  await handlers['calendar.open']({ workspaceId: 'far-srv' })
  assert.deepEqual(calls.slice(-2), [
    ['workspace.open', { workspaceId: 'far-srv' }],
    ['editor.open', { workspaceId: 'far-srv', path: 'Calendar.agentcal' }]
  ])

  workspaces = []
  assert.equal(await commands.open(), 'Calendar opened')
  const [openedEditor, openedPanel] = (await command.calls()).slice(-2)
  assert.deepEqual(openedEditor.slice(0, 2), ['plugin', 'open'])
  assert.equal(openedEditor.at(-1), join(data, 'Calendar', 'Calendar.agentcal'))
  assert.deepEqual(openedPanel, ['plugin', 'open', 'local.agent-calendar', '--panel', 'calendar'])
})

test('a headless Orca server registers its Calendar folder so paired desktops can open it', async () => {
  const serverCalls = []
  const headless = {
    log: () => {},
    host: {
      has: (method) => method !== 'statusBar.update',
      call: async (method, params) => (serverCalls.push([method, params]), { workspaces: [] })
    },
    commands: { register: () => {} },
    panels: { handle: () => {}, post: () => {} }
  }
  const beforeCount = (await command.calls()).length
  deactivate()
  await activate(headless)
  const added = await until('repo add on headless server', async () =>
    (await command.calls()).slice(beforeCount).find((args) => args[0] === 'repo' && args[1] === 'add')
  )
  assert.deepEqual(added, ['repo', 'add', '--path', join(data, 'Calendar'), '--kind', 'folder', '--json'])
  deactivate()
  await activate(orca)
})

test('a damaged file is reported, and the worker goes on after it is repaired', async () => {
  const path = join(data, 'calendar.json')
  const good = await readFile(path, 'utf8')
  await writeFile(path, good.slice(0, 40))
  await assert.rejects(handlers['calendar.get'](), /damaged/)
  await writeFile(path, good)
  assert.ok((await handlers['calendar.get']()).items)
})

test('the status bar names what matters most', () => {
  const doc = emptyDoc()
  const today = toDay('2027-01-05')
  assert.equal(statusFor(doc, today).text, 'Calendar')
  addRelease(doc, { title: 'Atlas 2.1', start: '2027-01-07' }, 'bot', rulesFor('none'))
  assert.equal(statusFor(doc, today).text, 'Atlas 2.1 in 2 days')
  assert.deepEqual([statusFor(doc, today + 1).text, statusFor(doc, today + 1).tone], ['Atlas 2.1 tomorrow', 'accent'])
  assert.equal(statusFor(doc, today + 2).text, 'Atlas 2.1 today')
  assert.equal(statusFor(doc, today + 3).text, 'Calendar')
  doc.requests.a = { status: 'open' }
  doc.requests.b = { status: 'open' }
  assert.equal(statusFor(doc, today).text, '2 requests')
})
