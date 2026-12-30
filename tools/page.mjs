// Drives the calendar page in headless Chrome against the real worker and a throwaway calendar file.
//   node tools/page.mjs            run every check in tools/checks
//   node tools/page.mjs images     draw the listing images again
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, normalize } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.png': 'image/png' }
const chromePath = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium'
].find((path) => path && existsSync(path))
if (!chromePath) throw new Error('Set CHROME to a Chrome or Chromium executable')

const home = await mkdtemp(join(tmpdir(), 'agent-calendar-page-'))
process.env.AGENT_CALENDAR_HOME = join(home, 'data')
// The checks turn the Apple Calendar switch on; this stand-in keeps them away from the real one.
process.env.AGENT_CALENDAR_OSASCRIPT = join(home, 'osascript')
await writeFile(
  process.env.AGENT_CALENDAR_OSASCRIPT,
  `#!/bin/sh\ncat >/dev/null\necho '{"calendar":"stand-in","place":"iCloud","count":0}'\n`,
  { mode: 0o755 }
)

// Messages to agents go to this stand-in, which writes them down instead of sending them.
process.env.AGENT_CALENDAR_ORCA = join(home, 'orca')
process.env.ORCA_AGENT_SESSION_ID = 'stand-in'
await writeFile(
  process.env.AGENT_CALENDAR_ORCA,
  `#!/bin/sh\necho "$*" >> '${join(home, 'orca-calls')}'\necho '{"ok":true,"result":{}}'\n`,
  { mode: 0o755 }
)

/** The worker as Orca runs it, with the host calls it makes recorded. */
async function startWorker() {
  const handlers = {}
  const calls = []
  const pages = new Set()
  const worker = await import('../src/worker.mjs')
  await worker.default({
    log: (message) => calls.push(['log', message]),
    host: {
      has: () => true,
      call: async (method, params) => (calls.push([method, params]), { workspaces: [] })
    },
    commands: { register: () => {} },
    panels: {
      handle: (name, run) => {
        handlers[name] = run
      },
      post: (event, payload) =>
        pages.forEach((page) => page.write(`data: ${JSON.stringify({ event, payload })}\n\n`))
    }
  })
  return { handlers, calls, pages, stop: worker.deactivate }
}
const worker = await startWorker()

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://x')
  if (pathname === '/events') {
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    response.write(':\n\n')
    worker.pages.add(response)
    request.on('close', () => worker.pages.delete(response))
    return
  }
  if (pathname.startsWith('/ask/')) {
    let body = ''
    for await (const chunk of request) body += chunk
    try {
      const output = await worker.handlers[pathname.slice(5)](JSON.parse(body || 'null'))
      response.end(JSON.stringify({ output }))
    } catch (error) {
      response.end(JSON.stringify({ error: error.message }))
    }
    return
  }
  const path = normalize(join(root, pathname))
  const file = path.startsWith(root) ? await readFile(path).catch(() => null) : null
  response.writeHead(file ? 200 : 404, { 'content-type': TYPES[extname(path)] ?? 'text/plain' })
  response.end(file ?? '')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`

const ORCA = `if(location.search.includes('live')){
  const heard={};new EventSource('/events').onmessage=m=>{const{event,payload}=JSON.parse(m.data);(heard[event]||[]).forEach(f=>f(payload))};
  window.orca={plugin:{on:(event,f)=>(heard[event]??=[]).push(f),request:async(name,input)=>{const r=await(await fetch('/ask/'+name,{method:'POST',body:JSON.stringify(input??null)})).json();if(r.error)throw new Error(r.error);return r.output}}}}`

/** One Chrome tab with the few verbs the checks need. */
async function openTab(name) {
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--hide-scrollbars',
      '--remote-debugging-port=0',
      `--user-data-dir=${join(home, name)}`,
      'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  )
  const port = await new Promise((resolve) =>
    chrome.stderr.on('data', (data) => {
      const m = /127\.0\.0\.1:(\d+)/.exec(data)
      if (m) resolve(m[1])
    })
  )
  let page
  for (let i = 0; i < 40 && !page; i++) {
    page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page')
    if (!page) await wait(100)
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve) => {
    socket.onopen = resolve
  })
  let id = 0
  const pending = new Map()
  const errors = []
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.id) pending.get(message.id)(message.result ?? message.error)
    if (message.method === 'Runtime.exceptionThrown')
      errors.push(
        message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text
      )
  }
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      pending.set(++id, resolve)
      socket.send(JSON.stringify({ id, method, params }))
    })
  const run = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails)
      errors.push(`${expression.slice(0, 80)}: ${result.exceptionDetails.exception?.description}`)
    return result.result?.value
  }
  const mouse = (type, x, y) =>
    send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1
    })
  const at = (selector, text) =>
    run(
      `(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>${text ? `e.textContent.includes(${JSON.stringify(text)})` : 'true'});if(!e)return null;const r=e.getBoundingClientRect();return[r.left+Math.min(60,r.width/2),r.top+r.height/2]})()`
    )
  const tab = {
    run,
    errors,
    /** The messages sent to agents, once there are `count` of them. */
    async orcaCalls(count) {
      for (let i = 0; ; i++) {
        const text = await readFile(join(home, 'orca-calls'), 'utf8').catch(() => '')
        const calls = text.split('\n').filter(Boolean)
        if (calls.length >= count || i === 100) return calls
        await wait(150)
      }
    },
    at,
    wait,
    worker,
    size: (width, height, scale = 1) =>
      send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false }),
    beforeLoad: (source) => send('Page.addScriptToEvaluateOnNewDocument', { source }),
    async load(page, query = '') {
      await send('Page.navigate', { url: `${base}/ui/${page}.html?${query}` })
      await wait(600)
    },
    async click(x, y) {
      await mouse('mousePressed', x, y)
      await mouse('mouseReleased', x, y)
      await wait(200)
    },
    async press(selector, text) {
      const point = await at(selector, text)
      if (!point) return errors.push(`nothing matches ${selector} ${text ?? ''}`)
      await tab.click(...point)
    },
    async drag(from, to) {
      await mouse('mousePressed', ...from)
      for (let i = 1; i <= 8; i++) {
        await mouse(
          'mouseMoved',
          from[0] + ((to[0] - from[0]) * i) / 8,
          from[1] + ((to[1] - from[1]) * i) / 8
        )
        await wait(15)
      }
      await mouse('mouseReleased', ...to)
      await wait(300)
    },
    day: (text) =>
      run(
        `(()=>{const c=[...document.querySelectorAll('.cell')].find(c=>+c.dataset.d===Date.parse('${text}T00:00Z')/864e5);const r=c.getBoundingClientRect();return[r.left+r.width/2,r.top+r.height*.85]})()`
      ),
    set: (selector, value, event = 'change') =>
      run(
        `(()=>{const i=document.querySelector(${JSON.stringify(selector)});i.value=${JSON.stringify(value)};i.dispatchEvent(new Event('${event}',{bubbles:true}))})()`
      ),
    key: (key, selector) =>
      run(
        `(${selector ? `document.querySelector(${JSON.stringify(selector)})` : 'document.body'}).dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,metaKey:${key === 'z'}}))`
      ),
    count: (selector, text = '') =>
      run(
        `[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>e.textContent.includes(${JSON.stringify(text)})).length`
      ),
    message: () => run(`document.querySelector('#busy span:not(.av)')?.textContent ?? ''`),
    clear: () => send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }),
    async shot(file, format = 'png') {
      await mkdir(dirname(join(root, file)), { recursive: true })
      const { data } = await send('Page.captureScreenshot', {
        format,
        ...(format === 'jpeg' ? { quality: 92 } : {})
      })
      await writeFile(join(root, file), Buffer.from(data, 'base64'))
    },
    close() {
      socket.close()
      chrome.kill()
    }
  }
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: ORCA })
  await tab.size(1440, 900)
  return tab
}

const dir = join(root, 'tools', process.argv[2] === 'images' ? 'images' : 'checks')
const files = (await readdir(dir)).filter(
  (f) => f.endsWith('.mjs') && (!process.argv[3] || f.includes(process.argv[3]))
)
let failed = 0
await Promise.all(
  files.map(async (file) => {
    const { default: check } = await import(pathToFileURL(join(dir, file)).href)
    const tab = await openTab(file)
    try {
      await check(tab)
      if (tab.errors.length) throw new Error('page errors:\n' + tab.errors.join('\n'))
      console.log(`ok   ${file}`)
    } catch (error) {
      failed++
      console.log(`FAIL ${file}\n${error.stack}`)
      await tab.shot(`.shots/fail-${file}.png`)
    } finally {
      tab.close()
    }
  })
)
worker.stop()
server.closeAllConnections()
server.close()
await wait(300)
await rm(home, { recursive: true, force: true, maxRetries: 5 })
process.exit(failed ? 1 : 0)
