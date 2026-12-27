// Tells an agent when you answer its request, so it can go on without having to look.
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { runOrca } from './orca.mjs'
import { calendarHome, writeWhole } from './store.mjs'

const SETTLE_MS = 5000 // time to undo, and several answers in a row become one message
const SHOWN = 5

/** Where the agent that runs this MCP server can be reached, or null when it is not one of Orca's. */
export function addressFrom(env = process.env, cwd = process.cwd()) {
  const address = {}
  if (env.ORCA_AGENT_SESSION_ID) address.chat = env.ORCA_AGENT_SESSION_ID
  else if (env.ORCA_TERMINAL_HANDLE && env.ORCA_AGENT_PANE) {
    address.terminal = env.ORCA_TERMINAL_HANDLE
    address.pane = env.ORCA_AGENT_PANE
  }
  if (dirname(cwd) === join(homedir(), '.orca', 'bots')) address.bot = basename(cwd)
  return Object.keys(address).length ? address : null
}

const span = (start, end) => (start === end ? start : `${start} to ${end}`)

/** What an agent has to hear about: an answer given again with other words is a new one. */
const answerOf = ({ status, message }) => (message ? `${status}: ${message}` : status)

function sentence(doc, request) {
  const title = `"${request.title}"`
  const wrote = request.message ? ` and wrote: "${request.message}"` : ''
  if (request.status === 'open')
    return `The human took back the answer to ${title}. It is open again, so do not act on the earlier answer.`
  if (request.status === 'replied')
    return `The human neither accepted nor declined ${title}${wrote}. The dates stay as they were and this request is closed. Act on what they wrote; to ask for dates again, use calendar_update and answer them in \`why\`.`
  if (request.status === 'declined') return `The human declined ${title}${wrote}. The dates stay as they were.`
  const moves = request.moves.filter((move) => doc.items[move.id])
  const dates = moves
    .slice(0, SHOWN)
    .map(({ id }) => `${doc.items[id].title}: ${span(doc.items[id].start, doc.items[id].end)}`)
  if (moves.length > SHOWN) dates.push(`and ${moves.length - SHOWN} more`)
  return `The human accepted ${title}${wrote}.${dates.length ? ` Dates now: ${dates.join('; ')}.` : ''}`
}

/** One line, because a terminal agent gets it as typed text. */
export const messageFor = (doc, requests) =>
  `[Agent Calendar] For ${doc.people[requests[0].by]?.name ?? requests[0].by}. ${requests
    .map((request) => sentence(doc, request))
    .join(' ')} ${
    requests.some((request) => request.status !== 'replied') ? 'Continue the work that waited for this; ' : ''
  }calendar_read has the whole plan.`.replace(
    /[\s\p{Cc}]+/gu,
    ' '
  )

/** Delivers `text`; returns null, or why it could not. */
export async function deliver(address, text, run = runOrca) {
  let reason = 'it has no open chat or terminal in Orca'
  let unsure = false
  const ask = async (...args) => {
    const { error, stdout } = await run([...args, '--json'])
    let reply
    try {
      reply = JSON.parse(stdout)
    } catch {
      // Orca did not say whether it took the message, so another way could deliver it twice.
      unsure = true
      reason = error?.message ?? 'Orca did not answer'
      return null
    }
    if (reply.ok) return reply.result
    reason = reply.error?.message ?? 'Orca refused'
    return null
  }
  const toChat = (id) => ask('agent', 'send', '--id', `orca_session_id:${id}`, '--text', text)

  if (address.chat && (await toChat(address.chat))) return null
  if (address.terminal && !unsure) {
    // A terminal outlives its agent, and the text must never be typed into a plain shell.
    const listed = await ask('agent', 'list')
    const there = listed?.agents?.some((a) => a.kind === 'terminal' && a.paneKey === address.pane)
    if (listed && !there) reason = 'it is no longer running in its terminal'
    if (there && (await ask('terminal', 'send', '--terminal', address.terminal, '--text', text, '--enter')))
      return null
  }
  // A bot's chat may be closed, or be a seat in a group room; its Home Chat is always there.
  if (address.bot && !unsure) {
    const home = (await ask('bot', 'chats', '--bot', address.bot))?.chats?.find((c) => c.home && !c.closed)
    if (home && home.id !== address.chat && (await toChat(home.id))) return null
  }
  return reason
}

/** `update(doc)` may be called as often as you like. `failed(name, reason)` hears of an agent not reached. */
export function createTeller({ failed = () => {}, log = () => {}, run = runOrca, settle = SETTLE_MS } = {}) {
  const file = () => join(calendarHome(), 'told.json')
  let latest = null
  let told = null // request id -> the answer its agent has heard
  let timer = null
  let waiting = ''
  let running = false
  let stopped = false

  const news = () =>
    Object.values(latest.requests).filter(
      (r) => r.reply && (r.status === 'open' ? told[r.id] : told[r.id] !== answerOf(r))
    )
  const load = async () =>
    (told ??= await readFile(file(), 'utf8')
      .then(JSON.parse)
      .catch(() => ({})))

  async function send() {
    const doc = latest
    const groups = {}
    for (const request of news()) (groups[JSON.stringify([request.by, request.reply])] ??= []).push(request)
    for (const requests of Object.values(groups)) {
      const reason = await deliver(requests[0].reply, messageFor(doc, requests), run)
      if (reason) failed(doc.people[requests[0].by]?.name ?? requests[0].by, reason)
      for (const request of requests) {
        if (request.status === 'open') delete told[request.id]
        else told[request.id] = answerOf(request)
      }
      for (const id of Object.keys(told)) if (!doc.requests[id]) delete told[id]
      await writeWhole(file(), JSON.stringify(told) + '\n')
    }
  }
  async function look() {
    await load()
    if (stopped || running) return
    const now = JSON.stringify(news().map((r) => [r.id, r.status, r.answeredAt]))
    if (now === waiting) return
    waiting = now
    clearTimeout(timer)
    if (now === '[]') return
    timer = setTimeout(async () => {
      running = true
      await send().catch((error) => log(`Telling an agent: ${error.message}`))
      running = false
      waiting = ''
      look()
    }, settle)
  }
  return {
    update(doc) {
      latest = doc
      return look()
    },
    stop() {
      stopped = true
      clearTimeout(timer)
    }
  }
}
