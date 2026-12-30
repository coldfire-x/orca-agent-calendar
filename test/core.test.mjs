import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addItems,
  addRelease,
  applyPatch,
  changeItems,
  cleanItem,
  deleteItems,
  diff,
  emptyDoc,
  fromView,
  LIMITS,
  isDate,
  parsePage,
  personId,
  planMove,
  rulesFor,
  toDay,
  toText,
  toView
} from '../src/core.mjs'

const cn = rulesFor('cn')
const none = rulesFor('none')
const release = (doc, extra = {}) =>
  addRelease(
    doc,
    {
      title: 'Atlas 2.1',
      project: 'Atlas',
      start: '2027-01-07',
      reviewDays: 3,
      steps: [{ title: 'Build', role: 'build', who: 'build-bot', start: '2027-01-04', end: '2027-01-06' }],
      ...extra
    },
    'release-bot',
    cn
  )

test('working days skip weekends and holidays, and count make-up workdays', () => {
  assert.equal(toText(cn.addWorkdays(toDay('2026-12-31'), 1)), '2027-01-04')
  assert.equal(toText(cn.addWorkdays(toDay('2027-02-04'), 1)), '2027-02-14') // a working Sunday
  assert.equal(toText(none.addWorkdays(toDay('2027-02-04'), 1)), '2027-02-05')
  assert.equal(cn.isOff(toDay('2027-01-31')), false)
  assert.equal(none.isOff(toDay('2027-01-31')), true)
})

test('dates must be real', () => {
  assert.ok(isDate('2028-02-29'))
  for (const bad of ['2027-02-29', '2027-1-1', 'soon', null, 20270101]) assert.equal(isDate(bad), false)
  assert.throws(() => cleanItem({ id: 'a', start: '2027-01-05', end: '2027-01-04' }), /before start/)
  assert.throws(() => cleanItem({ id: 'a', start: '2027-01-05', time: '25:00' }), /15:30/)
})

test('a release gets an answer date and the human steps', () => {
  const doc = emptyDoc()
  const made = release(doc)
  assert.equal(made.release.end, '2027-01-12')
  assert.deepEqual(
    made.steps.map((s) => [s.title, s.who, s.start]),
    [
      ['Build Atlas 2.1', 'build-bot', '2027-01-04'],
      ['Submit Atlas 2.1', 'you', '2027-01-07'],
      ['Publish Atlas 2.1', 'you', '2027-01-12']
    ]
  )
  const plain = addRelease(doc, { title: 'Site 5', start: '2027-01-07' }, 'x', cn)
  assert.equal(plain.release.end, '2027-01-07')
  assert.deepEqual(
    plain.steps.map((s) => s.role),
    ['publish']
  )
})

test('moving a release moves open steps, not finished ones', () => {
  const doc = emptyDoc()
  const made = release(doc)
  made.steps[0].done = true
  const items = Object.values(doc.items).map(toView)
  const moves = planMove(items, toView(made.release), toDay('2027-01-08'), 0, cn, toDay('2026-12-24'))
  assert.deepEqual(
    moves.map((m) => [m.id, toText(m.s), toText(m.e)]),
    [
      [made.release.id, '2027-01-08', '2027-01-13'],
      [made.steps[1].id, '2027-01-08', '2027-01-08'],
      [made.steps[2].id, '2027-01-13', '2027-01-13']
    ]
  )
})

test('an earlier release never pushes work into the past', () => {
  const doc = emptyDoc()
  const made = release(doc)
  const items = Object.values(doc.items).map(toView)
  const moves = planMove(items, toView(made.release), toDay('2027-01-05'), 0, cn, toDay('2027-01-03'))
  const build = moves.find((m) => m.id === made.steps[0].id)
  assert.deepEqual([toText(build.s), toText(build.e)], ['2027-01-03', '2027-01-04'])
})

test('an agent changes its own work directly', () => {
  const doc = emptyDoc()
  const made = release(doc)
  const { changed } = changeItems(
    doc,
    [{ id: made.steps[0].id, start: '2027-01-05', done: true }],
    { by: 'build-bot' },
    cn
  )
  assert.deepEqual([changed[0].start, changed[0].end, changed[0].done], ['2027-01-05', '2027-01-07', true])
})

test("moving the human's task or a release only asks", () => {
  const doc = emptyDoc()
  const made = release(doc)
  const before = JSON.stringify(doc.items)
  assert.throws(
    () => changeItems(doc, [{ id: made.release.id, start: '2027-01-06' }], { by: 'release-bot' }, cn),
    /why/
  )
  assert.throws(
    () => changeItems(doc, [{ id: made.steps[1].id, title: 'x' }], { by: 'release-bot', why: 'y' }, cn),
    /not for: title/
  )
  const { request } = changeItems(
    doc,
    [{ id: made.release.id, start: '2027-01-06' }],
    { by: 'release-bot', title: 'Earlier?', why: 'Review is slow' },
    cn
  )
  assert.equal(JSON.stringify(doc.items), before)
  assert.equal(request.moves.length, 4)
  assert.deepEqual(request.moves[0], { id: made.release.id, start: '2027-01-06', end: '2027-01-11' })
  assert.throws(() => deleteItems(doc, [made.steps[1].id], 'release-bot'), /not yours/)
})

test('one guarded item turns the whole change into a request', () => {
  const doc = emptyDoc()
  const [mine, yours] = addItems(
    doc,
    [
      { title: 'A', start: '2027-01-05' },
      { title: 'B', start: '2027-01-05', who: 'you' }
    ],
    'bot'
  )
  const { request } = changeItems(
    doc,
    [
      { id: mine.id, start: '2027-01-06' },
      { id: yours.id, start: '2027-01-06' }
    ],
    { by: 'bot', why: 'Later' },
    cn
  )
  assert.equal(request.moves.length, 2)
  assert.equal(doc.items[mine.id].start, '2027-01-05')
})

test('undated items, periods, projects and people', () => {
  const doc = emptyDoc()
  const [undated, period] = addItems(
    doc,
    [
      { title: 'Choose a name', who: 'you', project: 'Atlas' },
      { title: 'No releases', kind: 'period', start: '2027-02-01', end: '2027-02-14', project: 'atlas' }
    ],
    'bot'
  )
  assert.equal(undated.undated, true)
  assert.equal(Object.keys(doc.undated).length, 1)
  assert.deepEqual([period.who, period.highlight, period.project], [null, true, undated.project])
  assert.equal(Object.keys(doc.projects).length, 2)
  assert.equal(personId(doc, 'Human'), 'you')
  assert.equal(addItems(doc, [{ title: 'Mine', start: '2027-01-05', who: 'me' }], 'bot')[0].who, 'bot')
  assert.equal(personId(doc, 'Release-Bot'), personId(doc, 'release-bot '))
})

test('the page view and the file say the same', () => {
  const doc = emptyDoc()
  release(doc, { due: '2027-01-20', note: 'New map' })
  addItems(doc, [{ title: 'Call', start: '2027-01-05', time: '15:30', minutes: 45 }], 'bot')
  for (const item of Object.values(doc.items)) assert.deepEqual(fromView(toView(item)), item)
})

test('a patch keeps what an agent changed meanwhile', () => {
  const doc = emptyDoc()
  const [a, b] = addItems(
    doc,
    [
      { title: 'A', start: '2027-01-05' },
      { title: 'B', start: '2027-01-05' }
    ],
    'bot'
  )
  const page = structuredClone(doc)
  page.items[a.id].title = 'A2'
  const patch = diff(doc, page)
  assert.deepEqual(Object.keys(patch.items), [a.id])
  doc.items[b.id].title = 'B2' // the agent, at the same time
  applyPatch(doc, { ...patch, log: ['renamed A'] })
  assert.deepEqual([doc.items[a.id].title, doc.items[b.id].title, doc.log[0].by], ['A2', 'B2', 'you'])
  applyPatch(doc, { items: { [a.id]: null } })
  assert.equal(doc.items[a.id], undefined)
  assert.throws(
    () => applyPatch(doc, JSON.parse('{"items":{"__proto__":{"start":"2027-01-05"}}}')),
    /bad key/
  )
})

test('deleting an item closes the open request about it', () => {
  const doc = emptyDoc()
  const [item] = addItems(doc, [{ title: 'A', start: '2027-01-05', who: 'you' }], 'bot')
  changeItems(doc, [{ id: item.id, start: '2027-01-06' }], { by: 'bot', why: 'Later' }, cn)
  applyPatch(doc, { items: { [item.id]: null } })
  assert.deepEqual(doc.requests, {})
})

test('ticking submit and publish moves the release along, and back', () => {
  const doc = emptyDoc()
  const made = release(doc)
  const tick = (step, done) =>
    changeItems(doc, [{ id: step.id, done }], { by: step.who }, cn) && doc.items[made.release.id]
  made.steps.forEach((step) => (step.who = 'release-bot'))
  assert.equal(tick(made.steps[1], true).state, 'in review')
  assert.deepEqual([tick(made.steps[2], true).state, doc.items[made.release.id].done], ['live', true])
  assert.deepEqual([tick(made.steps[2], false).state, doc.items[made.release.id].done], ['in review', false])
})

test('the file stays small: old answers and log lines go, and a full calendar says so', () => {
  const doc = emptyDoc()
  for (let i = 0; i < LIMITS.answered + 5; i++)
    doc.requests[`q${i}`] = { id: `q${i}`, status: 'accepted', moves: [], at: new Date(i * 1000).toISOString() }
  applyPatch(doc, { log: Array.from({ length: LIMITS.log + 5 }, (_, i) => `line ${i}`) })
  assert.equal(Object.keys(doc.requests).length, LIMITS.answered)
  assert.equal(doc.requests.q0, undefined)
  assert.equal(doc.log.length, LIMITS.log)
  for (let i = 0; i < LIMITS.items; i++) doc.items[i] = {}
  assert.throws(() => addItems(doc, [{ title: 'One more', start: '2027-01-05' }], 'bot'), /full/)
})

test('a page file carries its machine stamp, while the old stub and damaged files are handled safely', () => {
  assert.equal(parsePage(''), null)
  assert.equal(
    parsePage('Open this file in Orca to see the calendar. The plans are in ../calendar.json.\n'),
    null
  )
  const doc = emptyDoc()
  addItems(doc, [{ title: 'Deploy', start: '2027-01-08' }], 'ops-bot')
  const parsed = parsePage(JSON.stringify({ ...doc, host: { id: 'h123', name: 'gpu-server' } }))
  assert.deepEqual(parsed.host, { id: 'h123', name: 'gpu-server' })
  assert.equal('host' in parsed.doc, false)
  assert.equal(Object.values(parsed.doc.items)[0].title, 'Deploy')

  // A raw calendar.json without a host stamp still parses cleanly.
  const plain = parsePage(JSON.stringify({ version: 1, items: {} }))
  assert.equal(plain.host, null)
  assert.equal(plain.doc.projects.plan.name, 'Planning')

  assert.throws(() => parsePage('{not-json'), /damaged/)
  assert.throws(() => parsePage(JSON.stringify({ version: 2, items: {} })), /newer Agent Calendar/)
})
