// Viewing a paired remote Orca machine's calendar in read-only mode, while this Mac keeps its own plans.
import assert from 'node:assert/strict'
import { addItems, addLog, addRelease, changeItems, emptyDoc, localToday, rulesFor, toText } from '../../src/core.mjs'

export default async function (tab) {
  const today = localToday()
  const rules = rulesFor('none')

  // Local Mac calendar: has its own task and its own machine id.
  const localDoc = emptyDoc()
  addItems(localDoc, [{ title: 'Local Mac standup', start: toText(today), who: 'you' }], 'you')
  localDoc.rev = 1
  const localPage = JSON.stringify({ ...localDoc, host: { id: 'h-local-mac', name: 'Mac-Mini' } })

  // Remote Orca machine calendar: separate plans, release, task, open request and undated item.
  const remoteDoc = emptyDoc()
  remoteDoc.projects.engine = { name: 'Engine', color: '#3f97ff' }
  remoteDoc.people['ops-bot'] = { name: 'ops-bot', kind: 'bot' }
  const { release } = addRelease(
    remoteDoc,
    {
      title: 'Remote Engine 3.0',
      project: 'Engine',
      start: toText(today + 2),
      reviewDays: 2,
      due: toText(today + 10),
      note: 'Linux GPU build'
    },
    'ops-bot',
    rules
  )
  addItems(
    remoteDoc,
    [{ title: 'Approve shader cache', start: toText(today), project: 'Engine', who: 'you' }],
    'ops-bot'
  )
  addItems(remoteDoc, [{ title: 'Benchmark cluster', project: 'Engine' }], 'ops-bot')
  changeItems(
    remoteDoc,
    [{ id: release.id, start: toText(today + 4) }],
    { by: 'ops-bot', title: 'Move Engine 3.0 two days out?', why: 'Driver regression on runner 2' },
    rules
  )
  remoteDoc.rev = 5
  const remotePage = (doc) => JSON.stringify({ ...doc, host: { id: 'h-remote-gpu', name: 'gpu-server' } })

  await tab.beforeLoad(`
    window.__orcaTest = window.__orcaTest || {
      localDoc: ${JSON.stringify(localDoc)},
      localPage: ${JSON.stringify(localPage)},
      remotePage: ${JSON.stringify(remotePage(remoteDoc))},
      calls: [],
      listeners: [],
      pluginListeners: {}
    };
    {
      const T = window.__orcaTest;
      const mode = new URLSearchParams(location.search).get('orca');
      if (mode) {
        let version = 1;
        let currentText = mode === 'remote' ? T.remotePage : T.localPage;
        window.orca = {
          plugin: {
            on: (event, fn) => (T.pluginListeners[event] ??= []).push(fn),
            request: async (name, input) => {
              T.calls.push([name, input ?? null]);
              if (name === 'calendar.host') return { id: 'h-local-mac', name: 'Mac-Mini' };
              if (name === 'calendar.get') return structuredClone(T.localDoc);
              if (name === 'calendar.apply') throw new Error('remote view must never call calendar.apply');
              return null;
            }
          },
          document: {
            get: async () => ({ version, readOnly: false, content: { kind: 'text', text: currentText } }),
            onDidChange: (fn) => {
              T.listeners.push(fn);
              fn({ version, readOnly: false, content: { kind: 'text', text: currentText } });
              return { dispose() {} };
            }
          }
        };
        window.__pushRemoteDoc = (text) => {
          version++;
          currentText = text;
          for (const fn of T.listeners) fn({ version, readOnly: false, content: { kind: 'text', text } });
        };
        window.__emitLocalChanged = (rev) => {
          for (const fn of T.pluginListeners['calendar.changed'] || []) fn({ rev });
        };
      }
    }
  `)

  // 1. Opening this Mac's own Calendar.agentcal (matching host.id) stays in writable local mode.
  await tab.load('calendar', 'orca=local')
  assert.equal(await tab.count('#eg'), 0, 'local calendar has no read-only banner')
  assert.equal(await tab.count('.gl[aria-label="Quick add"]'), 1, 'local calendar keeps Quick add')
  assert.equal(await tab.count('.ev,.blk', 'Local Mac standup'), 1)

  // 2. Opening the remote server's Calendar.agentcal switches into read-only mode without mixing local items.
  await tab.load('calendar', 'orca=remote')
  assert.equal(await tab.count('#eg', 'Viewing gpu-server — Read-only.'), 1)
  assert.equal(await tab.count('.ev,.blk', 'Local Mac standup'), 0, 'local plans do not leak into remote view')
  assert.ok((await tab.count('.ev,.blk', 'Remote Engine 3.0')) > 0)
  assert.equal(await tab.count('.gl[aria-label="Quick add"]'), 0, 'Quick add is hidden in read-only mode')
  assert.equal(await tab.count('.rz,.rb'), 0, 'resize handles are hidden in read-only mode')

  // Clicking a remote release opens a clean read-only detail popover (no inputs, no delete).
  await tab.press('.blk', 'Remote Engine 3.0')
  assert.equal(await tab.count('#pop .ti', 'Remote Engine 3.0'), 1)
  assert.equal(await tab.count('#pop .ron', 'Linux GPU build'), 1)
  assert.equal(await tab.count('#pop input, #pop textarea, #pop select, #pop .del'), 0)
  await tab.key('Escape')

  // Dragging, ticking a task, Delete and Undo cannot change anything.
  await tab.drag(await tab.at('.blk', 'Remote Engine 3.0'), await tab.day(toText(today + 5)))
  await tab.press('.ev .tk')
  assert.equal(await tab.run(`document.querySelector('.ev .tk')?.getAttribute('aria-checked')`), 'false')
  await tab.key('Backspace')
  await tab.key('z')

  // Inbox shows remote requests and undated items without Accept / Decline / Reply buttons.
  assert.equal(await tab.count('.dot-n', '2'), 1)
  await tab.press('#inb')
  assert.equal(await tab.count('#pop .ask', 'Move Engine 3.0 two days out?'), 1)
  assert.equal(await tab.count('#pop .ask button'), 0, 'remote requests have no answer buttons')
  assert.equal(await tab.count('#pop .und', 'Benchmark cluster'), 1)
  await tab.press('#pop .und', 'Benchmark cluster')
  assert.equal(await tab.count('#pop button', 'Delete'), 0)
  await tab.key('Escape')

  // Sidebar allows filtering by project and hiding completed tasks, while hiding project creation/editing and local settings.
  await tab.press('.gl button[aria-label="Show calendars"]')
  assert.equal(await tab.count('#side .add, #side .ed, #side select'), 0)
  assert.equal(await tab.count('#side [role="switch"]'), 1, 'only the Hide completed view filter switch is shown')
  await tab.press('#side .chk', 'Engine')
  assert.match(await tab.run(`document.querySelector('#sum').textContent`), /Engine: \d+ ahead/)
  await tab.press('#sum button', 'Clear')

  // 3. A local Mac change never overwrites an open remote tab, while a remote file update streams in live.
  await tab.run(`window.__emitLocalChanged(99)`)
  await tab.wait(200)
  assert.equal(await tab.count('.ev,.blk', 'Local Mac standup'), 0)

  const updatedRemote = structuredClone(remoteDoc)
  addItems(updatedRemote, [{ title: 'Nightly GPU soak', start: toText(today + 1), project: 'Engine' }], 'ops-bot')
  addLog(updatedRemote, 'ops-bot', 'added Nightly GPU soak')
  updatedRemote.rev = 6
  await tab.run(`window.__pushRemoteDoc(${JSON.stringify(remotePage(updatedRemote))})`)
  await tab.wait(250)
  assert.match(await tab.message(), /ops-bot added Nightly GPU soak/)
  assert.ok(
    (await tab.count('.ev,.blk', 'Nightly GPU soak')) +
      (await tab.run(`document.querySelectorAll('[aria-label^="Nightly GPU soak"]').length`)) >
      0
  )

  // 4. Switching back to this Mac's local calendar from the read-only banner.
  await tab.shot('.shots/remote-readonly.png')
  await tab.press('#eg button', 'Open local calendar')
  const backLocal = await tab.run(`window.__orcaTest.calls.at(-1)`)
  assert.deepEqual(backLocal, ['calendar.open', null])
  assert.equal(
    await tab.run(`window.__orcaTest.calls.filter(([n]) => n === 'calendar.apply').length`),
    0,
    'remote mode never attempted to save to the local worker'
  )
}
