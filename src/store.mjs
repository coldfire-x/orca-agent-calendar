// The one calendar file. The worker and every agent's MCP server are separate processes, so each
// change takes a lock, reads the newest file, and replaces it in one step.
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { CalendarError, emptyDoc } from './core.mjs'

const LOCK_WAIT_MS = 5000
const LOCK_STALE_MS = 10_000
const REPLACE_WAIT_MS = 3000

export const calendarHome = () => process.env.AGENT_CALENDAR_HOME || join(homedir(), '.agent-calendar')
const file = () => join(calendarHome(), 'calendar.json')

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

/** Runs `change(doc)` on the newest calendar and saves it; nothing is saved when it throws. */
export async function changeCalendar(change) {
  await mkdir(calendarHome(), { recursive: true, mode: 0o700 })
  const unlock = await lock()
  try {
    const doc = await readCalendar()
    const result = change(doc)
    doc.rev++
    await writeWhole(file(), JSON.stringify(doc, null, 1) + '\n')
    return { doc, result }
  } finally {
    await unlock()
  }
}
