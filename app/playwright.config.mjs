import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from '@playwright/test'

const alive = pid => {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}
const remove = dir => rmSync(dir, { recursive: true, force: true, maxRetries: 5 })

// A throwaway boards folder, as agent.mjs lays out: the page waits for a board before it draws.
// One per run, `<tmp>/devboard-tests/<pid>`, gone when the run ends; the next run sweeps a killed run's.
function boardsFolder() {
  const all = join(tmpdir(), 'devboard-tests')
  mkdirSync(all, { recursive: true })
  for (const pid of readdirSync(all)) if (!alive(Number(pid))) remove(join(all, pid))
  const mine = join(all, String(process.pid))
  mkdirSync(join(mine, 'projects', 'main'), { recursive: true })
  writeFileSync(join(mine, 'current'), 'main')
  process.once('exit', () => remove(mine)) // after Playwright has stopped the server
  return mine
}
// Playwright loads this file again in each worker process: those take the run's folder from the env.
process.env.DEVBOARD_TEST_BOARDS ??= boardsFolder()
const boards = process.env.DEVBOARD_TEST_BOARDS

// Never attach these destructive fixture tests to an existing user's canvas.
const port = Number(process.env.CANVAS_TEST_PORT || 51910)
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './tests/browser',
  workers: 1,
  fullyParallel: false,
  timeout: 30000,
  expect: { timeout: 10000 },
  use: {
    baseURL,
    // in WebKit a request that goes through the worker passes page.route by; scripts/check-offline.mjs tests the worker
    serviceWorkers: 'block',
    browserName: 'chromium',
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node dist/server.js',
    env: {
      HOST: '127.0.0.1',
      PORT: String(port),
      LOG_LEVEL: 'error',
      EXCALIDRAW_PROJECTS_DIR: join(boards, 'projects'),
      EXCALIDRAW_CURRENT_FILE: join(boards, 'current'),
      EXCALIDRAW_DATA_DIR: join(boards, 'projects', 'main'),
    },
    url: `${baseURL}/health`,
    reuseExistingServer: false,
    timeout: 15000,
  },
})
