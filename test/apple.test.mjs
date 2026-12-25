import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createAppleSync, eventsFor } from '../src/apple.mjs'
import { addItems, addRelease, emptyDoc, rulesFor } from '../src/core.mjs'

const home = await mkdtemp(join(tmpdir(), 'agent-calendar-apple-'))
process.env.AGENT_CALENDAR_HOME = home
after(() => rm(home, { recursive: true, force: true }))

const plan = (apple) => {
  const doc = emptyDoc()
  doc.settings.apple = apple
  addRelease(doc, { title: 'Atlas 2.1', start: '2027-01-07', reviewDays: 3 }, 'release-bot', rulesFor('cn'))
  addItems(doc, [{ title: 'Call', start: '2027-01-05', time: '15:30', note: 'Ask about dates' }], 'you')
  return doc
}

test('events carry the dates, the time, who does it and the state', () => {
  const doc = plan('mac')
  const events = eventsFor(doc)
  const find = (title) => events.find((e) => e.title === title)
  assert.deepEqual(
    [find('Atlas 2.1 release').start, find('Atlas 2.1 release').end, find('Atlas 2.1 release').minute],
    ['2027-01-07', '2027-01-12', null]
  )
  assert.equal(find('Call').minute, 930)
  assert.match(find('Call').notes, /^Ask about dates\n\nWho: You\nProject: Planning\n\nCopied from/)
  Object.values(doc.items).find((i) => i.title === 'Call').done = true
  assert.ok(eventsFor(doc).some((e) => e.title === '✓ Call'))
})

test('copies on a change only, reports trouble, and takes the copy away when turned off', async () => {
  const jobs = []
  const states = []
  let answer = { calendar: 'cal-1', count: 4 }
  const sync = createAppleSync({
    available: true,
    settle: 5,
    run: async (job) => (jobs.push(job), answer),
    report: (s) => states.push(s.state)
  })
  const push = async (doc) => (sync.update(doc), await wait(60))

  await push(plan('off'))
  assert.equal(jobs.length, 0, 'off by default: Apple Calendar is never touched')

  const doc = plan('icloud')
  await push(doc)
  await push(doc)
  assert.equal(jobs.length, 1, 'the same plan is copied once')
  assert.deepEqual([jobs[0].place, jobs[0].calendar, jobs[0].events.length], ['icloud', null, 4])
  assert.equal(JSON.parse(await readFile(join(home, 'apple.json'), 'utf8')).calendar, 'cal-1')

  Object.values(doc.items)[0].title = 'Atlas 2.2'
  answer = { error: 'denied' }
  await push(doc)
  await push(doc)
  assert.equal(jobs.length, 2, 'a failed copy is not tried again at once')
  assert.equal(jobs[1].calendar, 'cal-1')
  assert.deepEqual([sync.status().state, sync.status().reason], ['error', 'denied'])

  answer = { calendar: 'cal-1', count: 4 }
  sync.retry()
  await wait(60)
  assert.equal(jobs.length, 3)
  assert.equal(sync.status().state, 'ok')

  answer = { calendar: null, count: 0 }
  doc.settings.apple = 'off'
  await push(doc)
  await push(doc)
  assert.deepEqual([jobs.length, jobs[3].place, jobs[3].events.length], [4, 'off', 0])
  assert.deepEqual(states, ['working', 'ok', 'error', 'ok', 'off'])
  sync.stop()
})
