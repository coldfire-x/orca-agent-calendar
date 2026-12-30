// The MCP server Orca offers to agents and bots: JSON-RPC over stdin and stdout, no dependencies.
import { createInterface } from 'node:readline'
import {
  CalendarError,
  addItems,
  addLog,
  addRelease,
  changeItems,
  deleteItems,
  isDate,
  localToday,
  mayEdit,
  personId,
  rulesFor,
  toDay,
  toText,
  weekday
} from './core.mjs'
import { changeCalendar, readCalendar } from './store.mjs'
import { addressFrom } from './tell.mjs'

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const CLIENTS = {
  'claude-code': 'Claude Code',
  claude: 'Claude Code',
  codex: 'Codex',
  'codex-mcp-client': 'Codex',
  'gemini-cli-mcp-client': 'Gemini',
  opencode: 'OpenCode'
}

const text = (description) => ({ type: 'string', description })
const day = (what) => text(`${what}, as YYYY-MM-DD`)
const AS = text(
  'Your own name, the same one every time, such as "release-bot". A bot gives its bot name. Left out, your app\'s name is used.'
)
const WHO = text('Who does it: a bot or agent name, or "you" for the human. Left out, it is you, the caller.')
const PROJECT = text('Project name. A new name creates the project. Left out: Planning.')
const object = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false
})
const listOf = (items, extra = {}) => ({ type: 'array', items, minItems: 1, maxItems: 50, ...extra })

export const INSTRUCTIONS = `A calendar shared by a human and all their agents and bots. Read it before you plan or promise a date, and add your own plan so the others can see it. In item data, who "you" means the human. You can change what you do yourself. Moving the human's tasks, another agent's work or a release asks the human first; the answer comes to you as a message when Orca can reach you, and calendar_read always shows it. Avoid days inside a period such as "No releases".`

export const TOOLS = [
  {
    name: 'calendar_read',
    description:
      "Read the shared calendar: today's date, projects, people, plans, releases, blocked periods, requests that wait for the human, and answers to your own requests. Filter by person or project.",
    annotations: { readOnlyHint: true },
    inputSchema: object({
      as: AS,
      from: day('First day; default 7 days ago'),
      to: day('Last day; default 60 days ahead'),
      who: text(
        'Only this person\'s work, plus the releases it belongs to. "me" is you, the caller; "you" is the human.'
      ),
      project: text('Only this project')
    })
  },
  {
    name: 'calendar_add',
    description:
      "Add plans, tasks, milestones or highlighted days. Leave out start to put an item in the human's inbox, to be given a day.",
    inputSchema: object(
      {
        as: AS,
        items: listOf(
          object(
            {
              title: text('Short and concrete, such as "Record video 1"'),
              start: day('First day'),
              end: day('Last day; default the same day'),
              time: text('Start time such as 15:30, for a one-day event'),
              minutes: {
                type: 'integer',
                minimum: 5,
                maximum: 1440,
                description: 'Length when it has a time; default 60'
              },
              project: PROJECT,
              who: WHO,
              note: text('What someone needs to know to act on it'),
              highlight: {
                type: 'boolean',
                description: 'Draw it large and strong. Keep it for days everyone must notice.'
              },
              kind: {
                type: 'string',
                enum: ['event', 'period'],
                description: '"period" marks days that affect everyone, such as "No releases"'
              },
              role: {
                type: 'string',
                enum: ['milestone'],
                description: 'A one-day milestone, such as "2.1 is live"'
              }
            },
            ['title']
          )
        )
      },
      ['items']
    )
  },
  {
    name: 'calendar_add_release',
    description:
      'Add a release with its steps. The answer date is counted in working days from the submit day. "Submit" and "Publish" steps for the human are added unless you give your own.',
    inputSchema: object(
      {
        as: AS,
        title: text('Product and version, such as "Atlas 2.1"'),
        project: PROJECT,
        start: day('The day it is submitted, or published when there is no review'),
        reviewDays: {
          type: 'integer',
          minimum: 0,
          maximum: 60,
          description: 'Working days the store or reviewer needs; 0 when nobody reviews it'
        },
        due: day('The day users should have it; the calendar shows when the plan is late for it'),
        note: text('What is in it'),
        steps: listOf(
          object(
            {
              title: text('The step only, such as "Build"; the release name is added'),
              role: { type: 'string', enum: ['design', 'build', 'test', 'submit', 'publish'] },
              who: WHO,
              start: day('First day'),
              end: day('Last day'),
              note: text('Details')
            },
            ['title', 'start']
          ),
          { minItems: 0 }
        )
      },
      ['title', 'start']
    )
  },
  {
    name: 'calendar_update',
    description:
      "Change items by id: dates, title, note, project, who, or done. If any item is the human's, another agent's or a release, only dates can change, nothing moves yet, and the human gets one request to accept, decline or reply to in words; then title and why are needed. A reply without accepting moves nothing: act on it, and ask again if you still need other dates. Moving a release also moves its open steps.",
    inputSchema: object(
      {
        as: AS,
        changes: listOf(
          object(
            {
              id: text('From calendar_read'),
              start: day('New first day'),
              end: day('New last day; default keeps the length'),
              time: { type: ['string', 'null'], description: 'Such as 15:30, or null for all day' },
              minutes: { type: 'integer', minimum: 5, maximum: 1440 },
              title: text('New title'),
              note: text('New note'),
              project: PROJECT,
              who: WHO,
              done: { type: 'boolean' },
              highlight: { type: 'boolean' }
            },
            ['id']
          )
        ),
        title: text('The question for the human, such as "Can we submit Atlas 2.1 a day earlier?"'),
        why: text('The reason, in one or two sentences')
      },
      ['changes']
    )
  },
  {
    name: 'calendar_delete',
    description: 'Delete items that are your own work, by id.',
    annotations: { destructiveHint: true },
    inputSchema: object({ as: AS, ids: listOf(text('From calendar_read')) }, ['ids'])
  }
]

const compact = (item) =>
  Object.fromEntries(
    Object.entries(item).filter(
      ([key, value]) =>
        value !== null &&
        value !== '' &&
        value !== false &&
        !(key === 'minutes' && item.time == null) &&
        !(key === 'reviewDays' && item.kind !== 'release')
    )
  )

function caller(args, client) {
  const given = args.as?.trim()
  if (given && /^(you|me|user|human|owner)$/i.test(given))
    throw new CalendarError("`as` is your own name, not the human's")
  return {
    name: given || CLIENTS[client] || client || 'Agent',
    kind: given && !Object.values(CLIENTS).includes(given) ? 'bot' : 'agent'
  }
}

function read(doc, args, me) {
  const today = localToday()
  for (const key of ['from', 'to'])
    if (args[key] != null && !isDate(args[key]))
      throw new CalendarError(`${key} must be a date like 2027-01-31`)
  const from = args.from ?? toText(today - 7)
  const to = args.to ?? toText(today + 60)
  const who =
    args.who == null
      ? null
      : args.who.trim().toLowerCase() === 'me'
        ? me
        : personId(structuredClone(doc), args.who)
  if (who && !doc.people[who] && who !== me)
    throw new CalendarError(
      `Nobody here is called ${args.who}. People: ${Object.values(doc.people)
        .map((p) => p.name)
        .join(', ')}`
    )
  const project =
    args.project == null
      ? null
      : Object.keys(doc.projects).find(
          (id) =>
            id === args.project || doc.projects[id].name.toLowerCase() === args.project.trim().toLowerCase()
        )
  if (project === undefined)
    throw new CalendarError(
      `No project is called ${args.project}. Projects: ${Object.values(doc.projects)
        .map((p) => p.name)
        .join(', ')}`
    )
  const near = Object.values(doc.items).filter((i) => i.start <= to && i.end >= from)
  const inProject = (i) => project === null || i.project === project
  const show = (i) => ({
    ...compact({ ...i, project: doc.projects[i.project]?.name ?? i.project }),
    ...(mayEdit(i, me) ? { youMayEdit: true } : {})
  })
  const work = near.filter((i) => i.kind === 'event' && inProject(i) && (who === null || i.who === who))
  const linked = new Set(work.map((i) => i.release).filter(Boolean))
  const sort = (list) =>
    list.sort((a, b) => (a.start + (a.time ?? '') < b.start + (b.time ?? '') ? -1 : 1)).map(show)
  const requests = Object.values(doc.requests)
  const rules = rulesFor(doc.settings.holidays)
  return {
    today: toText(today),
    weekday: DAYS[weekday(today)],
    from,
    to,
    youAre: me,
    projects: Object.values(doc.projects).map((p) => p.name),
    people: Object.entries(doc.people).map(([id, p]) => (id === 'you' ? 'you (the human)' : p.name)),
    periods: sort(near.filter((i) => i.kind === 'period')),
    releases: sort(
      near.filter((i) => i.kind === 'release' && inProject(i) && (who === null || linked.has(i.id)))
    ),
    items: sort(work),
    holidays: rules.named
      .filter((h) => h.off && h.s <= toDay(to) && h.e >= toDay(from))
      .map((h) => ({ title: h.title, start: toText(h.s), end: toText(h.e) })),
    waitingForAnswer: requests
      .filter((r) => r.status === 'open')
      .map(({ id, by, title, moves }) => ({ id, by, title, moves })),
    answersToYou: requests
      .filter((r) => r.by === me && r.status !== 'open')
      .map(({ id, title, status, message, answeredAt }) => ({ id, title, status, message, answeredAt })),
    withoutDate: Object.values(doc.undated)
      .filter(inProject)
      .map(({ title, who: w, by }) => ({ title, who: w, by }))
  }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export async function callTool(name, args, client) {
  const from = caller(args, client)
  if (name === 'calendar_read') {
    const doc = await readCalendar()
    return read(doc, args, personId(doc, from.name, from.kind))
  }
  const run = {
    calendar_add(doc, me) {
      const added = addItems(doc, args.items ?? [], me)
      if (!added.length) throw new CalendarError('items is empty')
      const first = added[0].title
      addLog(
        doc,
        me,
        added.length === 1 ? `added ${first}` : `added ${first} and ${plural(added.length - 1, 'more item')}`
      )
      return { added: added.map(compact) }
    },
    calendar_add_release(doc, me) {
      const made = addRelease(doc, args, me, rulesFor(doc.settings.holidays))
      addLog(doc, me, `added the release ${made.release.title}`)
      return { release: compact(made.release), steps: made.steps.map(compact) }
    },
    calendar_update(doc, me) {
      const result = changeItems(
        doc,
        args.changes ?? [],
        { by: me, title: args.title, why: args.why },
        rulesFor(doc.settings.holidays)
      )
      if (result.request) {
        addLog(doc, me, `asked: ${result.request.title}`)
        const request = structuredClone(result.request)
        const reply = addressFrom()
        if (reply) result.request.reply = reply
        return {
          asked: true,
          message: reply
            ? 'Nothing has moved yet. The human was asked, and you will get a message with the answer. Do not wait or keep checking.'
            : 'Nothing has moved yet. The human was asked; read the calendar later for the answer.',
          request
        }
      }
      addLog(
        doc,
        me,
        `changed ${result.changed
          .map((i) => i.title)
          .slice(0, 3)
          .join(', ')}`
      )
      return { changed: result.changed.map(compact) }
    },
    calendar_delete(doc, me) {
      const deleted = deleteItems(doc, args.ids ?? [], me)
      addLog(doc, me, `deleted ${deleted.slice(0, 3).join(', ')}`)
      return { deleted }
    }
  }[name]
  if (!run) throw new CalendarError(`Unknown tool: ${name}`)
  return (await changeCalendar((doc) => run(doc, personId(doc, from.name, from.kind)))).result
}

/** Answers one JSON-RPC message; undefined for a notification. */
export async function answer(message, session) {
  const { id, method, params = {} } = message ?? {}
  if (id === undefined || method === undefined) return undefined
  const ok = (result) => ({ jsonrpc: '2.0', id, result })
  if (method === 'initialize') {
    session.client = params.clientInfo?.name
    return ok({
      protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'agent-calendar', title: 'Agent Calendar', version: '0.5.1' },
      instructions: INSTRUCTIONS
    })
  }
  if (method === 'ping') return ok({})
  if (method === 'tools/list') return ok({ tools: TOOLS })
  if (method === 'tools/call') {
    try {
      const result = await callTool(params.name, params.arguments ?? {}, session.client)
      return ok({ content: [{ type: 'text', text: JSON.stringify(result) }] })
    } catch (error) {
      const known = error instanceof CalendarError
      if (!known) console.error(error)
      return ok({
        isError: true,
        content: [
          { type: 'text', text: known ? error.message : `The calendar could not do that: ${error.message}` }
        ]
      })
    }
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown method: ${method}` } }
}

export function serve(input = process.stdin, output = process.stdout) {
  const session = {}
  // One at a time, so answers and changes keep the order they were asked in.
  let last = Promise.resolve()
  createInterface({ input }).on('line', (raw) => {
    if (!raw.trim()) return
    last = last.then(async () => {
      let reply
      try {
        reply = await answer(JSON.parse(raw), session)
      } catch {
        reply = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not valid JSON' } }
      }
      if (reply) output.write(JSON.stringify(reply) + '\n')
    })
  })
}
