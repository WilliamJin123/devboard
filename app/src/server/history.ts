import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import type { Express, Request, Response } from 'express'
import { type Actor, actor, type BoardStore, board, onBoard, onSaved } from '../core/board-store.js'
import { commitCanvasMutation } from '../core/canvas-persistence.js'
import logger from '../logger.js'
import type { ServerElement } from '../types.js'
import { findNode, type PageNode, PROJECTS_DIR, projectDir, readJson, STATE_FILE, storeOf, tree } from './boards.js'
import { aboveDeleted, DELETED_FILE } from './deleted.js'
import { fail } from './reply.js'
import { isTab } from './scratch.js'
import { broadcast } from './ws.js'

// Page history. The boards folder is a git repo already (pushed every hour), so a version of a
// page is a commit: one after QUIET_MS with no edit, and at least one every STEADY_MS of steady work.
// Design: designs/2026-12-22-ipad-notebooks.md (5).
const QUIET_MS = Number(process.env.DEVBOARD_HISTORY_QUIET_MS ?? 3 * 60_000)
const STEADY_MS = Math.max(QUIET_MS, 20 * 60_000)

const NO_TEMP = ':(exclude,glob).media/.tmp-*' // media.ts names them so; agent.mjs leaves them out too
const TRAILER = 'Page: '
const BY = 'By: ' // who edited since the version before: tab, agent or both
const editors = new Map<string, Set<Actor>>() // by page id, until a commit takes them

const exec = promisify(execFile)
const repo = (): boolean => !!PROJECTS_DIR && fs.existsSync(path.join(PROJECTS_DIR, '.git'))
const git = async (...args: string[]): Promise<string> =>
  (await exec('git', ['-c', 'core.quotePath=false', ...args], { cwd: PROJECTS_DIR, maxBuffer: 1 << 28 })).stdout

// one git at a time: two would fight over its index lock
let queue: Promise<unknown> = Promise.resolve()
const serial = <T>(job: () => Promise<T>): Promise<T> => {
  const next = queue.then(job, job)
  queue = next.catch(() => {})
  return next
}

let deletedSize = 0 // of the list of deletes, when git last took it
/** Commit these paths as they are now. Never throws: false when git could not. */
export function savePaths(paths: string[], note: string): Promise<boolean> {
  if (!repo()) return Promise.resolve(true)
  return serial(async () => {
    try {
      const known = (await git('ls-files', '-z', '--', ...paths.map(p => `:(literal)${p}`))).length > 0
      const live = paths.filter(p => fs.existsSync(projectDir(p)))
      if (live.length) await git('add', '-A', '--', ...live.map(p => `:(literal)${p}`))
      // the videos too: a version pushed without its video could not be restored. Not one still coming in
      if (fs.existsSync(path.join(PROJECTS_DIR as string, '.media'))) await git('add', '-A', '--', '.media', NO_TEMP)
      // and what was deleted, when there is more of it: a restore must know it. Without it a version is still good
      const deleted = `.tree/${DELETED_FILE}`
      const size = fs.statSync(path.join(PROJECTS_DIR as string, deleted), { throwIfNoEntry: false })?.size ?? 0
      if (size !== deletedSize) await git('add', '--', deleted).catch(() => {})
      deletedSize = size
      const gone = paths.filter(p => !live.includes(p))
      if (gone.length && known)
        await git('rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', ...gone.map(p => `:(literal)${p}`))
      if (!(await git('diff', '--cached', '--name-only')).trim()) return true
      // the pages this version holds, by id: a rename cannot break the trail. A pure move is no version.
      const changed = (await git('diff', '--cached', '-M', '--name-only', '--diff-filter=AM')).split('\n')
      const nodes = tree()
      const held = changed.flatMap(f => {
        const node =
          f.endsWith(`/${STATE_FILE}`) &&
          nodes.find(n => n.path === f.slice(0, -STATE_FILE.length - 1).normalize('NFC'))
        return node ? [node] : []
      })
      const by = new Set(held.flatMap(n => [...(editors.get(n.id) ?? [])]))
      const trailers = [...held.map(n => `${TRAILER}${n.id} ${n.path}`), ...[...by].map(a => BY + a)]
      for (const n of held) editors.delete(n.id)
      await git(
        '-c',
        'user.name=Devboard',
        '-c',
        'user.email=devboard@localhost',
        'commit',
        '-q',
        '-m',
        note,
        ...(held.length ? ['-m', trailers.join('\n')] : []),
      )
      return true
    } catch (error) {
      logger.warn(`Could not save a version (${note}); the next one takes it:`, error)
      return false
    }
  })
}

const waiting = new Map<BoardStore, { quiet: NodeJS.Timeout; since: number }>()
const saveNow = (store: BoardStore): Promise<boolean> => {
  clearTimeout(waiting.get(store)?.quiet)
  waiting.delete(store)
  const node = findNode(store.id)
  return node ? savePaths([node.path], `edit ${node.path}`) : Promise.resolve(true)
}
/** Pages whose timer a stop cut off: a version of each, now. */
export async function saveMissed(): Promise<void> {
  if (!repo()) return
  // staged too: a stop between git's add and its commit
  const left = await serial(
    async () =>
      (await git('ls-files', '-z', '-m', '-o', '--exclude-standard')) +
      (await git('diff', '--cached', '--name-only', '-z')),
  ).catch(() => '')
  const changed = new Set(left.split('\0').map(f => f.normalize('NFC')))
  const pages = tree().filter(n => n.kind === 'page' && changed.has(`${n.path}/${STATE_FILE}`))
  // a page that does not parse is no version: git keeps the last good one. Not staged either, or the next commit takes it
  const broken = pages.filter(n => !readJson(path.join(projectDir(n.path), STATE_FILE)))
  for (const n of broken) {
    logger.error(`"${n.path}" does not parse; no version of it is made`)
    await serial(() => git('reset', '-q', '--', `:(literal)${n.path}`)).catch(() => {})
  }
  for (const n of pages) if (!broken.includes(n)) await savePaths([n.path], `edit ${n.path}`)
}
onSaved((store, before) => {
  if (!store.id || !repo()) return
  const since = waiting.get(store)?.since ?? Date.now()
  // a page just made is nobody's edit
  if (store.elements.size || before.size)
    editors.set(store.id, (editors.get(store.id) ?? new Set<Actor>()).add(actor()))
  clearTimeout(waiting.get(store)?.quiet)
  const wait = Math.max(0, Math.min(QUIET_MS, since + STEADY_MS - Date.now()))
  const quiet = setTimeout(() => void saveNow(store), wait)
  quiet.unref()
  waiting.set(store, { quiet, since })
})

interface Version {
  sha: string
  at: string
  note: string
  by: string[]
  /** The page's path when this version was made. */
  path: string
}
const FORMAT = '--format=%x01%H%x02%cI%x02%s%x02%b%x02'
const parse = (out: string) =>
  out
    .split('\x01')
    .slice(1)
    .map(block => {
      const [sha = '', at = '', note = '', body = '', names = ''] = block.split('\x02')
      return { sha, at, note, body, file: names.split('\n').find(l => l.trim()) ?? '' }
    })
// Versions that name this page, plus those from before 12-22 (nightly backups), which git follows by content.
async function versions(node: PageNode): Promise<Version[]> {
  const [named, followed] = await Promise.all([
    git('log', '-n', '200', '--fixed-strings', `--grep=${TRAILER}${node.id} `, FORMAT),
    git('log', '--follow', '-n', '200', '--name-only', FORMAT, '--', `${node.path}/${STATE_FILE}`),
  ])
  const found = new Map<string, Version>()
  for (const { sha, at, note, body } of parse(named)) {
    const line = body.split('\n').find(l => l.startsWith(`${TRAILER}${node.id} `))
    const by = body.split('\n').flatMap(l => (l.startsWith(BY) ? [l.slice(BY.length)] : []))
    if (line) found.set(sha, { sha, at, note, by, path: line.slice(TRAILER.length + node.id.length + 1) })
  }
  for (const { sha, at, note, body, file } of parse(followed))
    if (!body.includes(TRAILER) && file && /^(boards:|project)/.test(note) && !found.has(sha))
      found.set(sha, { sha, at, note, by: [], path: file.slice(0, -STATE_FILE.length - 1) })
  return [...found.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

interface SavedState {
  elements: ServerElement[]
  files: { id: string; blob: string; mimeType: string; created: number }[]
}
const stateAt = async (v: Version): Promise<SavedState> =>
  JSON.parse(await git('show', `${v.sha}:${v.path}/${STATE_FILE}`)) as SavedState

// The page and version a request names; answers the request itself when either is missing.
async function ask(req: Request, res: Response, from: Record<string, unknown>) {
  if (!isTab(req)) return void fail(res, 403, 'canvas tab only') // versions hold scratch areas
  const node = findNode(from.page)
  if (node?.kind !== 'page') return void fail(res, 404, 'no such page')
  const v = (await versions(node)).find(x => x.sha === from.sha)
  if (!v) return void fail(res, 404, 'no such version')
  return { node, v }
}

export function mountHistory(app: Express): void {
  if (!PROJECTS_DIR) return
  app.get('/api/history', async (req: Request, res: Response) => {
    if (!isTab(req)) return fail(res, 403, 'canvas tab only')
    const node = findNode(req.query.page)
    if (node?.kind !== 'page') return fail(res, 404, 'no such page')
    if (!repo()) return res.json({ success: true, versions: [] })
    try {
      const list = await versions(node)
      res.json({ success: true, versions: list.map(({ path: _path, ...v }) => v) })
    } catch (error) {
      logger.error('Could not read page history:', error)
      fail(res, 500, 'could not read the history')
    }
  })

  // The shapes of a version; the device draws them. A commit never changes: cached for good.
  app.get('/api/history/version', async (req: Request, res: Response) => {
    try {
      const hit = await ask(req, res, req.query)
      if (!hit) return
      const { elements } = await stateAt(hit.v)
      res.set('Cache-Control', 'private, max-age=31536000, immutable').json({ success: true, elements })
    } catch (error) {
      logger.warn('Could not read a version:', error)
      fail(res, 500, 'could not read this version')
    }
  })

  // The old elements come back as new edits: they win every merge, reach each device, and today's scene
  // is a version of its own first.
  app.post('/api/history/restore', async (req: Request, res: Response) => {
    try {
      const hit = await ask(req, res, req.body ?? {})
      if (!hit) return
      const old = (await stateAt(hit.v)).elements
      const store = storeOf(hit.node)
      if (!(await saveNow(store))) return fail(res, 500, 'could not keep the page as it is now, so nothing changed')
      const restore = () => {
        const { elements } = board()
        const nonce = () => Math.floor(Math.random() * 2 ** 31)
        const keep = new Set(old.map(e => e.id))
        const changed: ServerElement[] = []
        commitCanvasMutation(() => {
          for (const e of [...elements.values()]) {
            if (keep.has(e.id)) continue
            elements.delete(e.id)
            changed.push({ ...e, isDeleted: true, version: (e.version ?? 0) + 1, versionNonce: nonce() })
          }
          for (const e of old) {
            const version = aboveDeleted(e.id, Math.max(e.version ?? 0, elements.get(e.id)?.version ?? 0) + 1)
            const next = { ...e, version, versionNonce: nonce() }
            elements.set(e.id, next)
            changed.push(next)
          }
        })
        broadcast({ type: 'elements_merged', elements: changed })
      }
      onBoard(store, restore, 'tab')
      await savePaths([hit.node.path], `restore the version of ${hit.v.at}`)
      res.json({ success: true })
    } catch (error) {
      logger.error('Could not restore a version:', error)
      fail(res, 500, 'could not restore this version')
    }
  })
}
