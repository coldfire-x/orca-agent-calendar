// Keeps a copy of the calendar in Apple Calendar. It goes one way: nothing is ever read back, and an
// event changed or deleted there is put right again.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { calendarHome, writeWhole } from './store.mjs'

const NAME = 'Agent Calendar'
const SCRIPT = fileURLToPath(new URL('./apple-events.js', import.meta.url))
const SETTLE_MS = 1500 // several changes in a row become one copy
const RETRY_MS = 60_000
const REPAIR_MS = 15 * 60_000 // how often to put right what was changed in Apple Calendar
const TIMEOUT_MS = 150_000 // long enough to answer the Mac's question about access
const STATE_WORD = { planned: ' release', 'in review': ' in review', live: ' live' }

const minuteOf = (time) => (time == null ? null : +time.slice(0, 2) * 60 + +time.slice(3))

/** What Apple Calendar should show. Public holidays stay out: a Mac has its own calendar for them. */
export function eventsFor(doc) {
  return Object.values(doc.items).map((item) => {
    const who = item.who && (item.who === 'you' ? 'You' : (doc.people[item.who]?.name ?? item.who))
    const facts = [who && `Who: ${who}`, `Project: ${doc.projects[item.project]?.name ?? 'Planning'}`]
    return {
      id: item.id,
      title: (item.done && item.kind !== 'release' ? '✓ ' : '') + item.title + (STATE_WORD[item.state] ?? ''),
      start: item.start,
      end: item.end,
      minute: minuteOf(item.time),
      minutes: item.minutes,
      notes: [
        item.note,
        facts.filter(Boolean).join('\n'),
        'Copied from Agent Calendar in Orca. Change it there: changes made here are replaced.'
      ]
        .filter(Boolean)
        .join('\n\n')
    }
  })
}

function runScript(job) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.AGENT_CALENDAR_OSASCRIPT || '/usr/bin/osascript', ['-l', 'JavaScript', SCRIPT], { timeout: TIMEOUT_MS })
    let out = ''
    let bad = ''
    child.stdout.setEncoding('utf8').on('data', (text) => (out += text))
    child.stderr.setEncoding('utf8').on('data', (text) => (bad += text))
    child.stdin.on('error', () => {})
    child.on('error', reject)
    child.on('close', () => {
      try {
        resolve(JSON.parse(out))
      } catch {
        reject(new Error(bad.trim() || 'Apple Calendar did not answer'))
      }
    })
    child.stdin.end(JSON.stringify(job))
  })
}

/**
 * `update(doc)` may be called as often as you like; it copies only when something changed.
 * `report(status)` hears { available, state: 'off' | 'working' | 'ok' | 'error', reason, message }.
 */
export function createAppleSync({
  report = () => {},
  log = () => {},
  run = runScript,
  available = process.platform === 'darwin',
  settle = SETTLE_MS,
  name = NAME
} = {}) {
  const file = () => join(calendarHome(), 'apple.json')
  let status = { available, state: 'off' }
  let latest = null
  let timer = null
  let running = null
  let stopped = false
  let failed = null // { key, at }: the job that failed last, so it is not tried on every look
  let checked = 0

  const tell = (next) => {
    const before = JSON.stringify(status)
    status = { available, ...next }
    if (JSON.stringify(status) !== before) report(status)
  }
  const saved = async () => {
    try {
      return JSON.parse(await readFile(file(), 'utf8'))
    } catch {
      return {}
    }
  }
  async function copy() {
    const doc = latest
    const place = doc.settings.apple === 'on' ? 'on' : 'off'
    const was = await saved()
    if (place === 'off' && !was.calendar) return tell({ state: 'off' })
    const events = place === 'off' ? [] : eventsFor(doc)
    const key = createHash('sha256').update(JSON.stringify([place, events])).digest('hex')
    if (was.key === key && Date.now() - checked < REPAIR_MS) return tell({ state: 'ok', place: was.place })
    if (failed?.key === key && Date.now() - failed.at < RETRY_MS) return
    if (place === 'on' && status.state !== 'ok' && status.state !== 'error') tell({ state: 'working' })
    let result
    try {
      result = await run({ name, place, calendar: was.calendar ?? null, events })
    } catch (error) {
      result = { error: 'failed', message: error.message }
    }
    if (result.error) {
      failed = { key, at: Date.now() }
      log(`Apple Calendar: ${result.message ?? result.error}`)
      return tell({ state: 'error', reason: result.error, message: result.message })
    }
    failed = null
    checked = Date.now()
    await writeWhole(file(), JSON.stringify({ calendar: result.calendar, place: result.place, key }) + '\n')
    tell(place === 'off' ? { state: 'off' } : { state: 'ok', place: result.place })
  }
  function start() {
    timer = null
    if (stopped) return
    if (running) return void (timer = setTimeout(start, settle))
    running = copy()
      .catch((error) => log(`Apple Calendar: ${error.message}`))
      .finally(() => (running = null))
  }
  return {
    status: () => status,
    update(doc) {
      latest = doc
      if (available && !stopped) timer ??= setTimeout(start, settle)
    },
    /** Tries again now, without waiting: for when access was just given. */
    retry() {
      failed = null
      if (latest) this.update(latest)
    },
    stop() {
      stopped = true
      clearTimeout(timer)
    }
  }
}
