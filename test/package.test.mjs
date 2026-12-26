// What Orca, agents and people's instructions rely on. If one of these fails, the change breaks someone.
import assert from 'node:assert/strict'
import { access, readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'
import { answer, TOOLS } from '../src/mcp.mjs'

const root = new URL('../', import.meta.url)
const text = (path) => readFile(new URL(path, root), 'utf8')
const manifest = JSON.parse(await text('orca-plugin.json'))

test('the version is the same everywhere, and the changelog explains it', async () => {
  const hello = await answer({ id: 1, method: 'initialize', params: {} }, {})
  assert.equal(hello.result.serverInfo.version, manifest.version)
  assert.equal(/^## (.+)$/m.exec(await text('CHANGELOG.md'))[1], manifest.version)
  // CI sets this for a tag: the tag is what people install.
  if (process.env.RELEASE_TAG) assert.equal(process.env.RELEASE_TAG, `v${manifest.version}`)
})

test('every file the manifest, the pages and the code name is there', async () => {
  const { panels, customEditors } = manifest.contributes
  const named = [
    manifest.main,
    manifest.icon,
    manifest.cover.path,
    ...manifest.screenshots.map((s) => s.path),
    ...panels.map((p) => p.entry),
    ...customEditors.map((e) => e.entry)
  ]
  for (const path of named) await access(new URL(path, root))
  for (const folder of ['src/', 'ui/']) {
    for (const file of await readdir(new URL(folder, root))) {
      if (!/\.(mjs|html)$/.test(file)) continue
      const code = await text(folder + file)
      for (const [, path] of code.matchAll(/(?:from|import|src=|href=)\s*\(?["'](\.{1,2}\/[^"']+|[\w-]+\.(?:css|mjs))["']/g))
        await access(new URL(path, new URL(folder, root)))
    }
  }
})

test('what Orca saved about the plugin still fits', () => {
  // Orca keys the installed plugin, its open tabs and agents' tool names on these.
  assert.equal(manifest.id, 'agent-calendar')
  assert.equal(manifest.contributes.panels[0].id, 'calendar')
  assert.deepEqual(manifest.contributes.customEditors[0].extensions, ['.agentcal'])
  assert.equal(manifest.contributes.commands[0].id, 'open')
  assert.equal(manifest.contributes.mcpServers[0].name, 'calendar')
  // More access asks every user to approve again. Change this list only on purpose.
  assert.deepEqual(
    manifest.capabilities.map((c) => c.kind),
    ['workspace:read', 'workspace:write', 'notifications:show']
  )
})

test("agents' tools keep their names and fields, and ask for nothing new", () => {
  const promised = {
    calendar_read: ['as from to who project', ''],
    calendar_add: ['as items', 'items'],
    'calendar_add.items': ['title start end time minutes project who note highlight kind role', 'title'],
    calendar_add_release: ['as title project start reviewDays due note steps', 'title start'],
    'calendar_add_release.steps': ['title role who start end note', 'title start'],
    calendar_update: ['as changes title why', 'changes'],
    'calendar_update.changes': [
      'id start end time minutes title note project who done highlight',
      'id'
    ],
    calendar_delete: ['as ids', 'ids']
  }
  for (const [path, [fields, required]] of Object.entries(promised)) {
    const [name, list] = path.split('.')
    const tool = TOOLS.find((t) => t.name === name)
    assert.ok(tool, `${name} is gone`)
    const schema = list ? tool.inputSchema.properties[list].items : tool.inputSchema
    for (const field of fields.split(' ')) assert.ok(schema.properties[field], `${path} lost ${field}`)
    assert.deepEqual(schema.required, required.split(' ').filter(Boolean), `${path} asks for something else`)
  }
})
