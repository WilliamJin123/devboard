#!/usr/bin/env node
// Pages in notebooks: writes to any page, page actions sent twice or late, names, trash, history, sockets.
// Design: designs/2026-12-22-ipad-notebooks.md. Runs dist/server.js on a throwaway folder.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID as uuid } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { runFolder } from './test-run.mjs'

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const root = runFolder()
const projects = path.join(root, 'projects')
const port = Number(process.env.PORT || 36000 + Math.floor(Math.random() * 1500))
const base = `http://127.0.0.1:${port}`
fs.mkdirSync(path.join(projects, 'main'), { recursive: true })
fs.writeFileSync(path.join(root, 'current'), 'main')
execFileSync('git', ['init', '-q'], { cwd: projects })

let child
const start = async (folder = root) => {
  child = spawn(process.execPath, [path.join(app, 'dist/server.js')], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      LOG_LEVEL: 'error',
      EXCALIDRAW_PROJECTS_DIR: path.join(folder, 'projects'),
      EXCALIDRAW_CURRENT_FILE: path.join(folder, 'current'),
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
    if (child.exitCode !== null) break
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('no server')
}
const stop = () =>
  new Promise(done => {
    if (child.exitCode !== null) return done()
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
      d = uuid(),
      e = uuid(),
      f = uuid()
    const r = await ops(
      { do: 'create', id: a, kind: 'page', name: 'Sketch', parent: null },
      { do: 'create', id: b, kind: 'page', name: 'sketch', parent: null },
      { do: 'create', id: c, kind: 'page', name: "What's next? 日本 🚀", parent: null },
      { do: 'create', id: d, kind: 'page', name: '../out', parent: null },
      { do: 'create', id: e, kind: 'page', name: 'Caf\u00e9', parent: null },
      { do: 'create', id: f, kind: 'page', name: 'Cafe\u0301', parent: null },
    )
    assert.equal(find(r, b).name, 'sketch 2')
    assert.equal(find(r, f).name.normalize('NFC'), 'Caf\u00e9 2') // one name, two ways to write the accent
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
  'the day it was made is kept through a rename, a move and a restart': async () => {
    const [book, page, late, bare] = [uuid(), uuid(), uuid(), path.join(projects, 'By hand')]
    const day = Date.now() - 30 * 86_400_000
    let r = await ops(
      { do: 'create', id: book, kind: 'notebook', name: 'Dated', parent: null, created: day },
      { do: 'create', id: page, kind: 'page', name: 'Old', parent: null, created: day + 5 },
      { do: 'create', id: late, kind: 'page', name: 'From tomorrow', parent: null, created: Date.now() + 1e9 },
    )
    assert.ok(find(r, late).created <= Date.now()) // a device with a wrong clock
    r = await ops({ do: 'rename', id: page, name: 'Older' }, { do: 'move', id: page, parent: book })
    assert.deepEqual([find(r, book).created, find(r, page).created], [day, day + 5])
    fs.mkdirSync(bare)
    await stop()
    await start()
    r = await call('/api/tree')
    assert.equal(find(r, page).created, day + 5)
    assert.ok(Math.abs(r.nodes.find(n => n.path === 'By hand').created - Date.now()) < 60_000) // the folder's own time
  },
  'notebooks go 4 deep, with room for a page in the last one': async () => {
    const ids = [uuid(), uuid(), uuid(), uuid(), uuid()]
    const r = await ops(
      ...ids.map((id, i) => ({
        do: 'create',
        id,
        kind: 'notebook',
        name: `Level ${i + 1}`,
        parent: ids[i - 1] ?? null,
      })),
      { do: 'create', id: uuid(), kind: 'page', name: 'At the bottom', parent: ids[3] },
    )
    assert.deepEqual(
      r.results.map(x => x.ok),
      [true, true, true, true, false, true],
    )
    const top = uuid()
    const m = await ops(
      { do: 'create', id: top, kind: 'notebook', name: 'Above', parent: null },
      { do: 'move', id: ids[0], parent: top },
      { do: 'move', id: ids[1], parent: top },
    )
    assert.deepEqual(
      m.results.map(x => x.ok),
      [true, false, true],
    )
  },
  'a new order never brings back a page that was moved away': async () => {
    const [from, to, a, b] = [uuid(), uuid(), uuid(), uuid()]
    await ops(
      { do: 'create', id: from, kind: 'notebook', name: 'From', parent: null },
      { do: 'create', id: to, kind: 'notebook', name: 'To', parent: null },
      { do: 'create', id: a, kind: 'page', name: 'Went', parent: from, order: 'a1' },
      { do: 'create', id: b, kind: 'page', name: 'Stayed', parent: from, order: 'a2' },
      { do: 'move', id: a, parent: to, order: 'a5' },
    )
    // a device that was away put them in order before it heard of the move
    const r = await ops({ do: 'order', id: a, in: from, order: 'a8' }, { do: 'order', id: b, in: from, order: 'a7' })
    assert.ok(r.results.every(x => x.ok))
    assert.deepEqual([find(r, a).parent, find(r, a).order], [to, 'a5'])
    assert.deepEqual([find(r, b).parent, find(r, b).order], [from, 'a7'])
  },
  'a chapter restored where it no longer fits comes back at the top, with its pages': async () => {
    const [a, b, d, page, x, y, z] = Array.from({ length: 7 }, uuid)
    const book = (id, name, parent) => ({ do: 'create', id, kind: 'notebook', name, parent })
    await ops(
      book(a, 'Low', null),
      book(b, 'Mid', a),
      book(d, 'Deep', b),
      { do: 'create', id: page, kind: 'page', name: 'Bottom', parent: d },
      book(x, 'Outer', null),
      book(y, 'Inner', x),
      book(z, 'Core', y),
      { do: 'delete', id: b },
      { do: 'move', id: a, parent: z },
    )
    const r = await ops({ do: 'undelete', id: b })
    assert.equal(find(r, a).path, 'Outer/Inner/Core/Low')
    assert.equal(find(r, page).path, 'Mid/Deep/Bottom')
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
  'an edit to a page of a deleted notebook brings the notebook back, wherever the page was in it': async () => {
    const [book, chapter, deep, side, alone] = Array.from({ length: 5 }, uuid)
    await ops(
      { do: 'create', id: book, kind: 'notebook', name: 'Thrown', parent: null },
      { do: 'create', id: chapter, kind: 'notebook', name: 'Part', parent: book },
      { do: 'create', id: deep, kind: 'page', name: 'Deep', parent: chapter },
      { do: 'create', id: side, kind: 'page', name: 'Side', parent: book },
      { do: 'create', id: alone, kind: 'page', name: 'Alone', parent: book },
      { do: 'delete', id: alone },
      { do: 'delete', id: book },
    )
    const push = id =>
      call('/api/elements/push', {
        method: 'POST',
        board: id,
        tab: true,
        body: { elements: [rect('d1', { version: 2, versionNonce: 5 })] },
      })
    assert.equal((await push(uuid())).status, 404)
    assert.equal((await call('/api/elements', { board: deep, tab: true })).status, 404) // a read brings nothing back
    assert.equal((await push(deep)).success, true)
    let t = await call('/api/tree')
    assert.deepEqual([find(t, deep)?.path, find(t, side)?.path], ['Thrown/Part/Deep', 'Thrown/Side'])
    assert.equal(find(t, alone), undefined) // it was deleted by itself
    assert.equal((await call('/api/elements', { board: deep })).count, 1)
    // a chapter deleted before its notebook: the entry that holds the page comes back, and nothing else
    await ops({ do: 'delete', id: chapter }, { do: 'delete', id: book })
    assert.equal((await push(deep)).success, true)
    t = await call('/api/tree')
    assert.deepEqual([find(t, deep)?.path, find(t, side)], ['Part/Deep', undefined])
  },
  'a push that wins over an edit its device never saw keeps that edit': async () => {
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'Unseen', parent: null })
    const push = async (v, x, seen) => {
      const elements = [rect('u1', { x, version: v, versionNonce: 5 })]
      const body = { elements, ...(seen && { seen: { u1: seen } }) }
      const r = await call('/api/elements/push', { method: 'POST', board: id, tab: true, body })
      assert.equal(r.applied?.length, 1, JSON.stringify(r))
    }
    const file = path.join(projects, '.tree/conflicts.jsonl')
    const kept = () =>
      (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : [])
        .map(l => JSON.parse(l))
        .filter(l => l.page === id)
        .map(l => [l.lost.x, l.won.x])
    await push(1, 1, [])
    await push(4, 2, ['1:5'])
    await push(6, 3, ['1:5', '4:5']) // the answer to the push before was lost
    assert.deepEqual(kept(), [])
    await call('/api/elements/u1', { method: 'PUT', board: id, body: { x: 50 } })
    await push(9, 4, ['6:5'])
    assert.deepEqual(kept(), [[50, 4]])
    await push(9, 4, ['6:5']) // sent again: no second line
    await call('/api/elements/u1', { method: 'PUT', board: id, body: { x: 60 } })
    await push(12, 5) // an old app says nothing
    assert.equal(kept().length, 1)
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
  'a push that changes nothing writes nothing': async () => {
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'Twice', parent: null })
    const body = { elements: [rect('t1', { version: 3, versionNonce: 5 })] }
    const push = tab => call('/api/elements/push', { method: 'POST', board: id, tab, body })
    const { rev } = await push(true)
    const again = await push(true)
    assert.deepEqual([again.applied.length, again.rev], [1, rev])
    assert.equal(Math.round(fs.statSync(path.join(projects, 'Twice/canvas-state-v1.json')).mtimeMs), rev)
    assert.equal((await push(false)).status, 403)
  },
  'a push over 10 MB says so': async () => {
    const body = { elements: [rect('big', { version: 1, name: 'x'.repeat(11e6) })] }
    assert.equal((await call('/api/elements/push', { method: 'POST', board: 'main', tab: true, body })).status, 413)
  },
  'scratch work: an agent does not see it, its images, or write over it': async () => {
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'Rough', parent: null })
    const v = { version: 1, versionNonce: 5 }
    const PIXEL = 'data:image/png;base64,iVBORw0KGgo='
    const files = ['in', 'out'].map(f => ({ id: f, dataURL: PIXEL, mimeType: 'image/png', created: 1 }))
    await call('/api/files', { method: 'POST', board: id, tab: true, body: { files } })
    const elements = [
      { ...rect('area', { ...v, width: 100, height: 100 }), type: 'frame', name: 'Scratch' },
      rect('idea', { ...v, x: 20 }),
      { ...rect('pic', { ...v, x: 40, fileId: 'in' }), type: 'image' },
      { ...rect('shown', { ...v, x: 400, fileId: 'out' }), type: 'image' },
    ]
    const r = await call('/api/elements/push', { method: 'POST', board: id, tab: true, body: { elements } })
    assert.equal(r.applied?.length, 4, JSON.stringify(r))
    const ids = async tab => (await call('/api/elements', { board: id, tab })).elements.map(e => e.id).sort()
    assert.deepEqual(await ids(false), ['area', 'shown'])
    assert.deepEqual((await call('/api/files?only=ids', { board: id })).ids, ['out'])
    assert.deepEqual((await call('/api/files?only=ids', { board: id, tab: true })).ids, ['in', 'out'])
    const add = (url, body) => call(url, { method: 'POST', board: id, body }).then(x => x.status)
    assert.equal(await add('/api/elements', rect('idea')), 404)
    assert.equal(await add('/api/elements/batch', { elements: [rect('new'), rect('area')] }), 403)
    // an agent brings its export back: the frame in it is ours, and stays
    assert.equal(await add('/api/elements/batch', { replace: true, elements: [rect('area'), rect('new')] }), 200)
    assert.deepEqual(await ids(true), ['area', 'idea', 'new', 'pic'])
    const frame = (await call('/api/elements', { board: id, tab: true })).elements.find(e => e.id === 'area')
    assert.equal(frame.type, 'frame')
  },
  'a stop before the version: the next start makes it': async () => {
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'Cut off', parent: null })
    await call('/api/elements', { method: 'POST', board: id, body: rect('c1') })
    fs.appendFileSync(path.join(root, 'notes.jsonl'), '{"id":1,"to":"","text":"kept"}\n{"id":2,"te')
    child.kill('SIGKILL') // before its 150 ms are over
    await new Promise(done => child.once('exit', done))
    await start()
    await until('its version', async () => (await call(`/api/history?page=${id}`, { tab: true })).versions.length)
    await call('/api/notify', { method: 'POST', board: 'main', body: { text: 'after' } })
    const notes = fs.readFileSync(path.join(root, 'notes.jsonl'), 'utf8').trim().split('\n')
    assert.deepEqual(
      notes.map(l => JSON.parse(l).text),
      ['kept', 'after'],
    )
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
    fs.writeFileSync(path.join(projects, '.media/clip.mp4'), 'a video')
    await draw('h1', 1)
    const first = (
      await until('a first version', async () => {
        const l = await list()
        return l.length && l
      })
    )[0]
    assert.deepEqual(first.by, ['tab'])
    const held = execFileSync('git', ['ls-tree', '-r', '--name-only', first.sha], { cwd: projects, encoding: 'utf8' })
    assert.match(held, /^\.media\/clip\.mp4$/m, 'a version holds the videos it needs')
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
    await until('the restore, by him', async () => {
      const [last] = await list()
      return /^restore/.test(last.note) && last.by.join() === 'tab'
    })
    // git cannot keep today's page: nothing is brought back
    const lock = path.join(projects, '.git/index.lock')
    fs.writeFileSync(lock, '')
    const no = await call('/api/history/restore', { method: 'POST', tab: true, body: { page: id, sha: first.sha } })
    fs.rmSync(lock)
    assert.equal(no.status, 500)
    assert.equal((await call('/api/elements', { board: id })).elements[0].version, 8)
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
  'a broken or locked page a screen showed last does not stop the start': async () => {
    const at = path.join(projects, 'Broken')
    const alone = async why => {
      const r = await call('/api/elements', { board: 'Broken' })
      assert.equal(r.status, 500)
      assert.match(r.error, why)
      assert.equal((await call('/api/elements', { board: 'main' })).status, 200)
      assert.notEqual((await call('/api/projects')).current, 'Broken')
      assert.equal((await call('/api/elements')).status, 200) // no page named: the one it shows
    }
    await stop()
    fs.writeFileSync(path.join(root, 'current'), 'Broken')
    await start()
    await alone(/not valid JSON/)
    await stop()
    fs.copyFileSync(path.join(projects, 'main/canvas-state-v1.json'), path.join(at, 'canvas-state-v1.json'))
    const token = uuid()
    fs.mkdirSync(path.join(at, 'canvas-state.lock'))
    fs.writeFileSync(
      path.join(at, `canvas-state.lock/owner-${token}.json`),
      JSON.stringify({ pid: process.pid, token }),
    )
    fs.writeFileSync(path.join(root, 'current'), 'Broken')
    await start()
    await alone(/already owned/)
  },
  'a start with no page that loads still answers': async () => {
    await stop()
    const bare = path.join(root, 'bare')
    fs.mkdirSync(path.join(bare, 'projects/Only'), { recursive: true })
    fs.writeFileSync(path.join(bare, 'projects/Only/canvas-state-v1.json'), '{')
    fs.writeFileSync(path.join(bare, 'current'), 'Only')
    await start(bare)
    assert.equal((await call('/health')).status, 'healthy')
    assert.equal((await call('/api/elements', { board: 'Only' })).status, 500)
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'New', parent: null })
    assert.equal((await call('/api/elements', { board: id })).status, 200)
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
