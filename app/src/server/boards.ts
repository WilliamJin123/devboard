import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import path from 'node:path'
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing'
import { type BoardStore, board, createStore, onBoard } from '../core/board-store.js'
import { closeStore, commitCanvasMutation, EMPTY_STATE, fsyncDirectory, openStore } from '../core/canvas-persistence.js'
import logger from '../logger.js'

// Local patch: pages in notebooks. A page (board) is a folder that holds canvas-state-v1.json; any other
// folder is a notebook. Each has page.json: {id, order, created, paper, cover}. The id is made once and never changes; the
// path is its name and place, at most 5 deep. Agents name a page by path, tabs by id.
// Design: designs/2026-12-22-ipad-notebooks.md (1, 2). agent.mjs sets the two folders below.
export const PROJECTS_DIR = process.env.EXCALIDRAW_PROJECTS_DIR
export const CURRENT_FILE = process.env.EXCALIDRAW_CURRENT_FILE
export const projectsRoot = (): string => {
  if (!PROJECTS_DIR) throw new Error('projects off')
  return PROJECTS_DIR
}

export const STATE_FILE = 'canvas-state-v1.json',
  THUMB_FILE = 'thumb.png',
  STAR_FILE = '.star', // an empty marker; it moves and goes to the trash with its folder
  META_FILE = 'page.json'
export const MAX_DEPTH = 5

export const PAPERS = ['plain', 'dots', 'lines', 'grid'] as const
export type Paper = (typeof PAPERS)[number]
/** A notebook's cloth. The app draws each one (frontend/src/Book.tsx). */
export const COVERS = ['plum', 'sky', 'sage', 'butter', 'peach', 'rose', 'sand', 'slate'] as const
export type Cover = (typeof COVERS)[number]
export interface PageNode {
  id: string
  kind: 'page' | 'notebook'
  name: string
  path: string
  parent: string | null
  order: string
  paper: Paper
  /** A notebook's own choice; without one the app picks by its id. */
  cover?: Cover
  star: boolean
  /** When it was made. It goes with the folder, so a move or a copy to another machine keeps it. */
  created: number
  /** The state file's time; a device that holds this number holds this page. 0 for a notebook. */
  rev: number
  thumb: number
}
interface Meta {
  id: string
  order: string
  created: number
  paper?: Paper
  cover?: Cover
}

export const PAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
// A name is one folder name: letters and digits of any script, emoji, and everyday punctuation.
const NAME =
  /^[\p{L}\p{N}\p{Extended_Pictographic}][\u200d\ufe0f\p{L}\p{M}\p{N}\p{Extended_Pictographic} _\-'’&(),.+!?#@=]{0,47}$/u
export const pageName = (v: unknown): string | null => {
  const name = String(v ?? '')
    .normalize('NFC')
    .trim()
    .replace(/[. ]+$/, '')
  return NAME.test(name) ? name : null
}
export const boardPath = (v: unknown): string | null => {
  const names = String(v ?? '')
    .split('/')
    .map(pageName)
  return names.length <= MAX_DEPTH && names.every(n => n !== null) ? names.join('/') : null
}

export const projectDir = (p: string) => path.join(projectsRoot(), ...p.split('/'))
export const within = (p: string, root: string) => p === root || p.startsWith(`${root}/`)
export const parentOf = (p: string) => p.split('/').slice(0, -1).join('/')
const mtime = (file: string): number => {
  try {
    return Math.round(fs.statSync(file).mtimeMs)
  } catch {
    return 0
  }
}

/** The old file or the new one, also after a power cut. */
export function writeJson(file: string, value: unknown): void {
  const tmp = `${file}.tmp-${process.pid}`
  fs.writeFileSync(tmp, `${JSON.stringify(value)}\n`, { flush: true })
  fs.renameSync(tmp, file)
  fsyncDirectory(path.dirname(file))
}
export const readJson = <T>(file: string): T | null => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    return null
  }
}

export const isOrder = (v: unknown): v is string => {
  if (typeof v !== 'string') return false
  try {
    generateKeyBetween(v, null)
    return true
  } catch {
    return false
  }
}
/** A device says when it made a page offline. No time, or one that cannot be: now. */
export const madeAt = (v: unknown): number => {
  const now = Date.now()
  return typeof v === 'number' && v > Date.UTC(2020, 0) && v < now ? Math.round(v) : now
}
// before 12-24 the time was not kept: the folder's own says it
const folderMade = (p: string): number => {
  const { birthtimeMs, mtimeMs } = fs.statSync(projectDir(p))
  return madeAt(birthtimeMs || mtimeMs)
}
const readMeta = (p: string): Meta | null => {
  const m = readJson<Meta>(path.join(projectDir(p), META_FILE))
  if (!m || !PAGE_ID.test(m.id) || !isOrder(m.order)) return null
  if (!m.created) {
    m.created = folderMade(p)
    writeMeta(p, m)
  }
  return m
}
export const writeMeta = (p: string, meta: Meta) => writeJson(path.join(projectDir(p), META_FILE), meta)
/** A new folder comes whole, in one step: without its page.json it would be given another id, and a page without its
 * scene would be a notebook. */
export function makeFolder(p: string, meta: Meta, kind: PageNode['kind']): void {
  const to = projectDir(p)
  if (fs.existsSync(to)) {
    writeMeta(p, meta)
    return
  }
  const half = path.join(projectsRoot(), `.new-${meta.id}`) // a name with a dot is no page
  fs.rmSync(half, { recursive: true, force: true })
  fs.mkdirSync(half, { recursive: true })
  writeJson(path.join(half, META_FILE), meta)
  if (kind === 'page') writeJson(path.join(half, STATE_FILE), EMPTY_STATE)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.renameSync(half, to)
  fsyncDirectory(path.dirname(to))
}

/** Pages and notebooks side by side, in their own order. */
export const inOrder = (a: PageNode, b: PageNode) =>
  a.order < b.order ? -1 : a.order > b.order ? 1 : a.name.localeCompare(b.name)

// Every page and notebook on disk. A folder with no page.json (made by hand, or before 12-22) gets one here.
export function tree(): PageNode[] {
  const nodes: PageNode[] = []
  const seen = new Set<string>()
  const walk = (dir: string, parent: string | null, depth: number): void => {
    const found: { name: string; p: string; meta: Meta | null }[] = []
    for (const d of fs.readdirSync(dir ? projectDir(dir) : projectsRoot(), { withFileTypes: true })) {
      if (!d.isDirectory() || pageName(d.name) !== d.name.normalize('NFC')) continue
      const p = dir ? `${dir}/${d.name}` : d.name
      const meta = readMeta(p)
      // a folder copied by hand carries its source's id: the copy gets its own
      found.push({ name: d.name, p, meta: meta && !seen.has(meta.id) ? meta : null })
      if (meta) seen.add(meta.id)
    }
    const fresh = found
      .flatMap(f => (f.meta ? [] : [{ f, created: folderMade(f.p) }]))
      .sort((a, b) => a.created - b.created || a.f.name.localeCompare(b.f.name))
    if (fresh.length) {
      const last = found.reduce<string | null>((m, f) => (f.meta && (!m || f.meta.order > m) ? f.meta.order : m), null)
      generateNKeysBetween(last, null, fresh.length).forEach((order, i) => {
        const { f, created } = fresh[i] ?? {}
        if (!f || !created) return
        f.meta = { id: randomUUID(), order, created }
        seen.add(f.meta.id)
        writeMeta(f.p, f.meta)
      })
    }
    for (const { name, p, meta } of found) {
      if (!meta) continue
      const rev = mtime(path.join(projectDir(p), STATE_FILE))
      nodes.push({
        id: meta.id,
        kind: rev ? 'page' : 'notebook',
        name,
        path: p,
        parent,
        order: meta.order,
        paper: meta.paper ?? 'plain',
        ...(meta.cover && !rev ? { cover: meta.cover } : {}),
        star: fs.existsSync(path.join(projectDir(p), STAR_FILE)),
        created: meta.created,
        rev,
        thumb: rev ? mtime(path.join(projectDir(p), THUMB_FILE)) : 0,
      })
      if (!rev && depth < MAX_DEPTH) walk(p, meta.id, depth + 1)
    }
  }
  walk('', null, 1)
  return nodes.sort(inOrder)
}

// Old paths, so a session that knows a page by its former name still finds it.
const treeDir = () => path.join(projectsRoot(), '.tree')
export const treeFile = (name: string) => {
  fs.mkdirSync(treeDir(), { recursive: true })
  return path.join(treeDir(), name)
}
export function rememberPaths(moved: { id: string; from: string }[]): void {
  const file = treeFile('aliases.json')
  const aliases = readJson<Record<string, string>>(file) ?? {}
  for (const { id, from } of moved) aliases[from] = id
  writeJson(file, aliases)
}

/** A page or notebook by id, path or former path. */
export function findNode(ref: unknown, nodes = tree()): PageNode | null {
  const v = String(ref ?? '').normalize('NFC')
  if (PAGE_ID.test(v)) return nodes.find(n => n.id === v) ?? null
  const p = boardPath(v)
  if (!p) return null
  const hit = nodes.find(n => n.path.toLowerCase() === p.toLowerCase())
  if (hit?.kind === 'page') return hit
  // moved since: the page that had this name, also when a notebook has the name now
  const id = readJson<Record<string, string>>(treeFile('aliases.json'))?.[p]
  return nodes.find(n => n.id === id) ?? hit ?? null
}

// Which store this is. A device that meets another id has a Mac that came back from its backup, and sends it all it
// has (frontend/src/macStore.ts). Beside projects/, not in it: a restore must not bring the old id back.
let storeIs: string | null = null
export function storeId(): string {
  if (storeIs) return storeIs
  const file = path.join(projectsRoot(), '..', 'store-id')
  const kept = readJson<unknown>(file)
  storeIs = PAGE_ID.test(String(kept)) ? String(kept) : randomUUID()
  if (storeIs !== kept) writeJson(file, storeIs)
  return storeIs
}

// Open stores, by page id. A page loads on its first request and stays while it is in use.
const stores = new Map<string, BoardStore>()
const KEEP = 24,
  IDLE_MS = 10 * 60_000
let inUse: (id: string) => boolean = () => false
/** ws.ts says which pages a tab shows; those never close. */
export const setInUse = (test: (id: string) => boolean) => {
  inUse = test
}

export function storeOf(node: PageNode): BoardStore {
  const open = stores.get(node.id)
  if (open) {
    open.usedAt = Date.now()
    return open
  }
  for (const [id, s] of stores) {
    if (stores.size < KEEP) break
    if (Date.now() - s.usedAt < IDLE_MS || inUse(id)) continue
    closeStore(s)
    stores.delete(id)
  }
  const store = openStore(createStore(projectDir(node.path), node.id))
  stores.set(node.id, store)
  logger.info(`Loaded "${node.path}" (${store.elements.size} elements)`)
  return store
}
export const openStores = (): BoardStore[] => [...stores.values()]
export function dropStore(id: string): void {
  const s = stores.get(id)
  if (!s) return
  closeStore(s)
  stores.delete(id)
}
export const closeStores = (): void => {
  for (const s of stores.values()) closeStore(s)
  stores.clear()
}

/** The path of the board this request runs on. */
export const boardName = (): string => {
  const { dir } = board()
  return PROJECTS_DIR && dir ? path.relative(PROJECTS_DIR, dir).split(path.sep).join('/') : 'main'
}

/** Make a page with an empty scene on disk, so it is a page from its first moment. */
export function makePage(p: string, meta?: Partial<Meta>): PageNode {
  const siblings = tree().filter(n => parentOf(n.path) === parentOf(p))
  const made: Meta = {
    id: meta?.id ?? readMeta(p)?.id ?? randomUUID(),
    order: meta?.order ?? generateKeyBetween(siblings.at(-1)?.order ?? null, null),
    created: meta?.created ?? readMeta(p)?.created ?? Date.now(),
    ...(meta?.paper && meta.paper !== 'plain' ? { paper: meta.paper } : {}),
  }
  makeFolder(p, made, 'page')
  const id = readMeta(p)?.id as string
  if (!mtime(path.join(projectDir(p), STATE_FILE))) {
    const store = openStore(createStore(projectDir(p), id))
    stores.set(id, store)
    onBoard(store, () => commitCanvasMutation(() => {}))
  }
  const node = findNode(id)
  if (!node) throw new Error(`could not make ${p}`)
  return node
}

// The page a tab showed last: the board an agent gets when it names none.
export function currentNode(): PageNode {
  let name = 'main'
  try {
    name = fs.readFileSync(CURRENT_FILE as string, 'utf8').trim() || name
  } catch {
    /* first start */
  }
  const nodes = tree()
  const hit = findNode(name, nodes)
  if (hit?.kind === 'page') return hit
  const newest = nodes.filter(n => n.kind === 'page').sort((a, b) => b.rev - a.rev)[0]
  return newest ?? makePage(boardPath(name) ?? 'main')
}
export function setCurrent(node: PageNode): void {
  if (!CURRENT_FILE) return
  try {
    if (fs.readFileSync(CURRENT_FILE, 'utf8').trim() === node.path) return
  } catch {
    /* first start */
  }
  fs.writeFileSync(CURRENT_FILE, `${node.path}\n`)
}
