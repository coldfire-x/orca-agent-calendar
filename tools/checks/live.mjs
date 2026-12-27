// The page, the worker, the file and an agent together, starting from an empty calendar.
import assert from 'node:assert/strict'
import { callTool } from '../../src/mcp.mjs'
import { localToday, toText } from '../../src/core.mjs'
import { readCalendar } from '../../src/store.mjs'

export default async function (tab) {
  const today = localToday()
  const items = async (title) => Object.values((await readCalendar()).items).filter((i) => i.title === title)
  await tab.load('calendar', 'live')
  assert.equal(await tab.count('#hi', 'Nothing planned yet'), 1)
  await tab.shot('.shots/empty.png')

  // Quick add is saved to the file.
  await tab.press('.gl[aria-label="Quick add"]')
  await tab.set('.fld', 'Record video tomorrow at 3pm', 'input')
  await tab.key('Enter', '.fld')
  await tab.wait(300)
  const [video] = await items('Record video')
  assert.deepEqual([video.start, video.time, video.who, video.by], [toText(today + 1), '15:00', 'you', 'you'])
  assert.equal(await tab.count('#hi'), 0)
  await tab.key('Escape')

  // A new project and a release with its steps.
  await tab.press('.gl button[aria-label="Show calendars"]')
  await tab.press('.add[aria-label="New project"]')
  await tab.set('#pop .fld', 'Atlas')
  await tab.press('#pop .b1')
  await tab.press('.gl[aria-label="Quick add"]')
  await tab.press('#pop .b2', 'New release')
  await tab.shot('.shots/new-release.png')
  await tab.set('#pop [aria-label="Name"]', 'Atlas 2.1')
  await tab.run(
    `(s=>{s.value=[...s.options].find(o=>o.text==='Atlas').value})(document.querySelector('#pop select'))`
  )
  await tab.press('#pop .b1', 'Add release')
  await tab.wait(300)
  const [release] = await items('Atlas 2.1')
  assert.equal(release.reviewDays, 3)
  assert.equal((await items('Submit Atlas 2.1'))[0].start, release.start)
  assert.equal((await items('Publish Atlas 2.1'))[0].start, release.end)

  // An agent's plan shows up by itself.
  await callTool(
    'calendar_add',
    { as: 'growth-bot', items: [{ title: 'Launch post', start: toText(today), project: 'Atlas' }] },
    'claude-code'
  )
  await tab.wait(900)
  assert.match(await tab.message(), /growth-bot added Launch post/)
  assert.ok(
    (await tab.count('.ev,.blk', 'Launch post')) +
      (await tab.run(`document.querySelectorAll('[aria-label="Launch post"]').length`)) >
      0
  )

  // It asks to move the release; the human is notified and accepts; everything moves.
  const { request } = await callTool(
    'calendar_update',
    {
      as: 'release-bot',
      changes: [{ id: release.id, start: toText(today + 5) }],
      title: 'Can we submit earlier?',
      why: 'More time'
    },
    'claude-code'
  )
  await tab.wait(900)
  assert.ok(
    tab.worker.calls.some(([m, p]) => m === 'notifications.show' && p.body === 'Can we submit earlier?')
  )
  assert.equal(await tab.count('.dot-n', '1'), 1)
  await tab.press('#inb')
  await tab.shot('.shots/request.png')
  await tab.press('.b1', 'Accept')
  await tab.wait(300)
  const saved = await readCalendar()
  assert.equal(saved.requests[request.id].status, 'accepted')
  assert.equal(saved.items[release.id].start, toText(today + 5))
  assert.equal((await items('Submit Atlas 2.1'))[0].start, toText(today + 5))
  const read = await callTool('calendar_read', { as: 'release-bot' }, 'claude-code')
  assert.equal(read.answersToYou[0].status, 'accepted')

  // Undo puts the dates back, and keeps what an agent added meanwhile.
  await callTool(
    'calendar_add',
    { as: 'growth-bot', items: [{ title: 'Second post', start: toText(today) }] },
    'claude-code'
  )
  await tab.wait(900)
  await tab.key('z')
  await tab.wait(400)
  assert.equal((await readCalendar()).items[release.id].start, release.start)
  assert.equal((await items('Second post')).length, 1)

  // The answer was undone at once, so the agent hears only the one that stands.
  await tab.press('#inb')
  await tab.press('.b1', 'Accept')
  await tab.wait(300)
  assert.match(await tab.message(), /release-bot gets a message/)
  const told = await tab.orcaCalls(1)
  assert.equal(told.length, 1)
  assert.match(told[0], /^agent send --id orca_session_id:stand-in --text \[Agent Calendar\] For release-bot\. The human accepted "Can we submit earlier\?"/)
  await tab.key('z')
  assert.match((await tab.orcaCalls(2))[1], /took back the answer/)
  await tab.press('#inb')
  await tab.press('#pop button', 'Decline')
  assert.match((await tab.orcaCalls(3))[2], /declined "Can we submit earlier\?"\. The dates stay/)
  assert.equal((await readCalendar()).requests[request.id].status, 'declined')
  assert.equal((await readCalendar()).items[release.id].start, release.start)

  // A reply in words: kept when the popover closes, sent alone or with an answer, and taken back by undo.
  await tab.key('z')
  assert.match((await tab.orcaCalls(4))[3], /took back the answer/)
  const box = '#pop .ask textarea'
  await tab.press('#inb')
  await tab.press('#pop button', 'Reply…')
  assert.equal(await tab.run(`document.activeElement === document.querySelector('${box}')`), true)
  await tab.press('#pop button', 'Only reply') // nothing written, nothing sent
  assert.equal((await readCalendar()).requests[request.id].status, 'open')
  await tab.set(box, 'Why so early?', 'input')
  await tab.shot('.shots/reply.png')
  await tab.key('Escape')
  await tab.press('#inb')
  assert.equal(await tab.run(`document.querySelector('${box}').value`), 'Why so early?')
  await tab.press('#pop button', 'Only reply')
  assert.match(await tab.message(), /Replied\. The dates stay as they were\. release-bot gets a message/)
  assert.match((await tab.orcaCalls(5))[4], /neither accepted nor declined .* and wrote: "Why so early\?"/)
  const replied = await readCalendar()
  assert.equal(replied.requests[request.id].status, 'replied')
  assert.equal(replied.items[release.id].start, release.start)
  const { answersToYou } = await callTool('calendar_read', { as: 'release-bot' }, 'claude-code')
  assert.equal(answersToYou[0].message, 'Why so early?')
  await tab.key('z')
  assert.match((await tab.orcaCalls(6))[5], /took back the answer/)
  assert.equal((await readCalendar()).requests[request.id].message, undefined)
  await tab.press('#inb')
  await tab.set(box, 'Keep the old day', 'input')
  await tab.press('#pop button', 'Decline')
  assert.match((await tab.orcaCalls(7))[6], /declined .* and wrote: "Keep the old day"\. The dates stay/)

  // An agent's change that lands while a popover is open waits, and nothing typed is lost.
  await tab.press('.seg button', 'Plan')
  await tab.click(
    ...(await tab.run(
      `(r=>[r.left+5,r.top+11])(document.querySelector('.gb[title^="Submit"]:not(.ghost)').getBoundingClientRect())`
    ))
  )
  await callTool(
    'calendar_add',
    { as: 'growth-bot', items: [{ title: 'Third post', start: toText(today) }] },
    'claude-code'
  )
  await tab.wait(900)
  await tab.set('#pop textarea', 'Use the new screenshots')
  await tab.wait(400)
  assert.equal((await items('Submit Atlas 2.1'))[0].note, 'Use the new screenshots')
  assert.equal((await items('Third post')).length, 1)
  await tab.key('Escape')
  await tab.wait(300)
  assert.ok((await tab.count('.gb', 'Third post')) > 0)

  // Ticking Submit puts the release in review.
  await tab.press('.grw.gs .tk')
  await tab.wait(300)
  assert.equal((await readCalendar()).items[release.id].state, 'in review')
  await tab.shot('.shots/live-plan.png')

  // The saved calendar is there after a reload, and the example never touches it.
  const before = JSON.stringify(await readCalendar())
  await tab.load('calendar', 'live')
  assert.ok((await tab.count('.gb', 'Third post')) > 0)
  assert.equal(JSON.stringify(await readCalendar()), before)

  // The sidebar panel shows the same calendar and can open the full page.
  await tab.size(340, 800)
  await tab.load('panel', 'live')
  assert.ok((await tab.count('.row', 'Third post')) > 0)
  assert.equal(await tab.count('[aria-label="Open the full calendar"]'), 1)
  await tab.shot('.shots/live-panel.png')
  // The Apple Calendar switch is there on a Mac only.
  const apple = '[role="switch"][aria-label="Show in Apple Calendar"]'
  assert.equal(await tab.count(apple), process.platform === 'darwin' ? 1 : 0)
  if (process.platform === 'darwin') {
    await tab.run(`document.querySelector('${apple}').scrollIntoView()`)
    await tab.shot('.shots/apple-off.png')
    await tab.press(apple)
    await tab.wait(2500)
    assert.equal((await readCalendar()).settings.apple, 'on')
    assert.equal(await tab.count('.apl', 'Up to date in “Agent Calendar” (iCloud)'), 1)
    const box = await tab.at(apple)
    assert.ok(box[1] > 0 && box[1] < 800, 'the switch stays in view after it is pressed')
    await tab.shot('.shots/apple-on.png')
    await tab.size(1000, 640)
    await tab.load('calendar', 'live')
    if (!(await tab.count(apple))) await tab.press('.gl button[aria-label="Show calendars"]')
    assert.equal(await tab.run(`document.querySelector('${apple}').ariaChecked`), 'true')
    await tab.shot('.shots/apple-full.png')
  }
  assert.deepEqual(
    tab.worker.calls.filter(([m]) => m === 'log'),
    []
  )
}
