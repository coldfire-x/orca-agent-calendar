// The reply box and its buttons fit the narrowest sidebar.
import assert from 'node:assert/strict'

export default async function (tab) {
  await tab.size(300, 420, 2)
  await tab.load('panel', 'today=2026-12-24&theme=dark')
  await tab.press('#inb')
  // A tall request leaves its buttons below the fold, more so with Linux's larger letters.
  await tab.run(`document.querySelector('#pop .ac').scrollIntoView({ block: 'nearest' })`)
  await tab.press('#pop button', 'Reply…')
  await tab.set('#pop textarea', 'Can it be 13 January? 我那天在外地', 'input')
  const [cut, bottom] = await tab.run(
    `[[...document.querySelectorAll('#pop .ac, #pop .ac button')].filter(e=>e.scrollWidth>e.clientWidth||e.scrollHeight>e.clientHeight).map(e=>e.textContent),document.querySelector('#pop').getBoundingClientRect().bottom]`
  )
  assert.deepEqual(cut, [])
  assert.ok(bottom <= 420, 'the popover stays on the page when the box opens')
  await tab.shot('.shots/reply-300.png')
}
