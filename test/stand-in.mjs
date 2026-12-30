// A stand-in for the `orca` command: it writes down what it was asked and refuses the chat "gone".
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function standInOrca(home) {
  const list = join(home, 'orca-calls')
  const script = join(home, 'stand-in-orca.mjs')
  await writeFile(
    script,
    `import { appendFileSync } from 'node:fs'
const args = process.argv.slice(2)
appendFileSync(${JSON.stringify(list)}, JSON.stringify(args) + '\\n')
if (args[0] === 'host' && args[1] === 'list') {
  console.log(
    JSON.stringify({
      ok: true,
      result: {
        hosts: [
          { kind: 'local', id: 'local', name: 'this machine' },
          { kind: 'environment', id: 'gpu', name: 'gpu-server' },
          { kind: 'ssh', id: 'box', name: 'build-box' }
        ]
      }
    })
  )
  process.exit(0)
}
const gone = args.includes('orca_session_id:gone')
console.log(JSON.stringify(gone ? { ok: false, error: { message: 'No such chat' } } : { ok: true, result: {} }))
process.exit(gone ? 1 : 0)
`
  )
  const windows = process.platform === 'win32'
  const command = join(home, windows ? 'orca.cmd' : 'orca')
  await writeFile(
    command,
    windows
      ? `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`
      : `#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`
  )
  await chmod(command, 0o755)
  process.env.AGENT_CALENDAR_ORCA = command
  return {
    calls: async () =>
      (await readFile(list, 'utf8').catch(() => ''))
        .split('\n')
        .filter(Boolean)
        .map((text) => JSON.parse(text))
  }
}
