// Draws the listing images from the example calendar.
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="stroke:none"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#eeeef1"/></linearGradient></defs><rect width="512" height="512" rx="116" fill="url(#bg)"/><text x="256" y="138" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif" font-size="74" font-weight="600" letter-spacing="3" fill="#ff3b30">PLAN</text><text x="256" y="372" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif" font-size="262" font-weight="300" fill="#1c1c1e">24</text><circle cx="208" cy="432" r="15" fill="#30c465"/><circle cx="256" cy="432" r="15" fill="#3f8cff"/><circle cx="304" cy="432" r="15" fill="#ff9500"/></svg>`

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
