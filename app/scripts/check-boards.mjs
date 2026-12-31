#!/usr/bin/env node
// Pages in notebooks: writes to any page, page actions sent twice or late, names, trash, history, sockets.
// Design: designs/2026-12-22-ipad-notebooks.md. Runs dist/server.js on a throwaway folder.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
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

const PIXEL = 'data:image/png;base64,iVBORw0KGgo='
const gone = id => rect(id, { version: 9, versionNonce: 5, isDeleted: true })
/** A page with a scratch frame ("area") that holds a shape and an image, and an image beside it. */
const scratchPage = async name => {
  const id = uuid()
  await ops({ do: 'create', id, kind: 'page', name, parent: null })
  const v = { version: 1, versionNonce: 5 }
  const files = ['in', 'out'].map(f => ({ id: f, dataURL: PIXEL, mimeType: 'image/png', created: 1 }))
  await call('/api/files', { method: 'POST', board: id, tab: true, body: { files } })
  const push = elements =>
    call('/api/elements/push', { method: 'POST', board: id, tab: true, body: { elements } }).then(r => {
      assert.equal(r.applied?.length, elements.length, JSON.stringify(r))
    })
  await push([
    { ...rect('area', { ...v, width: 100, height: 100 }), type: 'frame', name: 'Scratch' },
    rect('idea', { ...v, x: 20 }),
    { ...rect('pic', { ...v, x: 40, fileId: 'in' }), type: 'image' },
    { ...rect('shown', { ...v, x: 400, fileId: 'out' }), type: 'image' },
  ])
  return { id, push }
}

/** Two pages, `<name>?` (git reads a ? as any letter) and `<name> too`, each with a version in git. */
const twoPages = async name => {
  const git = (...args) => execFileSync('git', args, { cwd: projects, encoding: 'utf8' })
  const ids = [uuid(), uuid()]
  const names = [`${name}?`, `${name} too`]
  await ops(...ids.map((id, i) => ({ do: 'create', id, kind: 'page', name: names[i], parent: null })))
  for (const board of ids) await call('/api/elements', { method: 'POST', board, body: rect('k1') })
  for (const id of ids)
    await until('a version', async () => (await call(`/api/history?page=${id}`, { tab: true })).versions?.length)
  const inGit = page => git('show', `HEAD:${page}/canvas-state-v1.json`)
  return { git, inGit, was: inGit(names[0]), at: page => path.join(projects, page, 'canvas-state-v1.json') }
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
  'the store has an id of its own, and page actions meant for another store do not run': async () => {
    const file = path.join(root, 'store-id')
    const { store, nodes } = await call('/api/tree')
    assert.match(String(store), /^[0-9a-f-]{36}$/)
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')), store)
    const scene = () =>
      call('/api/projects/scene', { method: 'POST', tab: true, body: { page: nodes.find(n => n.kind === 'page').id } })
    assert.equal((await scene()).store, store)
    const id = uuid()
    const make = { op: uuid(), do: 'create', id, kind: 'page', name: 'Elsewhere', parent: null }
    const send = to => call('/api/tree/ops', { method: 'POST', body: { ops: [make], store: to } })
    const no = await send(uuid())
    assert.deepEqual([no.status, no.store], [409, store])
    assert.equal(find(await call('/api/tree'), id), undefined)
    const yes = await send(store)
    assert.deepEqual([yes.status, yes.store, !!find(yes, id)], [200, store, true])
    await stop()
    await start()
    assert.equal((await call('/api/tree')).store, store, 'the same after a restart')
    await stop()
    fs.rmSync(file)
    await start()
    assert.notEqual((await scene()).store, store)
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
    const over = [
      [3, 50], // the agent's write over his
      [50, 4],
    ]
    assert.deepEqual(kept(), over)
    await push(9, 4, ['6:5']) // sent again: no second line
    await call('/api/elements/u1', { method: 'PUT', board: id, body: { x: 60 } })
    await push(12, 5) // an old app says nothing
    assert.deepEqual(kept(), [...over, [4, 60]])
  },
  'a shape deleted after a push stays deleted when that push comes again; a newer edit brings it back': async () => {
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'Again', parent: null })
    const push = (v, versionNonce = 5) =>
      call('/api/elements/push', {
        method: 'POST',
        board: id,
        tab: true,
        body: { elements: [rect('r1', { version: v, versionNonce })] },
      })
    const there = async () => (await call('/api/elements', { board: id })).elements.map(e => e.version)
    await push(3)
    await call('/api/elements/r1', { method: 'DELETE', board: id })
    for (const back of [() => push(3), () => push(2), () => push(3, 6)]) {
      const r = await back()
      assert.deepEqual([r.applied, r.rejected.map(e => [e.id, e.isDeleted, e.version])], [[], [['r1', true, 3]]])
      assert.deepEqual(await there(), [])
    }
    await stop()
    await start()
    assert.equal((await push(3)).applied.length, 0, 'also after a restart')
    assert.equal((await push(4)).applied.length, 1)
    assert.deepEqual(await there(), [4])
    // opened from a file: as old as the one deleted, and new here
    await call('/api/elements/r1', { method: 'DELETE', board: id })
    const body = { elements: [rect('r1', { version: 2, versionNonce: 5 })], fresh: ['r1'] }
    assert.equal((await call('/api/elements/push', { method: 'POST', board: id, tab: true, body })).applied.length, 1)
    // made again by an agent, it is newer than the one deleted
    await call('/api/elements/r1', { method: 'DELETE', board: id })
    await call('/api/elements', { method: 'POST', board: id, body: rect('r1') })
    assert.deepEqual(await there(), [3])
    // the backup has the list with the page
    const git = (...args) => execFileSync('git', args, { cwd: projects, encoding: 'utf8' })
    await until('its version', async () => (await call(`/api/history?page=${id}`, { tab: true })).versions.length)
    assert.match(git('show', 'HEAD:.tree/deleted.jsonl'), new RegExp(id))
  },
  'what was deleted is known for 90 days': async () => {
    const id = uuid()
    const file = path.join(projects, '.tree/deleted.jsonl')
    await ops({ do: 'create', id, kind: 'page', name: 'Long ago', parent: null })
    await stop()
    const line = (el, days) =>
      `${JSON.stringify({ at: Date.now() - days * 86_400_000, page: id, id: el, version: 3, versionNonce: 5 })}\n`
    fs.appendFileSync(file, `${line('old', 91)}${line('late', 89)}{"at":1,"pa`)
    await start()
    const elements = ['old', 'late'].map(el => rect(el, { version: 3, versionNonce: 5 }))
    const r = await call('/api/elements/push', { method: 'POST', board: id, tab: true, body: { elements } })
    assert.deepEqual([r.applied.map(e => e.id), r.rejected.map(e => e.id)], [['old'], ['late']])
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /"old"|"pa$/)
  },
  "an agent's write over a shape a device wrote keeps that shape": async () => {
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'Over his', parent: null })
    const push = async (...elements) => {
      const r = await call('/api/elements/push', { method: 'POST', board: id, tab: true, body: { elements } })
      assert.equal(r.applied?.length, elements.length, JSON.stringify(r))
    }
    const file = path.join(projects, '.tree/conflicts.jsonl')
    const kept = () =>
      (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : [])
        .map(l => JSON.parse(l))
        .filter(l => l.page === id)
        .map(l => [l.lost.id, l.lost.x, l.won.x])
    const put = (el, body) => call(`/api/elements/${el}`, { method: 'PUT', board: id, body })
    const v = { version: 3, versionNonce: 5 }
    await push(rect('p1', { ...v, x: 7 }), rect('p2', { ...v, x: 8 }), rect('p3', { ...v, x: 9 }))
    assert.equal((await put('p1', { x: 7, width: 10 })).status, 200)
    assert.deepEqual(kept(), [], 'it changed nothing')
    assert.equal((await put('p1', { x: 50 })).element.x, 50)
    assert.deepEqual(kept(), [['p1', 7, 50]])
    await put('p1', { x: 60 }) // its own shape now
    assert.equal(kept().length, 1)
    await call('/api/elements', { method: 'POST', board: id, body: rect('p2', { x: 80 }) })
    await call('/api/elements/batch', { method: 'POST', board: id, body: { elements: [rect('p3', { x: 90 })] } })
    assert.deepEqual(kept().slice(1), [
      ['p2', 8, 80],
      ['p3', 9, 90],
    ])
    await call('/api/elements', { method: 'POST', board: id, body: rect('p2', { x: 81 }) })
    assert.equal(kept().length, 3)
    // his words in a box: the agent writes others
    const words = { type: 'text', text: 'His', originalText: 'His', containerId: 'b1', fontSize: 20, x: 5 }
    await push(rect('b1', v), rect('w1', { ...v, ...words }))
    await put('b1', { x: 30 }) // the words go along
    assert.deepEqual(kept().slice(3), [['b1', 0, 30]])
    await put('b1', { text: 'Hers' })
    assert.deepEqual(
      kept()
        .slice(4)
        .map(l => l[0]),
      ['w1'],
    )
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
    const { id } = await scratchPage('Rough')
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
  "scratch work: an image only it uses is no one else's to read or delete": async () => {
    const { id } = await scratchPage('Rough images')
    const status = (url, more) => call(url, { board: id, ...more }).then(r => r.status)
    assert.equal(await status('/api/files/in'), 404)
    assert.equal(await status('/api/files/out'), 200)
    assert.equal(await status('/api/files/in', { tab: true }), 200)
    assert.equal(await status(`/api/files/in?board=${id}`, { board: 'main' }), 404, 'asked from another page')
    assert.equal(await status(`/api/files/in?board=${id}`, { board: 'main', tab: true }), 200)
    assert.equal(await status('/api/files/in', { method: 'DELETE' }), 404)
    const bytes = dataURL => ({ method: 'POST', body: { files: [{ id: 'in', dataURL, mimeType: 'image/png' }] } })
    assert.equal(await status('/api/files', bytes('data:image/png;base64,AAAA')), 409)
    assert.equal(await status('/api/files', bytes(PIXEL)), 200, 'the same image is the same id')
    assert.equal(await status('/api/files/in'), 404, "and still not the agent's")
  },
  'scratch work: what was scratch in a snapshot stays hidden, and a restore keeps what he took out': async () => {
    const { id, push } = await scratchPage('Rough past')
    const at = (url, more) => call(url, { board: id, ...more })
    const ids = r => r.elements.map(e => e.id).sort()
    const save = name => at('/api/snapshots', { method: 'POST', body: { name } })
    assert.equal((await save('before')).elementCount, 2)
    // he erases the frame and the picture; the idea stays, in the open now
    await push([gone('area'), gone('pic')])
    const read = await at('/api/snapshots/before')
    assert.deepEqual(ids(read.snapshot), ['area', 'shown'])
    assert.equal((await at('/api/snapshots')).snapshots[0].elementCount, 2)
    assert.equal((await at('/api/snapshots', { tab: true })).snapshots[0].elementCount, 4)
    assert.equal(ids((await at('/api/snapshots/before', { tab: true })).snapshot).length, 4)
    assert.deepEqual((await at('/api/files?only=ids')).ids, ['out'], 'the snapshot still has the image as scratch')
    const cli = (...args) =>
      execFileSync(process.execPath, [path.join(app, 'dist/bin.js'), ...args], {
        env: { ...process.env, DRAW_BOARD: id, EXPRESS_SERVER_URL: base, EXCALIDRAW_NO_AUTOSTART: '1' },
        encoding: 'utf8',
      })
    assert.equal(JSON.parse(cli('snapshot', 'restore', 'before')).restored, 2)
    assert.deepEqual(ids(await at('/api/elements', { tab: true })), ['area', 'idea', 'shown'])
    assert.deepEqual(ids(await at('/api/elements')), ['area', 'shown'], 'back under its frame, and hidden again')
  },
  "scratch work: an agent's sync neither writes over it nor counts it": async () => {
    const { id } = await scratchPage('Rough sync')
    const body = { elements: [rect('area'), rect('idea', { x: 900 }), rect('new', { x: 500 })] }
    const r = await call('/api/elements/sync', { method: 'POST', board: id, body })
    assert.deepEqual([r.count, r.beforeCount, r.afterCount], [1, 2, 2])
    const all = (await call('/api/elements', { board: id, tab: true })).elements
    assert.deepEqual(all.map(e => e.id).sort(), ['area', 'idea', 'new', 'pic'])
    assert.equal(all.find(e => e.id === 'area').type, 'frame')
    assert.equal(all.find(e => e.id === 'idea').x, 20)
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
  'history: a page cleared to nothing says who did it': async () => {
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'Emptied', parent: null })
    const list = async () => (await call(`/api/history?page=${id}`, { tab: true })).versions
    const draw = el => call('/api/elements/push', { method: 'POST', board: id, tab: true, body: { elements: [el] } })
    await draw(rect('e1', { version: 1, versionNonce: 5 }))
    await until('a first version', async () => (await list()).length === 1)
    await draw(gone('e1'))
    await until('the empty version', async () => (await list()).length === 2)
    assert.deepEqual((await list())[0].by, ['tab'])
  },
  'history: a page git had staged when the server stopped gets its version': async () => {
    const id = uuid()
    await ops({ do: 'create', id, kind: 'page', name: 'Staged', parent: null })
    await stop() // before any version
    execFileSync('git', ['add', '-A', '--', 'Staged'], { cwd: projects })
    await start()
    await until('its version', async () => (await call(`/api/history?page=${id}`, { tab: true })).versions.length)
  },
  'history and the nightly backup leave out a video that is still coming in': async () => {
    const id = uuid()
    const git = (...args) => execFileSync('git', args, { cwd: projects, encoding: 'utf8' })
    fs.writeFileSync(path.join(projects, '.media/.tmp-half.in'), 'half a video')
    await ops({ do: 'create', id, kind: 'page', name: 'Filmed', parent: null })
    await call('/api/elements', { method: 'POST', board: id, body: rect('f1') })
    await until('a version', async () => (await call(`/api/history?page=${id}`, { tab: true })).versions.length)
    assert.doesNotMatch(git('ls-files', '.media'), /tmp/)
    fs.copyFileSync(path.join(app, '../agent.mjs'), path.join(root, 'agent.mjs'))
    // there is no GitHub to push to: it stops there, after its commit
    fs.writeFileSync(path.join(projects, 'by-hand.txt'), 'x')
    assert.throws(
      () => execFileSync(process.execPath, [path.join(root, 'agent.mjs'), 'backup'], { stdio: 'pipe' }),
      /origin/,
    )
    assert.match(git('ls-files'), /^by-hand\.txt$/m)
    assert.doesNotMatch(git('ls-files', '.media'), /tmp/)
    fs.rmSync(path.join(projects, '.media/.tmp-half.in'))
  },
  'a page that does not parse is not in what a start commits; another page is': async () => {
    const { git, at, was, inGit } = await twoPages('Torn')
    await stop()
    fs.writeFileSync(at('Torn?'), '{"cut')
    git('add', '-A', '--', ':(literal)Torn?') // a stop between git's add and its commit
    fs.writeFileSync(at('Torn too'), fs.readFileSync(at('Torn too'), 'utf8').replace('"k1"', '"k2"'))
    await start()
    await until('the other page', () => inGit('Torn too').includes('"k2"'))
    assert.equal(inGit('Torn?'), was)
    fs.writeFileSync(at('Torn?'), was)
  },
  'a page that does not parse stays out of the nightly backup; the rest goes up, and the job says so': async () => {
    const { git, at, was } = await twoPages('Night')
    const hub = path.join(root, 'hub.git')
    execFileSync('git', ['init', '-q', '--bare', hub])
    git('remote', 'add', 'origin', hub)
    fs.copyFileSync(path.join(app, '../agent.mjs'), path.join(root, 'agent.mjs'))
    fs.writeFileSync(at('Night?'), '{"cut')
    fs.writeFileSync(path.join(projects, 'by-night.txt'), 'x')
    const night = spawnSync(process.execPath, [path.join(root, 'agent.mjs'), 'backup'], { encoding: 'utf8' })
    fs.writeFileSync(at('Night?'), was)
    git('remote', 'remove', 'origin')
    assert.match(night.stdout, /pushed/, night.stderr)
    assert.match(night.stderr, /broken page.*Night\?/)
    assert.equal(night.status, 1)
    const pushed = f => execFileSync('git', ['show', `HEAD:${f}`], { cwd: hub, encoding: 'utf8' })
    assert.equal(pushed('by-night.txt'), 'x')
    assert.equal(pushed('Night?/canvas-state-v1.json'), was)
  },
  'a note no one heard waits for its session; one to all, for the first session within a day': async () => {
    const day = 86_400_000
    const old = [
      { id: Date.now() - 3 * day, to: '', text: 'old, to all', waits: true },
      { id: Date.now() - 3 * day + 1, to: 'late', text: 'old, to late', waits: true },
      { id: Date.now() - 1000, to: '', text: 'heard by another' },
    ]
    await stop()
    const line = n => `${JSON.stringify({ at: '', project: 'main', ids: [], ...n })}\n`
    fs.writeFileSync(path.join(root, 'notes.jsonl'), old.map(line).join(''))
    await start()
    // a copy, so its watch folder is this run's
    fs.mkdirSync(path.join(root, 'app/scripts'), { recursive: true })
    const script = path.join(root, 'app/scripts/watch.mjs')
    fs.copyFileSync(path.join(app, 'scripts/watch.mjs'), script)
    const heard = async (name, then) => {
      const w = spawn(process.execPath, [script, '--name', name], { env: { ...process.env, EXPRESS_SERVER_URL: base } })
      let out = ''
      let on = false
      w.stdout.on('data', d => (out += d))
      w.stderr.on('data', () => (on = true))
      await until('it listens', () => on)
      await then?.()
      await new Promise(r => setTimeout(r, 500)) // what waits comes at once
      const gone = new Promise(r => w.once('exit', r))
      w.kill()
      await gone
      return [...out.matchAll(/: "(.*?)"\./g)].map(m => m[1])
    }
    const note = (text, to) => call('/api/notify', { method: 'POST', board: 'main', body: { text, to } })
    assert.equal((await note('to all')).reached, 0)
    await note('to late', 'late')
    assert.deepEqual(await heard('first'), ['to all'])
    assert.deepEqual(await heard('second'), [], 'one session took it')
    assert.deepEqual(await heard('late'), ['old, to late', 'to late'])
    assert.deepEqual(await heard('late'), [], 'each comes once')
    assert.deepEqual(await heard('live', () => note('now', 'live')), ['now'], 'and one sent while it listens')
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
