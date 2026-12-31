// Moving, creating, deciding and filtering, on the example.
import assert from 'node:assert/strict'

export default async function (tab) {
  const load = (view = 'month') => tab.load('calendar', `today=2026-12-24&theme=dark&view=${view}`)
  const item = (title) =>
    tab.run(
      `(i=>i&&[i.start,i.end])(Object.values(calendarTest.doc().items).find(i=>i.title===${JSON.stringify(title)}))`
    )
  await load()
  await tab.drag(await tab.at('.blk[title^="Atlas 2.1 release"]'), await tab.day('2026-12-29'))
  assert.match(await tab.message(), /Moved Atlas 2.1 and 6 steps. Answer expected by Fri 1 Jan/)
  assert.deepEqual(await item('Build Atlas 2.1'), ['2026-12-27', '2026-12-28'])
  await tab.press('#busy button', 'Undo')
  assert.deepEqual(await item('Atlas 2.1'), ['2026-12-28', '2026-12-31'])

  await load()
  await tab.press('.tog button[aria-label="List"]')
  await tab.drag(await tab.day('2027-01-04'), await tab.day('2027-01-06'))
  await tab.set('#pop .ti', 'Record videos')
  assert.deepEqual(await item('Record videos'), ['2027-01-04', '2027-01-06'])
  await tab.press('#pop .del')
  assert.equal(await item('Record videos'), undefined)

  await load()
  await tab.press('#inb')
  await tab.press('.b1', 'Accept')
  assert.deepEqual(await item('Submit Atlas 2.1'), ['2026-12-27', '2026-12-27'])
  await tab.wait(100)
  await tab.press('#inb')
  await tab.drag(await tab.at('.und', 'Refresh the screenshots'), await tab.day('2027-01-05'))
  assert.deepEqual(await item('Refresh the screenshots'), ['2027-01-05', '2027-01-05'])

  await load('plan')
  await tab.press('.who button[aria-label="design-bot"]')
  assert.match(await tab.run(`document.querySelector('#sum').textContent`), /design-bot: \d+ ahead/)
  await tab.shot('.shots/plan-filter.png')
  await tab.press('#sum button', 'Clear')
  for (const n of [1, 2, 3]) await tab.press('.tog button[aria-label="Zoom out"]')
  await tab.press('.seg button', 'Year')
  for (const n of [1, 2, 3]) await tab.press('.rd[aria-label="Next"]')
  await tab.press('.yr h3 button', 'June')
  assert.equal(await tab.run(`document.querySelector('#head h1').textContent`), 'June 2029')
  await tab.press('.rd', 'Today')
  assert.equal(await tab.run(`document.querySelector('#head h1').textContent`), 'December 2026')
  await tab.press('.gl[aria-label="Search"]')
  await tab.set('#pop .fld', 'lantern 2.0', 'input')
  assert.equal(await tab.count('#pop .row', 'Lantern 2.0 release'), 1)
  await tab.press('#pop .row', 'Lantern 2.0 release')
  assert.ok((await tab.count('.blk', 'Lantern 2.0')) > 0)

  // Hiding completed tasks hides finished work across views, offers Undo when ticking, and reveals on Search.
  await load('day')
  assert.equal(await tab.count('.ev', 'Try the new onboarding'), 1)
  await tab.press('.ev .tk[aria-label="Done: Try the new onboarding"]')
  assert.equal(await tab.count('.ev.done', 'Try the new onboarding'), 1)
  await tab.press('button.dn[aria-label="Hide completed"]')
  assert.equal(await tab.run(`document.querySelector('button.dn').getAttribute('aria-pressed')`), 'true')
  assert.equal(await tab.count('.ev', 'Try the new onboarding'), 0)

  // Searching for a hidden completed task and clicking it turns Hide completed off and shows it.
  await tab.press('.gl[aria-label="Search"]')
  await tab.set('#pop .fld', 'onboarding', 'input')
  assert.equal(await tab.count('#pop .row', 'Try the new onboarding'), 1)
  await tab.press('#pop .row', 'Try the new onboarding')
  assert.equal(await tab.run(`document.querySelector('button.dn').getAttribute('aria-pressed')`), 'false')

  // Ticking a task while Hide completed is active hides it at once and offers Undo.
  await load('week')
  await tab.press('button.dn[aria-label="Hide completed"]')
  assert.equal(await tab.count('.ev', 'Try the new onboarding'), 1)
  await tab.press('.ev .tk[aria-label="Done: Try the new onboarding"]')
  assert.equal(await tab.count('.ev', 'Try the new onboarding'), 0)
  assert.match(await tab.message(), /Finished Try the new onboarding/)
  await tab.press('#busy button', 'Undo')
  assert.equal(await tab.count('.ev', 'Try the new onboarding'), 1)
}
