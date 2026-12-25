#!/usr/bin/env node
// The page with live reload, on a throwaway server. Usage: node scripts/ui-rig.mjs [boards folder | worst | shelf | empty]
// A boards folder is copied, never touched. RIG_PORT: the server; the page is one above. Stops on Ctrl-C.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { startRig } from './offline-rig.mjs'
import { fillShelf, fillWorst } from './ui-fixtures.mjs'

const what = process.argv[2]
const made = !what || ['worst', 'shelf', 'empty'].includes(what)
const port = Number(process.env.RIG_PORT ?? 51930)
// a copy opens where the real one was, so the rig adds no page of its own
const first = made ? 'main' : readFileSync(path.join(what, '../current'), 'utf8').trim()
const rig = await startRig([process.env.FIRST ?? first], { copyOf: made ? undefined : what, port })
if (what === 'worst') await fillWorst(rig)
if (what === 'shelf') await fillShelf(rig)
const vite = spawn('npx', ['vite', '--port', String(port + 1), '--strictPort'], {
  env: { ...process.env, DEVBOARD_SERVER: rig.direct },
  stdio: 'inherit',
})
console.log(`server ${rig.direct}  boards ${rig.projects}`)
const stop = async () => {
  vite.kill()
  await rig.stop()
  process.exit(0)
}
process.on('SIGINT', stop).on('SIGTERM', stop)
