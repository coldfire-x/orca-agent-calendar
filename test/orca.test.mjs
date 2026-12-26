// The `orca` command gets every word as it was written, and nothing in a title can run as a command.
import assert from 'node:assert/strict'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { runOrca } from '../src/orca.mjs'
import { standInOrca } from './stand-in.mjs'

const home = await mkdtemp(join(tmpdir(), 'agent calendar orca ')) // spaces, as in "Application Support"
after(() => rm(home, { recursive: true, force: true }))
const command = await standInOrca(home)

test('text arrives in one piece, in any language', async () => {
  const { error, stdout } = await runOrca(['agent', 'send', '--text', 'Move 一填就对 & "Atlas" (2.1); it\'s | fine > ok'])
  assert.equal(error, null)
  assert.equal(JSON.parse(stdout).ok, true)
  const [, , , text] = (await command.calls()).at(-1)
  // cmd.exe cannot hold a double quote inside quotes, so Windows gets a single one.
  const quote = process.platform === 'win32' ? "'" : '"'
  assert.equal(text, `Move 一填就对 & ${quote}Atlas${quote} (2.1); it's | fine > ok`)
})

test('a title cannot run a command', async () => {
  const trap = join(home, 'trap')
  for (const text of [`$(touch '${trap}')`, `\`touch '${trap}'\``, `" & echo x > "${trap}" & "`, `; touch '${trap}'`])
    await runOrca(['agent', 'send', '--text', text])
  await assert.rejects(access(trap))
  assert.equal((await command.calls()).length, 5)
})

test('a refusal keeps what Orca said', async () => {
  const { error, stdout } = await runOrca(['agent', 'send', '--id', 'orca_session_id:gone'])
  assert.ok(error)
  assert.equal(JSON.parse(stdout).error.message, 'No such chat')
})
