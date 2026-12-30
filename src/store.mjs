// The one calendar file. The worker and every agent's MCP server are separate processes, so each
// change takes a lock, reads the newest file, and replaces it in one step.
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises'
import { homedir, hostname } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { CalendarError, emptyDoc, newId } from './core.mjs'

const LOCK_WAIT_MS = 5000
const LOCK_STALE_MS = 10_000
const REPLACE_WAIT_MS = 3000

export const calendarHome = () => process.env.AGENT_CALENDAR_HOME || join(homedir(), '.agent-calendar')
const file = () => join(calendarHome(), 'calendar.json')
const instanceFile = () => join(calendarHome(), 'instance.json')
/** The full page is a custom editor, so Orca streams this file from local and remote workspaces alike. */
export const pageFile = () => join(calendarHome(), 'Calendar', 'Calendar.agentcal')

export async function readCalendar() {
  let text
  try {
    text = await readFile(file(), 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return emptyDoc()
    throw error
  }
  let saved
  try {
    saved = JSON.parse(text)
  } catch {
    saved = null
  }
  // Never replace a file we cannot read: it may be the only copy of someone's plan.
  if (!saved || typeof saved !== 'object' || !saved.items) {
    throw new CalendarError(`${file()} is damaged. Nothing was changed; repair or move it, then try again.`)
  }
  if (saved.version > 1)
    throw new CalendarError(`${file()} was written by a newer Agent Calendar. Update the plugin.`)
  const empty = emptyDoc()
  return {
    ...empty,
    ...saved,
    settings: { ...empty.settings, ...saved.settings },
    projects: { ...empty.projects, ...saved.projects },
    people: { ...empty.people, ...saved.people }
  }
}

async function lock() {
  const path = join(calendarHome(), 'lock')
  const until = Date.now() + LOCK_WAIT_MS
  for (;;) {
    try {
      await (await open(path, 'wx', 0o600)).close()
      return () => rm(path, { force: true })
    } catch (error) {
      // Windows answers EPERM while another process is removing the file.
      if (error.code !== 'EEXIST' && error.code !== 'EPERM') throw error
    }
    const age = await stat(path).then(
      (s) => Date.now() - s.mtimeMs,
      () => 0
    )
    if (age > LOCK_STALE_MS) await rm(path, { force: true })
    else if (Date.now() > until) throw new CalendarError('The calendar is busy. Try again.')
    else await delay(15 + Math.random() * 25)
  }
}

/** Windows refuses to replace a file while someone reads it, so it is tried again for a moment. */
async function replace(next, path) {
  const until = Date.now() + REPLACE_WAIT_MS
  for (;;) {
    try {
      return await rename(next, path)
    } catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || Date.now() > until) {
        await rm(next, { force: true })
        throw error
      }
    }
    await delay(5 + Math.random() * 20)
  }
}

export async function writeWhole(path, text) {
  const next = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  const handle = await open(next, 'w', 0o600)
  try {
    await handle.writeFile(text)
    await handle.sync()
  } finally {
    await handle.close()
  }
  await replace(next, path)
}

/** Stable machine id and current host name, so an editor tab can tell a remote calendar from this Mac's. */
export async function hostInfo() {
  const name = (process.env.AGENT_CALENDAR_HOST_NAME || hostname().replace(/\.local$/i, '') || 'Remote').trim()
  const readId = () =>
    readFile(instanceFile(), 'utf8')
      .then((text) => JSON.parse(text)?.id)
      .catch(() => null)
  let id = await readId()
  if (typeof id !== 'string' || !id) {
    await mkdir(calendarHome(), { recursive: true, mode: 0o700 })
    const fresh = newId('h')
    try {
      const handle = await open(instanceFile(), 'wx', 0o600)
      try {
        await handle.writeFile(JSON.stringify({ id: fresh }) + '\n')
      } finally {
        await handle.close()
      }
      id = fresh
    } catch {
      await delay(20)
      id = (await readId()) || fresh
    }
  }
  return { id, name }
}

export async function syncPage(doc) {
  await mkdir(dirname(pageFile()), { recursive: true, mode: 0o700 })
  const text = JSON.stringify({ ...doc, host: await hostInfo() }, null, 1) + '\n'
  if ((await readFile(pageFile(), 'utf8').catch(() => null)) !== text) await writeWhole(pageFile(), text)
}

/** Runs `change(doc)` on the newest calendar and saves it; nothing is saved when it throws. */
export async function changeCalendar(change) {
  await mkdir(calendarHome(), { recursive: true, mode: 0o700 })
  const unlock = await lock()
  try {
    const doc = await readCalendar()
    const result = change(doc)
    doc.rev++
    await writeWhole(file(), JSON.stringify(doc, null, 1) + '\n')
    await syncPage(doc)
    return { doc, result }
  } finally {
    await unlock()
  }
}
