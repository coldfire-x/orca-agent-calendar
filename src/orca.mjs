// Runs Orca's own command line from the worker.
import { execFile } from 'node:child_process'
import { access } from 'node:fs/promises'
import { join } from 'node:path'

const windows = process.platform === 'win32'

async function command() {
  if (process.env.AGENT_CALENDAR_ORCA) return process.env.AGENT_CALENDAR_ORCA
  const name = windows ? 'orca.cmd' : 'orca'
  const bundled = process.resourcesPath && join(process.resourcesPath, 'bin', name)
  if (
    bundled &&
    (await access(bundled).then(
      () => true,
      () => false
    ))
  )
    return bundled
  // On Linux plain `orca` is usually the screen reader.
  return process.platform === 'linux' ? 'orca-ide' : name
}

// Windows runs orca.cmd through a shell, so each part is quoted and loses what quotes cannot hold.
const quote = (text) => (windows ? `"${text.replace(/"/g, "'").replace(/[%!^\r\n]/g, ' ')}"` : text)

/** Resolves to { error, stdout }: Orca explains a refusal in stdout, so a failure is not thrown. */
export async function runOrca(args) {
  const file = await command()
  return new Promise((resolve) => {
    execFile(
      quote(file),
      args.map(quote),
      { timeout: 20_000, shell: windows, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => resolve({ error, stdout })
    )
  })
}
