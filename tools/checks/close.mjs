// The sidebar panel's popover closes on a click anywhere else, inside the panel or outside it.
import assert from 'node:assert/strict'

export default async function (tab) {
  const open = () => tab.run(`!document.querySelector('#pop').hidden`)
  await tab.size(420, 900)
  await tab.load('panel', 'today=2026-12-24&theme=light')
  const row = '.ag .row'

  await tab.press(row)
  assert.equal(await open(), true)
  await tab.click(410, 885)
  assert.equal(await open(), false, 'a click on an empty part of the panel closes it')

  await tab.press(row)
  await tab.press(row)
  assert.equal(await open(), false, 'a second click on the same line closes it')
  await tab.press(row)
  assert.equal(await open(), true, 'and a third opens it again')

  // A click in a terminal, a chat or another tab never reaches this page; it only loses the focus.
  await tab.run(`window.dispatchEvent(new Event('blur'))`)
  assert.equal(await open(), false, 'a click elsewhere in Orca closes it')

  // A half-written new item is not thrown away.
  await tab.press('[aria-label="Quick add"]')
  await tab.set('#pop .fld', 'Record vid', 'input')
  await tab.run(`window.dispatchEvent(new Event('blur'))`)
  assert.equal(await open(), true, 'text that is not saved yet stays')
}
