// Every view draws without errors, in both themes and at every size, from the example.
import assert from 'node:assert/strict'

export default async function (tab) {
  const Q = 'today=2026-12-24&theme='
  for (const theme of ['light', 'dark']) {
    for (const view of ['month', 'week', 'day', 'year', 'plan']) {
      await tab.load('calendar', `${Q}${theme}&view=${view}`)
      assert.equal(
        await tab.run(`document.querySelector('.seg [aria-pressed=true]').textContent.toLowerCase()`),
        view
      )
      if (view === 'day' || view === 'week') {
        const indicator = await tab.run(`(() => {
          const pill = document.querySelector('.hrs .n');
          const line = document.querySelector('.nowl');
          const guide = document.querySelector('.nowg');
          const hrs = [...document.querySelectorAll('.hrs span:not(.n)')];
          if (!pill || !line) return null;
          const pr = pill.getBoundingClientRect();
          const lr = line.getBoundingClientRect();
          const overlap = hrs.some(h => {
            const r = h.getBoundingClientRect();
            return r.bottom > pr.top - 1 && r.top < pr.bottom + 1;
          });
          return {
            text: pill.textContent,
            leftOk: pr.left >= 2,
            overlap,
            aligned: Math.abs((pr.top + pr.height / 2) - (lr.top + lr.height / 2)) <= 1,
            hasGuide: Boolean(guide)
          };
        })()`)
        assert.deepEqual(indicator, {
          text: '10:20',
          leftOk: true,
          overlap: false,
          aligned: true,
          hasGuide: view === 'week'
        })
      }
      await tab.shot(`.shots/${view}-${theme}.png`)
    }
  }
  await tab.load('calendar', `${Q}light&view=month`)
  await tab.press('.tog button', '')
  await tab.shot('.shots/month-list-light.png')
  await tab.press('.gl button[aria-label="Show calendars"]')
  await tab.shot('.shots/sidebar-light.png')
  await tab.load('calendar', `${Q}light&view=plan`)
  await tab.press('.tog button[aria-label="By person"]')
  await tab.shot('.shots/plan-people-light.png')
  await tab.size(1000, 680)
  for (const view of ['month', 'plan']) {
    await tab.load('calendar', `${Q}dark&view=${view}`)
    assert.ok(
      (await tab.run(`(h=>h.scrollWidth-h.clientWidth)(document.querySelector('#head'))`)) <= 0,
      `${view} header overflows`
    )
    await tab.shot(`.shots/${view}-small.png`)
  }
  for (const width of [300, 360]) {
    await tab.size(width, 800)
    await tab.load('panel', `${Q}dark`)
    assert.ok(
      (await tab.run(`(p=>p.scrollWidth-p.clientWidth)(document.querySelector('#panel'))`)) <= 0,
      `panel overflows at ${width}`
    )
    await tab.shot(`.shots/panel-${width}.png`)
  }
  await tab.press('.gl button[aria-label="Quick add"]')
  await tab.shot('.shots/panel-quick.png')
}
