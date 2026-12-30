// The calendar's rules, with no file or network access: the page, the worker and the MCP server
// all use this one file, so a date means the same thing to a person and to an agent.
import { REGIONS } from './holidays.mjs'

export const LIMITS = { items: 3000, log: 200, answered: 50, title: 200, note: 4000 }
export const PALETTE = [
  '#e3b70f',
  '#30c465',
  '#3f97ff',
  '#ff8f2e',
  '#c561f0',
  '#22b8b0',
  '#f0608f',
  '#98989d'
]
const KINDS = ['event', 'release', 'period']
const ROLES = ['design', 'build', 'test', 'submit', 'publish', 'milestone']
const STATES = ['planned', 'in review', 'live']

export class CalendarError extends Error {}
const fail = (message) => {
  throw new CalendarError(message)
}

/* Days. Inside the rules a day is a whole number since 1970; in the file it is YYYY-MM-DD. */
export const toDay = (text) => Math.round(Date.parse(text + 'T00:00Z') / 864e5)
export const toText = (day) => new Date(day * 864e5).toISOString().slice(0, 10)
export const weekday = (day) => (((day + 4) % 7) + 7) % 7
export const isDate = (text) =>
  typeof text === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(text) &&
  !Number.isNaN(Date.parse(text + 'T00:00Z')) &&
  toText(toDay(text)) === text
export const localToday = (now = new Date()) =>
  Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5

/** Days off, make-up workdays and named days for one region. */
export function rulesFor(region) {
  const data = REGIONS[region] ?? REGIONS.none
  const off = data.off.map((range) => range.map(toDay))
  const work = new Set(data.work.map(toDay))
  const inOff = (day) => off.find(([a, b]) => day >= a && day <= b)
  const isOff = (day) => !work.has(day) && (weekday(day) % 6 === 0 || Boolean(inOff(day)))
  return {
    isOff,
    isHoliday: (day) => Boolean(inOff(day)),
    addWorkdays(day, count) {
      let left = count
      while (left > 0) {
        day++
        if (!isOff(day)) left--
      }
      return day
    },
    named: Object.entries(data.days).map(([text, title]) => {
      const day = toDay(text)
      const range = inOff(day)
      return { title, s: range ? range[0] : day, e: range ? range[1] : day, off: Boolean(range) }
    })
  }
}

/* The document */
export const emptyDoc = () => ({
  version: 1,
  rev: 0,
  settings: { holidays: 'none', notify: true, apple: 'off' },
  projects: { plan: { name: 'Planning', color: PALETTE[0] } },
  people: { you: { name: 'You', kind: 'you' } },
  items: {},
  requests: {},
  undated: {},
  log: []
})

/** Reads a `.agentcal` file's text. Returns null for an empty file or the 0.4.0 stub, else `{ doc, host }`. */
export function parsePage(text) {
  if (typeof text !== 'string' || !text.trim()) return null
  if (/^Open this file in Orca\b/.test(text.trim())) return null
  let saved
  try {
    saved = JSON.parse(text)
  } catch {
    saved = null
  }
  if (!saved || typeof saved !== 'object' || !saved.items || typeof saved.items !== 'object')
    fail('This calendar file is damaged.')
  if (saved.version > 1) fail('This calendar was written by a newer Agent Calendar. Update the plugin.')
  const empty = emptyDoc()
  const raw = saved.host && typeof saved.host === 'object' ? saved.host : null
  const host = raw
    ? {
        id: typeof raw.id === 'string' && raw.id ? raw.id : null,
        name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : null
      }
    : null
  const { host: _host, ...rest } = saved
  return {
    doc: {
      ...empty,
      ...rest,
      settings: { ...empty.settings, ...saved.settings },
      projects: { ...empty.projects, ...saved.projects },
      people: { ...empty.people, ...saved.people }
    },
    host
  }
}

export const newId = (prefix) => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

const line = (value, max, what) => {
  if (value == null) return ''
  if (typeof value !== 'string') fail(`${what} must be text`)
  return value.trim().slice(0, max)
}
const date = (value, what) => (isDate(value) ? value : fail(`${what} must be a date like 2027-01-31`))
const oneOf = (value, list, what) =>
  value == null ? null : list.includes(value) ? value : fail(`${what} must be one of: ${list.join(', ')}`)
const count = (value, min, max, what) =>
  Number.isInteger(value) && value >= min && value <= max
    ? value
    : fail(`${what} must be a whole number from ${min} to ${max}`)

/** A complete, checked item; throws when a field cannot be used. */
export function cleanItem(raw) {
  const kind = oneOf(raw.kind ?? 'event', KINDS, 'kind')
  const start = date(raw.start, 'start')
  const end = raw.end == null ? start : date(raw.end, 'end')
  if (end < start) fail('end must not be before start')
  const time = raw.time ?? null
  if (time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail('time must look like 15:30')
  if (time !== null && (end !== start || kind !== 'event')) fail('only a one-day event can have a time')
  return {
    id: String(raw.id),
    kind,
    title: line(raw.title, LIMITS.title, 'title') || 'Untitled',
    project: String(raw.project ?? 'plan'),
    start,
    end,
    time,
    minutes: count(raw.minutes ?? 60, 5, 1440, 'minutes'),
    who: raw.who ?? null,
    by: raw.by ?? 'you',
    note: line(raw.note, LIMITS.note, 'note'),
    done: raw.done === true,
    highlight: raw.highlight === true,
    release: raw.release ?? null,
    role: oneOf(raw.role, ROLES, 'role'),
    state: kind === 'release' ? oneOf(raw.state ?? 'planned', STATES, 'state') : null,
    reviewDays: kind === 'release' ? count(raw.reviewDays ?? 0, 0, 60, 'reviewDays') : 0,
    due: raw.due == null ? null : date(raw.due, 'due')
  }
}

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The project's id; a name not seen before becomes a new project with the next free colour. */
export function projectId(doc, name) {
  if (name == null || name === '') return 'plan'
  if (typeof name !== 'string') fail('project must be text')
  if (doc.projects[name]) return name
  const found = Object.keys(doc.projects).find((id) => same(doc.projects[id].name, name))
  if (found) return found
  const used = Object.values(doc.projects).map((p) => p.color)
  const color = PALETTE.find((c) => !used.includes(c)) ?? PALETTE[used.length % PALETTE.length]
  const id = newId('p')
  doc.projects[id] = { name: line(name, 60, 'project'), color }
  return id
}

/** The person's id. `you` is the human who owns the calendar. */
export function personId(doc, name, kind = 'bot') {
  if (name == null || name === '') return null
  if (typeof name !== 'string') fail('who must be text')
  if (/^(you|user|human|owner)$/i.test(name.trim())) return 'you'
  const id = line(name, 40, 'who').toLowerCase()
  doc.people[id] ??= { name: line(name, 40, 'who'), kind }
  return id
}

/** Who an agent named: nobody named, or "me", is the agent itself. */
const whoFrom = (doc, name, by) =>
  name === undefined || (typeof name === 'string' && /^me$/i.test(name.trim())) ? by : personId(doc, name)

export function addLog(doc, by, text) {
  doc.log.unshift({ by, text, at: new Date().toISOString() })
  doc.log.length = Math.min(doc.log.length, LIMITS.log)
}

const room = (doc, extra) => {
  if (Object.keys(doc.items).length + extra > LIMITS.items) {
    fail(`The calendar is full (${LIMITS.items} items). Delete old ones first.`)
  }
}
const put = (doc, raw) => {
  const item = cleanItem(raw)
  doc.items[item.id] = item
  return item
}

/** Adds events and periods. One without a start goes to the inbox, to be given a day. */
export function addItems(doc, list, by) {
  room(doc, list.length)
  return list.map((raw) => {
    const base = {
      project: projectId(doc, raw.project),
      who: whoFrom(doc, raw.who, by),
      by
    }
    if (raw.start == null) {
      const id = newId('u')
      doc.undated[id] = {
        id,
        ...base,
        kind: 'event',
        title: line(raw.title, LIMITS.title, 'title') || 'Untitled',
        note: line(raw.note, LIMITS.note, 'note'),
        reviewDays: 0
      }
      return { ...doc.undated[id], undated: true }
    }
    const period = raw.kind === 'period'
    return put(doc, {
      ...raw,
      ...base,
      who: period ? null : base.who,
      highlight: raw.highlight ?? period,
      id: newId('e'),
      kind: raw.kind === 'release' ? fail('use a release for kind "release"') : raw.kind
    })
  })
}

/** Adds a release and its steps. Submit and publish belong to the human unless a step says otherwise. */
export function addRelease(doc, raw, by, rules) {
  const steps = raw.steps ?? []
  room(doc, steps.length + 3)
  const id = newId('r')
  const title = line(raw.title, LIMITS.title, 'title') || fail('a release needs a title')
  const project = projectId(doc, raw.project)
  const start = date(raw.start, 'start')
  const reviewDays = count(raw.reviewDays ?? 0, 0, 60, 'reviewDays')
  const end = toText(rules.addWorkdays(toDay(start), reviewDays))
  const shared = { project, by, release: id }
  const main = put(doc, {
    ...shared,
    id,
    kind: 'release',
    title,
    start,
    end,
    reviewDays,
    note: raw.note,
    due: raw.due,
    highlight: raw.highlight ?? true,
    state: raw.state
  })
  const made = steps.map((step) =>
    put(doc, {
      ...shared,
      id: newId('e'),
      title: `${line(step.title, 100, 'step title') || 'Step'} ${title}`,
      start: step.start,
      end: step.end,
      role: step.role,
      note: step.note,
      who: whoFrom(doc, step.who, by)
    })
  )
  const has = (role) => made.some((item) => item.role === role)
  if (reviewDays > 0 && main.state === 'planned' && !has('submit')) {
    made.push(
      put(doc, { ...shared, id: newId('e'), title: `Submit ${title}`, start, role: 'submit', who: 'you' })
    )
  }
  if (main.state !== 'live' && !has('publish')) {
    made.push(
      put(doc, {
        ...shared,
        id: newId('e'),
        title: `Publish ${title}`,
        start: end,
        role: 'publish',
        who: 'you'
      })
    )
  }
  return { release: main, steps: made }
}

/**
 * Where everything lands when one item moves. Moving a release moves its open steps with it and
 * counts the review days again; its publish step follows the answer date. A step that would land
 * before today starts today instead.
 * Items here use whole-number days: `s`, `e`, `rel`, `role`, `done`, `kind`, `review`.
 */
export function planMove(items, item, s, e, rules, today = localToday()) {
  if (item.kind !== 'release' || s === item.s) {
    return [{ id: item.id, s, e: item.kind === 'release' ? item.e : Math.max(s, e) }]
  }
  const shift = s - item.s
  const answer = rules.addWorkdays(s, item.review)
  const steps = items.filter((x) => x.rel === item.rel && x.id !== item.id && !x.done && !x.ghost)
  return [
    { id: item.id, s, e: answer },
    ...steps.map((x) => {
      if (x.role === 'publish') return { id: x.id, s: answer, e: answer }
      const floor = x.s >= today ? today : -Infinity
      const first = Math.max(floor, x.s + shift)
      return { id: x.id, s: first, e: Math.max(first, x.e + shift) }
    })
  ]
}

/** Ticking the submit step puts its release in review; ticking publish makes it live. */
export function releaseStateAfter(item, done) {
  if (item.role === 'submit') return done ? 'in review' : 'planned'
  if (item.role === 'publish') return done ? 'live' : 'in review'
  return null
}

function setDone(doc, item, done) {
  item.done = done
  const release = doc.items[item.release]
  const state = releaseStateAfter(item, done)
  if (release && state) {
    release.state = state
    release.done = state === 'live'
  }
}

/** An agent may change what it does itself. The human's work, others' work and releases need a yes. */
export const mayEdit = (item, who) =>
  item.kind !== 'release' && (item.who === who || (item.by === who && item.who !== 'you'))

/** Applies an agent's changes, or turns them into one request when any of them needs a yes. */
export function changeItems(doc, changes, { by, title, why }, rules, today = localToday()) {
  if (!changes.length) fail('nothing to change')
  const known = changes.map((change) => {
    const item = doc.items[change.id] ?? fail(`No item has the id ${change.id}`)
    return { change, item }
  })
  if (known.every(({ item }) => mayEdit(item, by))) {
    const changed = known.map(({ change, item }) => {
      const { id: _id, done, project, who, ...rest } = change
      const start = rest.start ?? item.start
      const length = toDay(item.end) - toDay(item.start)
      const end = rest.end ?? toText(toDay(start) + length)
      const next = cleanItem({
        ...item,
        ...rest,
        start,
        end,
        kind: item.kind,
        release: item.release,
        by: item.by,
        state: item.state,
        project: project === undefined ? item.project : projectId(doc, project),
        who: who === undefined ? item.who : whoFrom(doc, who, by)
      })
      doc.items[item.id] = next
      if (typeof done === 'boolean') setDone(doc, next, done)
      return next
    })
    return { changed }
  }
  const extra = [...new Set(changes.flatMap((c) => Object.keys(c)))].filter(
    (k) => !['id', 'start', 'end'].includes(k)
  )
  if (extra.length) {
    fail(
      `These items are not yours, so you can only ask for new dates, not for: ${extra.join(', ')}. Ask the human to change the rest.`
    )
  }
  if (!line(why, 1000, 'why'))
    fail('Some of these items are not yours. Say why in `why`, and the human will be asked.')
  const all = Object.values(doc.items).map(toView)
  const moves = new Map()
  for (const { change, item } of known) {
    const view = toView(item)
    const s = change.start == null ? view.s : toDay(date(change.start, 'start'))
    const e = change.end == null ? s + view.e - view.s : toDay(date(change.end, 'end'))
    if (e < s) fail('end must not be before start')
    for (const move of planMove(all, view, s, e, rules, today)) moves.set(move.id, move)
  }
  // A date asked for by name wins over one that only follows from a moved release.
  for (const { change, item } of known) {
    if (item.kind === 'release') continue
    const view = toView(item)
    const s = change.start == null ? view.s : toDay(change.start)
    moves.set(item.id, { id: item.id, s, e: change.end == null ? s + view.e - view.s : toDay(change.end) })
  }
  const real = [...moves.values()].filter((m) => {
    const view = toView(doc.items[m.id])
    return m.s !== view.s || m.e !== view.e
  })
  if (!real.length) fail('These are the dates it already has')
  const id = newId('q')
  doc.requests[id] = {
    id,
    by,
    title: line(title, LIMITS.title, 'title') || `Move ${known[0].item.title}?`,
    why: line(why, 1000, 'why'),
    moves: real.map((m) => ({ id: m.id, start: toText(m.s), end: toText(m.e) })),
    status: 'open',
    at: new Date().toISOString()
  }
  return { request: doc.requests[id] }
}

/** Removes items an agent may edit; anything else stays and is named in the error. */
export function deleteItems(doc, ids, by) {
  for (const id of ids) {
    const item = doc.items[id] ?? fail(`No item has the id ${id}`)
    if (!mayEdit(item, by)) fail(`"${item.title}" is not yours. Ask the human to delete it.`)
  }
  return ids.map((id) => {
    const { title } = doc.items[id]
    delete doc.items[id]
    return title
  })
}

/* The page's view of an item: whole-number days and short names. */
const minutesOf = (time) => (time == null ? null : +time.slice(0, 2) * 60 + +time.slice(3))
const timeOf = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')

export const toView = (item) => ({
  id: item.id,
  kind: item.kind,
  cal: item.project,
  title: item.title,
  s: toDay(item.start),
  e: toDay(item.end),
  t: minutesOf(item.time),
  d: item.minutes,
  who: item.who,
  by: item.by,
  note: item.note,
  done: item.done,
  hl: item.highlight,
  rel: item.release,
  role: item.role,
  state: item.state,
  review: item.reviewDays,
  due: item.due == null ? null : toDay(item.due)
})
export const fromView = (v) =>
  cleanItem({
    id: v.id,
    kind: v.kind,
    project: v.cal,
    title: v.title,
    start: toText(v.s),
    end: toText(v.e),
    time: v.t == null ? null : timeOf(v.t),
    minutes: v.d,
    who: v.who,
    by: v.by,
    note: v.note,
    done: v.done,
    highlight: v.hl,
    release: v.rel,
    role: v.role,
    state: v.state,
    reviewDays: v.review,
    due: v.due == null ? null : toText(v.due)
  })

/* Changes from the page travel as a patch, so an agent's change made at the same time is kept. */
const PARTS = ['settings', 'projects', 'people', 'items', 'requests', 'undated']

/** What turns `before` into `after`: the new value of each changed entry, null for a removed one. */
export function diff(before, after) {
  const patch = {}
  for (const part of PARTS) {
    for (const key of new Set([...Object.keys(before[part]), ...Object.keys(after[part])])) {
      if (JSON.stringify(before[part][key]) !== JSON.stringify(after[part][key])) {
        ;(patch[part] ??= {})[key] = after[part][key] ?? null
      }
    }
  }
  return patch
}

export function applyPatch(doc, patch) {
  for (const part of PARTS) {
    for (const [key, value] of Object.entries(patch[part] ?? {})) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) fail('bad key')
      if (value === null) delete doc[part][key]
      else doc[part][key] = part === 'items' ? cleanItem(value) : value
    }
  }
  room(doc, 0)
  for (const entry of patch.log ?? []) addLog(doc, 'you', line(entry, 300, 'log'))
  // A request about a deleted item can no longer be answered.
  for (const [id, request] of Object.entries(doc.requests)) {
    if (request.status === 'open' && !request.moves.every((m) => doc.items[m.id])) delete doc.requests[id]
  }
  const answered = Object.values(doc.requests).filter((r) => r.status !== 'open')
  answered
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(LIMITS.answered)
    .forEach((r) => delete doc.requests[r.id])
  return doc
}
