#!/usr/bin/env node
// Kills the server (kill -9) before each step it takes on disk during a list of page actions, one step per round.
// After the restart, with nothing sent again, the list ran whole or not at all; sent again, it is done once.
// A kill, not a power cut: what the disk itself had not kept is not tested.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runFolder } from './test-run.mjs'

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const root = runFolder()
const port = Number(process.env.PORT || 38000 + Math.floor(Math.random() * 1500))
const base = `http://127.0.0.1:${port}`
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const preload = path.join(root, 'die.mjs')
fs.writeFileSync(
  preload,
  `import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
const there = fs.existsSync
const { DIE_AT, ARMED, TORN } = process.env
let step = 0
for (const name of ['writeFileSync', 'appendFileSync', 'renameSync', 'mkdirSync', 'rmSync', 'unlinkSync', 'rmdirSync']) {
  const real = fs[name]
  fs[name] = (...a) => {
    if (DIE_AT && there(ARMED) && ++step === Number(DIE_AT)) {
      if (TORN && name === 'appendFileSync') real(a[0], String(a[1]).slice(0, 20))
      process.kill(process.pid, 'SIGKILL')
    }
    return real(...a)
  }
}
syncBuiltinESMExports()
`,
)

const start = async (dir, env = {}) => {
  const child = spawn(process.execPath, ['--import', preload, path.join(app, 'dist/server.js')], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      LOG_LEVEL: 'error',
      ARMED: path.join(dir, 'armed'),
      EXCALIDRAW_PROJECTS_DIR: path.join(dir, 'projects'),
      EXCALIDRAW_CURRENT_FILE: path.join(dir, 'current'),
      ...env,
    },
    stdio: 'inherit',
  })
  const gone = new Promise(done => child.once('exit', (_code, signal) => done(signal)))
  for (let i = 0; i < 600; i++) {
    const up = await fetch(`${base}/health`).then(
      r => r.json(),
      () => null,
    )
    if (up?.pid === child.pid) return { child, gone }
    await new Promise(r => setTimeout(r, 25))
  }
  throw new Error('no server')
}
const stop = async s => {
  s.child.kill('SIGKILL')
  await s.gone
}
const send = async list => {
  const r = await fetch(`${base}/api/tree/ops`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ops: list }),
  })
  return r.json()
}
/** What the server shows, by id, and what is in the trash. */
const look = async dir => {
  const { nodes } = await (await fetch(`${base}/api/tree`)).json()
  const trash = path.join(dir, 'trash')
  return JSON.stringify([
    nodes.map(n => [n.id, n.kind, n.path, n.order, n.paper, n.star]).sort(),
    fs.existsSync(trash) ? fs.readdirSync(trash).sort() : [],
  ])
}
const copyOf = (from, name) => {
  const dir = path.join(root, name)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.cpSync(from, dir, { recursive: true })
  return dir
}

const [a, b, c, book, gone, back] = [1, 2, 3, 4, 5, 6].map(uuid)
const page = (id, name) => ({ do: 'create', id, kind: 'page', name, parent: null, created: 1_770_000_000_000 })
const lists = {
  'three pages moved together': {
    before: [page(a, 'A'), page(b, 'B'), page(c, 'C'), { ...page(book, 'Book'), kind: 'notebook' }],
    now: [a, b, c].map((id, i) => ({ do: 'move', id, parent: book, order: `a${i + 1}` })),
  },
  'a notebook and a page made, named, starred, given paper': {
    before: [page(c, 'Plan')],
    now: [
      { ...page(book, 'Plan'), kind: 'notebook' },
      { ...page(a, 'First'), parent: book },
      { do: 'rename', id: a, name: 'Second' },
      { do: 'star', id: a, on: true },
      { do: 'paper', id: a, paper: 'dots' },
    ],
  },
  'pages deleted, one made and deleted, one brought back': {
    before: [page(gone, 'Gone'), page(back, 'Back'), { do: 'delete', id: back }],
    now: [{ do: 'delete', id: gone }, page(a, 'Short'), { do: 'delete', id: a }, { do: 'undelete', id: back }],
  },
}

let serial = 1000
const withOps = list => list.map(o => ({ op: uuid(++serial), ...o }))
const allOk = r =>
  assert.ok(
    r.results.every(x => x.ok),
    JSON.stringify(r.results),
  )
let failed = 0
for (const [name, { before, now }] of Object.entries(lists)) {
  const ready = path.join(root, 'ready')
  fs.rmSync(ready, { recursive: true, force: true })
  fs.mkdirSync(path.join(ready, 'projects'), { recursive: true })
  let s = await start(ready)
  let kills = 0
  let finished = 0
  try {
    allOk(await send(withOps(before)))
    const old = await look(ready)
    await stop(s)
    const list = withOps(now)

    // how it looks when nothing goes wrong
    const calm = copyOf(ready, 'calm')
    s = await start(calm)
    allOk(await send(list))
    const done = await look(calm)
    await stop(s)
    assert.notEqual(old, done)

    for (const torn of ['', '1']) {
      for (let at = 1; ; at++) {
        const dir = copyOf(ready, 'round')
        const armed = path.join(dir, 'armed')
        s = await start(dir, { DIE_AT: String(at), TORN: torn })
        fs.writeFileSync(armed, '')
        const answer = await send(list).catch(() => null)
        fs.rmSync(armed)
        if (answer) break // past the last step
        assert.equal(await s.gone, 'SIGKILL')
        kills++
        s = await start(dir)
        const after = await look(dir)
        assert.ok(
          after === old || after === done,
          `step ${at}: half done\nis     ${after}\nbefore ${old}\nafter  ${done}`,
        )
        if (after === done) finished++
        await send(list)
        assert.equal(await look(dir), done, `step ${at}: sent again`)
        await stop(s)
      }
      await stop(s)
    }
    assert.ok(finished > 0)
    console.log(`ok   ${name}: ${kills} kills, ${finished} finished at the next start, ${kills - finished} never begun`)
  } catch (error) {
    failed++
    console.log(`FAIL ${name}\n     ${error.message}`)
    await stop(s)
  }
}
process.exit(failed ? 1 : 0)
