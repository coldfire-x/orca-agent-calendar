// Draws the listing images from the example calendar.
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="stroke:none"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5aa2ff"/><stop offset="1" stop-color="#6a4bf2"/></linearGradient><linearGradient id="sheet" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#eceff6"/></linearGradient><linearGradient id="top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff6a5e"/><stop offset="1" stop-color="#f43d33"/></linearGradient><filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#1b1466" flood-opacity=".38"/></filter><clipPath id="c"><rect x="88" y="104" width="336" height="320" rx="60"/></clipPath></defs><rect width="512" height="512" rx="116" fill="url(#bg)"/><g filter="url(#sh)"><rect x="88" y="104" width="336" height="320" rx="60" fill="url(#sheet)"/><rect x="88" y="104" width="336" height="92" fill="url(#top)" clip-path="url(#c)"/></g><rect x="160" y="76" width="28" height="72" rx="14" fill="#fff"/><rect x="324" y="76" width="28" height="72" rx="14" fill="#fff"/><g fill="#cfd5e1"><circle cx="150" cy="252" r="17"/><circle cx="150" cy="380" r="17"/><circle cx="220" cy="380" r="17"/></g><rect x="203" y="235" width="176" height="34" rx="17" fill="#30c465"/><rect x="133" y="299" width="176" height="34" rx="17" fill="#3f8cff"/><path d="M362 318c6 34 14 42 48 48-34 6-42 14-48 48-6-34-14-42-48-48 34-6 42-14 48-48z" fill="#ffb21e" stroke="#fff" stroke-width="12" stroke-linejoin="round" paint-order="stroke" style="stroke:#fff"/></svg>`

export default async function (tab) {
  await tab.size(512, 512)
  await tab.load('calendar', 'today=2026-12-24')
  await tab.run(
    `document.documentElement.style.background='transparent';document.body.outerHTML='<body style="margin:0;background:none;display:block">'+${JSON.stringify(ICON)}+'</body>'`
  )
  await tab.clear()
  await tab.shot('images/icon.png')
  const page = async (theme, view) => {
    await tab.load('calendar', `today=2026-12-24&theme=${theme}&view=${view}`)
    await tab.run(`document.querySelector('#eg').remove();dispatchEvent(new Event('resize'))`)
    await tab.wait(300)
    await tab.run(`document.querySelector('#eg')?.remove()`)
  }
  await tab.size(1280, 800, 2)
  await page('light', 'month')
  await tab.shot('images/month.png')
  await tab.press('#inb')
  await tab.wait(1200)
  await tab.shot('images/request.png')
  await page('dark', 'plan')
  await tab.shot('images/plan.png')
  await tab.size(1280, 800, 1.25)
  await page('dark', 'month')
  await tab.shot('images/cover.png')
}
