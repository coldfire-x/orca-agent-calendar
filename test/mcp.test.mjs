import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { changeCalendar, readCalendar } from '../src/store.mjs'

let home
const running = new Set()
before(async () => {
  home = await mkdtemp(join(tmpdir(), 'agent-calendar-'))
  process.env.AGENT_CALENDAR_HOME = home
  const server = new URL('../src/mcp.mjs', import.meta.url).href
  await writeFile(join(home, 'server.mjs'), `import { serve } from ${JSON.stringify(server)}\nserve()\n`)
})
after(async () => {
  // A failed check leaves its server open, which would keep the whole run waiting.
  for (const child of running) child.kill()
  await rm(home, { recursive: true, force: true, maxRetries: 5 })
})

/** Starts the server with exactly the command in the manifest. */
async function connect(client = 'claude-code') {
  const manifest = JSON.parse(await readFile(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
  const { command, args } = manifest.contributes.mcpServers[0]
  const child = spawn(command, args, {
    env: { ...process.env, AGENT_CALENDAR_HOME: home, ORCA_AGENT_SESSION_ID: 'chat-1' },
    stdio: ['pipe', 'pipe', 'inherit']
  })
  running.add(child)
  child.on('exit', () => running.delete(child))
  const waiting = new Map()
  let buffer = ''
  let id = 0
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    for (let i; (i = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(i + 1)) {
      const reply = JSON.parse(buffer.slice(0, i))
      waiting.get(reply.id)?.(reply)
    }
  })
  const ask = (method, params) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  const hello = await ask('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: client, version: '1' }
  })
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  const call = async (name, args = {}) => {
    const { result } = await ask('tools/call', { name, arguments: args })
    return result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text)
  }
  return { ask, call, hello, close: () => child.stdin.end() }
}

test('a bot adds a release, asks to move it, and reads the answer', async () => {
  const bot = await connect()
  assert.equal(bot.hello.result.protocolVersion, '2025-06-18')
  assert.equal((await bot.ask('tools/list')).result.tools.length, 5)
  assert.equal((await bot.ask('nope')).error.code, -32601)

  const made = await bot.call('calendar_add_release', {
    as: 'release-bot',
    title: 'Atlas 2.1',
    project: 'Atlas',
    start: '2027-01-07',
    reviewDays: 3
  })
  const asked = await bot.call('calendar_update', {
    as: 'release-bot',
    changes: [{ id: made.release.id, start: '2027-01-06' }],
    title: 'A day earlier?',
    why: 'More time'
  })
  assert.equal(asked.asked, true)
  assert.match(asked.message, /you will get a message/)
  assert.equal(asked.request.reply, undefined)
  assert.deepEqual((await readCalendar()).requests[asked.request.id].reply, { chat: 'chat-1' })
  assert.equal((await readCalendar()).items[made.release.id].start, '2027-01-07')

  await changeCalendar((doc) => {
    doc.requests[asked.request.id].status = 'accepted'
  })
  const read = await bot.call('calendar_read', { as: 'release-bot', from: '2027-01-01', to: '2027-01-31' })
  assert.equal(read.answersToYou[0].status, 'accepted')
  assert.equal(read.releases[0].project, 'Atlas')
  bot.close()
})

test('names, filters and errors are clear', async () => {
  const agent = await connect('codex-mcp-client')
  const { added } = await agent.call('calendar_add', {
    items: [{ title: 'Review', start: '2027-01-05', project: 'Atlas' }]
  })
  assert.equal(added[0].by, 'codex')
  assert.equal((await readCalendar()).people.codex.kind, 'agent')
  const mine = await agent.call('calendar_read', { who: 'me', from: '2027-01-01', to: '2027-01-31' })
  assert.deepEqual(
    mine.items.map((i) => i.title),
    ['Review']
  )
  assert.equal(mine.items[0].youMayEdit, true)
  assert.match((await agent.call('calendar_read', { who: 'nobody' })).error, /Nobody here/)
  assert.match((await agent.call('calendar_read', { project: 'Nope' })).error, /No project/)
  assert.match(
    (await agent.call('calendar_add', { as: 'you', items: [{ title: 'x' }] })).error,
    /your own name/
  )
  assert.match(
    (await agent.call('calendar_add', { items: [{ title: 'x', start: 'soon' }] })).error,
    /2027-01-31/
  )
  assert.match((await agent.call('calendar_delete', { ids: ['none'] })).error, /No item/)
  agent.close()
})

test('an agent deletes its own work only', async () => {
  const agent = await connect()
  const { added } = await agent.call('calendar_add', {
    as: 'tidy-bot',
    items: [
      { title: 'Mine', start: '2027-01-05' },
      { title: 'Yours', start: '2027-01-05', who: 'you' }
    ]
  })
  const [mine, yours] = added.map((i) => i.id)
  assert.match((await agent.call('calendar_delete', { as: 'tidy-bot', ids: [mine, yours] })).error, /not yours/)
  assert.ok((await readCalendar()).items[mine], 'nothing goes when one of them may not')
  assert.deepEqual(await agent.call('calendar_delete', { as: 'tidy-bot', ids: [mine] }), { deleted: ['Mine'] })
  assert.equal((await readCalendar()).items[mine], undefined)
  agent.close()
})

test('many processes writing at once lose nothing', async () => {
  const start = Object.keys((await readCalendar()).items).length
  const agents = await Promise.all([1, 2, 3, 4].map(() => connect()))
  await Promise.all(
    agents.flatMap((agent, a) =>
      [0, 1, 2, 3, 4, 5].map((n) =>
        agent.call('calendar_add', {
          as: `bot-${a}`,
          items: [{ title: `Item ${a}.${n}`, start: '2027-03-01' }]
        })
      )
    )
  )
  agents.forEach((agent) => agent.close())
  assert.equal(Object.keys((await readCalendar()).items).length, start + 24)
  assert.deepEqual((await readdir(home)).sort(), ['Calendar', 'calendar.json', 'instance.json', 'server.mjs'])
})

test('a save works while others keep reading', async () => {
  const path = join(home, 'calendar.json')
  let reading = true
  const readers = Array.from({ length: 4 }, async () => {
    while (reading) {
      JSON.parse(await readFile(path, 'utf8'))
      await delay(20 + Math.random() * 40) // some 100 reads a second, far more than agents do
    }
  })
  try {
    for (let i = 0; i < 100; i++) await changeCalendar((doc) => (doc.projects.busy = { name: `Busy ${i}`, color: '#000' }))
  } finally {
    reading = false
  }
  await Promise.all(readers)
  assert.equal((await readCalendar()).projects.busy.name, 'Busy 99')
  assert.deepEqual((await readdir(home)).sort(), ['Calendar', 'calendar.json', 'instance.json', 'server.mjs'])
})

test('a damaged file is never replaced', async () => {
  const path = join(home, 'calendar.json')
  const good = await readFile(path, 'utf8')
  await writeFile(path, good.slice(0, 50))
  const agent = await connect()
  assert.match((await agent.call('calendar_add', { items: [{ title: 'x' }] })).error, /damaged/)
  assert.equal(await readFile(path, 'utf8'), good.slice(0, 50))
  await writeFile(path, good)
  agent.close()
})
