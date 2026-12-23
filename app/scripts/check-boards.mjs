#!/usr/bin/env node
// Pages in notebooks: writes to any page, page actions sent twice or late, names, trash, history, sockets.
// Design: designs/2026-12-22-ipad-notebooks.md. Runs dist/server.js on a throwaway folder.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID as uuid } from 'node:crypto'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const root = fs.mkdtempSync(path.join(tmpdir(), 'devboard-boards-'))
const projects = path.join(root, 'projects')
const port = Number(process.env.PORT || 36000 + Math.floor(Math.random() * 1500))
const base = `http://127.0.0.1:${port}`
fs.mkdirSync(path.join(projects, 'main'), { recursive: true })
fs.writeFileSync(path.join(root, 'current'), 'main')
execFileSync('git', ['init', '-q'], { cwd: projects })

let child
const start = async () => {
  child = spawn(process.execPath, [path.join(app, 'dist/server.js')], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      LOG_LEVEL: 'error',
      EXCALIDRAW_PROJECTS_DIR: projects,
      EXCALIDRAW_CURRENT_FILE: path.join(root, 'current'),
      DEVBOARD_HISTORY_QUIET_MS: '150',
    },
    stdio: 'inherit',
  })
  for (let i = 0; i < 300; i++) {
    if (
      await fetch(`${base}/health`)
        .then(r => r.ok)
        .catch(() => false)
    )
      return
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('no server')
}
const stop = () =>
  new Promise(done => {
    child.once('exit', done)
    child.kill('SIGTERM')
  })
const call = async (url, { method = 'GET', board, tab, body } = {}) => {
  const r = await fetch(base + url, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(board ? { 'x-canvas-project': encodeURIComponent(board) } : {}),
      ...(tab ? { 'x-devboard-tab': '1' } : {}),
    },
    body: body && JSON.stringify(body),
  })
  return { status: r.status, ...(await r.json().catch(() => ({}))) }
}
const ops = async (...list) => {
  const r = await call('/api/tree/ops', { method: 'POST', body: { ops: list.map(o => ({ op: uuid(), ...o })) } })
  return r
}
const rect = (id, more = {}) => ({ id, type: 'rectangle', x: 0, y: 0, width: 10, height: 10, ...more })
const find = (r, id) => r.nodes.find(n => n.id === id)
const until = async (what, test) => {
  // patient: a busy Mac takes seconds to run git, and a pass never waits
  for (const end = Date.now() + 40_000; Date.now() < end; ) {
    const v = await test()
    if (v) return v
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error(`never: ${what}`)
}

const tests = {
  'an agent writes to a page no tab shows, and only there': async () => {
    await call('/api/projects/open', { method: 'POST', body: { name: 'Systems/Queue' } })
    const r = await call('/api/elements', { method: 'POST', board: 'Systems/Queue', body: rect('q1') })
    assert.equal(r.success, true)
    assert.equal((await call('/api/elements', { board: 'Systems/Queue' })).count, 1)
    assert.equal((await call('/api/elements', { board: 'main' })).count, 0)
    assert.equal((await call('/api/projects')).current, 'main') // making a page moves no one
  },
  'an unknown name is refused, never written elsewhere': async () => {
    const r = await call('/api/elements', { method: 'POST', board: 'Sytems/Queue', body: rect('x') })
    assert.equal(r.status, 404)
    assert.equal(r.code, 'no_board')
    assert.equal((await call('/api/elements', { board: 'Systems' })).status, 404)
  },
  'edits reach only the tabs on that page': async () => {
    const { nodes } = await call('/api/tree')
    const [main, queue] = ['main', 'Systems/Queue'].map(p => nodes.find(n => n.path === p))
    const open = async page => {
      const got = []
      const ws = new WebSocket(`ws://127.0.0.1:${port}/?scene=pull&page=${page}`)
      ws.on('message', m => got.push(JSON.parse(String(m))))
      await new Promise(r => ws.once('open', r))
      await until('greeting', () => got.length)
      return { ws, got }
    }
    const a = await open(main.id),
      b = await open(queue.id)
    await call('/api/elements', { method: 'POST', board: 'Systems/Queue', body: rect('q2') })
    await until('the edit', () => b.got.some(m => m.type === 'element_created'))
    await until('the page change', () =>
      a.got.some(m => m.type === 'page_changed' && m.page === queue.id && m.by === 'agent'),
    )
    assert.ok(!a.got.some(m => m.type === 'element_created'))
    a.ws.send(JSON.stringify({ type: 'show', page: queue.id }))
    await until('current follows the tab', async () => (await call('/api/projects')).current === 'Systems/Queue')
    a.ws.close()
    b.ws.close()
  },
  'a page action sent twice runs once, also after a restart': async () => {
    const id = uuid(),
      op = uuid()
    const make = { op, do: 'create', id, kind: 'page', name: 'Ideas', parent: null }
    await call('/api/tree/ops', { method: 'POST', body: { ops: [make] } })
    await ops({ do: 'rename', id, name: 'Plans' })
    await stop()
    await start()
    const r = await call('/api/tree/ops', { method: 'POST', body: { ops: [make] } })
    assert.equal(find(r, id).name, 'Plans')
    assert.equal(r.nodes.filter(n => n.id === id).length, 1)
  },
  'names: a taken one gets a number, real punctuation works, a path is refused': async () => {
    const a = uuid(),
      b = uuid(),
      c = uuid(),
      d = uuid()
    const r = await ops(
      { do: 'create', id: a, kind: 'page', name: 'Sketch', parent: null },
      { do: 'create', id: b, kind: 'page', name: 'sketch', parent: null },
      { do: 'create', id: c, kind: 'page', name: "What's next? 日本 🚀", parent: null },
      { do: 'create', id: d, kind: 'page', name: '../out', parent: null },
    )
    assert.equal(find(r, b).name, 'sketch 2')
    assert.equal(find(r, c).name, "What's next? 日本 🚀")
    assert.equal(r.results[3].ok, false)
    const w = await call('/api/elements', { method: 'POST', board: "What's next? 日本 🚀", body: rect('n1') })
    assert.equal(w.success, true)
  },
  'moves keep the id, the open store and the old name for agents': async () => {
    const book = uuid()
    const before = await call('/api/tree')
    const queue = before.nodes.find(n => n.path === 'Systems/Queue')
    const r = await ops(
      { do: 'create', id: book, kind: 'notebook', name: 'Diagrams', parent: null },
      { do: 'move', id: queue.id, parent: book },
    )
    assert.equal(find(r, queue.id).path, 'Diagrams/Queue')
    await call('/api/elements', { method: 'POST', board: 'Systems/Queue', body: rect('q3') }) // the former path
    assert.equal((await call('/api/elements', { board: 'Diagrams/Queue' })).count, 3)
    assert.ok(!fs.existsSync(path.join(projects, 'Systems/Queue')))
    const self = await ops({ do: 'move', id: book, parent: book })
    assert.equal(self.results[0].ok, false)
  },
  'order and paper are kept': async () => {
    const [a, b] = [uuid(), uuid()]
    let r = await ops(
      { do: 'create', id: a, kind: 'page', name: 'One', parent: null, paper: 'dots' },
      { do: 'create', id: b, kind: 'page', name: 'Two', parent: null },
    )
    assert.ok(find(r, a).order < find(r, b).order)
    r = await ops({ do: 'move', id: b, parent: null, order: 'Zz' }, { do: 'paper', id: b, paper: 'lines' })
    assert.ok(find(r, b).order < find(r, a).order)
    assert.deepEqual([find(r, a).paper, find(r, b).paper], ['dots', 'lines'])
  },
  'a notebook keeps its cover through a rename and a move': async () => {
    const [a, b, page] = [uuid(), uuid(), uuid()]
    let r = await ops(
      { do: 'create', id: a, kind: 'notebook', name: 'Cloth', parent: null, cover: 'sage' },
      { do: 'create', id: b, kind: 'notebook', name: 'Shelf', parent: null },
    )
    assert.deepEqual([find(r, a).cover, find(r, b).cover], ['sage', undefined])
    r = await ops(
      { do: 'cover', id: a, cover: 'rose' },
      { do: 'rename', id: a, name: 'Linen' },
      { do: 'move', id: a, parent: b },
    )
    assert.deepEqual([find(r, a).cover, find(r, a).path], ['rose', 'Shelf/Linen'])
    r = await ops(
      { do: 'create', id: page, kind: 'page', name: 'No cloth', parent: null },
      { do: 'cover', id: page, cover: 'rose' },
      { do: 'cover', id: a, cover: 'gold' },
    )
    assert.deepEqual(
      r.results.map(x => x.ok),
      [true, false, false],
    )
    assert.equal(find(r, a).cover, 'rose')
  },
  'an edit to a deleted page brings it back': async () => {
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'Gone', parent: null })
    const push = v =>
      call('/api/elements/push', {
        method: 'POST',
        board: id,
        tab: true,
        body: { elements: [rect('g1', { version: v, versionNonce: 5 })] },
      })
    await push(1)
    const gone = await ops({ do: 'delete', id })
    assert.equal(find(gone, id), undefined)
    assert.equal((await push(2)).success, true)
    assert.ok(find(await call('/api/tree'), id))
    await ops({ do: 'delete', id })
    const back = await ops({ do: 'undelete', id })
    assert.equal(find(back, id).name, 'Gone')
    assert.equal((await call('/api/elements', { board: id })).count, 1)
  },
  'the losing edit is kept': async () => {
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'Clash', parent: null })
    const push = (v, x) =>
      call('/api/elements/push', {
        method: 'POST',
        board: id,
        tab: true,
        body: { elements: [rect('c1', { x, version: v, versionNonce: 5 })] },
      })
    await push(4, 1)
    const r = await push(3, 2)
    assert.equal(r.rejected.length, 1)
    assert.match(fs.readFileSync(path.join(projects, '.tree/conflicts.jsonl'), 'utf8'), new RegExp(id))
  },
  'history: versions survive a rename, and a restore wins': async () => {
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'Draft', parent: null })
    const draw = (el, v) =>
      call('/api/elements/push', {
        method: 'POST',
        board: id,
        tab: true,
        body: { elements: [rect(el, { version: v, versionNonce: 5 })] },
      })
    const list = async () => (await call(`/api/history?page=${id}`, { tab: true })).versions
    await draw('h1', 1)
    const first = (
      await until('a first version', async () => {
        const l = await list()
        return l.length && l
      })
    )[0]
    assert.deepEqual(first.by, ['tab'])
    await ops({ do: 'rename', id, name: "Bob's final" })
    await draw('h1', 7)
    await call('/api/elements', { method: 'POST', board: id, body: rect('h2') })
    await until('a later version, by the agent', async () => {
      const l = await list()
      return l.at(-1).sha === first.sha && l.some(v => v.by.includes('agent'))
    })
    const then = await call(`/api/history/version?page=${id}&sha=${first.sha}`, { tab: true })
    assert.deepEqual(
      then.elements.map(e => [e.id, e.version]),
      [['h1', 1]],
    )
    const r = await call('/api/history/restore', { method: 'POST', tab: true, body: { page: id, sha: first.sha } })
    assert.equal(r.success, true)
    const now = await call('/api/elements', { board: id })
    assert.deepEqual(
      now.elements.map(e => [e.id, e.version]),
      [['h1', 8]],
    )
    assert.equal((await call('/api/history?page=x', {})).status, 403)
  },
  'an empty text or a line with no points does not stop the picture of its page': async () => {
    await call('/api/projects/open', { method: 'POST', body: { name: 'Blank' } })
    const add = body => call('/api/elements', { method: 'POST', board: 'Blank', body })
    await add(rect('seen'))
    await add({ id: 'no-words', type: 'text', x: 200, y: 0, text: '' })
    await add({ id: 'no-points', type: 'line', x: 300, y: 0, points: [] })
    const shot = await call('/api/export/image', { method: 'POST', board: 'Blank', body: { format: 'svg' } })
    assert.equal(shot.status, 200, shot.error)
  },
  'a broken page fails alone': async () => {
    fs.mkdirSync(path.join(projects, 'Broken'))
    fs.writeFileSync(path.join(projects, 'Broken/canvas-state-v1.json'), '{')
    assert.equal((await call('/api/elements', { board: 'Broken' })).status, 500)
    assert.equal((await call('/api/elements', { board: 'main' })).status, 200)
  },
}

let failed = 0
try {
  await start()
  for (const [name, run] of Object.entries(tests)) {
    try {
      await run()
      console.log(`ok   ${name}`)
    } catch (error) {
      failed++
      console.log(`FAIL ${name}\n     ${error.stack.split('\n').slice(0, 6).join('\n     ')}`)
    }
  }
} finally {
  await stop()
  fs.rmSync(root, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
