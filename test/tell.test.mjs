import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { emptyDoc } from '../src/core.mjs'
import { addressFrom, createTeller, deliver, messageFor } from '../src/tell.mjs'

const home = await mkdtemp(join(tmpdir(), 'agent-calendar-tell-'))
process.env.AGENT_CALENDAR_HOME = home
after(() => rm(home, { recursive: true, force: true }))

const yes = (result = {}) => ({ stdout: JSON.stringify({ ok: true, result }) })
const no = (message) => ({ error: new Error('exit 1'), stdout: JSON.stringify({ ok: false, error: { message } }) })
/** Stands in for the orca command; `answers` maps the first two words to a reply. */
const orca = (answers) => {
  const calls = []
  const run = async (args) => {
    calls.push(args)
    const answer = answers[args.slice(0, 2).join(' ')]
    return typeof answer === 'function' ? answer(args) : answer
  }
  return { calls, run, sent: () => calls.filter((c) => c[1] === 'send') }
}
/** Waits until the file says who has heard what, so a slow disk does not fail a test. */
const heard = async (expected) => {
  for (let i = 0; i < 100; i++) {
    const text = await readFile(join(home, 'told.json'), 'utf8').catch(() => '')
    if (text.trim() === JSON.stringify(expected)) return
    await wait(20)
  }
  assert.fail(`told.json never became ${JSON.stringify(expected)}`)
}
const plan = (...requests) => {
  const doc = emptyDoc()
  doc.people['release-bot'] = { name: 'release-bot', kind: 'bot' }
  doc.items.r1 = { id: 'r1', title: 'Atlas 2.1', start: '2027-01-06', end: '2027-01-11' }
  for (const [id, status, reply = { chat: 'c1' }] of requests)
    doc.requests[id] = { id, by: 'release-bot', title: `Move ${id}?`, moves: [{ id: 'r1' }], status, reply }
  return doc
}

test('an agent is found by its chat, its terminal or its bot folder', () => {
  const bot = join(homedir(), '.orca', 'bots', 'release-bot')
  assert.deepEqual(addressFrom({ ORCA_AGENT_SESSION_ID: 'c1' }, bot), { chat: 'c1', bot: 'release-bot' })
  assert.deepEqual(addressFrom({ ORCA_TERMINAL_HANDLE: 't1', ORCA_AGENT_PANE: 'p1' }, '/x'), {
    terminal: 't1',
    pane: 'p1'
  })
  assert.equal(addressFrom({}, '/x'), null)
})

test('the message is one line with the answer and the dates', () => {
  const doc = plan(['a', 'accepted'], ['b', 'declined'])
  doc.requests.a.title = 'Earlier?\n\u001b[31mrm'
  const text = messageFor(doc, Object.values(doc.requests))
  assert.match(text, /accepted "Earlier\? \[31mrm"\. Dates now: Atlas 2\.1: 2027-01-06 to 2027-01-11\./)
  assert.match(text, /declined "Move b\?"\. The dates stay/)
  assert.doesNotMatch(text, /[\n\u001b]/)
})

test('what the human wrote goes along, and a reply alone is not a yes', () => {
  const doc = plan(['a', 'accepted'], ['b', 'declined'], ['c', 'replied'])
  doc.requests.a.message = 'Good,\nbut tell me first'
  doc.requests.b.message = 'Try 13 January'
  doc.requests.c.message = 'Why so early?'
  const text = messageFor(doc, Object.values(doc.requests))
  assert.match(text, /accepted "Move a\?" and wrote: "Good, but tell me first"\. Dates now/)
  assert.match(text, /declined "Move b\?" and wrote: "Try 13 January"\. The dates stay/)
  assert.match(text, /neither accepted nor declined "Move c\?" and wrote: "Why so early\?"\. The dates stay/)
  const alone = messageFor(doc, [doc.requests.c])
  assert.doesNotMatch(alone, /The human accepted|Dates now|Continue the work/)
})

test('a terminal gets text only while its agent runs there', async () => {
  const address = { terminal: 't1', pane: 'p1' }
  const here = orca({
    'agent list': yes({ agents: [{ kind: 'terminal', paneKey: 'p1' }] }),
    'terminal send': yes()
  })
  assert.equal(await deliver(address, 'hi', here.run), null)
  assert.equal(here.sent().length, 1)
  const gone = orca({ 'agent list': yes({ agents: [{ kind: 'terminal', paneKey: 'p2' }] }) })
  assert.match(await deliver(address, 'hi', gone.run), /no longer running/)
  assert.equal(gone.sent().length, 0)
})

test('a bot is told in its Home Chat when its own chat refuses, but never twice', async () => {
  const address = { chat: 'room', bot: 'release-bot' }
  const chats = yes({ chats: [{ id: 'old', home: true, closed: true }, { id: 'home', home: true, closed: false }] })
  const refused = orca({
    'agent send': (args) => (args.includes('orca_session_id:room') ? no('closed') : yes()),
    'bot chats': chats
  })
  assert.equal(await deliver(address, 'hi', refused.run), null)
  assert.deepEqual(
    refused.sent().map((c) => c[3]),
    ['orca_session_id:room', 'orca_session_id:home']
  )
  // No clear reply: it may have arrived, so no second try elsewhere.
  const silent = orca({ 'agent send': { error: new Error('timed out'), stdout: '' }, 'bot chats': chats })
  assert.equal(await deliver(address, 'hi', silent.run), 'timed out')
  assert.equal(silent.calls.length, 1)
})

test('answers go out once, together, after time to undo, also across a restart', async () => {
  const { run, sent } = orca({ 'agent send': yes() })
  const failures = []
  const start = () => createTeller({ run, settle: 400, failed: (...f) => failures.push(f) })
  let teller = start()
  teller.update(plan(['a', 'open']))
  teller.update(plan(['a', 'accepted']))
  await wait(20)
  teller.update(plan(['a', 'open'])) // undone in time
  await wait(700)
  assert.equal(sent().length, 0)

  teller.update(plan(['a', 'accepted'], ['b', 'declined'], ['old', 'accepted', null]))
  await heard({ a: 'accepted', b: 'declined' })
  assert.equal(sent().length, 1)
  assert.match(sent()[0][5], /accepted "Move a\?".*declined "Move b\?"/)
  assert.doesNotMatch(sent()[0][5], /old/)
  teller.stop()

  teller = start()
  teller.update(plan(['a', 'accepted'], ['b', 'declined']))
  await wait(700)
  assert.equal(sent().length, 1)
  teller.update(plan(['a', 'open'], ['b', 'declined'])) // undone after it was told
  await heard({ b: 'declined' })
  assert.equal(sent().length, 2)
  assert.match(sent()[1][5], /took back the answer to "Move a\?"/)
  teller.stop()
  assert.deepEqual(failures, [])
})

test('the same answer with other words is told again', async () => {
  const { run, sent } = orca({ 'agent send': yes() })
  const teller = createTeller({ run, settle: 10 })
  const replied = (message) => {
    const doc = plan(['w', 'replied'])
    doc.requests.w.message = message
    return doc
  }
  teller.update(replied('Why?'))
  await heard({ w: 'replied: Why?' })
  teller.update(replied('Why so early?')) // undone and written again before the agent heard of the undo
  await heard({ w: 'replied: Why so early?' })
  teller.update(replied('Why so early?'))
  await wait(100)
  teller.stop()
  assert.equal(sent().length, 2)
})

test('an agent that cannot be reached is reported once', async () => {
  const { run } = orca({ 'agent send': no('No agent c1') })
  const failures = []
  const teller = createTeller({ run, settle: 10, failed: (...f) => failures.push(f) })
  teller.update(plan(['z', 'accepted']))
  await heard({ z: 'accepted' })
  teller.update(plan(['z', 'accepted']))
  await wait(100)
  teller.stop()
  assert.deepEqual(failures, [['release-bot', 'No agent c1']])
})
