// What a test run leaves on this machine: nothing. One temp folder per run, `<tmp>/devboard-tests/<pid>`,
// gone when it ends; the next run sweeps a killed run's. Its servers end with it, also after `kill -9`.
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const alive = pid => {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}
const remove = dir => rmSync(dir, { recursive: true, force: true, maxRetries: 5 })

/** Every node process started from here on ends when this one is gone (end-with-run.mjs). */
export function ownChildren() {
  if (process.env.DEVBOARD_TEST_RUN) return
  process.env.DEVBOARD_TEST_RUN = String(process.pid)
  const load = `--import=${new URL('./end-with-run.mjs', import.meta.url).href}`
  process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, load].filter(Boolean).join(' ')
}

let mine
/** The folder of this run. `signals: false`: the caller handles Ctrl-C itself (Playwright). */
export function runFolder({ signals = true } = {}) {
  if (mine) return mine
  ownChildren()
  const all = join(tmpdir(), 'devboard-tests')
  mkdirSync(all, { recursive: true })
  for (const pid of readdirSync(all)) if (!alive(Number(pid))) remove(join(all, pid))
  mine = join(all, String(process.pid))
  mkdirSync(mine, { recursive: true })
  process.once('exit', () => remove(mine))
  if (signals) {
    process.once('SIGINT', () => process.exit(130))
    process.once('SIGTERM', () => process.exit(143))
  }
  return mine
}
