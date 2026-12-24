// Draws the listing images from the example calendar.
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="stroke:none"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34393f"/><stop offset="1" stop-color="#17191c"/></linearGradient></defs><rect width="512" height="512" rx="116" fill="url(#g)"/><rect x="84" y="118" width="344" height="82" rx="26" fill="#ff5147"/><rect x="84" y="222" width="214" height="82" rx="26" fill="#30c465"/><rect x="320" y="222" width="108" height="82" rx="26" fill="none" stroke="#30c465" stroke-width="10" stroke-dasharray="24 15"/><rect x="84" y="326" width="108" height="82" rx="26" fill="#ff8f2e"/><rect x="214" y="326" width="214" height="82" rx="26" fill="#3f97ff"/></svg>`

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
