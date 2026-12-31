import * as fs from 'node:fs'
import path from 'node:path'
import express, { type Express, type Request, type Response } from 'express'
import { generateKeyBetween } from 'fractional-indexing'
import { fsyncDirectory, relocateStore } from '../core/canvas-persistence.js'
import logger from '../logger.js'
import {
  COVERS,
  type Cover,
  currentNode,
  dropStore,
  findNode,
  inOrder,
  isOrder,
  MAX_DEPTH,
  META_FILE,
  madeAt,
  makeFolder,
  makePage,
  openStores,
  PAGE_ID,
  PAPERS,
  type PageNode,
  type Paper,
  PROJECTS_DIR,
  pageName,
  parentOf,
  projectDir,
  projectsRoot,
  readJson,
  rememberPaths,
  STAR_FILE,
  STATE_FILE,
  storeId,
  THUMB_FILE,
  tree,
  treeFile,
  within,
  writeJson,
  writeMeta,
} from './boards.js'
import { savePaths } from './history.js'
import { fail } from './reply.js'
import { isTab } from './scratch.js'
import { broadcastAll } from './ws.js'

// Page actions. A device applies one at once on its own copy, keeps it in an outbox, and sends it when the
// Mac answers. Each carries an op id, so one sent twice runs once. The last action to arrive wins.
// Design: designs/2026-12-22-ipad-notebooks.md (2).
export type Op = { op: string; id: string } & (
  | {
      do: 'create'
      kind: 'page' | 'notebook'
      name: string
      parent: string | null
      order?: string
      created?: number
      paper?: Paper
      cover?: Cover
    }
  | { do: 'rename'; name: string }
  | { do: 'move'; parent: string | null; order?: string }
  | { do: 'order'; in: string | null; order: string }
  | { do: 'star'; on: boolean }
  | { do: 'paper'; paper: Paper }
  | { do: 'cover'; cover: Cover }
  | { do: 'delete' }
  | { do: 'undelete' }
)
export type OpResult = { op: string; ok: true } | { op: string; ok: false; error: string }

class Refused extends Error {}
function refuse(why: string): never {
  throw new Refused(why)
}

const trashDir = (id: string) => path.join(projectsRoot(), '..', 'trash', id)
interface TrashNote {
  name: string
  path: string
  parent: string | null
  at: string
}
const TRASH_NOTE = 'deleted.json'

// Op ids already run, kept in the log each op is written to.
let applied: Set<string> | null = null
const ops = (): Set<string> => {
  if (applied) return applied
  applied = new Set()
  const file = treeFile('ops.jsonl')
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  if (text && !text.endsWith('\n')) fs.appendFileSync(file, '\n') // cut off by a crash: the next line starts clean
  for (const line of text.split('\n').slice(-5000)) {
    try {
      if (line) applied.add((JSON.parse(line) as Op).op)
    } catch {
      logger.warn('A line of ops.jsonl cannot be read; the others count')
    }
  }
  return applied
}
const flushLog = (): void => {
  const fd = fs.openSync(treeFile('ops.jsonl'), 'a')
  try {
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

// A free folder name beside its siblings: "Plan", then "Plan 2"; "Dec 22", then "Dec 22 (2)". The app names a page
// the same way before the Mac answers (frontend/src/names.ts).
function freePath(parent: string, name: string, self?: string): string {
  const at = (n: string) => (parent ? `${parent}/${n}` : n)
  // by hand, not existsSync: names are looked up without case or accent form, and a Linux disk would hold both
  const same = (n: string) => n.normalize('NFC').toLowerCase()
  const taken = (p: string) => {
    const dir = path.dirname(projectDir(p))
    const leaf = same(path.basename(p))
    return same(p) !== same(self ?? '') && fs.existsSync(dir) && fs.readdirSync(dir).some(entry => same(entry) === leaf)
  }
  if (!taken(at(name))) return at(name)
  for (let i = 2; ; i++) {
    const tail = /\d$/.test(name) ? `(${i})` : String(i)
    const next = at(`${name.slice(0, 48 - tail.length - 1).trimEnd()} ${tail}`)
    if (!taken(next)) return next
  }
}

const parentPath = (nodes: PageNode[], id: string | null): string => {
  if (id === null) return ''
  const n = nodes.find(x => x.id === id)
  // the notebook went away meanwhile: the page lands at the top, never nowhere
  return n?.kind === 'notebook' ? n.path : ''
}

const metaOf = (n: PageNode, change: Partial<Pick<PageNode, 'order' | 'paper' | 'cover'>> = {}) => {
  const { order, created, paper, cover } = { ...n, ...change }
  writeMeta(n.path, { id: n.id, order, created, ...(paper !== 'plain' ? { paper } : {}), ...(cover ? { cover } : {}) })
}

const moveFolder = (from: string, to: string): void => {
  fs.renameSync(from, to)
  fsyncDirectory(path.dirname(to))
  fsyncDirectory(path.dirname(from))
}

// Rename a folder on disk; open boards inside it keep their stores, only the paths change.
function relocate(nodes: PageNode[], from: string, to: string): void {
  if (from === to) return
  // the old names first: after a crash the folder has moved or not, and both find it
  rememberPaths(nodes.filter(n => within(n.path, from)).map(n => ({ id: n.id, from: n.path })))
  fs.mkdirSync(path.dirname(projectDir(to)), { recursive: true })
  moveFolder(projectDir(from), projectDir(to))
  for (const s of openStores())
    if (s.dir && within(s.dir, projectDir(from))) relocateStore(s, projectDir(from), projectDir(to))
}

// How many folders deep it is: a page 1, a notebook always with room for a page in it.
const tallOnDisk = (dir: string): number =>
  fs.existsSync(path.join(dir, STATE_FILE))
    ? 1
    : 1 +
      Math.max(
        1,
        ...fs
          .readdirSync(dir, { withFileTypes: true })
          .filter(d => d.isDirectory() && pageName(d.name))
          .map(d => tallOnDisk(path.join(dir, d.name))),
      )

function undelete(id: string): PageNode {
  const note = readJson<TrashNote>(path.join(trashDir(id), TRASH_NOTE))
  if (!note) return refuse('not in the trash')
  const nodes = tree()
  const parent = parentPath(nodes, note.parent)
  // its notebook moved down meanwhile: too deep, the tree would not show what is in it
  const fits = parent.split('/').filter(Boolean).length + tallOnDisk(trashDir(id)) <= MAX_DEPTH
  const to = freePath(fits ? parent : '', note.name)
  moveFolder(trashDir(id), projectDir(to))
  fs.rmSync(path.join(projectDir(to), TRASH_NOTE), { force: true })
  savePaths([to], `restore ${to}`)
  return findNode(id) ?? refuse('could not restore')
}
// Is the page in this folder, at any depth?
const holdsPage = (dir: string, id: string): boolean =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .some(
      d =>
        d.isDirectory() &&
        pageName(d.name) &&
        (readJson<{ id: string }>(path.join(dir, d.name, META_FILE))?.id === id ||
          holdsPage(path.join(dir, d.name), id)),
    )
/** The entries of the trash, by the id of what was deleted. */
const trashed = (): string[] => {
  const dir = path.dirname(trashDir('x'))
  const ids = fs.existsSync(dir) ? fs.readdirSync(dir).filter(id => PAGE_ID.test(id)) : []
  return ids.filter(id => fs.existsSync(path.join(trashDir(id), TRASH_NOTE)))
}
/** A page someone deleted while another device still drew on it comes back, with the notebook it was deleted in. */
export const reviveFromTrash = (id: string): PageNode | null => {
  if (!PAGE_ID.test(id)) return null
  const all = trashed()
  const entry = all.includes(id) ? id : all.find(e => holdsPage(trashDir(e), id))
  if (!entry) return null
  undelete(entry)
  broadcastAll({ type: 'tree_changed' })
  return findNode(id)
}

function run(op: Op): void {
  const nodes = tree()
  const node = nodes.find(n => n.id === op.id) ?? null
  if (op.do === 'create') {
    if (node) return
    if (fs.existsSync(path.join(trashDir(op.id), TRASH_NOTE))) return // made, and deleted since
    const name = pageName(op.name) ?? refuse('that name has a character a folder cannot hold')
    const parent = parentPath(nodes, op.parent)
    // a notebook needs room for a page in it
    if (parent.split('/').filter(Boolean).length >= (op.kind === 'page' ? 5 : 4)) refuse('notebooks go 4 deep')
    const siblings = nodes.filter(n => parentOf(n.path) === parent)
    const order = isOrder(op.order) ? op.order : generateKeyBetween(siblings.at(-1)?.order ?? null, null)
    const p = freePath(parent, name)
    const created = madeAt(op.created)
    if (op.kind === 'page')
      makePage(p, { id: op.id, order, created, paper: PAPERS.includes(op.paper as Paper) ? op.paper : 'plain' })
    else {
      const cover = COVERS.includes(op.cover as Cover) ? { cover: op.cover } : {}
      makeFolder(p, { id: op.id, order, created, ...cover }, 'notebook')
    }
    return
  }
  if (op.do === 'undelete') {
    if (!node) undelete(op.id)
    return
  }
  if (!node) {
    if (op.do === 'delete' || op.do === 'order') return // gone already
    refuse('that page is gone')
  }
  switch (op.do) {
    case 'rename': {
      const name = pageName(op.name) ?? refuse('that name has a character a folder cannot hold')
      const to = freePath(parentOf(node.path), name, node.path)
      relocate(nodes, node.path, to)
      savePaths([node.path, to], `rename ${node.path} to ${to}`)
      return
    }
    case 'move': {
      const parent = parentPath(nodes, op.parent)
      if (within(parent, node.path)) refuse('a notebook cannot go into itself')
      const depth = Math.max(
        ...nodes
          .filter(n => within(n.path, node.path))
          .map(n => n.path.split('/').length + (n.kind === 'notebook' ? 1 : 0)),
      )
      if (parent.split('/').filter(Boolean).length + depth - node.path.split('/').length + 1 > 5)
        refuse('notebooks go 4 deep')
      const siblings = nodes.filter(n => n.id !== node.id && parentOf(n.path) === parent)
      const order = isOrder(op.order) ? op.order : generateKeyBetween(siblings.at(-1)?.order ?? null, null)
      metaOf(node, { order })
      if (parentOf(node.path) === parent) return
      const to = freePath(parent, node.name)
      relocate(nodes, node.path, to)
      savePaths([node.path, to], `move ${node.path} to ${to}`)
      return
    }
    case 'order':
      // moved elsewhere meanwhile: the order of its old notebook says nothing about its new one
      if (node.parent === op.in && isOrder(op.order)) metaOf(node, { order: op.order })
      return
    case 'star': {
      const file = path.join(projectDir(node.path), STAR_FILE)
      if (op.on) fs.writeFileSync(file, '')
      else fs.rmSync(file, { force: true })
      return
    }
    case 'paper':
      if (!PAPERS.includes(op.paper)) refuse('no such paper')
      metaOf(node, { paper: op.paper })
      return
    case 'cover':
      if (node.kind !== 'notebook' || !COVERS.includes(op.cover)) refuse('no such cover')
      metaOf(node, { cover: op.cover })
      return
    case 'delete': {
      for (const n of nodes) if (within(n.path, node.path)) dropStore(n.id)
      const to = trashDir(node.id)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      if (fs.existsSync(to)) fs.renameSync(to, `${to}-${Date.now()}`)
      const note: TrashNote = { name: node.name, path: node.path, parent: node.parent, at: new Date().toISOString() }
      writeJson(path.join(projectDir(node.path), TRASH_NOTE), note)
      moveFolder(projectDir(node.path), to)
      savePaths([node.path], `delete ${node.path}`)
      return
    }
  }
}

// The actions being run, on disk before the first one starts. A Mac that stops halfway finishes them at its next
// start, so a list sent together runs whole or not at all. Every action may run again: the tree says what is done.
const begunFile = () => treeFile('begun.json')
export function finishBegun(): void {
  const left = readJson<unknown[]>(begunFile())
  if (!Array.isArray(left) || !left.every(isOp)) return
  logger.warn(`The server stopped during ${left.length} page action(s); finishing them`)
  applyOps(left)
}

export function applyOps(list: Op[]): OpResult[] {
  const fresh = list.filter(op => !ops().has(op.op))
  if (fresh.length) writeJson(begunFile(), fresh)
  const results = list.map((op): OpResult => {
    if (ops().has(op.op)) return { op: op.op, ok: true }
    try {
      run(op)
      ops().add(op.op)
      fs.appendFileSync(treeFile('ops.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), ...op })}\n`)
      logger.info(`Page action ${op.do} ${op.id}`)
      return { op: op.op, ok: true }
    } catch (error) {
      if (!(error instanceof Refused)) logger.error(`Page action ${op.do} failed:`, error)
      return { op: op.op, ok: false, error: (error as Error).message }
    }
  })
  if (fresh.length) {
    flushLog()
    fs.rmSync(begunFile(), { force: true })
  }
  if (results.some(r => r.ok)) broadcastAll({ type: 'tree_changed' })
  return results
}

const isOp = (v: unknown): v is Op => {
  const o = v as Op
  return (
    !!o && typeof o === 'object' && PAGE_ID.test(String(o.op)) && PAGE_ID.test(String(o.id)) && typeof o.do === 'string'
  )
}

export function mountTree(app: Express): void {
  if (!PROJECTS_DIR) return
  app.get('/api/tree', (_req: Request, res: Response) => {
    const current = currentNode()
    res.json({ success: true, store: storeId(), nodes: tree(), current: current.id })
  })

  app.post('/api/tree/ops', (req: Request, res: Response) => {
    const list: unknown = req.body?.ops
    if (!Array.isArray(list) || list.length > 500 || !list.every(isOp)) return fail(res, 400, 'expected ops')
    // meant for the store before this one: a move into a notebook that is not here would end at the top. The device
    // makes what is missing first, then sends them again
    if (req.body.store && req.body.store !== storeId())
      return res.status(409).json({ success: false, error: 'another store', store: storeId() })
    res.json({ success: true, store: storeId(), results: applyOps(list), nodes: tree() })
  })

  // Deleted pages and notebooks, newest first. Nothing is ever removed from the trash.
  app.get('/api/tree/trash', (_req: Request, res: Response) => {
    const items = trashed().flatMap(id => {
      const note = readJson<TrashNote>(path.join(trashDir(id), TRASH_NOTE))
      const kind = fs.existsSync(path.join(trashDir(id), STATE_FILE)) ? 'page' : 'notebook'
      return note ? [{ id, kind, name: note.name, path: note.path, at: note.at }] : []
    })
    res.json({ success: true, items: items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) })
  })

  // For bin/draw: every page by path, and the one a tab showed last.
  app.get('/api/projects', (_req: Request, res: Response) => {
    const nodes = tree()
    const paths = (kind: PageNode['kind']) => nodes.filter(n => n.kind === kind).map(n => n.path)
    res.json({
      success: true,
      current: currentNode().path,
      projects: paths('page').sort(),
      folders: paths('notebook').sort(),
    })
  })

  // Make a page if it is new. `show`: also turn the open tabs to it.
  app.post('/api/projects/open', (req: Request, res: Response) => {
    const found = findNode(req.body?.name)
    if (found?.kind === 'notebook') return fail(res, 409, `${found.path} is a notebook; name a page in it`)
    let node = found
    if (!node) {
      const names = String(req.body?.name ?? '').split('/')
      if (names.length > 5 || !names.every(pageName))
        return fail(res, 400, 'name: letters, digits, spaces and everyday punctuation; notebooks with /')
      const p = names.map(pageName).join('/')
      const inside = tree().find(n => n.kind === 'page' && within(p, n.path))
      if (inside) return fail(res, 400, `${inside.path} is a page; a page holds no pages`)
      for (let up = parentOf(p); up; up = parentOf(up)) fs.mkdirSync(projectDir(up), { recursive: true })
      node = makePage(p)
      broadcastAll({ type: 'tree_changed' })
    }
    if (req.body?.show === true) broadcastAll({ type: 'show_page', page: node.id })
    res.json({ success: true, path: node.path, id: node.id, current: node.path })
  })

  // Thumbnails. Only a canvas tab writes one: it leaves scratch areas out.
  app.post('/api/projects/thumb', express.raw({ type: 'image/png', limit: '2mb' }), (req: Request, res: Response) => {
    if (!isTab(req)) return fail(res, 403, 'canvas tab only')
    const node = findNode(req.query.page ?? req.header('x-canvas-project'))
    if (node?.kind !== 'page' || !Buffer.isBuffer(req.body) || !req.body.length) return fail(res, 404, 'no such page')
    fs.writeFileSync(path.join(projectDir(node.path), THUMB_FILE), req.body)
    broadcastAll({ type: 'tree_changed' })
    res.json({ success: true })
  })

  app.get('/api/projects/thumb', (req: Request, res: Response) => {
    const node = findNode(req.query.page)
    if (!node?.thumb) return res.status(404).end()
    res.set('Cache-Control', 'private, no-cache').sendFile(path.resolve(projectDir(node.path), THUMB_FILE))
  })
}
export { inOrder, META_FILE }
