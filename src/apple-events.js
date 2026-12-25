// Run by `osascript -l JavaScript`, which is part of macOS, so nothing has to be installed. It reads
// one job from standard input and makes our own calendar in Apple Calendar match it. It only ever
// changes events that carry our mark, in the calendar we made.
ObjC.import('EventKit')
ObjC.import('AppKit')
const MARK = 'orca-agent-calendar:'
const FULL_ACCESS = 3
const LOCAL = 0
const CALDAV = 2

const list = (array) => (array && array.count ? ObjC.unwrap(array) : [])
const pad = (n) => String(n).padStart(2, '0')
const dayOf = (date) => {
  const d = ObjC.unwrap(date)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const stamp = (date) => $.NSDate.dateWithTimeIntervalSince1970(date.getTime() / 1000)
const at = (day, minutes) => {
  const [y, m, d] = day.split('-').map(Number)
  return stamp(new Date(y, m - 1, d, 0, minutes))
}
const must = (ok, error, what) => {
  if (!ok) throw new Error(`${what}: ${error[0] ? error[0].localizedDescription.js : 'refused'}`)
}
const access = () => Number($.EKEventStore.authorizationStatusForEntityType($.EKEntityTypeEvent))

function askAccess(store) {
  if (access() === FULL_ACCESS) return true
  let answered = false
  const done = () => {
    answered = true
  }
  if (store.respondsToSelector('requestFullAccessToEventsWithCompletion:'))
    store.requestFullAccessToEventsWithCompletion(done)
  else store.requestAccessToEntityTypeCompletion($.EKEntityTypeEvent, done)
  const until = Date.now() + 100000
  // The answer does not always reach the callback, so look at the permission itself too.
  while (!answered && access() !== FULL_ACCESS && Date.now() < until) {
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1))
  }
  return access() === FULL_ACCESS
}

/** Every event in the calendar. EventKit looks at no more than four years at a time. */
function eventsIn(store, calendar) {
  const found = new Map()
  const year = new Date().getFullYear()
  for (let y = year - 12; y < year + 12; y += 3) {
    const range = store.predicateForEventsWithStartDateEndDateCalendars(
      stamp(new Date(y, 0, 1)),
      stamp(new Date(y + 3, 0, 1)),
      $([calendar])
    )
    for (const event of list(store.eventsMatchingPredicate(range))) found.set(event.eventIdentifier.js, event)
  }
  return [...found.values()]
}
const markOf = (event) => {
  const url = event.URL.isNil() ? '' : event.URL.absoluteString.js
  return url.startsWith(MARK) ? url.slice(MARK.length) : null
}

function sync(job) {
  const first = $.EKEventStore.alloc.init
  if (!askAccess(first)) return { error: 'denied' }
  const store = $.EKEventStore.alloc.init // one made before access was given stays empty
  const isCloud = (source) => Number(source.sourceType) === CALDAV && /icloud/i.test(source.title.js)
  const isLocal = (source) => Number(source.sourceType) === LOCAL
  const error = Ref()

  let calendar = null
  if (job.calendar) {
    const known = store.calendarWithIdentifier(job.calendar)
    if (!known.isNil()) calendar = known
  }
  // Turned off: take our events away, and the calendar when nothing else is in it.
  if (calendar && job.place === 'off') {
    const all = eventsIn(store, calendar)
    const ours = all.filter((event) => markOf(event) !== null)
    if (ours.length === all.length) {
      must(store.removeCalendarCommitError(calendar, true, error), error, 'Could not remove the calendar')
    } else {
      for (const event of ours) {
        must(store.removeEventSpanCommitError(event, 0, false, error), error, 'Could not remove an event')
      }
      must(store.commit(error), error, 'Could not save')
    }
  }
  if (job.place === 'off') return { calendar: null, count: 0 }

  if (!calendar) {
    // iCloud first: a Mac that uses it often has no place for local calendars.
    const sources = list(store.sources)
    const source = sources.find(isCloud) ?? sources.find(isLocal)
    if (!source) return { error: 'no-place' }
    // Our own calendar, when only its identifier was lost. One of the same name that holds other events stays as it is.
    calendar = list(store.calendarsForEntityType($.EKEntityTypeEvent)).find((c) => {
      if (c.title.js !== job.name || !(isCloud(c.source) || isLocal(c.source)) || !c.allowsContentModifications) return false
      return eventsIn(store, c).every((event) => markOf(event) !== null)
    })
    if (!calendar) {
      calendar = $.EKCalendar.calendarForEntityTypeEventStore($.EKEntityTypeEvent, store)
      calendar.title = job.name
      calendar.source = source
      calendar.color = $.NSColor.colorWithSRGBRedGreenBlueAlpha(0.25, 0.59, 1, 1)
      must(store.saveCalendarCommitError(calendar, true, error), error, 'Could not make the calendar')
    }
  }

  const have = new Map()
  let changed = 0
  const remove = (event) => {
    must(store.removeEventSpanCommitError(event, 0, false, error), error, 'Could not remove an event')
    changed++
  }
  for (const event of eventsIn(store, calendar)) {
    const id = markOf(event)
    if (id === null) continue
    if (have.has(id)) remove(event)
    else have.set(id, event)
  }
  for (const item of job.events) {
    let event = have.get(item.id)
    have.delete(item.id)
    const allDay = item.minute === null
    const start = at(item.start, allDay ? 0 : item.minute)
    const end = allDay ? at(item.end, 720) : at(item.start, item.minute + item.minutes)
    if (event) {
      const same =
        event.title.js === item.title &&
        (event.notes.isNil() ? '' : event.notes.js) === item.notes &&
        Boolean(event.allDay) === allDay &&
        (allDay
          ? dayOf(event.startDate) === item.start && dayOf(event.endDate) === item.end
          : event.startDate.isEqualToDate(start) && event.endDate.isEqualToDate(end))
      if (same) continue
    } else {
      event = $.EKEvent.eventWithEventStore(store)
      event.calendar = calendar
      event.URL = $.NSURL.URLWithString(MARK + item.id)
      event.availability = 1 // free: a release must not make you look busy
    }
    event.title = item.title
    event.notes = item.notes
    event.allDay = allDay
    event.startDate = start
    event.endDate = end
    must(store.saveEventSpanCommitError(event, 0, false, error), error, `Could not save "${item.title}"`)
    changed++
  }
  for (const event of have.values()) remove(event)
  if (changed) must(store.commit(error), error, 'Could not save')
  const place = isCloud(calendar.source) ? 'iCloud' : 'this Mac'
  return { calendar: calendar.calendarIdentifier.js, place, count: job.events.length, changed }
}

function run() {
  const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
  const job = JSON.parse($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js)
  try {
    return JSON.stringify(sync(job))
  } catch (error) {
    return JSON.stringify({ error: 'failed', message: String(error.message || error) })
  }
}
