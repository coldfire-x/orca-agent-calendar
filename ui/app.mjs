// The calendar page. panel.html and calendar.html both load it; body[data-page] says which one it is.
// Plain DOM, drawn again after each change. Rules about dates live in ../src/core.mjs.
import {
  PALETTE,
  applyPatch,
  diff,
  emptyDoc,
  fromView,
  localToday,
  newId,
  parsePage,
  planMove,
  releaseStateAfter,
  rulesFor,
  toDay,
  toText,
  toView,
  weekday
} from '../src/core.mjs'
import { REGIONS } from '../src/holidays.mjs'
import { sampleDoc } from './sample.mjs'
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)]
const h = (t, a = {}, ...k) => {
  const e = document.createElement(t)
  for (const [n, v] of Object.entries(a)) {
    if (v == null || v === false) continue
    if (n === 'class') e.className = v
    else if (n.startsWith('on')) e.addEventListener(n.slice(2), v)
    else if (n === 'style') e.style.cssText = v
    else if (n in e) e[n] = v
    else e.setAttribute(n, v)
  }
  e.append(...k.flat(9).filter((x) => x != null && x !== false && x !== ''))
  return e
}
const IC = {
  proj: '<path d="M3 6.500A1.500 1.500 0 0 1 4.500 5H8l1.700 2h5.800A1.500 1.500 0 0 1 17 8.500v5a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 3 13.500z"/>',
  minus: '<path d="M4.500 10h11"/>',
  flag: '<path d="M5.500 17V4h9l-2.300 3.200L14.500 10.500h-9"/>',
  list: '<path d="M7 5.500h10M7 10h10M7 14.500h10M3.500 5.500h.01M3.500 10h.01M3.500 14.500h.01"/>',
  blocks:
    '<rect x="3" y="4" width="14" height="5.200" rx="1.800"/><rect x="3" y="11.200" width="8.500" height="5.200" rx="1.800"/>',
  more: '<path d="M5 10h.01M10 10h.01M15 10h.01" stroke-width="2.4"/>',
  full: '<path d="M12 4h4v4M16 4l-5 5M8 16H4v-4M4 16l5-5"/>',
  cal: '<rect x="3" y="4" width="14" height="13" rx="3"/><path d="M3 8h14M7 11.2h.01M10 11.2h.01M13 11.2h.01M7 14h.01M10 14h.01"/>',
  inbox:
    '<path d="M3 11.5 5.2 5.6A2 2 0 0 1 7 4.4h6a2 2 0 0 1 1.8 1.2L17 11.5V14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 11.5h4c.3 1.4 1.4 2.2 3 2.2s2.700-.8 3-2.200h4"/>',
  plus: '<path d="M10 4v12M4 10h12"/>',
  find: '<circle cx="9" cy="9" r="5.200"/><path d="m13 13 4 4"/>',
  l: '<path d="m12 5-5 5 5 5"/>',
  r: '<path d="m8 5 5 5-5 5"/>',
  ok: '<path d="m5 10.500 3.500 3.500L15 6.500"/>',
  up: '<path d="M10 16V5M5 9.500 10 4.500l5 5"/>',
  star: '<path d="m10 2.500 2.300 4.900 5.300.7-3.900 3.700 1 5.300L10 14.500l-4.700 2.600 1-5.300L2.400 8.100l5.300-.7z"/>',
  who: '<circle cx="10" cy="7" r="3"/><path d="M4 16.500c.7-3 3-4.500 6-4.500s5.300 1.500 6 4.500"/>',
  hl: '<path d="M4 17h12M6 13l7-8.500 2.700 2.200L9 14.500H6z"/>',
  note: '<path d="M4 6h12M4 10h12M4 14h7"/>',
  globe:
    '<circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c2.2 2.1 2.2 11.9 0 14M10 3c-2.2 2.1-2.2 11.9 0 14"/>',
  clock: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.500 2"/>'
}
const I = (n, s = 18, f) => {
  const t = document.createElement('template')
  t.innerHTML = `<svg aria-hidden="true" viewBox="0 0 20 20" width="${s}" height="${s}"${f ? ' class="f"' : ''}>${IC[n]}</svg>`
  return t.content.firstChild
}

/* Days are whole numbers since 1970, so moving a date is plain arithmetic. Weeks start on Sunday. */
const D = toDay,
  iso = toText,
  dow = weekday,
  dt = (n) => new Date(n * 864e5)
const MN = 'January February March April May June July August September October November December'.split(' '),
  WN = 'Sun Mon Tue Wed Thu Fri Sat'.split(' ')
const mo = (n) => dt(n).getUTCMonth(),
  yr = (n) => dt(n).getUTCFullYear(),
  da = (n) => dt(n).getUTCDate(),
  first = (y, m) => Date.UTC(y, m, 1) / 864e5,
  ms = (n) => MN[mo(n)].slice(0, 3)
const F = (n) => `${WN[dow(n)]} ${da(n)} ${ms(n)}`,
  R = (a, b) => (a === b ? F(a) : `${F(a)} to ${F(b)}`),
  T = (m) => String((m / 60) | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
const WEEKS = 62,
  HH = 50,
  BEFORE = 8
let TODAY = localToday(),
  NOW = 0,
  W0 = 0,
  rules = rulesFor('none')
/* CAL: project -> [name, colour]. WHO: person -> [name, letter, kind]. Both follow the calendar file. */
let CAL = {},
  WHO = {},
  PROJ = []
const HOLIDAY = '#ff5a52'
const nm = (k) => WHO[k]?.[0] ?? k,
  GROUPS = [
    ['you', 'You'],
    ['bot', 'Bots'],
    ['agent', 'Agents']
  ]
const wkd = (n) => dow(n) % 6 === 0,
  isOff = (n) => rules.isOff(n),
  answer = (e, s) => rules.addWorkdays(s, e.review || 0)

/* doc is the calendar as last saved; S is the same data in the page's own shape. */
let doc = emptyDoc(),
  S,
  ui = {},
  undo = [],
  before = false,
  flying = 0,
  waiting = null,
  dragging = false,
  sample = false,
  remote = null,
  places = [],
  docSub = null
const readOnly = () => Boolean(remote)
const mk = (o) => ({
  id: newId('e'),
  cal: 'plan',
  title: '',
  s: TODAY,
  e: o.s,
  t: null,
  d: 60,
  who: null,
  by: 'you',
  note: '',
  done: false,
  hl: false,
  rel: null,
  role: null,
  kind: 'event',
  state: null,
  review: 0,
  due: null,
  ...o
})
const SHOWN = { planned: 'release', 'in review': 'in review', live: 'live' }
function names() {
  CAL = {}
  for (const [k, p] of Object.entries(S.projects)) CAL[k] = [p.name, p.color]
  PROJ = Object.keys(CAL)
  CAL.holiday = ['Holidays', HOLIDAY]
  const used = new Set()
  WHO = {}
  for (const [k, p] of Object.entries(S.people)) {
    const l = [
        ...p.name
          .split(/[\s-]+/)
          .filter(Boolean)
          .map((w) => [...w][0].toUpperCase())
      ],
      c = [...l, ...p.name.toUpperCase()].find((x) => /\p{L}|\p{N}/u.test(x) && !used.has(x)) || l[0] || '?'
    used.add(c)
    WHO[k] = [p.name, c, p.kind]
  }
  rules = rulesFor(S.settings.holidays)
}
function open(next) {
  doc = next
  const c = structuredClone(next)
  S = {
    ev: Object.values(c.items).map(toView),
    req: c.requests,
    undated: c.undated,
    projects: c.projects,
    people: c.people,
    settings: c.settings,
    log: c.log,
    said: []
  }
  for (const e of S.ev) {
    if (!S.projects[e.cal]) e.cal = 'plan'
    if (e.who && !S.people[e.who]) S.people[e.who] = { name: e.who, kind: 'bot' }
  }
  names()
  S.ev.push(
    ...rules.named.map((x, i) =>
      mk({
        id: 'h' + i,
        cal: 'holiday',
        kind: 'holiday',
        title: x.title,
        s: x.s,
        e: x.e,
        off: x.off,
        by: null
      })
    )
  )
  derive()
}
/* open requests and undated items, in the shape the views use */
function derive() {
  S.prop = Object.values(S.req)
    .filter((r) => r.status === 'open' && r.moves.every((m) => get(m.id)))
    .map((r) => ({ ...r, moves: r.moves.map((m) => ({ id: m.id, s: D(m.start), e: D(m.end) })) }))
  S.und = Object.values(S.undated).map((u) => ({
    ...u,
    cal: S.projects[u.project] ? u.project : 'plan',
    name: u.title
  }))
}
const close = () => ({
  ...doc,
  settings: S.settings,
  projects: S.projects,
  people: S.people,
  requests: S.req,
  undated: S.undated,
  items: Object.fromEntries(S.ev.filter((e) => e.kind !== 'holiday').map((e) => [e.id, fromView(e)]))
})
const rowOf = (d) => Math.floor((d - W0) / 7)
const fitTo = (d) => {
  W0 = d - dow(d) - BEFORE * 7
}
/* snap() before a change; the next render saves what changed and remembers how to undo it */
const snap = () => {
  before = true
}
function save() {
  before = false
  if (readOnly()) {
    S.said = []
    return
  }
  const after = close(),
    patch = diff(doc, after),
    back = diff(after, doc),
    said = S.said
  if (!Object.keys(patch).length && !said.length) return
  if (Object.keys(back).length) {
    undo.push(back)
    if (undo.length > 60) undo.shift()
  }
  send({ ...patch, log: said })
}
async function send(patch) {
  if (readOnly()) return
  const next = applyPatch(structuredClone(doc), patch)
  open(next)
  if (sample) return
  flying++
  let got, bad
  try {
    got = await orca.plugin.request('calendar.apply', patch)
  } catch (e) {
    bad = e
    got = await orca.plugin.request('calendar.get').catch(() => null)
  }
  flying--
  if (got) incoming(got)
  if (bad) say('Not saved. ' + (bad.message || 'Try again.'))
}
/* An agent's change can arrive at any moment. It waits while you drag, type or have a popover open. */
function incoming(next) {
  waiting = next
  settle()
}
function settle() {
  if (
    !waiting ||
    flying ||
    dragging ||
    before ||
    !$('#pop').hidden ||
    /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)
  )
    return
  const next = waiting,
    old = doc
  waiting = null
  if (next.rev === old.rev && JSON.stringify(next) === JSON.stringify(old)) return
  const first = ui.ready
      ? next.log.slice(
          0,
          Math.max(
            0,
            next.log.findIndex((l) => l.at === old.log[0]?.at && l.text === old.log[0]?.text)
          ) || (old.log.length ? 0 : next.log.length)
        )
      : [],
    news = first.filter((l) => l.by !== 'you')
  ui.fresh = new Set(
    ui.ready ? Object.keys(next.items).filter((k) => !old.items[k] && next.items[k].by !== 'you') : []
  )
  open(next)
  render()
  const hid = [...ui.fresh].some((k) => {
    const e = get(k)
    return e && e.kind !== 'period' && !hit(e)
  })
  ui.fresh.clear()
  if (news[0])
    say(
      nm(news[0].by) +
        ' ' +
        news[0].text +
        (news.length > 1 ? `, and ${news.length - 1} more` : '') +
        (hid ? ', hidden by your filter' : ''),
      hid ? 'all' : null,
      news[0].by
    )
}
const doUndo = () => {
  if (readOnly()) return
  const back = undo.pop()
  if (!back) return
  closePop()
  send(back)
  say('Undone')
  render()
}
let sayT
const say = (m, u, by) => {
  clearTimeout(sayT)
  ui.msg = { m, u, by }
  sayT = setTimeout(() => {
    ui.msg = null
    drawMsg()
  }, 6000)
  drawMsg()
}
const log = (by, m) => S.said.push(m),
  get = (id) => S.ev.find((e) => e.id === id),
  full = (e) => e.title + (e.state ? ' ' + SHOWN[e.state] : '')
/* filter: nothing chosen means everything. Who and project combine. With a person chosen, the releases they work on stay visible but dimmed */
const hit = (e) => (!ui.fp.size || ui.fp.has(e.cal)) && (!ui.fw.size || ui.fw.has(e.who)),
  on = () => ui.fw.size + ui.fp.size > 0
const vis = () => {
  const all = S.ev.concat(
      S.prop.flatMap((p) =>
        p.moves
          .map((m) => {
            const e = get(m.id)
            return e && { ...e, ...m, ghost: p.id, hl: false }
          })
          .filter(Boolean)
      )
    ),
    rel = new Set(all.filter((e) => e.rel && hit(e)).map((e) => e.rel))
  return all.flatMap((e) =>
    e.kind === 'holiday'
      ? ui.hol
        ? [on() ? { ...e, ctx: true } : e]
        : []
      : e.kind === 'period'
        ? [e]
        : hit(e)
          ? [e]
          : ui.fw.size && e.kind === 'release' && rel.has(e.rel)
            ? [{ ...e, hl: false, ctx: true }]
            : []
  )
}
const flip = (set, k) => {
  set.has(k) ? set.delete(k) : set.add(k)
  const p = !$('#pop').hidden && $('#pop').dataset.k
  render()
  if (p === 'proj') projPop($('.pj'))
}
const clearF = () => {
  ui.fw.clear()
  ui.fp.clear()
  closePop()
  render()
}
const ahead = (w, p) =>
  S.ev.filter(
    (e) =>
      e.kind !== 'holiday' &&
      e.kind !== 'period' &&
      !e.done &&
      e.e >= TODAY &&
      (!w || e.who === w) &&
      (!p || e.cal === p)
  )
const col = (e) => `--c:${CAL[e.cal]?.[1] ?? HOLIDAY}`

/* changes */
function place(e, s, end) {
  // moving a release moves its open steps and counts the review days again
  const moves = planMove(S.ev, e, s, end, rules, TODAY)
  for (const m of moves) {
    const x = get(m.id)
    x.s = m.s
    x.e = m.e
  }
  if (e.kind === 'release' && moves.length > 1) {
    const n = moves.length - 1
    return `Moved ${e.title} and ${n} ${n === 1 ? 'step' : 'steps'}.${e.review ? ` Answer expected by ${F(e.e)}.` : ''}`
  }
  return `Moved ${full(e)} to ${R(e.s, e.e)}${e.t != null ? ' at ' + T(e.t) : ''}`
}
/* a project's or a person's first use adds it here; the file gets it with the item */
function addRelease(cal, name, s, review, due) {
  const id = newId('r'),
    e = rules.addWorkdays(s, review),
    sh = { cal, rel: id, who: 'you' }
  S.ev.push(
    mk({ id, cal, rel: id, kind: 'release', title: name, state: 'planned', s, e, review, due, hl: true })
  )
  if (review) S.ev.push(mk({ ...sh, title: 'Submit ' + name, s, role: 'submit' }))
  S.ev.push(mk({ ...sh, title: 'Publish ' + name, s: e, role: 'publish' }))
  return id
}
function tick(x) {
  x.done = !x.done
  const r = x.rel && get(x.rel),
    st = releaseStateAfter(x, x.done)
  if (r && st) {
    r.state = st
    r.done = st === 'live'
  }
  log('you', (x.done ? 'finished ' : 'reopened ') + x.title)
}
function putUndated(u, day) {
  snap()
  delete S.undated[u.id]
  if (u.kind === 'release') addRelease(u.cal, u.name, day, u.reviewDays || 0, null)
  else S.ev.push(mk({ cal: u.cal, title: u.name, s: day, note: u.note, who: u.who, by: u.by }))
  log('you', `put ${u.name} on ${F(day)}`)
  render()
  say(`${u.name} is on ${F(day)}`, 1)
}
/* what you are writing to an agent, by request, so closing the popover or undoing loses nothing */
const drafts = {}
const SAID = {
  accepted: ['accepted: ', 'Accepted. '],
  declined: ['declined: ', 'Declined. The dates stay as they were. '],
  replied: ['replied to: ', 'Replied. The dates stay as they were. ']
}
function respond(p, status) {
  const message = drafts[p.id]?.trim()
  snap()
  Object.assign(S.req[p.id], { status, answeredAt: new Date().toISOString(), ...(message && { message }) })
  if (status === 'accepted') p.moves.forEach((m) => Object.assign(get(m.id) || {}, m))
  derive()
  log('you', SAID[status][0] + p.title)
  closePop()
  render()
  say(
    `${SAID[status][1]}${nm(p.by)} ${p.reply ? 'gets a message' : 'will see it in the calendar'}.`,
    1
  )
}
const del = (e) => {
  snap()
  S.ev = S.ev.filter((x) => x !== e && !(e.kind === 'release' && x.rel === e.rel))
  derive()
  log('you', 'deleted ' + full(e))
  closePop()
  render()
  say(`Deleted ${full(e)}${e.kind === 'release' ? ' and its steps' : ''}`, 1)
}

/* items */
const av = (k, l) =>
  h(
    'span',
    { class: 'av' + (l ? ' l' : '') + (WHO[k]?.[2] === 'agent' ? ' sq' : ''), title: l ? null : nm(k) },
    WHO[k]?.[1] ?? '?'
  )
const ring = (e) =>
  h(
    'span',
    {
      class: 'tk' + (e.done ? ' on' : '') + (readOnly() ? ' ro' : ''),
      role: 'checkbox',
      'aria-checked': String(e.done),
      'aria-disabled': readOnly() ? 'true' : null,
      'aria-label': 'Done: ' + e.title,
      title: readOnly() ? (e.done ? 'Done' : 'Open') : 'Your task. Click when done.',
      onpointerdown: (v) => v.stopPropagation(),
      onclick: (v) => {
        v.stopPropagation()
        if (readOnly()) return
        const x = get(e.id)
        if (!x || e.ghost) return
        snap()
        tick(x)
        render()
      }
    },
    I('ok', 9)
  )
function evEl(e, cls, style, ...x) {
  const p = !e.ghost && S.prop.some((p) => p.moves.some((m) => m.id === e.id)),
    te = cls.includes('te'),
    pill = !te && (e.kind !== 'event' || e.e > e.s),
    icon =
      e.kind === 'release'
        ? I('up', 10)
        : e.kind === 'holiday'
          ? I('star', 10, 1)
          : e.kind === 'period'
            ? I('hl', 10)
            : null
  const mine = e.who === 'you',
    cont = cls.includes('cl')
  const el = h(
    'div',
    {
      role: 'button',
      tabIndex: 0,
      class: [
        'ev',
        cls,
        pill && 'pill',
        pill && !icon && !mine && 'plain',
        mine && 'task',
        e.kind === 'release' && 'rel',
        e.done && 'done',
        e.ghost && 'ghost',
        e.ctx && 'ctx',
        p && 'leaving',
        !e.ghost && ui.sel === e.id && 'sel',
        ui.fresh.has(e.id) && 'fresh'
      ]
        .filter(Boolean)
        .join(' '),
      style: col(e) + ';' + style,
      title: full(e) + (e.who && !mine ? ', ' + nm(e.who) : '')
    },
    mine ? ring(e) : icon && !cont && !te && h('span', { class: 'gy' }, icon),
    h('span', { class: 'tx' }, e.title, e.state && h('small', {}, ' ' + SHOWN[e.state])),
    ...x,
    e.who && !mine && av(e.who)
  )
  el.dataset.id = (e.ghost ? 'g-' : '') + e.id
  return wire(el, e)
}
function wire(el, e) {
  const open = () =>
    e.ghost
      ? propPop(
          S.prop.find((p) => p.id === e.ghost),
          find('g-' + e.id)
        )
      : evPop(get(e.id), find(e.id))
  el.onkeydown = (k) => {
    if (k.target === el && (k.key === 'Enter' || k.key === ' ')) {
      k.preventDefault()
      open()
    }
  }
  el.onpointerdown = (v) => {
    if (v.button) return
    v.stopPropagation()
    v.preventDefault()
    document.activeElement?.blur()
    readOnly() || e.ghost || e.kind === 'holiday'
      ? addEventListener('pointerup', open, { once: true })
      : dragEv(v, get(e.id), open, el)
  }
  return el
}
const find = (id) => {
  const l = $$(`[data-id="${id}"]`),
    b = $('#scr')?.getBoundingClientRect()
  return (
    l.find((x) => {
      const r = x.getBoundingClientRect()
      return !b || (r.top >= b.top - 2 && r.bottom <= b.bottom + 2)
    }) || l[0]
  )
}
const cellAt = (v) => {
  const G = $('#gt')
  if (G) {
    const b = G.getBoundingClientRect(),
      L = GL()
    return v.clientX > b.left + L && v.clientX < b.right && v.clientY > b.top && v.clientY < b.bottom
      ? { d: W0 + Math.floor((v.clientX - b.left - L + G.scrollLeft) / ui.dw), g: false, el: G }
      : null
  }
  const x = document.elementsFromPoint(v.clientX, v.clientY).find((n) => n.dataset && n.dataset.d)
  return x && { d: +x.dataset.d, g: !!x.closest('.tg'), el: x }
}
const minAt = (v, el) =>
  Math.max(0, Math.min(1425, Math.round(((v.clientY - el.getBoundingClientRect().top) / HH) * 4) * 15))
const mark = (a, b, c) => {
  const k = $('#gmk')
  if (k) {
    k.style.cssText =
      b >= a
        ? `display:block;left:${(a - W0) * ui.dw}px;width:${(b - a + 1) * ui.dw}px;--dc:${c || 'var(--focus)'}`
        : ''
    return
  }
  markC(a, b, c)
}
const markC = (a, b, c) =>
  $$('.cell').forEach((x) => {
    const on = +x.dataset.d >= a && +x.dataset.d <= b
    x.classList.toggle('drop', on)
    if (on) x.style.setProperty('--dc', c || 'var(--focus)')
  })
function track(v, move, up) {
  dragging = true
  let on = false,
    q0 = v,
    iv
  const x = v.clientX,
    y = v.clientY,
    edge = () => {
      const G = $('#gt')
      if (G && on) {
        const b = G.getBoundingClientRect(),
          x = q0.clientX,
          k = x > b.left && x < b.left + GL() + 30 ? -10 : x > b.right - 30 ? 10 : 0,
          y = q0.clientY > b.bottom - 24 ? 6 : q0.clientY < b.top + 70 && q0.clientY > b.top ? -6 : 0
        if (k || y) {
          G.scrollLeft += k
          G.scrollTop += y
          move(q0)
        }
      }
      const s = $('#scr')
      if (!s || !on) return
      const b = s.getBoundingClientRect(),
        k = q0.clientY < b.top + 26 ? -9 : q0.clientY > b.bottom - 26 ? 9 : 0
      if (k) {
        s.scrollTop += k
        move(q0)
      }
    },
    mv = (q) => {
      q0 = q
      if (!on && Math.hypot(q.clientX - x, q.clientY - y) > 4) {
        on = true
        closePop()
        const s = $('#scr')
        if (s) s.style.scrollSnapType = 'none'
        iv = setInterval(edge, 16)
      }
      if (on) move(q)
    },
    off = () => {
      dragging = false
      setTimeout(settle)
      clearInterval(iv)
      $('.fly')?.remove()
      const s = $('#scr')
      if (s) s.style.scrollSnapType = ''
      ;['pointermove', 'pointerup', 'pointercancel'].forEach((n, i) =>
        removeEventListener(n, [mv, end, stop][i])
      )
    },
    end = (q) => {
      off()
      up(on, q)
    },
    stop = () => {
      off()
      render()
    }
  addEventListener('pointermove', mv)
  addEventListener('pointerup', end)
  addEventListener('pointercancel', stop)
}
function fly(src, v, c, text) {
  let f = $('.fly')
  if (!f) {
    const r = src.getBoundingClientRect()
    f = h(
      'div',
      { class: 'ev pill plain fly', style: `--c:${c};width:${Math.min(r.width, 210)}px` },
      h('span', { class: 'tx' }, text)
    )
    document.body.append(f)
  }
  f.style.left = v.clientX - 24 + 'px'
  f.style.top = v.clientY - 9 + 'px'
}
function dragEv(v, e, open, el) {
  const st = cellAt(v),
    rz = v.target.classList.contains('rz'),
    rb = v.target.classList.contains('rb'),
    grid = st && st.g && e.t != null,
    off = grid ? minAt(v, st.el) - e.t : 0
  let to
  track(
    v,
    (q) => {
      const k = cellAt(q)
      if (!rz && !rb && !grid) fly(el, q, CAL[e.cal][1], full(e))
      if (!k || !st) return
      const dl = k.d - st.d
      if (rb) {
        to = { d: Math.max(15, minAt(q, k.el) - e.t) }
        el.style.height = (to.d / 60) * HH - 2 + 'px'
      } else if (rz) {
        to = { s: e.s, e: Math.max(e.s, k.d) }
        mark(to.s, to.e, CAL[e.cal][1])
      } else {
        to = { s: e.s + dl, e: e.e + dl }
        if (grid && k.g) {
          to.t = Math.max(0, Math.min(1440 - e.d, minAt(q, k.el) - off))
          el.style.top = (to.t / 60) * HH + 'px'
        }
        el.style.opacity = 0.4
        mark(to.s, e.kind === 'release' ? answer(e, to.s) : to.e, CAL[e.cal][1])
      }
    },
    (on) => {
      if (!on) return open()
      if (!to) return render()
      snap()
      let m
      if (rb) {
        e.d = to.d
        m = `${e.title}, ${T(e.t)} to ${T(e.t + e.d)}`
      } else if (rz) {
        e.e = to.e
        m = `${e.title}, ${R(e.s, e.e)}`
      } else {
        if (to.t != null) e.t = to.t
        m = place(e, to.s, to.e)
      }
      log('you', 'changed ' + full(e))
      render()
      say(m, 1)
    }
  )
}
function dragNew(v, c) {
  if (readOnly() || v.button || v.pointerType === 'touch' || v.target.closest('button,.ev,.blk')) return
  const a = +c.dataset.d,
    g = !!c.closest('.tg'),
    t0 = g && minAt(v, c)
  let b = a,
    t1
  track(
    v,
    (q) => {
      const k = cellAt(q)
      if (!k) return
      if (g) t1 = minAt(q, c)
      else b = k.d
      mark(Math.min(a, b), Math.max(a, b))
    },
    (on) => {
      mark(1, 0)
      if (on)
        create(
          Math.min(a, b),
          Math.max(a, b),
          g ? Math.min(t0, t1) : null,
          g ? Math.max(15, Math.abs(t1 - t0)) : 60
        )
    }
  )
}
function create(s, e, t = null, d = 60, title = 'New event', cal, who) {
  snap()
  const x = mk({
    title,
    s,
    e,
    t,
    d,
    who: ui.fw.size && !ui.fw.has('you') ? [...ui.fw][0] : 'you',
    cal: cal || (ui.fp.size && !ui.fp.has('plan') ? [...ui.fp][0] : 'plan'),
    by: 'you'
  })
  if (who) x.who = who
  S.ev.push(x)
  log('you', `added ${title} on ${F(s)}`)
  render()
  evPop(x, find(x.id) || $('#head') || $('#panel'), title === 'New event')
}

/* rows: each week packs its items into lanes, wide ones first */
const rank = (e) =>
  e.ctx
    ? 5.5
    : e.hl
      ? -1
      : e.kind === 'release'
        ? 0
        : e.kind === 'period'
          ? 1
          : e.kind === 'holiday'
            ? 2
            : e.e > e.s
              ? 3
              : e.t != null
                ? 6
                : e.who === 'you'
                  ? 4
                  : 5
function lanes(a, n, list) {
  const used = []
  return list
    .filter((e) => e.s < a + n && e.e >= a)
    .sort((x, y) => rank(x) - rank(y) || x.s - y.s || y.e - y.s - (x.e - x.s))
    .map((e) => {
      const f = Math.max(e.s, a) - a,
        l = Math.min(e.e, a + n - 1) - a
      let k = 0
      for (; ; k++) {
        used[k] ??= []
        let ok = true
        for (let i = f; i <= l; i++) if (used[k][i]) ok = false
        if (ok) break
      }
      for (let i = f; i <= l; i++) used[k][i] = 1
      return { e, f, l, k }
    })
}
const bands = (a, n, list) =>
  list
    .filter((e) => e.hl && e.s < a + n && e.e >= a)
    .map((e) => {
      const f = Math.max(e.s, a) - a,
        l = Math.min(e.e, a + n - 1) - a
      return h('div', {
        class: 'band',
        style: `${col(e)};left:${(f / n) * 100}%;width:${((l - f + 1) / n) * 100}%`
      })
    })
const cell = (d, cls = '') => {
  const x = h('div', {
    class: 'cell' + (wkd(d) ? ' we' : '') + (d === TODAY ? ' today' : d < TODAY ? ' past' : '') + cls
  })
  x.dataset.d = d
  x.onpointerdown = (v) => dragNew(v, x)
  return x
}
const bar = (g, a, n, top) => {
  const e = g.e,
    cl = e.s < a + g.f,
    cr = e.e > a + g.l
  return evEl(
    e,
    (cl ? 'cl ' : '') + (cr ? 'cr' : ''),
    `left:calc(${(g.f / n) * 100}% + ${cl ? 0 : 3}px);width:calc(${((g.l - g.f + 1) / n) * 100}% - ${(cl ? 0 : 3) + (cr ? 1 : 4)}px);top:${top}px`,
    e.t != null && h('span', { class: 'tm' }, T(e.t)),
    !readOnly() &&
      !e.ghost &&
      e.t == null &&
      e.kind !== 'holiday' &&
      e.kind !== 'release' &&
      !cr &&
      h('span', { class: 'rz' })
  )
}

/* large blocks: releases, highlights and anything longer than a day fill the row; single-day items become a line or a mark at the bottom */
const isBlk = (e) => e.kind !== 'holiday' && (e.kind !== 'event' || e.hl || e.e > e.s)
function blkEl(g, a, top, ht) {
  const e = g.e,
    cl = e.s < a + g.f,
    cr = e.e > a + g.l,
    rel = e.kind === 'release',
    solid = !e.ghost && (e.hl || (rel && e.state === 'planned')) && e.kind !== 'period',
    narrow = g.f === g.l,
    big = ht >= 74 && !narrow
  const sub = rel
      ? e.state === 'live'
        ? 'Live'
        : e.state === 'in review'
          ? 'In review, answer by ' + F(e.e)
          : !e.review
            ? 'Release ' + F(e.s)
            : cl
              ? 'Answer by ' + F(e.e)
              : `Submit ${F(e.s)}, answer by ${F(e.e)}`
      : [e.who && nm(e.who), e.kind === 'period' || e.e > e.s ? (cl ? 'to ' + F(e.e) : R(e.s, e.e)) : '']
          .filter(Boolean)
          .join(', '),
    note = (e.note || '').split('\n')[0]
  const el = h(
    'div',
    {
      role: 'button',
      tabIndex: 0,
      class: [
        'blk',
        big && 'big',
        solid && 'solid',
        rel && !solid && 'wait',
        e.kind === 'period' && 'stop',
        cl && 'cl',
        cr && 'cr',
        e.ghost && 'ghost',
        e.ctx && 'ctx',
        !e.ghost && S.prop.some((p) => p.moves.some((m) => m.id === e.id)) && 'leaving',
        ui.fresh.has(e.id) && 'fresh'
      ]
        .filter(Boolean)
        .join(' '),
      style: `${col(e)};left:calc(${(g.f / 7) * 100}% + ${cl ? 0 : 4}px);width:calc(${((g.l - g.f + 1) / 7) * 100}% - ${(cl ? 0 : 4) + (cr ? 1 : 5)}px);top:${top}px;height:${ht}px`,
      title: full(e) + ', ' + sub
    },
    h('b', {}, e.title),
    ht >= 36 && h('small', {}, sub),
    ht >= 96 && note && h('small', {}, note),
    !readOnly() && !e.ghost && !rel && !cr && h('span', { class: 'rz' })
  )
  el.dataset.id = (e.ghost ? 'g-' : '') + e.id
  return wire(el, e)
}
function blocks(w, cs, a, list, H) {
  const top = 33,
    foot = 28,
    avail = H - top - foot,
    wk = list.filter((e) => e.s < a + 7 && e.e >= a),
    g = lanes(a, 7, wk.filter(isBlk)),
    occ = []
  wk.filter((e) => e.kind === 'holiday').forEach((e) => {
    const f = Math.max(e.s, a) - a,
      l = Math.min(e.e, a + 6) - a,
      c = cs.children
    c[f].append(h('span', { class: 'hn', style: col(e) }, e.title))
    if (e.off)
      for (let j = f; j <= l; j++) {
        c[j].classList.add('free')
        c[j].style.setProperty('--c', HOLIDAY)
      }
  })
  g.forEach((q) => {
    for (let j = q.f; j <= q.l; j++) (occ[j] ??= [])[q.k] = 1
  })
  /* blocks that touch, directly or through others, share one lane height; a block grows down into empty lanes */
  const grp = g.map((_, i) => i),
    root = (i) => (grp[i] === i ? i : root(grp[i]))
  g.forEach((x, i) =>
    g.forEach((y, j) => {
      if (j < i && x.f <= y.l && y.f <= x.l) grp[root(i)] = root(j)
    })
  )
  const n = {}
  g.forEach((x, i) => {
    const k = root(i)
    n[k] = Math.max(n[k] || 0, x.k + 1)
  })
  const cap = Math.max(1, Math.floor(avail / 24)),
    hid = Array(7).fill(0)
  g.forEach((x, i) => {
    const N = Math.min(n[root(i)], cap),
      u = avail / N
    if (x.k >= N) {
      for (let j = x.f; j <= x.l; j++) hid[j]++
      return
    }
    let k = x.k + 1
    while (k < N) {
      let hit = false
      for (let j = x.f; j <= x.l; j++) if (occ[j]?.[k]) hit = true
      if (hit) break
      k++
    }
    w.append(blkEl(x, a, top + x.k * u, (k - x.k) * u - 3))
  })
  for (let j = 0; j < 7; j++) {
    const d = a + j,
      one = wk
        .filter((e) => !isBlk(e) && e.kind !== 'holiday' && e.s === d)
        .sort((x, y) => rank(x) - rank(y)),
      room = occ[j] ? 1 : Math.floor((H - top) / 20),
      pos = { f: j, l: j }
    if (one.length <= room && !hid[j])
      one.forEach((e, i) => w.append(bar({ ...pos, e }, a, 7, occ[j] ? H - 24 : top + i * 20)))
    else if (!occ[j]) {
      one.slice(0, room - 1).forEach((e, i) => w.append(bar({ ...pos, e }, a, 7, top + i * 20)))
      w.append(
        h(
          'button',
          {
            class: 'more',
            style: `left:calc(${(j / 7) * 100}% + 3px);top:${top + (room - 1) * 20}px`,
            onclick: (v) => dayPop(d, v.currentTarget)
          },
          `${one.length - room + 1} more`
        )
      )
    } else
      w.append(
        h(
          'div',
          { class: 'mks', style: `left:${(j / 7) * 100}%;width:${100 / 7}%` },
          one.slice(0, 5).map((e) => {
            const b = h(
              'button',
              {
                style: col(e),
                title: full(e) + (e.who ? ', ' + nm(e.who) : ''),
                'aria-label': full(e),
                onclick: (v) =>
                  e.ghost
                    ? propPop(
                        S.prop.find((p) => p.id === e.ghost),
                        v.currentTarget
                      )
                    : evPop(get(e.id), v.currentTarget)
              },
              e.who === 'you'
                ? h('span', { class: 'tk' + (e.done ? ' on' : '') }, I('ok', 9))
                : e.who
                  ? av(e.who)
                  : h('s')
            )
            b.dataset.id = (e.ghost ? 'g-' : '') + e.id
            return b
          }),
          (one.length > 5 || hid[j] > 0) &&
            h(
              'button',
              {
                class: 'mut',
                style: 'font-size:12px;padding:0 5px',
                onclick: (v) => dayPop(d, v.currentTarget)
              },
              `+${Math.max(0, one.length - 5) + hid[j]}`
            )
        )
      )
  }
}

/* views */
function month(V) {
  const list = vis()
  V.append(
    h(
      'div',
      { class: 'wdh' },
      WN.map((w, i) => h('span', { class: i % 6 ? '' : 'w' }, w))
    )
  )
  const M = h('div', { id: 'scr' })
  V.append(M)
  const B = ui.look === 'blocks',
    H = B ? Math.max(136, Math.floor(M.clientHeight / 4)) : Math.max(104, Math.floor(M.clientHeight / 5)),
    L = Math.max(2, Math.floor((H - 35) / 20))
  ui.H = H
  for (let i = 0; i < WEEKS; i++) {
    const a = W0 + i * 7,
      w = h('div', { class: 'week', style: `height:${H}px` }),
      cs = h('div', { class: 'cells' })
    for (let d = a; d < a + 7; d++) {
      const x = cell(d)
      x.ondblclick = (v) => {
        if (!readOnly() && !v.target.closest('button,.ev,.blk')) create(d, d)
      }
      x.append(
        h(
          'button',
          {
            class: 'num' + (da(d) === 1 ? ' m1' : ''),
            'aria-label': 'Open ' + F(d),
            onclick: () => go('day', d)
          },
          da(d) === 1 && d !== TODAY ? `1 ${ms(d)}` : String(da(d))
        )
      )
      cs.append(x)
    }
    if (B) {
      w.append(cs)
      blocks(w, cs, a, list, H)
      M.append(w)
      continue
    }
    w.append(cs, ...bands(a, 7, list))
    const g = lanes(a, 7, list),
      mx = Array(7).fill(0),
      hid = Array(7).fill(0)
    g.forEach((q) => {
      for (let j = q.f; j <= q.l; j++) mx[j] = Math.max(mx[j], q.k + 1)
    })
    g.forEach((q) => {
      let lim = L
      for (let j = q.f; j <= q.l; j++) if (mx[j] > L) lim = L - 1
      if (q.k < lim) w.append(bar(q, a, 7, 33 + q.k * 20))
      else for (let j = q.f; j <= q.l; j++) hid[j]++
    })
    hid.forEach(
      (k, j) =>
        k &&
        w.append(
          h(
            'button',
            {
              class: 'more',
              style: `left:calc(${(j / 7) * 100}% + 3px);top:${33 + (L - 1) * 20}px`,
              onclick: (v) => dayPop(a + j, v.currentTarget)
            },
            `${k} more`
          )
        )
    )
    M.append(w)
  }
  M.scrollTop = ui.row * H
  M.onscroll = () => {
    ui.row = M.scrollTop / H
    ui.at = W0 + Math.round(ui.row) * 7 + 6
    title()
  }
  M.onwheel = () => {
    if (!$('#pop').hidden) closePop()
  }
}
function week(V, n) {
  const a = n === 7 ? ui.at - dow(ui.at) : ui.at,
    list = vis(),
    w = h('div', { class: 'wk', style: `--n:${n}` }),
    H = h('div', { class: 'wkh' }),
    ad = lanes(
      a,
      n,
      list.filter((e) => e.t == null)
    ),
    A = h('div', { class: 'ad', style: `height:${Math.max(1, ...ad.map((q) => q.k + 1)) * 20 + 10}px` }),
    AC = h('div', { class: 'cells' }),
    G = h('div', { class: 'tg' }),
    GC = h('div', { class: 'cells' }),
    now = TODAY >= a && TODAY < a + n,
    Hr = h('div', { class: 'hrs' })
  for (let i = 1; i < 24; i++) {
    G.append(h('div', { class: 'hl', style: `top:${i * HH}px` }))
    if (!now || Math.abs(i * 60 - NOW) > 16) Hr.append(h('span', { style: `top:${i * HH}px` }, T(i * 60)))
  }
  for (let i = 0; i < n; i++) {
    const d = a + i,
      x = cell(d),
      y = cell(d)
    H.append(
      h(
        'button',
        { class: d === TODAY ? 't' : '', onclick: () => go('day', d) },
        WN[dow(d)],
        h('b', {}, String(da(d)))
      )
    )
    x.ondblclick = (v) => {
      if (!readOnly() && !v.target.closest('.ev')) create(d, d)
    }
    y.ondblclick = (v) => !readOnly() && create(d, d, minAt(v, y))
    AC.append(x)
    GC.append(y)
    if (d === TODAY)
      G.append(
        h('div', {
          class: 'nowl',
          style: `left:${(i / n) * 100}%;width:${100 / n}%;top:${(NOW / 60) * HH}px`
        })
      )
    const te = list.filter((e) => e.t != null && e.s === d)
    te.forEach((e) => {
      const ov = te.filter((o) => o.t < e.t + e.d && o.t + o.d > e.t),
        k = ov.indexOf(e)
      G.append(
        evEl(
          e,
          'te',
          `left:calc(${((i + k / ov.length) / n) * 100}% + 2px);width:calc(${100 / n / ov.length}% - 6px);top:${(e.t / 60) * HH}px;height:${Math.max(20, (e.d / 60) * HH - 2)}px`,
          h('span', { class: 'tm' }, T(e.t)),
          !readOnly() && h('span', { class: 'rb' })
        )
      )
    })
  }
  if (now) Hr.append(h('span', { class: 'n', style: `top:${(NOW / 60) * HH}px` }, T(NOW)))
  A.append(AC, ...bands(a, n, list), ...ad.map((q) => bar(q, a, n, 5 + q.k * 20)))
  G.prepend(GC)
  const sc = h('div', { class: 'tgw' }, Hr, G)
  w.append(H, h('div', { class: 'adw' }, h('span', {}, 'all-day'), A), sc)
  V.append(w)
  sc.scrollTop = ui.scroll ?? Math.max(0, NOW / 60 - 1.5) * HH
  sc.onscroll = () => (ui.scroll = sc.scrollTop)
}
const GL = () => (innerWidth < 1080 ? 188 : 264),
  tw = (t) => [...t].reduce((n, c) => n + (c > '\u2e80' ? 12.5 : 6.9), 0)
const late = (e) => (e.due && e.e > e.due ? e.e - e.due : 0),
  dayN = (n) => n + (n === 1 ? ' day' : ' days')
function gbar(e, top, text, out) {
  const dw = ui.dw,
    w = (e.e - e.s + 1) * dw - 2,
    rel = e.kind === 'release',
    solid = !e.ghost && !e.ctx && e.hl && e.kind !== 'period',
    mine = e.who === 'you',
    mi = e.role === 'milestone' && e.s === e.e && e.t == null,
    icon = !mi && w >= 17 && (mine ? ring(e) : e.who && ui.grp === 'project' ? av(e.who) : null),
    fits = text && tw(text) + (icon ? 20 : 0) + 16 <= w,
    tight = !fits && text && !out && w >= 64
  const el = h(
    'div',
    {
      role: 'button',
      tabIndex: 0,
      class: [
        'gb',
        mi && 'mi',
        !fits && !tight && 'c',
        solid && 'solid',
        rel && !e.hl && !e.ghost && 'wait',
        e.kind === 'period' && 'stop',
        e.ghost && 'ghost',
        e.ctx && 'ctx',
        e.done && 'done',
        !e.ghost && S.prop.some((p) => p.moves.some((m) => m.id === e.id)) && 'leaving',
        !e.ghost && ui.sel === e.id && 'sel',
        ui.fresh.has(e.id) && 'fresh'
      ]
        .filter(Boolean)
        .join(' '),
      style: `${col(e)};left:${(e.s - W0) * dw + (mi ? Math.max(0, dw / 2 - 7) : 1)}px;width:${w}px;top:${top}px`,
      title: `${full(e)}, ${R(e.s, e.e)}${e.who ? ', ' + nm(e.who) : ''}`
    },
    icon,
    !mi && (fits || tight) && h('span', { class: 'tx' }, text),
    (mi || (!fits && !tight)) && out && text && h('span', { class: 'ox' }, text),
    !readOnly() && !e.ghost && !rel && w >= 30 && h('span', { class: 'rz' })
  )
  el.dataset.id = (e.ghost ? 'g-' : '') + e.id
  return wire(el, e)
}
/* items that would touch, counting the text beside them, go on separate lines */
function pack(items, text) {
  const end = []
  return [...items]
    .sort((a, b) => a.s - b.s || b.e - a.e)
    .map((e) => {
      const x = (e.s - W0) * ui.dw,
        w = (e.e - e.s + 1) * ui.dw,
        t = tw(text(e)),
        z = x + (t + 36 <= w ? w : w + t + 16)
      let k = 0
      while (end[k] > x) k++
      end[k] = z
      return { e, k }
    })
}
const step = (x) => ({ design: 0, build: 1, test: 3, submit: 4, publish: 5 })[x.role] ?? 2
function plan(V) {
  const dw = ui.dw,
    L = GL(),
    n = WEEKS * 7,
    W = n * dw,
    list = vis().filter((e) => e.e >= W0 && e.s < W0 + n),
    X = (d) => (d - W0) * dw,
    hol = list.filter((e) => e.kind === 'holiday'),
    per = list.filter((e) => e.kind === 'period'),
    work = list.filter((e) => e.kind !== 'holiday' && e.kind !== 'period')
  const G = h('div', { id: 'gt', style: `--gl:${L}px` }),
    I0 = h('div', { class: 'gin', style: `width:${L + W}px` }),
    bg = h('div', { class: 'gbg' }),
    hd = h('div', { class: 'gtk' })
  for (let d = W0; d < W0 + n; d++) {
    const off = ui.hol && rules.isHoliday(d)
    if (off || wkd(d)) bg.append(h('i', { class: off ? 'h' : 'w', style: `left:${X(d)}px;width:${dw}px` }))
    if (da(d) === 1 || d === W0) {
      const e = Math.min(W0 + n, first(yr(d), mo(d) + 1))
      bg.append(h('i', { class: 'm', style: `left:${X(d)}px` }))
      hd.append(
        h(
          'div',
          { class: 'gmo', style: `left:${X(d)}px;width:${(e - d) * dw}px` },
          (e - d) * dw > 90 && h('b', {}, `${MN[mo(d)]}${mo(d) === 0 || d === W0 ? ' ' + yr(d) : ''}`)
        )
      )
    }
    const ho = hol.find((e) => e.s === d)
    if (dw >= 20 || dow(d) === 0 || d === TODAY)
      hd.append(
        h(
          'div',
          {
            class: 'gdy' + (wkd(d) ? ' w' : '') + (ho || off ? ' h' : '') + (d === TODAY ? ' t' : ''),
            style: `left:${X(d) - (dw < 20 ? 10 : 0)}px;width:${dw < 20 ? dw + 20 : dw}px`,
            title: F(d) + (ho ? ', ' + ho.title : '')
          },
          dw >= 36 && h('small', {}, ho ? ho.title : WN[dow(d)][0]),
          h('b', {}, String(da(d)))
        )
      )
  }
  per.forEach((e) =>
    bg.append(h('i', { class: 's', style: `${col(e)};left:${X(e.s)}px;width:${(e.e - e.s + 1) * dw}px` }))
  )
  bg.append(
    h('i', { class: 't', style: `left:${Math.round(X(TODAY) + (dw * NOW) / 1440)}px` }),
    h('i', { id: 'gmk' })
  )
  I0.append(
    bg,
    h(
      'div',
      { class: 'ghd' },
      h('div', { class: 'gco' }, ui.grp === 'project' ? 'Projects and releases' : 'People and agents'),
      hd
    )
  )
  const row = (cls, ht, label, bars, c, cal, who) => {
    const t = h(
      'div',
      {
        class: 'gtk',
        ondblclick: (v) => {
          if (readOnly() || v.target.closest('.gb')) return
          const k = cellAt(v)
          if (k) create(k.d, k.d, null, 60, 'New event', cal, who)
        }
      },
      bars
    )
    return h(
      'div',
      { class: 'grw ' + cls, style: `height:${ht}px;${c || ''}` },
      h('div', { class: 'glb' }, label),
      t
    )
  }
  const packed = (cls, label, items, c, cal, who) => {
    const q = pack(items, full)
    return row(
      cls,
      Math.max(1, ...q.map((x) => x.k + 1)) * 25 + 9,
      label,
      q.map((x) => gbar(x.e, 6 + x.k * 25, full(x.e), 1)),
      c,
      cal,
      who
    )
  }
  if (per.length) I0.append(packed('gg', 'Everyone', per))
  const tx = (t, c) => h('span', { class: 'tx' + (c ? ' ' + c : ''), title: t }, t)
  if (ui.grp === 'who') {
    const rl = work.filter((e) => e.kind === 'release')
    if (rl.length) I0.append(packed('gg', ['Releases', tx('deadlines for everyone', 'mut')], rl))
    Object.keys(WHO)
      .filter((k) => !ui.fw.size || ui.fw.has(k))
      .forEach((k) => {
        const l = work.filter((e) => e.who === k),
          a = l.filter((e) => !e.ghost && !e.done && e.e >= TODAY).length
        if (l.length || k === 'you' || ui.fw.has(k))
          I0.append(packed('gg', [av(k, 1), tx(nm(k)), tx(a ? a + ' ahead' : 'free', 'mut')], l, '', null, k))
      })
  } else
    PROJ.forEach((k) => {
      const all = work.filter((e) => e.cal === k)
      if (!all.length) return
      const c = `--c:${CAL[k][1]}`,
        mains = all.filter((e) => e.kind === 'release' && !e.ghost).sort((a, b) => a.s - b.s),
        ids = new Set(mains.map((e) => e.rel)),
        rest = all.filter((e) => !ids.has(e.rel)),
        head = [h('span', { class: 'dt' }), tx(CAL[k][0])]
      if (!mains.length) return I0.append(packed('gg', head, rest, c, k))
      I0.append(row('gg', 32, head, [], c, k))
      const far = mains.filter((e) => e.s > TODAY + 60 && !ui.open.has(e.rel))
      mains
        .filter((e) => !far.includes(e))
        .forEach((m) => {
          const mem = all.filter((e) => e.rel === m.rel),
            st = mem.filter((e) => e.kind !== 'release'),
            own = st.filter((e) => !e.ghost).sort((a, b) => step(a) - step(b) || a.s - b.s),
            open = ui.open.has(m.rel) && own.length > 0,
            a = Math.min(m.s, ...own.map((e) => e.s)),
            lt = late(m),
            name = m.title.replace(CAL[k][0] + ' ', ''),
            bars = [h('div', { class: 'gln', style: `left:${X(a)}px;width:${X(m.e + 1) - X(a)}px;top:15px` })]
          if (!open)
            own
              .filter((e) => step(e) < 2 || ui.fw.size)
              .forEach((e) => bars.push(gbar(e, 6, e.title.replace(' ' + m.title, ''))))
          mem
            .filter((e) => e.kind === 'release')
            .forEach((e) =>
              bars.push(
                gbar(
                  e,
                  6,
                  !m.review
                    ? 'Release'
                    : m.state === 'live'
                      ? 'Live'
                      : `${m.state === 'in review' ? 'In review' : 'Review'} to ${da(e.e)} ${ms(e.e)}`
                )
              )
            )
          if (m.due) {
            bars.push(
              h('div', {
                class: 'gdu' + (lt ? ' late' : ''),
                style: `left:${X(m.due + 1) - 1}px`,
                title: 'Due ' + F(m.due)
              }),
              h(
                'div',
                {
                  class: 'gfl' + (lt ? ' late' : ''),
                  style: `left:${X(Math.max(m.due, m.e, ...mem.map((e) => e.e)) + 1) + 6}px;top:6px`
                },
                I('flag', 13),
                lt ? `${dayN(lt)} late for ${da(m.due)} ${ms(m.due)}` : `for ${da(m.due)} ${ms(m.due)}`
              )
            )
          }
          const B = h(
            'div',
            { class: 'gex' },
            row(
              'gr',
              34,
              [
                own.length
                  ? h(
                      'button',
                      {
                        class: 'tw',
                        'aria-expanded': String(open),
                        'aria-label': (open ? 'Hide' : 'Show') + ' steps of ' + m.title,
                        onclick: () => {
                          open ? ui.open.delete(m.rel) : ui.open.add(m.rel)
                          closePop()
                          render()
                        }
                      },
                      I('r', 13)
                    )
                  : h('span', { class: 'tw' }),
                tx(name),
                tx((m.note || '').split('\n')[0], 'mut')
              ],
              bars,
              c,
              k
            )
          )
          if (open) {
            const y = (i) => 34 + i * 30
            own.forEach((e) => {
              const g = st.filter((x) => x.ghost && x.id === e.id)
              B.append(
                row(
                  'gs',
                  30,
                  [
                    e.who === 'you' ? ring(e) : e.who ? av(e.who) : h('span', { class: 'dt' }),
                    tx(e.title.replace(' ' + m.title, '') || e.title),
                    tx(e.who ? nm(e.who) : '', 'mut')
                  ],
                  [e, ...g].map((x) => gbar(x, 4, x.ghost || x.e === x.s ? '' : dayN(x.e - x.s + 1))),
                  c,
                  k
                )
              )
            })
            const now = (e) => st.find((x) => x.ghost && x.id === e.id) || e,
              NS = 'http://www.w3.org/2000/svg',
              sv = document.createElementNS(NS, 'svg')
            sv.setAttribute('width', W)
            sv.setAttribute('height', 34 + own.length * 30)
            let o = ''
            for (let i = 1; i < own.length; i++) {
              const p = now(own[i - 1]),
                q = now(own[i]),
                x1 = X(p.e + 1) - 8,
                l = X(q.s),
                y1 = y(i - 1) + 26,
                y2 = y(i),
                bad = p.e > q.s || (step(q) === 4 && p.e >= q.s && step(p) === 1)
              o +=
                `<g class="${bad ? 'bad' : ''}">` +
                (l > x1 + 5
                  ? `<path d="M${x1} ${y1}V${y2 + 12}q0 3 3 3H${l - 2}"/><path d="m${l - 6} ${y2 + 11.5} 4 3.500-4 3.500"/>`
                  : ((x) =>
                      `<path d="M${x} ${y1}V${y2 + 3}"/><path d="m${x - 3.5} ${y2 - 1} 3.500 4 3.500-4"/>`)(
                      Math.max(l + 6, Math.min(x1, X(q.e + 1) - 6))
                    )) +
                '</g>'
            }
            sv.innerHTML = o
            B.append(sv)
          }
          I0.append(B)
        })
      if (far.length)
        I0.append(
          packed(
            'gr',
            [
              h('span', { class: 'tw' }),
              tx('Later'),
              tx(far.length + (far.length === 1 ? ' release' : ' releases'), 'mut')
            ],
            all.filter((e) => e.kind === 'release' && far.some((f) => f.rel === e.rel)),
            c,
            k
          )
        )
      if (rest.length) I0.append(packed('gr', [h('span', { class: 'tw' }), tx('Other work')], rest, c, k))
    })
  I0.append(h('div', { class: 'grw gfi' }, h('div', { class: 'glb' }), h('div', { class: 'gtk' })))
  G.append(I0)
  V.append(G)
  G.scrollLeft = ui.px * dw
  G.scrollTop = ui.py
  G.onscroll = () => {
    ui.px = G.scrollLeft / dw
    ui.py = G.scrollTop
    ui.at = W0 + Math.round(ui.px) + 3
    title()
  }
  G.onwheel = () => {
    if (!$('#pop').hidden) closePop()
  }
}
function mini(y, m, pick, sel, range) {
  const f = first(y, m),
    list = vis().filter((e) => !e.ghost),
    g = h(
      'div',
      { class: 'mm' },
      WN.map((w) => h('i', {}, w[0]))
    )
  for (let d = f - dow(f); d < f || mo(d) === m; d++) {
    const o = mo(d) !== m,
      on = list.filter((e) => d >= e.s && d <= e.e),
      q = range && on.find((e) => e.kind === 'release' || e.hl),
      cs = range
        ? []
        : [
            ...new Set(
              on
                .filter((e) => e.kind !== 'holiday')
                .sort((a, b) => rank(a) - rank(b))
                .map((e) => e.cal)
            )
          ].slice(0, 3)
    g.append(
      h(
        'button',
        {
          tabIndex: o ? -1 : 0,
          class: [
            o && 'o',
            isOff(d) && 'w',
            d === TODAY && 't',
            d === sel && 's',
            q && 'rg',
            q && (q.s === d || da(d) === 1 || dow(d) === 0) && 'ra',
            q && (q.e === d || mo(d + 1) !== m || dow(d) === 6) && 'rz2'
          ]
            .filter(Boolean)
            .join(' '),
          style: q ? col(q) : '',
          'aria-label': F(d),
          title: q ? full(q) : F(d),
          onclick: () => pick(d)
        },
        h('b', {}, String(da(d))),
        cs.length > 0 &&
          h(
            'u',
            {},
            cs.map((k) => h('s', { style: `--c:${CAL[k][1]}` }))
          )
      )
    )
  }
  return g
}
function year(V) {
  const y = yr(ui.at),
    Y = h('div', { class: 'yr' })
  for (let m = 0; m < 12; m++) {
    const f = first(y, m)
    Y.append(
      h(
        'section',
        {},
        h(
          'h3',
          {},
          h(
            'button',
            { class: y === yr(TODAY) && m === mo(TODAY) ? 'cur' : '', onclick: () => go('month', f) },
            MN[m]
          )
        ),
        mini(y, m, (d) => go('month', d), null, 1)
      )
    )
  }
  V.append(Y)
}
const clampRow = (r) => Math.max(0, Math.min(WEEKS - 5, r))
const go = (v, d) => {
  closePop()
  const far = rowOf(d) < 1 || rowOf(d) > WEEKS - 7
  if (far) fitTo(d)
  if (v === 'plan') {
    const x = Math.max(0, (d === TODAY ? d - dow(d) : da(d) === 1 ? d : d - 2) - W0),
      G = $('#gt')
    ui.at = d
    if (!far && ui.view === 'plan' && G)
      return G.scrollTo({
        left: x * ui.dw,
        behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'
      })
    ui.view = v
    ui.px = x
    ui.py = 0
    return render()
  }
  const same = !far && ui.view === 'month' && v === 'month' && $('#scr')
  ui.view = v
  ui.at = d
  if (v !== 'month') return render()
  const r = clampRow(rowOf(d))
  if (same) {
    ui.at = d
    $('#scr').scrollTo({
      top: r * ui.H,
      behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'
    })
  } else {
    ui.row = r
    render()
  }
}
const shift = (k) => {
  const v = ui.view,
    a = ui.at
  if (v === 'month') {
    let t = first(yr(a), mo(a) + k)
    if (k < 0 && rowOf(first(yr(a), mo(a))) < Math.round(ui.row)) t = first(yr(a), mo(a))
    return go(v, t)
  }
  go(
    v,
    v === 'day'
      ? a + k
      : v === 'week'
        ? a + 7 * k
        : v === 'plan'
          ? first(yr(a), mo(a) + k)
          : first(yr(a) + k, mo(a))
  )
}

/* frame */
const title = () => {
  const a = ui.at,
    x = $('#head h1')
  if (!x) return
  x.textContent = ''
  ui.view === 'year'
    ? x.append(String(yr(a)))
    : x.append((ui.view === 'day' ? da(a) + ' ' : '') + MN[mo(a)] + ' ', h('span', {}, String(yr(a))))
}
const count = () => S.prop.length + S.und.length
const inboxBtn = () =>
  h(
    'button',
    {
      id: 'inb',
      'aria-label': `Inbox, ${count()} waiting`,
      title: 'Inbox',
      onclick: (v) => inbox(v.currentTarget)
    },
    I('inbox', 20),
    count() > 0 && h('span', { class: 'dot-n' }, String(count()))
  )
function render() {
  if (before) save()
  keep()
  const A = $('#app')
  const top = $('#panel')?.scrollTop ?? 0
  A.textContent = ''
  if (ui.mode === 'panel') {
    panel(A)
    // Stay where you were, unless another day was picked.
    if (ui.shown === ui.at) $('#panel').scrollTop = top
    ui.shown = ui.at
    return
  }
  if (ui.side) A.append(sidebar())
  const V = h('div', { id: 'view' })
  A.append(
    h(
      'main',
      {},
      h(
        'div',
        { id: 'bar' },
        h(
          'div',
          {},
          h(
            'div',
            { class: 'gl duo' },
            h(
              'button',
              {
                'aria-label': 'Show calendars',
                title: 'Calendars',
                'aria-pressed': String(ui.side),
                onclick: () => {
                  ui.side = !ui.side
                  render()
                }
              },
              I('cal', 20)
            ),
            h('i'),
            inboxBtn()
          ),
          !readOnly() &&
            h(
              'button',
              {
                class: 'gl',
                'aria-label': 'Quick add',
                title: 'Quick add',
                onclick: (v) => quick(v.currentTarget)
              },
              I('plus', 20)
            )
        ),
        h(
          'div',
          { class: 'gl seg' },
          ['day', 'week', 'month', 'year', 'plan'].map((v) =>
            h(
              'button',
              {
                'aria-pressed': String(ui.view === v),
                onclick: () =>
                  ui.view !== v &&
                  go(
                    v,
                    (ui.view === 'month' && Math.round(ui.row) === rowOf(TODAY)) ||
                      (ui.view === 'plan' && TODAY - W0 >= ui.px && TODAY - W0 < ui.px + 14)
                      ? TODAY
                      : ui.at
                  )
              },
              v[0].toUpperCase() + v.slice(1)
            )
          )
        ),
        h(
          'div',
          {},
          placesBtn(),
          h(
            'button',
            { class: 'gl', 'aria-label': 'Search', title: 'Search', onclick: (v) => search(v.currentTarget) },
            I('find', 19)
          )
        )
      ),
      h(
        'div',
        { id: 'head' },
        h('h1'),
        summary(),
        filters(),
        ui.view === 'plan' && [
          h(
            'div',
            { class: 'tog', role: 'group', 'aria-label': 'Group by' },
            [
              ['project', 'By project', 'proj'],
              ['who', 'By person', 'who']
            ].map(([k, t, i]) =>
              h(
                'button',
                {
                  'aria-label': t,
                  'aria-pressed': String(ui.grp === k),
                  onclick: () => {
                    closePop()
                    ui.grp = k
                    ui.py = 0
                    render()
                  }
                },
                I(i, 17)
              )
            )
          ),
          h(
            'div',
            { class: 'tog', role: 'group', 'aria-label': 'Zoom' },
            [
              [-1, 'Zoom out', 'minus'],
              [1, 'Zoom in', 'plus']
            ].map(([k, t, i]) =>
              h(
                'button',
                {
                  'aria-label': t,
                  onclick: () => {
                    const z = [12, 22, 40, 60],
                      j = z.indexOf(ui.dw) + k
                    if (z[j]) {
                      closePop()
                      ui.dw = z[j]
                      render()
                    }
                  }
                },
                I(i, 16)
              )
            )
          )
        ],
        ui.view === 'month' &&
          h(
            'div',
            { class: 'tog', role: 'group', 'aria-label': 'Month style' },
            [
              ['list', 'List'],
              ['blocks', 'Large blocks']
            ].map(([k, t]) =>
              h(
                'button',
                {
                  'aria-label': t,
                  'aria-pressed': String(ui.look === k),
                  onclick: () => {
                    closePop()
                    ui.look = k
                    render()
                  }
                },
                I(k, 17)
              )
            )
          ),
        h('button', { class: 'rd', 'aria-label': 'Previous', onclick: () => shift(-1) }, I('l', 15)),
        h('button', { class: 'rd w', onclick: () => go(ui.view, TODAY) }, 'Today'),
        h('button', { class: 'rd', 'aria-label': 'Next', onclick: () => shift(1) }, I('r', 15))
      ),
      V
    )
  )
  title()
  ;({ month, week: (x) => week(x, 7), day: (x) => week(x, 1), year, plan })[ui.view](V)
  if (!hasWork()) $('main').append(welcome())
  if (sample) $('main').prepend(sampleBar())
  else if (remote) $('main').prepend(remoteBar())
  drawMsg()
}
const whoBar = () =>
  h(
    'div',
    { class: 'who' + (ui.fw.size ? ' act' : ''), role: 'group', 'aria-label': 'Show work by' },
    GROUPS.filter(
      ([g]) => g === 'you' || Object.keys(WHO).some((k) => WHO[k][2] === g && (ui.fw.has(k) || busy(k)))
    ).map(([g], i) => [
      i > 0 && h('i'),
      Object.keys(WHO)
        .filter((k) => WHO[k][2] === g && (k === 'you' || ui.fw.has(k) || busy(k)))
        .slice(0, 8)
        .map((k) =>
          h(
            'button',
            { 'aria-label': nm(k), 'aria-pressed': String(ui.fw.has(k)), onclick: () => flip(ui.fw, k) },
            av(k, 1)
          )
        )
    ])
  )
const projBtn = () => {
  const l = [...ui.fp]
  return h(
    'button',
    {
      class: 'pj' + (l.length ? ' act' : ''),
      'aria-label': 'Filter by project',
      onclick: (v) => projPop(v.currentTarget)
    },
    l.map((k) => h('s', { style: `--c:${CAL[k][1]}` })),
    !l.length ? 'All projects' : l.length === 1 ? CAL[l[0]][0] : `${l.length} projects`,
    I('l', 13)
  )
}
const filters = () => h('div', { class: 'flt' }, whoBar(), projBtn())
const busy = (k) => S.ev.some((e) => e.who === k && e.e >= TODAY - 30)
const pRow = (k) =>
  h(
    'button',
    {
      class: 'chk',
      'aria-pressed': String(ui.fp.has(k)),
      style: `--c:${CAL[k][1]}`,
      onclick: () => flip(ui.fp, k)
    },
    h('span', { class: 'dt' }),
    h('span', { class: 'sp' }, CAL[k][0]),
    ui.fp.has(k) && I('ok', 14),
    h('span', { class: 'cnt', title: 'Items ahead' }, String(ahead(null, k).length))
  )
const wRow = (k) =>
  h(
    'button',
    { class: 'chk', 'aria-pressed': String(ui.fw.has(k)), onclick: () => flip(ui.fw, k) },
    av(k, 1),
    h('span', { class: 'sp' }, nm(k)),
    ui.fw.has(k) && I('ok', 14),
    h('span', { class: 'cnt', title: 'Items ahead' }, String(ahead(k).length))
  )
const projPop = (an) => {
  pop(
    an,
    'Projects',
    h('div', { class: 'ph' }, 'Projects'),
    h('div', { style: 'margin:0 -6px' }, PROJ.map(pRow)),
    ui.fp.size > 0 &&
      h(
        'div',
        { class: 'ac' },
        h(
          'button',
          {
            class: 'b2',
            onclick: () => {
              ui.fp.clear()
              closePop()
              render()
            }
          },
          'All projects'
        )
      )
  )
  $('#pop').dataset.k = 'proj'
}
function summary() {
  if (!on()) return h('div', { id: 'sum' })
  const l = S.ev
      .filter((e) => hit(e) && e.kind !== 'holiday' && e.kind !== 'period' && !e.done && e.e >= TODAY)
      .sort((a, b) => a.s - b.s),
    n = l.find((e) => e.s >= TODAY) || l[0],
    name = [[...ui.fw].map(nm).join(', '), [...ui.fp].map((k) => CAL[k][0]).join(', ')]
      .filter(Boolean)
      .join(' in ')
  return h(
    'div',
    { id: 'sum', role: 'status' },
    h('span', {}, name + ': ' + (l.length ? l.length + ' ahead' : 'nothing ahead')),
    n &&
      h(
        'button',
        {
          title: full(n),
          onclick: () => {
            if (ui.mode === 'panel') {
              ui.at = n.s
              return render()
            }
            go(ui.view, n.s)
          }
        },
        'Next ' + F(n.s)
      ),
    h('button', { onclick: clearF }, 'Clear')
  )
}
function sidebar() {
  const m0 = ui.mini ?? first(yr(ui.at), mo(ui.at)),
    step = (k) => {
      ui.mini = first(yr(m0), mo(m0) + k)
      render()
    }
  return h(
    'aside',
    { id: 'side' },
    h(
      'div',
      {},
      h(
        'h2',
        {},
        'Projects',
        !readOnly() &&
          h(
            'button',
            {
              class: 'add',
              'aria-label': 'New project',
              title: 'New project',
              onclick: (v) => projEdit(null, v.currentTarget)
            },
            I('plus', 14)
          )
      ),
      PROJ.map((k) =>
        h(
          'div',
          { class: 'pr' },
          pRow(k),
          !readOnly() &&
            h(
              'button',
              {
                class: 'ed',
                'aria-label': 'Edit ' + CAL[k][0],
                title: 'Edit',
                onclick: (v) => projEdit(k, v.currentTarget)
              },
              I('more', 15)
            )
        )
      )
    ),
    GROUPS.map(([g, t]) => {
      const l = Object.keys(WHO).filter((k) => WHO[k][2] === g)
      return l.length > 0 && h('div', {}, g !== 'you' && h('h2', {}, t), l.map(wRow))
    }),
    !readOnly() &&
      h(
        'div',
        {},
        h(
          'label',
          { class: 'chk' },
          h('span', { class: 'sp' }, 'Holidays'),
          h(
            'select',
            {
              class: 'pick',
              'aria-label': 'Holidays',
              onchange: (v) => {
                snap()
                S.settings.holidays = v.target.value
                v.target.blur()
                render()
              }
            },
            Object.entries(REGIONS).map(([k, r]) =>
              h('option', { value: k, selected: k === S.settings.holidays }, r.name)
            )
          )
        ),
        h(
          'div',
          { class: 'chk' },
          h('span', { class: 'sp' }, 'Notify me of requests'),
          h('button', {
            class: 'swt',
            style: '--c:var(--focus)',
            role: 'switch',
            'aria-label': 'Notify me of requests',
            'aria-checked': String(S.settings.notify),
            onclick: () => {
              snap()
              S.settings.notify = !S.settings.notify
              render()
            }
          })
        ),
        apple.available && !sample && appleRow()
      ),
    h(
      'div',
      { id: 'mini' },
      h(
        'div',
        { class: 'mh' },
        h('span', { class: 'sp' }, `${MN[mo(m0)]} ${yr(m0)}`),
        h('button', { class: 'rd', 'aria-label': 'Previous month', onclick: () => step(-1) }, I('l', 13)),
        h('button', { class: 'rd', 'aria-label': 'Next month', onclick: () => step(1) }, I('r', 13))
      ),
      mini(yr(m0), mo(m0), (d) => {
        ui.mini = null
        go(ui.view === 'year' ? 'month' : ui.view, d)
      })
    )
  )
}
/* Apple Calendar, on a Mac only: the worker does the copying and says how it went */
let apple = { available: false }
const APPLE_BAD = {
  denied: 'Orca may not use Calendar. Allow full access in System Settings, Privacy & Security, Calendars.',
  'no-place': 'This Mac has no iCloud or local calendars. Turn on iCloud Calendar in System Settings.'
}
const appleRow = () => {
  const on = S.settings.apple === 'on'
  return h(
    'div',
    { class: 'apr' },
    h(
      'div',
      { class: 'chk' },
      h('span', { class: 'sp' }, 'Show in Apple Calendar'),
      h('button', {
        class: 'swt',
        style: '--c:var(--focus)',
        role: 'switch',
        'aria-label': 'Show in Apple Calendar',
        'aria-checked': String(on),
        onclick: () => {
          snap()
          S.settings.apple = on ? 'off' : 'on'
          render()
        }
      })
    ),
    apple.state === 'error'
      ? h(
          'div',
          { class: 'apl', role: 'status' },
          APPLE_BAD[apple.reason] ?? 'Could not copy. ' + (apple.message ?? ''),
          ' ',
          h('button', { onclick: () => orca.plugin.request('apple.retry').catch(() => {}) }, 'Try again')
        )
      : h(
          'div',
          { class: 'mut apl', role: 'status' },
          !on
            ? 'Adds a separate calendar. Uses iCloud if this Mac does.'
            : apple.state === 'ok'
              ? `Up to date in “Agent Calendar”${apple.place ? ' (' + apple.place + ')' : ''}. Edit here, not there.`
              : 'Copying…'
        )
  )
}
function appleNews(next) {
  apple = next
  if (ui.ready && (ui.side || ui.mode === 'panel') && !dragging && !before && $('#pop').hidden) render()
}
function drawMsg() {
  $('#busy')?.remove()
  const m = ui.msg,
    p = $('main') || $('#app')
  if (m && p)
    p.append(
      h(
        'div',
        { id: 'busy', role: 'status', style: p.id === 'app' ? 'position:fixed;bottom:14px' : '' },
        m.by && av(m.by, 1),
        h('span', {}, m.m),
        m.u && h('button', { onclick: m.u === 'all' ? clearF : doUndo }, m.u === 'all' ? 'Show all' : 'Undo')
      )
    )
}
const rows = (list, pick) =>
  list.map((e) => {
    const r = h(
      'div',
      {
        role: 'button',
        tabIndex: 0,
        class: 'row' + (e.done ? ' done' : '') + (e.ctx ? ' ctx' : ''),
        style: col(e),
        onclick: (v) => {
          if (pick) return pick(e)
          // The press that closed this item's popover must not open it again.
          if (!v.detail || ui.shut !== e.id) evPop(get(e.id), v.currentTarget)
        },
        onkeydown: (k) => {
          if (k.key === 'Enter' && k.target === r) r.click()
        }
      },
      e.who === 'you' ? ring(e) : h('i'),
      h('span', { class: 'tx' }, full(e)),
      h(
        'span',
        { class: 'mut' },
        pick ? `${da(e.s)} ${ms(e.s)}` : e.t != null ? T(e.t) : e.e > e.s ? `to ${da(e.e)} ${ms(e.e)}` : ''
      ),
      e.who && e.who !== 'you' && av(e.who)
    )
    return r
  })
function panel(A) {
  const a = ui.at,
    list = vis().filter((e) => !e.ghost),
    mv = (k) => {
      ui.at = first(yr(a), mo(a) + k)
      render()
    }
  const P = h(
      'div',
      { id: 'panel' },
      h(
        'div',
        { class: 'top' },
        h('h1', {}, MN[mo(a)] + ' ', h('span', {}, String(yr(a)))),
        h(
          'div',
          { class: 'gl' },
          inboxBtn(),
          h(
            'button',
            { 'aria-label': 'Quick add', title: 'Quick add', onclick: (v) => quick(v.currentTarget) },
            I('plus', 19)
          ),
          !sample &&
            h(
              'button',
              {
                'aria-label': 'Open the full calendar',
                title: 'Open the full calendar',
                onclick: () =>
                  orca.plugin
                    .request('calendar.open')
                    .catch((e) => say('Could not open the full calendar. ' + e.message))
              },
              I('full', 17)
            )
        ),
        h('button', { class: 'rd', 'aria-label': 'Previous month', onclick: () => mv(-1) }, I('l', 14)),
        h('button', { class: 'rd', 'aria-label': 'Next month', onclick: () => mv(1) }, I('r', 14))
      ),
      mini(
        yr(a),
        mo(a),
        (d) => {
          ui.at = d
          render()
        },
        a === TODAY ? null : a
      ),
      filters(),
      on() && summary(),
      S.prop.map(card)
    ),
    ag = h('div', { class: 'ag' })
  let n = 0
  for (let d = a; d < a + 40 && n < 7; d++) {
    const l = list
      .filter((e) => e.s === d || (d === a && e.s < d && e.e >= d))
      .sort((x, y) => rank(x) - rank(y))
    if (!l.length) continue
    n++
    ag.append(
      h(
        'h3',
        { class: d === TODAY ? 't' : '' },
        (d === TODAY ? 'Today, ' : d === TODAY + 1 ? 'Tomorrow, ' : '') + F(d)
      ),
      ...rows(l)
    )
  }
  P.append(hasWork() ? ag : welcome())
  if (apple.available && !sample) P.append(appleRow())
  if (sample) P.prepend(sampleBar())
  A.append(P)
  drawMsg()
}

/* popovers */
function closePop() {
  const p = $('#pop')
  if (p.contains(document.activeElement)) document.activeElement.blur()
  setTimeout(settle)
  p.hidden = true
  p.textContent = ''
  ui.sel = null
  $$('.sel').forEach((x) => x.classList.remove('sel'))
}
function pop(an, label, ...k) {
  const p = $('#pop'),
    r = (an || $('#app')).getBoundingClientRect()
  p.hidden = true
  p.dataset.k = ''
  p.textContent = ''
  p.append(h('div', { class: 'in' }, ...k))
  p.setAttribute('aria-label', label)
  p.hidden = false
  const w = p.offsetWidth,
    H = p.offsetHeight,
    wide = r.width > 420
  let x,
    y = r.top + r.height / 2 - H / 3
  if (!wide && r.right + w + 10 < innerWidth) x = r.right + 8
  else if (!wide && r.left - w - 10 > 0 && r.top > 90) x = r.left - w - 8
  else {
    x = Math.min(innerWidth - w - 10, Math.max(10, r.left))
    y = r.bottom + 8
    if (y + H > innerHeight - 10 && r.top - H - 8 > 8) y = r.top - H - 8
  }
  if (r.top < 90) ((y = r.bottom + 8), (x = Math.max(10, Math.min(innerWidth - w - 10, r.left))))
  p.style.left = x + 'px'
  p.style.top = Math.max(10, Math.min(innerHeight - H - 10, y)) + 'px'
}
function evPop(old, an, focus) {
  const e = old && get(old.id) // a save replaces every item object, so always work on the current one
  if (!e) return
  const mark1 = () => {
    ui.sel = e.id
    $$('.sel').forEach((x) => x.classList.remove('sel'))
    $$(`[data-id="${e.id}"]`).forEach((x) => x.classList.add('sel'))
  }
  const up = (f) => {
      snap()
      f()
      render()
      evPop(e, find(e.id) || $('#app'))
    },
    c = CAL[e.cal]
  if (e.kind === 'holiday')
    return pop(
      an,
      e.title,
      h('div', { class: 'tl' }, h('span', { class: 'ti' }, e.title)),
      h('div', { class: 'mut', style: 'margin-top:4px' }, R(e.s, e.e))
    )
  const steps =
    e.kind === 'release' ? S.ev.filter((x) => x.rel === e.rel && x !== e).sort((a, b) => a.s - b.s) : []
  const stepRows = steps.map((x) =>
    h(
      'button',
      {
        class: 'st',
        style: col(x),
        onclick: () => {
          closePop()
          if (ui.view === 'plan' && ui.mode === 'full') {
            ui.open.add(x.rel)
            render()
          }
          if (ui.mode === 'full' && !find(x.id)?.isConnected) go(ui.view, x.s)
          else find(x.id)?.scrollIntoView({ block: 'nearest' })
          evPop(x, find(x.id))
        }
      },
      x.who === 'you'
        ? h('span', { class: 'tk' + (x.done ? ' on' : '') }, I('ok', 9))
        : x.who
          ? av(x.who)
          : h('span'),
      h('span', {}, x.title.replace(' ' + e.title, '')),
      h('span', { class: 'mut' }, F(x.s))
    )
  )
  if (readOnly()) {
    pop(
      an,
      e.title,
      h(
        'div',
        { class: 'tl', style: col(e) },
        h('span', { class: 'ti' }, e.title),
        h('span', { class: 'sw' }, h('i'), c[0])
      ),
      h(
        'div',
        { class: 'r' },
        I('clock'),
        h(
          'div',
          { style: 'flex:1' },
          e.t == null
            ? R(e.s, e.e)
            : `${F(e.s)}, ${T(e.t)} to ${T(Math.min(1439, e.t + e.d))}`
        )
      ),
      e.kind === 'release' && [
        h(
          'div',
          { class: 'r' },
          I('up'),
          h(
            'span',
            { class: 'sp' },
            e.review
              ? `Review takes ${e.review} working ${e.review === 1 ? 'day' : 'days'}`
              : 'No review'
          )
        ),
        e.due != null &&
          h(
            'div',
            { class: 'r' },
            I('flag'),
            h(
              'span',
              { class: 'sp' + (late(e) ? ' late' : '') },
              'Due ' + F(e.due) + (late(e) > 0 ? `, ${dayN(late(e))} late` : '')
            )
          )
      ],
      e.kind !== 'release' &&
        e.who &&
        h('div', { class: 'r' }, I('who'), av(e.who, 1), h('span', {}, nm(e.who))),
      e.note && h('div', { class: 'r a' }, I('note'), h('div', { class: 'ron' }, e.note)),
      e.kind === 'release' &&
        steps.length > 0 &&
        h(
          'div',
          { class: 'r', style: 'display:block;padding:9px 0' },
          h('div', { class: 'ph' }, 'Steps'),
          stepRows
        ),
      e.by &&
        h(
          'div',
          { class: 'ft' },
          h('span', { class: 'mut sp' }, 'Added by ' + (e.by === 'you' ? 'you' : nm(e.by)))
        )
    )
    mark1()
    return
  }
  const ti = h('input', {
    class: 'ti',
    'aria-label': 'Title',
    value: e.title,
    onchange: (v) => up(() => (e.title = v.target.value || 'Untitled'))
  })
  const dt1 = (k, l) =>
    h('input', {
      type: 'date',
      'aria-label': l,
      value: iso(e[k]),
      onclick: (v) => {
        try {
          v.target.showPicker()
        } catch {}
      },
      onchange: (v) => {
        if (!v.target.value) return
        const d = D(v.target.value)
        up(() => {
          if (k === 's') say(place(e, d, d + e.e - e.s), 1)
          else e.e = Math.max(e.s, d)
        })
      }
    })
  const tm1 = (m, l, f) =>
    h('input', {
      type: 'time',
      'aria-label': l,
      value: T(m),
      onchange: (v) => {
        const [a, b] = v.target.value.split(':')
        if (b) up(() => f(a * 60 + +b))
      }
    })
  pop(
    an,
    e.title,
    h(
      'div',
      { class: 'tl', style: col(e) },
      ti,
      h(
        'label',
        { class: 'sw', title: 'Calendar' },
        h('i'),
        c[0],
        h(
          'select',
          { 'aria-label': 'Calendar', onchange: (v) => up(() => (e.cal = v.target.value)) },
          Object.entries(CAL)
            .filter((x) => x[0] !== 'holiday')
            .map(([k, v]) => h('option', { value: k, selected: k === e.cal }, v[0]))
        )
      )
    ),
    h(
      'div',
      { class: 'r' },
      I('clock'),
      h(
        'div',
        { style: 'flex:1' },
        dt1('s', 'Starts'),
        e.t == null
          ? [h('span', { class: 'mut' }, 'to'), dt1('e', 'Ends')]
          : [
              tm1(e.t, 'Start time', (m) => (e.t = m)),
              h('span', { class: 'mut' }, 'to'),
              tm1(Math.min(1439, e.t + e.d), 'End time', (m) => (e.d = Math.max(15, m - e.t)))
            ]
      )
    ),
    e.kind === 'release' && [
      h(
        'div',
        { class: 'r' },
        I('up'),
        h(
          'label',
          { class: 'sp' },
          'Review takes ',
          h('input', {
            class: 'nu',
            type: 'number',
            min: 0,
            max: 60,
            'aria-label': 'Working days for review',
            value: e.review,
            onchange: (v) =>
              up(() => {
                e.review = Math.max(0, Math.min(60, Math.round(+v.target.value) || 0))
                e.e = answer(e, e.s)
                S.ev.forEach((x) => {
                  if (x.rel === e.rel && x.role === 'publish' && !x.done) x.s = x.e = e.e
                })
              })
          }),
          e.review === 1 ? ' working day' : ' working days'
        )
      ),
      h(
        'div',
        { class: 'r' },
        I('flag'),
        h(
          'label',
          { class: 'sp' + (late(e) ? ' late' : '') },
          'Due ',
          h('input', {
            type: 'date',
            'aria-label': 'Due',
            value: e.due == null ? '' : iso(e.due),
            onclick: (v) => {
              try {
                v.target.showPicker()
              } catch {}
            },
            onchange: (v) => up(() => (e.due = v.target.value ? D(v.target.value) : null))
          }),
          late(e) > 0 && dayN(late(e)) + ' late'
        )
      )
    ],
    e.kind !== 'release' &&
      h(
        'div',
        { class: 'r a' },
        I('who'),
        h(
          'div',
          {},
          h(
            'div',
            { class: 'ppl' },
            Object.keys(WHO).map((k) =>
              h(
                'button',
                {
                  'aria-label': WHO[k][0],
                  title: nm(k),
                  'aria-pressed': String(e.who === k),
                  onclick: () => up(() => (e.who = e.who === k ? null : k))
                },
                av(k, 1)
              )
            )
          ),
          h('span', { class: 'mut' }, e.who ? nm(e.who) : 'Nobody')
        )
      ),
    h(
      'div',
      { class: 'r', style: col(e) },
      I('hl'),
      h('span', { class: 'sp' }, 'Highlight these days'),
      h('button', {
        class: 'swt',
        role: 'switch',
        'aria-label': 'Highlight these days',
        'aria-checked': String(e.hl),
        onclick: () => up(() => (e.hl = !e.hl))
      })
    ),
    h(
      'div',
      { class: 'r a' },
      I('note'),
      h('textarea', {
        rows: 1,
        placeholder: 'Add a note',
        'aria-label': 'Note',
        value: e.note,
        onchange: (v) => up(() => (e.note = v.target.value))
      })
    ),
    e.kind === 'release' &&
      h(
        'div',
        { class: 'r', style: 'display:block;padding:9px 0' },
        h(
          'div',
          { class: 'ph' },
          'Steps move with the release',
          h(
            'button',
            {
              class: 'add',
              'aria-label': 'Add a step',
              title: 'Add a step',
              onclick: () => {
                snap()
                const x = mk({ cal: e.cal, rel: e.rel, title: 'Step ' + e.title, s: e.s, who: 'you' })
                S.ev.push(x)
                log('you', 'added a step to ' + e.title)
                ui.open.add(e.rel)
                render()
                evPop(x, find(x.id) || $('#head'), 1)
              }
            },
            I('plus', 14)
          )
        ),
        stepRows
      ),
    h(
      'div',
      { class: 'ft' },
      h('span', { class: 'mut sp' }, e.by ? 'Added by ' + (e.by === 'you' ? 'you' : nm(e.by)) : ''),
      h('button', { class: 'del', onclick: () => del(e) }, 'Delete')
    )
  )
  mark1()
  if (focus) {
    ti.focus()
    ti.select()
  }
}
/* Accept and Decline send what you wrote along; Reply sends only the words and leaves the dates. */
function answerRow(p) {
  const writing = drafts[p.id] != null,
    reply = h(
      'button',
      {
        class: 'b2',
        onclick: () => {
          if (writing) return respond(p, 'replied')
          drafts[p.id] = ''
          const next = answerRow(p)
          row.replaceWith(next)
          const pop = $('#pop')
          pop.style.top = Math.max(10, Math.min(pop.offsetTop, innerHeight - pop.offsetHeight - 10)) + 'px'
          next.scrollIntoView({ block: 'nearest' })
          next.querySelector('textarea').focus()
        }
      },
      writing ? 'Only reply' : 'Reply…'
    ),
    check = () => (reply.disabled = writing && !drafts[p.id].trim()),
    row = h(
      'div',
      {},
      writing &&
        h('textarea', {
          class: 'fld',
          rows: 2,
          maxLength: 1000,
          placeholder: 'Sent with your answer',
          'aria-label': 'Reply to ' + nm(p.by),
          value: drafts[p.id],
          oninput: (v) => {
            drafts[p.id] = v.target.value
            check()
          }
        }),
      h(
        'div',
        { class: 'ac' },
        h('button', { class: 'b1', onclick: () => respond(p, 'accepted') }, 'Accept'),
        h('button', { class: 'b2', onclick: () => respond(p, 'declined') }, 'Decline'),
        reply
      )
    )
  check()
  return row
}
const card = (p) =>
  h(
    'div',
    { class: 'ask' },
    h('h4', {}, av(p.by, 1), nm(p.by)),
    h('p', {}, p.title),
    p.moves.map((m) => {
      const e = get(m.id)
      return (
        e &&
        h(
          'div',
          { class: 'mv' },
          h(
            'span',
            {},
            e.kind === 'release'
              ? e.review
                ? 'Answer by'
                : 'Release'
              : e.rel
                ? e.title.replace(' ' + (get(e.rel)?.title ?? ''), '')
                : e.title
          ),
          h('s', {}, e.kind === 'release' ? F(e.e) : R(e.s, e.e)),
          h('b', {}, e.kind === 'release' ? F(m.e) : R(m.s, m.e))
        )
      )
    }),
    p.why && h('p', { class: 'mut', style: 'margin-top:9px' }, p.why),
    !readOnly() && answerRow(p)
  )
const propPop = (p, an) => p && pop(an, 'Request', card(p))
function undEl(u) {
  let moved = false
  const el = h(
    'button',
    {
      class: 'und',
      style: `--c:${CAL[u.cal][1]}`,
      onclick: () => {
        if (!moved) undPop(u, $('#inb'))
      }
    },
    h(
      'span',
      {},
      h('b', {}, u.name),
      h('small', {}, [CAL[u.cal][0], u.who && u.who !== 'you' && nm(u.who)].filter(Boolean).join(', '))
    )
  )
  el.onpointerdown = (v) => {
    if (readOnly() || v.button) return
    moved = false
    let d
    const c = CAL[u.cal][1]
    track(
      v,
      (q) => {
        moved = true
        fly(el.isConnected ? el : $('#inb'), q, c, u.name)
        const k = cellAt(q)
        d = k?.d
        d != null ? mark(d, rules.addWorkdays(d, u.reviewDays || 0), c) : mark(1, 0)
      },
      (on) => {
        if (!on) return
        mark(1, 0)
        if (d != null) putUndated(u, d)
      }
    )
  }
  return el
}
const inbox = (an) =>
  pop(
    an,
    'Inbox',
    S.prop.length > 0 && [
      h('div', { class: 'ph' }, readOnly() ? 'Waiting for answer' : 'Waiting for your answer'),
      S.prop.map(card)
    ],
    S.und.length > 0 &&
      h(
        'div',
        { class: S.prop.length ? 'sec' : '' },
        h('div', { class: 'ph' }, readOnly() ? 'No date yet' : 'No date yet, drag onto a day'),
        S.und.map(undEl)
      ),
    !count() && h('div', { class: 'mut' }, readOnly() ? 'Nothing is waiting.' : 'Nothing is waiting for you.'),
    S.log.length > 0 &&
      h(
        'div',
        { class: 'sec' },
        h('div', { class: 'ph' }, 'Recent changes'),
        S.log
          .slice(0, 8)
          .map((l) =>
            h(
              'div',
              { class: 'lg' },
              av(l.by),
              h('span', {}, (l.by === 'you' ? 'You' : nm(l.by)) + ' ' + l.text)
            )
          )
      )
  )
const dayPop = (d, an) =>
  pop(
    an,
    F(d),
    h('div', { class: 'tl', style: 'margin-bottom:8px' }, h('span', { class: 'ti' }, F(d))),
    rows(
      vis()
        .filter((e) => !e.ghost && d >= e.s && d <= e.e)
        .sort((x, y) => rank(x) - rank(y))
    )
  )
function undPop(u, an) {
  if (readOnly())
    return pop(
      an,
      u.name,
      h('div', { class: 'tl' }, h('span', { class: 'ti' }, u.name)),
      u.note && h('p', { class: 'mut', style: 'margin:5px 0 0' }, u.note)
    )
  const i = h('input', { class: 'fld', type: 'date', value: iso(TODAY), 'aria-label': 'Day' })
  pop(
    an,
    u.name,
    h('div', { class: 'tl' }, h('span', { class: 'ti' }, u.name)),
    h('p', { class: 'mut', style: 'margin:5px 0 11px' }, u.note || 'Pick a day for it.'),
    i,
    h(
      'div',
      { class: 'ac' },
      h(
        'button',
        {
          class: 'b2',
          onclick: () => {
            snap()
            delete S.undated[u.id]
            derive()
            log('you', 'deleted ' + u.name)
            closePop()
            render()
            say('Deleted ' + u.name, 1)
          }
        },
        'Delete'
      ),
      h(
        'button',
        {
          class: 'b1',
          onclick: () => {
            if (i.value) {
              closePop()
              putUndated(u, D(i.value))
            }
          }
        },
        'Add'
      )
    )
  )
}
function search(an) {
  const o = h('div', { style: 'margin:8px -8px 0' }),
    i = h('input', {
      class: 'fld',
      placeholder: 'Search',
      'aria-label': 'Search',
      oninput: () => {
        const q = i.value.trim().toLowerCase()
        o.textContent = ''
        if (!q) return
        const l = S.ev
          .filter((e) =>
            (full(e) + ' ' + (e.who ? nm(e.who) : '') + ' ' + (CAL[e.cal]?.[0] ?? '') + ' ' + e.note)
              .toLowerCase()
              .includes(q)
          )
          .sort((a, b) => a.s - b.s)
        o.append(
          ...(l.length
            ? rows(l.slice(0, 9), (e) => {
                if (!hit(e) && e.kind !== 'holiday') {
                  ui.fw.clear()
                  ui.fp.clear()
                }
                if (ui.mode === 'panel') {
                  closePop()
                  ui.at = e.s
                  return render()
                }
                go('month', e.s)
                ui.fresh.add(e.id)
                render()
                ui.fresh.clear()
                $('#scr').scrollTop = clampRow(rowOf(e.s)) * ui.H
              })
            : [h('div', { class: 'mut', style: 'padding:4px 8px' }, 'No results')])
        )
      }
    })
  pop(an, 'Search', i, o)
  i.focus()
}
function parse(s) {
  let d = TODAY,
    t = null,
    m
  const cut = (r) => {
    m = s.match(r)
    if (m) s = s.replace(m[0], ' ')
    return m
  }
  if (cut(/\b(?:at )?(\d{1,2})(?::(\d\d))? ?(am|pm)\b/i))
    t = ((m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + +(m[2] || 0)
  else if (cut(/\b(?:at )?([01]?\d|2[0-3]):([0-5]\d)\b/)) t = m[1] * 60 + +m[2]
  if (cut(/\b(?:on )?(\d{1,2}) (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i)) {
    const k = MN.findIndex((x) => x.toLowerCase().startsWith(m[2].toLowerCase()))
    const y = yr(TODAY)
    d = first(y, k) + +m[1] - 1
    if (d < TODAY) d = first(y + 1, k) + +m[1] - 1
  } else if (cut(/\btomorrow\b/i)) d = TODAY + 1
  else if (cut(/\btoday\b/i));
  else if (cut(/\b(?:on |next )?(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/i)) {
    const k = WN.findIndex((x) => x.toLowerCase() === m[1].toLowerCase())
    d = TODAY + ((k - dow(TODAY) + 7) % 7 || 7)
  }
  return { d, t, title: s.replace(/\s+/g, ' ').trim() || 'New event' }
}
function quick(an) {
  const hint = 'Type what and when, then press Return.',
    o = h('div', { class: 'mut', style: 'margin:9px 2px 0' }, hint),
    i = h('input', {
      class: 'fld',
      'aria-label': 'Quick add',
      placeholder: 'Record video tomorrow at 3pm',
      oninput: () => {
        const p = parse(i.value)
        o.textContent = i.value ? `${p.title}, ${F(p.d)}${p.t != null ? ' at ' + T(p.t) : ', all day'}` : hint
      },
      onkeydown: (k) => {
        if (k.key === 'Enter' && !k.isComposing && i.value.trim()) {
          const p = parse(i.value)
          closePop()
          ui.at = p.d
          if (rowOf(p.d) < 1 || rowOf(p.d) > WEEKS - 7) {
            fitTo(p.d)
            ui.px = p.d - 3 - W0
            ui.row = rowOf(p.d)
          }
          if (ui.view === 'plan' && (p.d - W0 < ui.px || p.d - W0 > ui.px + 20))
            ui.px = Math.max(0, p.d - 3 - W0)
          const r = rowOf(p.d)
          if (r < ui.row || r > ui.row + 4) ui.row = clampRow(r)
          create(p.d, p.d, p.t, 60, p.title)
        }
      }
    })
  pop(
    an,
    'Quick add',
    i,
    o,
    h('div', { class: 'ac' }, h('button', { class: 'b2', onclick: () => newRelease(an) }, 'New release'))
  )
  i.focus()
}

/* projects and releases */
function newRelease(an, cal) {
  const day = (l, v) => h('input', { class: 'fld', type: 'date', 'aria-label': l, value: v }),
    name = h('input', { class: 'fld', 'aria-label': 'Name', placeholder: 'Atlas 2.1' }),
    s = day('Submit day', iso(TODAY + 7)),
    due = day('Due', ''),
    n = h('input', {
      class: 'fld',
      type: 'number',
      min: 0,
      max: 60,
      value: 3,
      'aria-label': 'Working days for review'
    }),
    pr = h(
      'select',
      { class: 'fld', 'aria-label': 'Project' },
      PROJ.map((k) => h('option', { value: k, selected: k === (cal || [...ui.fp][0]) }, CAL[k][0]))
    ),
    row = (l, x) => h('label', { class: 'fr' }, h('span', {}, l), x)
  pop(
    an.isConnected ? an : $('#head') || $('#panel'),
    'New release',
    h('div', { class: 'tl', style: 'margin-bottom:10px' }, h('span', { class: 'ti' }, 'New release')),
    row('Name', name),
    row('Project', pr),
    row('Submit day', s),
    row('Review, in working days', n),
    row('Due, if any', due),
    h(
      'div',
      { class: 'ac' },
      h(
        'button',
        {
          class: 'b1',
          onclick: () => {
            const t = name.value.trim()
            if (!t || !s.value) return name.focus()
            snap()
            const d = D(s.value),
              id = addRelease(
                pr.value,
                t,
                d,
                Math.max(0, Math.min(60, Math.round(+n.value) || 0)),
                due.value ? D(due.value) : null
              )
            log('you', 'added the release ' + t)
            ui.open.add(id)
            closePop()
            if (ui.mode === 'panel') {
              ui.at = d
              render()
            } else {
              render()
              go(ui.view, d)
            }
            say('Added ' + t, 1)
          }
        },
        'Add release'
      )
    )
  )
  name.focus()
}
function projEdit(k, an) {
  let c = k
    ? CAL[k][1]
    : PALETTE.find((x) => !PROJ.some((p) => CAL[p][1] === x)) || PALETTE[PROJ.length % PALETTE.length]
  const n = h('input', {
      class: 'fld',
      'aria-label': 'Project name',
      placeholder: 'Project name',
      value: k ? CAL[k][0] : ''
    }),
    used = k && (S.ev.some((e) => e.cal === k) || S.und.some((u) => u.cal === k)),
    sw = h(
      'div',
      { class: 'cs' },
      PALETTE.map((x) =>
        h('button', {
          style: `--c:${x}`,
          'aria-label': 'Colour ' + x,
          'aria-pressed': String(x === c),
          onclick: (v) => {
            c = x
            ;[...sw.children].forEach((b) => b.setAttribute('aria-pressed', b === v.currentTarget))
          }
        })
      )
    ),
    ok = () => {
      const t = n.value.trim()
      if (!t) return n.focus()
      snap()
      const id = k || newId('p')
      S.projects[id] = { name: t, color: c }
      names()
      closePop()
      render()
    }
  n.onkeydown = (v) => {
    if (v.key === 'Enter' && !v.isComposing) ok()
  }
  pop(
    an,
    k ? 'Edit project' : 'New project',
    n,
    sw,
    h(
      'div',
      { class: 'ac' },
      h('button', { class: 'b1', onclick: ok }, k ? 'Save' : 'Add'),
      k &&
        k !== 'plan' &&
        !used &&
        h(
          'button',
          {
            class: 'b2',
            onclick: () => {
              snap()
              delete S.projects[k]
              ui.fp.delete(k)
              names()
              closePop()
              render()
            }
          },
          'Delete'
        )
    ),
    used && k !== 'plan'
      ? h('p', { class: 'mut', style: 'margin:10px 0 0' }, 'To delete it, first move or delete its items.')
      : null
  )
  n.focus()
}

/* first use */
const hasWork = () => S.ev.some((e) => e.kind !== 'holiday') || S.und.length > 0 || !ui.ready
const welcome = () =>
  readOnly()
    ? h(
        'div',
        { id: 'hi' },
        h('h2', {}, 'Nothing planned yet'),
        h('p', { class: 'mut' }, `Agents on ${remote.name} have not added anything to this calendar yet.`)
      )
    : h(
        'div',
        { id: 'hi' },
        h('h2', {}, 'Nothing planned yet'),
        h('p', {}, 'Add something here, or ask an agent: “Add your plan for next week to the calendar.”'),
        h(
          'p',
          { class: 'mut' },
          'Agents Orca starts from now on can use it. For a bot, also turn on \u201cYour MCP servers\u201d in its tools settings.'
        ),
        h(
          'div',
          { class: 'ac' },
          h('button', { class: 'b1', onclick: (v) => quick(v.currentTarget) }, 'Add something'),
          h('button', { class: 'b2', onclick: (v) => newRelease(v.currentTarget) }, 'New release'),
          h('button', { class: 'b2', onclick: startSample }, 'See an example')
        )
      )
const sampleBar = () =>
  h(
    'div',
    { id: 'eg', role: 'status' },
    h('span', {}, 'This is an example. Nothing here is saved.'),
    !!globalThis.orca &&
      h(
        'button',
        {
          onclick: () => {
            sample = false
            undo = []
            ui.ready = false
            closePop()
            load()
          }
        },
        'Close example'
      )
  )
const remoteBar = () =>
  h(
    'div',
    { id: 'eg', role: 'status' },
    h('span', {}, `Viewing ${remote.name} — Read-only.`),
    !!globalThis.orca?.plugin &&
      h(
        'button',
        {
          onclick: () =>
            orca.plugin
              .request('calendar.open', 'local')
              .catch((e) => say('Could not open the local calendar. ' + (e.message || '')))
        },
        'Open local calendar'
      )
  )
async function refreshPlaces() {
  if (!globalThis.orca?.plugin) return null
  const got = await orca.plugin.request('calendar.places').catch(() => null)
  if (got?.places) places = got.places
  return got
}
function placesPop(an) {
  const openPlace = (p) => {
    closePop()
    orca.plugin
      .request('calendar.open', p.local ? 'local' : { workspaceId: p.id })
      .catch((e) => say('Could not open that calendar. ' + (e.message || '')))
  }
  const list = places.length ? places : [{ id: 'local', name: 'This Mac', local: true }]
  pop(
    an,
    'Calendars',
    h('div', { class: 'ph' }, 'Orca instances'),
    h(
      'div',
      { style: 'margin:0 -6px' },
      list.map((p) => {
        const active = p.local ? !remote : Boolean(remote && remote.name === p.name)
        return h(
          'button',
          {
            class: 'chk',
            'aria-pressed': String(active),
            onclick: () => openPlace(p)
          },
          I(p.local ? 'cal' : 'globe', 15),
          h('span', { class: 'sp' }, p.name),
          !p.local && h('span', { class: 'cnt' }, 'read-only'),
          active && I('ok', 14)
        )
      })
    )
  )
}
const placesBtn = () =>
  !sample &&
  !!globalThis.orca?.plugin &&
  (places.length > 1 || Boolean(remote)) &&
  h(
    'button',
    {
      class: 'gl pl',
      'aria-label': 'Switch calendar',
      title: 'Switch Orca instance calendar',
      onclick: async (v) => {
        const btn = v.currentTarget
        await refreshPlaces()
        placesPop(btn)
      }
    },
    I(remote ? 'globe' : 'cal', 16),
    h('span', {}, remote ? remote.name : 'This Mac'),
    I('l', 13)
  )
function startSample() {
  sample = true
  undo = []
  closePop()
  start(sampleDoc(TODAY))
}

/* start */
const keep = () => {
  if (!sample)
    try {
      localStorage.view = JSON.stringify({
        view: ui.view,
        look: ui.look,
        dw: ui.dw,
        grp: ui.grp,
        side: ui.side
      })
    } catch {}
}
const clock = () => {
  const d = new Date(),
    day = localToday(d),
    m = d.getHours() * 60 + d.getMinutes()
  if (day === TODAY && m === NOW) return
  const was = TODAY
  NOW = m
  TODAY = day
  if (was !== day || ui.view === 'week' || ui.view === 'day')
    if (ui.ready && !dragging && !before && $('#pop').hidden) render()
}
function start(next) {
  open(next)
  fitTo(TODAY)
  const soon = S.ev
    .filter((e) => e.kind === 'release' && e.state === 'planned' && e.e >= TODAY)
    .sort((a, b) => a.s - b.s)[0]
  ui = {
    view: 'month',
    look: 'blocks',
    dw: 40,
    grp: 'project',
    side: false,
    ...ui,
    ready: true,
    at: TODAY,
    row: rowOf(TODAY),
    px: TODAY - dow(TODAY) - W0,
    py: 0,
    open: new Set(soon ? [soon.rel] : []),
    fw: new Set(),
    fp: new Set(),
    hol: true,
    sel: null,
    msg: null,
    fresh: new Set()
  }
  render()
}
async function load() {
  docSub?.dispose?.()
  docSub = null
  remote = null
  let fromDoc = false
  try {
    const [info, ed] = await Promise.all([
      refreshPlaces(),
      globalThis.orca?.document?.get ? orca.document.get().catch(() => null) : null
    ])
    const localId = info?.host?.id ?? null
    const text = ed?.content?.kind === 'text' ? ed.content.text : null
    if (text != null) {
      fromDoc = true
      const parsed = parsePage(text)
      fromDoc = false
      if (parsed && (!localId || parsed.host?.id !== localId)) {
        remote = {
          id: parsed.host?.id ?? 'remote',
          name: parsed.host?.name || 'Remote calendar'
        }
        start(parsed.doc)
        if (orca.document.onDidChange) {
          docSub = orca.document.onDidChange((nextEd) => {
            if (sample || !remote || nextEd?.content?.kind !== 'text') return
            try {
              const nextParsed = parsePage(nextEd.content.text)
              if (!nextParsed) return
              if (nextParsed.host?.name) remote.name = nextParsed.host.name
              incoming(nextParsed.doc)
            } catch (e) {
              say('Could not read the calendar. ' + (e.message || ''))
            }
          })
        }
        return
      }
    }
    start(await orca.plugin.request('calendar.get'))
  } catch (e) {
    if (fromDoc) remote = { id: 'remote', name: 'Remote calendar' }
    start(emptyDoc())
    ui.ready = false
    render()
    say('Could not read the calendar. ' + (e.message || ''))
  }
}
addEventListener(
  'pointerdown',
  (v) => {
    ui.shut = null
    if ($('#pop').hidden || v.target.closest('#pop')) return
    ui.shut = ui.sel
    closePop()
  },
  true
)
/* A click elsewhere in Orca never reaches this page: it only takes the focus away. An item's popover
   saves as you go, so it can close; a new item you are still writing stays. */
addEventListener('blur', () => {
  if (!$('#pop').hidden && !dragging && !$('#pop .fld')) closePop()
})
addEventListener('keydown', (k) => {
  if (k.key === 'Escape') return $('#pop').hidden && on() ? clearF() : closePop()
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return
  if ((k.metaKey || k.ctrlKey) && k.key === 'z') {
    k.preventDefault()
    return doUndo()
  }
  if (k.metaKey || k.ctrlKey || k.altKey || ui.mode !== 'full') return
  if (k.key === 'p') return go('plan', ui.at)
  if (k.key === 'b' && ui.view === 'month') {
    closePop()
    ui.look = ui.look === 'blocks' ? 'list' : 'blocks'
    return render()
  }
  if (k.key === 'ArrowLeft') shift(-1)
  else if (k.key === 'ArrowRight') shift(1)
  else if (k.key === 't') go(ui.view, TODAY)
  else if ((k.key === 'Backspace' || k.key === 'Delete') && !readOnly() && ui.sel && get(ui.sel))
    del(get(ui.sel))
})
let rs
addEventListener('resize', () => {
  clearTimeout(rs)
  rs = setTimeout(() => {
    if ($('#pop').hidden && !dragging) render()
  }, 80)
})
ui = { mode: document.body.dataset.page }
try {
  const v = JSON.parse(localStorage.view || '{}')
  for (const k of ['view', 'look', 'dw', 'grp', 'side']) if (v[k] != null) ui[k] = v[k]
} catch {}
if (globalThis.orca?.plugin) {
  orca.plugin.on('calendar.changed', async ({ rev }) => {
    if (sample || readOnly() || rev === doc.rev) return
    const next = await orca.plugin.request('calendar.get').catch(() => null)
    if (next && !sample && !readOnly()) incoming(next)
  })
  addEventListener('focus', async () => {
    const beforeCount = places.length
    await refreshPlaces()
    if (ui.ready && ui.mode === 'full' && places.length !== beforeCount && $('#pop').hidden && !dragging)
      render()
  })
  orca.plugin.on('apple.status', appleNews)
  orca.plugin
    .request('apple.status')
    .then(appleNews)
    .catch(() => {})
  clock()
  setInterval(clock, 15e3)
  load()
} else {
  /* Opened as a plain web page: the example, with ?today= and ?theme= for screenshots and tests. */
  const q = new URLSearchParams(location.search)
  if (q.get('today')) TODAY = D(q.get('today'))
  NOW = q.get('today') ? 620 : new Date().getHours() * 60
  if ((q.get('theme') || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light')) === 'dark')
    document.documentElement.classList.add('dark')
  sample = true
  if (q.get('view')) ui.view = q.get('view')
  start(q.has('empty') ? emptyDoc() : sampleDoc(TODAY))
  globalThis.calendarTest = { incoming: (d) => incoming(d), doc: () => doc }
}
