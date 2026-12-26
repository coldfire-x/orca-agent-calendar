// Calendars saved by released versions. An update must open them, keep everything, and stay quiet.
// Add a file here for each release that changes what is saved; never edit an old one.
import assert from 'node:assert/strict'
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { applyPatch, diff, fromView, toView } from '../src/core.mjs'
import { callTool } from '../src/mcp.mjs'
import { changeCalendar, readCalendar } from '../src/store.mjs'
import { createTeller } from '../src/tell.mjs'

const home = await mkdtemp(join(tmpdir(), 'agent-calendar-upgrade-'))
process.env.AGENT_CALENDAR_HOME = home
after(() => rm(home, { recursive: true, force: true }))
const folder = new URL('./fixtures/', import.meta.url)
const PARTS = ['projects', 'people', 'items', 'requests', 'undated', 'log']

for (const name of (await readdir(folder)).filter((f) => f.startsWith('calendar-'))) {
  test(`${name} opens and loses nothing`, async () => {
    const old = JSON.parse(await readFile(new URL(name, folder), 'utf8'))
    await copyFile(new URL(name, folder), join(home, 'calendar.json'))
    const doc = await readCalendar()
    for (const part of PARTS) assert.deepEqual(doc[part], old[part], part)
    for (const [key, value] of Object.entries(old.settings)) assert.equal(doc.settings[key], value, key)
    for (const item of Object.values(doc.items)) assert.deepEqual(fromView(toView(item)), item)

    // One change from the page touches that one item.
    const page = structuredClone(doc)
    const post = Object.values(page.items).find((i) => i.title === 'Launch post')
    post.note = 'Use the new screenshots'
    await changeCalendar((current) => applyPatch(current, diff(doc, page)))
    const saved = JSON.parse(await readFile(join(home, 'calendar.json'), 'utf8'))
    assert.equal(saved.version, 1)
    assert.equal(saved.items[post.id].note, 'Use the new screenshots')
    saved.items[post.id].note = old.items[post.id].note
    for (const part of PARTS) assert.deepEqual(saved[part], old[part], part)

    const read = await callTool('calendar_read', { as: 'release-bot', from: '2027-01-01', to: '2027-03-01' })
    assert.equal(read.releases[0].title, 'Atlas 2.1')
    assert.deepEqual([read.answersToYou.length, read.waitingForAnswer.length, read.withoutDate.length], [1, 1, 1])
  })

  test(`${name}: answers given before the update are not sent again`, async () => {
    await copyFile(new URL(name, folder), join(home, 'calendar.json'))
    const calls = []
    const teller = createTeller({ settle: 5, run: async (args) => (calls.push(args), { stdout: '{"ok":true}' }) })
    await teller.update(await readCalendar())
    await wait(100)
    teller.stop()
    assert.deepEqual(calls, [])
  })
}

test('a file from a newer version is left alone', async () => {
  const text = JSON.stringify({ version: 2, items: {} })
  await writeFile(join(home, 'calendar.json'), text)
  await assert.rejects(changeCalendar(() => {}), /newer Agent Calendar/)
  assert.equal(await readFile(join(home, 'calendar.json'), 'utf8'), text)
})
