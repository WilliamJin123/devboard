import { AsyncLocalStorage } from 'node:async_hooks'
import { resolve } from 'node:path'
import type { ExcalidrawFile, ServerElement, Snapshot } from '../types.js'

// One store per board: its elements, images, snapshots and folder. A request runs on the store of the board
// it names (onBoard), so every route reads board() and never picks a board itself.
// Design: designs/2026-12-22-ipad-notebooks.md (1).

export interface OwnedLock {
  directory: string
  ownerPath: string
  token: string
}

export interface KnownDurableBlob {
  digest: string
  size: number
  mtimeMs: number
}

export interface BoardStore {
  /** The page id (server/boards.ts); null in upstream's single-canvas mode. */
  id: string | null
  /** The board's folder; null keeps it in memory only. */
  dir: string | null
  elements: Map<string, ServerElement>
  files: Map<string, ExcalidrawFile>
  snapshots: Map<string, Snapshot>
  lock: OwnedLock | null
  loaded: boolean
  /** A save reached the disk but its folder flush failed: no more writes until a restart. */
  fenced: boolean
  /** Images already checked on disk, by file id. An id never changes its bytes. */
  knownBlobs: Map<string, KnownDurableBlob>
  /** The state file's time: a tab that holds this number holds this board. */
  rev: number
  usedAt: number
}

export const createStore = (dir: string | null, id: string | null = null): BoardStore => ({
  id,
  dir,
  elements: new Map(),
  files: new Map(),
  snapshots: new Map(),
  lock: null,
  loaded: false,
  fenced: false,
  knownBlobs: new Map(),
  rev: 0,
  usedAt: Date.now(),
})

/** Who writes: a canvas tab, or an agent (the draw CLI, MCP, curl). */
export type Actor = 'tab' | 'agent'
const running = new AsyncLocalStorage<{ store: BoardStore; actor: Actor }>()
let fallback: BoardStore | null = null

/** The store used outside any request: the one data folder upstream's single-canvas mode has. */
export const defaultStore = (): BoardStore => {
  if (!fallback) {
    const configured = process.env.EXCALIDRAW_DATA_DIR?.trim()
    fallback = createStore(configured ? resolve(configured) : null)
  }
  return fallback
}
export const setDefaultStore = (store: BoardStore): void => {
  fallback = store
}

/** The board this code runs on. */
export const board = (): BoardStore => running.getStore()?.store ?? defaultStore()
export const actor = (): Actor => running.getStore()?.actor ?? 'agent'
export const onBoard = <T>(store: BoardStore, run: () => T, by: Actor = actor()): T =>
  running.run({ store, actor: by }, run)

type Listener = (store: BoardStore, hadElements: boolean) => void
const listeners = new Set<Listener>()
/** Called after each save that reached the disk. `hadElements`: the page had some before it. */
export const onSaved = (listener: Listener): void => {
  listeners.add(listener)
}
export const saved = (store: BoardStore, hadElements: boolean): void => {
  for (const listener of listeners) listener(store, hadElements)
}
