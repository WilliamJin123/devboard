// Keeps every page on this device and every edit moving to the Mac. A page off screen syncs from its copy
// (replica); the page on screen syncs in useScene.ts. One run at a time: actions, tree, edits up, pages down.
// Design: designs/2026-12-22-ipad-notebooks.md (3).
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { useSyncExternalStore } from 'react'
import { failure, fetchJson, getBlob, isGone, on, post, postBinary, postJson, Refused, type Reply } from './api'
import { endRound, loadMacStore, marked, meet, onOtherStore, roundNow } from './macStore'
import { act, flush, orderAfter, type PageNode, pullPages, setUnsentIn, tree, unsentDeleted } from './pages'
import {
  dropReplica,
  fetchFile,
  forget,
  keep,
  kept,
  keptKeys,
  lapse,
  peekReplica,
  pendingIn,
  type Replica,
  readFile,
  readReplica,
  revOf,
  sceneVersion,
  stamp,
  workIn,
  writeReplica,
} from './store'
import { thumbFromCopy } from './thumbs'
import { canvasFontsLoaded } from './utils/fonts'
import type { ServerElement } from './utils/scene'
import { cleanElementForExcalidraw, prepareServerScene, unframed } from './utils/scene'

export type DeviceState = {
  /** Pages with edits the Mac has not confirmed. */
  waiting: ReadonlySet<string>
  /** First sync: pages kept here so far, of all. */
  kept: number
  total: number
  /** Pages an agent changed since they were last on screen. */
  touched: ReadonlySet<string>
}
let state: DeviceState = { waiting: new Set(), kept: 0, total: 0, touched: new Set() }
const listeners = new Set<() => void>()
const set = (patch: Partial<DeviceState>) => {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}
export const useDevice = (): DeviceState =>
  useSyncExternalStore(
    l => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => state,
  )

export function markWaiting(page: string, yes: boolean): void {
  if (state.waiting.has(page) === yes) return
  const waiting = new Set(state.waiting)
  if (yes) waiting.add(page)
  else waiting.delete(page)
  set({ waiting })
  void keep('waiting', [...waiting]).catch(() => {})
}
export const isWaiting = (page: string): boolean => state.waiting.has(page)
export function markTouched(page: string, yes: boolean): void {
  if (state.touched.has(page) === yes) return
  const touched = new Set(state.touched)
  if (yes) touched.add(page)
  else touched.delete(page)
  set({ touched })
  void keep('touched', [...touched]).catch(() => {})
}
export async function loadDevice(): Promise<void> {
  const [waiting, touched, sent] = await Promise.all([
    kept<string[]>('waiting'),
    kept<string[]>('touched'),
    kept<typeof unanswered>('sent'),
    loadMacStore(),
  ])
  unanswered = { ...sent, ...unanswered }
  set({ waiting: new Set([...(waiting ?? []), ...state.waiting]), touched: new Set(touched ?? []) })
}

export type Pulled = {
  page: string
  rev: number
  ids: string[]
  changed: ServerElement[]
  fileIds: string[]
  store?: string
}
/**
 * A page's scene by delta: `have` names what this device holds unchanged. Null: another store answered, so what this
 * device took for confirmed is not. Ask again.
 */
export async function pullDelta(page: string, have: Record<string, string>): Promise<Pulled | null> {
  const before = roundNow()
  const r = await postJson<Pulled>('/api/projects/scene', { page, have }, on(page))
  await meet(r.store)
  return roundNow() === before ? r : null
}

export type Pushed = {
  applied: { id: string; version: number; versionNonce: number }[]
  rejected: ServerElement[]
  error?: string
}
const PUSH_CHARS = 5_000_000 // the Mac takes 10 MB at once
function parts(sent: readonly ExcalidrawElement[]): ExcalidrawElement[][] {
  const all: ExcalidrawElement[][] = [[]]
  let size = 0
  for (const el of sent) {
    const more = JSON.stringify(el).length
    if (size && size + more > PUSH_CHARS) {
      all.push([])
      size = 0
    }
    size += more
    all.at(-1)?.push(el)
  }
  return all
}
// Per page and element, the stamps that went up with no answer yet. The Mac may have taken one and the answer got
// lost: what it holds then is his own older step, and no edit he never saw.
let unanswered: Record<string, Record<string, string[]>> = {}
/** The acks of this page's last push are in its copy. */
export function answered(page: string): void {
  if (!unanswered[page]) return
  const { [page]: _done, ...rest } = unanswered
  unanswered = rest
  void keep('sent', unanswered).catch(() => {})
}
/** Which image files the Mac has. A page in the trash comes out for a push only, so an empty one goes first. */
const macFiles = async (page: string): Promise<Set<string>> => {
  const ask = () => fetchJson<{ ids: string[] }>('/api/files?only=ids', { headers: on(page) })
  const { ids } = await ask().catch(async error => {
    if (!isGone(error)) throw error
    await post('/api/elements/push', { elements: [] }, on(page))
    return ask()
  })
  return new Set(ids)
}
/**
 * Send elements of a page, their images first, so no element points at a missing file. `acked`: per element, the
 * Mac's version it was made from. The Mac keeps an edit that this push beats and this device never saw.
 */
export async function pushElements(
  page: string,
  sent: readonly ExcalidrawElement[],
  acked: Record<string, string>,
  known?: Set<string>,
): Promise<Reply<Pushed>> {
  const up = { ...unanswered[page] }
  // Not made from what the Mac had, and never sent: from a file, or a label written again. The Mac must not take it
  // for a shape it deleted.
  const fresh = new Set(
    sent.flatMap(el => {
      const ack = acked[el.id]
      const isNew = !ack || Number.parseInt(ack, 10) >= el.version
      return isNew && !up[el.id]?.includes(stamp(el)) ? [el.id] : []
    }),
  )
  for (const el of sent) up[el.id] = [...new Set([...(up[el.id] ?? []), stamp(el)])]
  unanswered = { ...unanswered, [page]: up }
  void keep('sent', unanswered).catch(() => {})
  const seenOf = (el: ExcalidrawElement) => [...(acked[el.id] ? [acked[el.id]] : []), ...(up[el.id] ?? [])]
  const used = new Set(sent.flatMap(el => (el.type === 'image' && !el.isDeleted && el.fileId ? [el.fileId] : [])))
  if (used.size) {
    const there = known ?? (await macFiles(page))
    for (const id of used) {
      if (there.has(id)) continue
      const f = await readFile(id)
      if (!f) continue
      const up = await post(
        '/api/files',
        { files: [{ id, dataURL: f.dataURL, mimeType: f.mimeType, created: f.created }] },
        on(page),
      )
      if (up.status === 404) return { ok: false, status: 404, data: { applied: [], rejected: [] } } // no such page
      if (!up.ok) throw new Refused(`Image upload failed: HTTP ${up.status}`, up.status)
      there.add(id)
    }
  }
  const data: Pushed = { applied: [], rejected: [] }
  let last: Reply<Pushed> = { ok: true, status: 200, data }
  for (const elements of parts(sent)) {
    const seen = Object.fromEntries(elements.map(el => [el.id, seenOf(el)]))
    const first = elements.flatMap(el => (fresh.has(el.id) ? [el.id] : []))
    last = await post<Pushed>('/api/elements/push', { elements, seen, fresh: first }, on(page))
    if (!last.ok) return last // what went up before is there; it goes again and changes nothing
    data.applied.push(...last.data.applied)
    data.rejected.push(...last.data.rejected)
  }
  return { ...last, data }
}

async function pushCopy(page: string): Promise<void> {
  const copy = await readReplica(page)
  const sent = copy ? pendingIn(copy) : []
  let left = false
  if (copy && sent.length) {
    const r = await pushElements(page, sent, copy.acked)
    if (!r.ok) throw failure(r)
    // the copy as it is now: he may have turned to the page meanwhile, and drawn on it
    const now = (await readReplica(page)) ?? copy
    const acked = { ...now.acked }
    for (const a of r.data.applied) acked[a.id] = stamp(a)
    // the losers: the pull that follows brings the Mac's version
    const beaten = new Set(r.data.rejected.map(e => e.id))
    const lost = new Map(sent.flatMap(el => (beaten.has(el.id) ? [[el.id, stamp(el)]] : [])))
    const elements = now.elements.filter(
      el => lost.get(el.id) !== stamp(el) && !(el.isDeleted && acked[el.id] === stamp(el)),
    )
    // rev 0: what the Mac holds now is this plus maybe more, so pull
    const next = { ...now, elements, acked, rev: 0 }
    await writeReplica(page, next, true)
    answered(page)
    left = pendingIn(next).length > 0
  }
  markWaiting(page, left)
}

const drawnState = (r: Replica | undefined) => r && `${sceneVersion(r.elements)}/${pendingIn(r).length}`

/** True: the page changed there, so its picture is old. An edit not sent yet stays: only its push may lose. */
async function pullCopy(n: PageNode): Promise<boolean> {
  await marked()
  const copy = await readReplica(n.id)
  const acked = copy?.acked ?? {}
  const held = new Map((copy?.elements ?? []).filter(el => acked[el.id] === stamp(el)).map(el => [el.id, el]))
  const r = await pullDelta(n.id, Object.fromEntries([...held.values()].map(el => [el.id, stamp(el)])))
  if (n.id === onScreen()) return false
  if (!r || drawnState(await readReplica(n.id)) !== drawnState(copy)) {
    syncSoon() // he drew on it meanwhile, or the store is another one
    return false
  }
  const mine = new Map(workIn(copy).map(el => [el.id, el]))
  const changed = new Map(r.changed.map(el => [el.id, el]))
  const acks: Record<string, string> = {}
  const scene = r.ids.flatMap(id => {
    const theirs = changed.get(id)
    const local = mine.get(id)
    if (theirs && local && stamp(theirs) === stamp(local))
      mine.delete(id) // it went up, and the answer was lost
    else if (local) return []
    if (theirs) acks[id] = stamp(theirs)
    if (theirs) return [cleanElementForExcalidraw(theirs)]
    const el = held.get(id)
    if (!el) throw new Error('Scene delta missed an element')
    acks[id] = stamp(el)
    return [el]
  })
  for (const { id } of mine.values()) if (acked[id]) acks[id] = acked[id]
  const measured = canvasFontsLoaded()
  const deletes = [...mine.values()].filter(el => el.isDeleted)
  const live = [...mine.values()].filter(el => !el.isDeleted)
  const all = live.length ? unframed([...(scene as ExcalidrawElement[]), ...live]) : (scene as ExcalidrawElement[])
  const prepared = changed.size || !copy ? prepareServerScene(all, { refreshDimensions: measured }) : all
  const next: Replica = {
    elements: [...prepared, ...deletes],
    acked: acks,
    rev: r.rev,
    measured: changed.size || !copy ? measured : copy.measured,
  }
  await writeReplica(n.id, next, true)
  if (pendingIn(next).length) markWaiting(n.id, true)
  const wanted = new Set(r.fileIds)
  const images = new Set(next.elements.flatMap(el => (el.type === 'image' && el.fileId ? [el.fileId] : [])))
  await together(
    6,
    [...images].filter(id => wanted.has(id)),
    async id => {
      if (!(await readFile(id))) await fetchFile(id, n.id)
    },
  )
  return !!copy && changed.size > 0
}
/**
 * No picture on the Mac, or one older than the page: an agent drew on it, and no device has drawn it since,
 * or the app closed before its turn. One drawn here that is still on its way counts as new.
 */
export async function pictureOld(id: string): Promise<boolean> {
  const n = tree().byId.get(id)
  if (n?.thumb && n.thumb >= n.rev) return false
  const v = (await thumbOf(id))?.v
  return v !== 0 && v !== -1
}
const looked = new Map<string, number>() // the version looked at: an empty page has no picture, once is enough
/** A new picture for a page that changed, or whose picture is old. */
async function drawAgain(n: PageNode, changed: boolean): Promise<boolean> {
  if (n.id === onScreen()) return false
  if (!changed && (looked.get(n.id) === n.rev || !(await pictureOld(n.id)))) return false
  looked.set(n.id, n.rev)
  await rest()
  const copy = await peekReplica(n.id)
  if (copy) await thumbFromCopy(n.id, copy.elements).catch(() => {})
  return !!copy
}
// Apart from the sync: a picture waits until he rests, and edits of other pages must not wait with it.
const toDraw = new Map<string, { n: PageNode; changed: boolean }>()
let drawing = false
async function drawLater(pages: readonly PageNode[], changed: ReadonlySet<string>): Promise<void> {
  for (const n of pages) toDraw.set(n.id, { n, changed: changed.has(n.id) || !!toDraw.get(n.id)?.changed })
  if (drawing) return
  drawing = true
  let drew = false
  for (const [id, next] of toDraw) {
    toDraw.delete(id)
    if (await drawAgain(next.n, next.changed).catch(() => false)) drew = true
  }
  drawing = false
  if (drew) syncSoon() // it takes them to the Mac
}

// Thumbnails: kept as {v, blob}; v is the Mac's file time, or 0 for one drawn here that has yet to go up.
// Bytes, not a Blob: Safari refuses Blobs in IndexedDB in a private window.
type Thumb = { v: number; blob: Blob }
const thumbListeners = new Map<string, Set<() => void>>()
export const thumbOf = async (page: string): Promise<Thumb | undefined> => {
  const t = await kept<{ v: number; png: ArrayBuffer }>(`thumb:${page}`)
  return t && { v: t.v, blob: new Blob([t.png], { type: 'image/png' }) }
}
export const onThumb = (page: string, l: () => void) => {
  const all = thumbListeners.get(page) ?? new Set()
  thumbListeners.set(page, all.add(l))
  return () => {
    all.delete(l)
  }
}
export async function keepThumb(page: string, blob: Blob, v = 0): Promise<void> {
  await keep(`thumb:${page}`, { v, png: await blob.arrayBuffer() })
  for (const l of thumbListeners.get(page) ?? []) l()
}
async function syncThumb(n: PageNode): Promise<void> {
  const mine = await thumbOf(n.id)
  if (mine?.v === 0) {
    await postBinary(`/api/projects/thumb?page=${n.id}`, mine.blob)
    // the Mac's time for it comes with the next tree; until then keep ours
    await keepThumb(n.id, mine.blob, -1)
  } else if (n.thumb && mine?.v !== n.thumb) {
    if (mine?.v === -1) return void (await keepThumb(n.id, mine.blob, n.thumb))
    const blob = await getBlob(`/api/projects/thumb?page=${n.id}&v=${n.thumb}`)
    if (blob) await keepThumb(n.id, blob, n.thumb)
  }
}

const makeAtTop = (id: string, name: string): void => {
  const top = tree().nodes.filter(n => !n.parent)
  act(id, { do: 'create', kind: 'page', name, parent: null, order: orderAfter(top, top.at(-1)) })
}
// Before 12-22 a copy was kept by path (`replica:<path>`). Its unsent edits go to the Mac by that name, which
// the Mac still knows after a move; a page the Mac never had is made here. A copy goes only once its edits are safe.
async function adoptOldCopies(): Promise<void> {
  for (const key of await keptKeys('replica:')) {
    const path = key.slice('replica:'.length)
    const old = await kept<Omit<Replica, 'rev'>>(key)
    const unsent = old ? pendingIn({ ...old, rev: 0 }) : []
    if (old && unsent.length) {
      const sent = await pushElements(encodeURIComponent(path), unsent, old.acked, new Set())
      if (sent.status === 404) {
        const id = crypto.randomUUID()
        await writeReplica(id, { ...old, acked: {}, rev: 0 })
        markWaiting(id, true)
        makeAtTop(id, path.split('/').pop() ?? 'Recovered')
      } else if (!sent.ok) throw new Error(sent.data.error ?? `HTTP ${sent.status}`)
    }
    await forget(key)
  }
}

let busyPen: () => boolean = () => false
/** The pen is down: heavy work waits for it to lift. */
export const setPen = (down: () => boolean) => {
  busyPen = down
}
export const calm = async (): Promise<void> => {
  do await new Promise(r => setTimeout(r, busyPen() ? 300 : 30))
  while (busyPen())
}
const REST_MS = 700
let used = Number.NEGATIVE_INFINITY
for (const type of ['pointerdown', 'pointerup', 'click', 'wheel', 'keydown'])
  window.addEventListener(
    type,
    () => {
      used = performance.now()
    },
    { capture: true, passive: true },
  )
/** For work nobody waits for, such as pictures: he has touched nothing for a moment. */
export const rest = async (): Promise<void> => {
  do await calm()
  while (performance.now() - used < REST_MS)
}

// The Mac is a long round trip away: `n` at a time, the next one as soon as one is done.
async function together<T>(n: number, list: readonly T[], run: (item: T) => Promise<void>): Promise<void> {
  const rest = [...list]
  const lane = async () => {
    for (let next = rest.shift(); next !== undefined; next = rest.shift()) await run(next)
  }
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, lane))
}

let onScreen: () => string | null = () => null
export const setOnScreen = (f: () => string | null) => {
  onScreen = f
}

setUnsentIn(page => state.waiting.has(page))

// Another store on the Mac: every copy here waits to go up, whole. The page on the canvas marks itself (useScene.ts).
onOtherStore(async () => {
  const known = new Set(tree().nodes.map(n => n.id))
  for (const key of await keptKeys('page:')) {
    const page = key.slice('page:'.length)
    const copy = await readReplica(page)
    if (!copy?.elements.length) continue
    await writeReplica(page, { ...copy, acked: lapse(copy.elements, copy.acked), rev: 0 }, true)
    markWaiting(page, true)
    // in no list: deleted just before, and this copy was still to go. The Mac's trash is not in its backup
    if (!known.has(page) && !unsentDeleted().includes(page)) makeAtTop(page, 'Recovered')
  }
})

const SYNC_AGAIN_MS = 10_000 // after a run that did not finish
let running: Promise<void> | null = null
let again = false
/** Bring this device and the Mac level. Safe to call at any time; calls during a run make one more run. */
export function syncDevice(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  let finished = false
  running = (async () => {
    try {
      do {
        again = false
        if (!(await flush())) return
        const refused = new Set<string>() // these wait for the next run; the other pages do not wait with them
        const each = async (page: string, run: () => Promise<void>): Promise<void> => {
          try {
            await run()
          } catch (error) {
            if (!(error instanceof Refused)) throw error // no answer: the whole run waits
            console.warn('The Mac refused a page; it goes again:', page, error)
            refused.add(page)
          }
        }
        const deleted = () => unsentDeleted().filter(page => !refused.has(page))
        for (let held = deleted(); held.length; held = deleted()) {
          for (const page of held) await each(page, () => pushCopy(page))
          if (!(await flush())) return
        }
        await pullPages()
        await adoptOldCopies()
        if (!(await flush())) return
        for (const page of [...state.waiting]) {
          if (page === onScreen()) continue
          if (!tree().byId.has(page)) {
            // deleted elsewhere while this device drew on it: the push brings it back
            const copy = await readReplica(page)
            if (!workIn(copy).length) {
              markWaiting(page, false)
              continue
            }
          }
          if (!refused.has(page)) await each(page, () => pushCopy(page))
          await calm()
        }
        const pages = tree()
          .nodes.filter(n => n.kind === 'page')
          .sort((a, b) => b.rev - a.rev)
        let have = 0
        const old: PageNode[] = []
        const changed = new Set<string>()
        for (const n of pages) {
          if (n.id === onScreen() || (await revOf(n.id)) === n.rev) have++
          else old.push(n)
        }
        set({ kept: have, total: pages.length })
        // pictures first: small, and the strip and the library are bare without them
        await together(8, pages, n => syncThumb(n).catch(() => {}))
        await together(4, old, async n => {
          await calm()
          await each(n.id, async () => {
            if (n.id !== onScreen() && (await pullCopy(n))) changed.add(n.id)
            set({ kept: ++have })
          })
        })
        for (const n of pages) await syncThumb(n).catch(() => {})
        void drawLater(pages, changed) // all pages are here; their pictures take longer
        if (roundNow()) {
          // no copy goes in this run; the next one looks again
          if (!refused.size && !state.waiting.size && !tree().waiting) await endRound()
          syncSoon(SYNC_AGAIN_MS)
          continue
        }
        // copies of pages that are gone, and have nothing unsent
        const live = new Set(pages.map(n => n.id))
        for (const key of await keptKeys('page:')) {
          const id = key.slice('page:'.length)
          if (!live.has(id) && !state.waiting.has(id) && id !== onScreen()) await dropReplica(id)
        }
        if (refused.size) syncSoon(SYNC_AGAIN_MS)
      } while (again)
      finished = true
    } catch (error) {
      console.log('Sync stopped; it starts again in a moment:', error)
    }
  })().finally(() => {
    running = null
    // one lost request may be all it was: pages to send or to fetch do not wait for the next edit or connect
    if (!finished && navigator.onLine) syncSoon(SYNC_AGAIN_MS)
  })
  return running
}
let soon: { timer: ReturnType<typeof setTimeout>; at: number } | null = null
/** One run is planned at a time; a sooner call moves it up. */
export const syncSoon = (ms = 1500): void => {
  const at = Date.now() + ms
  if (soon && soon.at <= at) return
  if (soon) clearTimeout(soon.timer)
  const timer = setTimeout(() => {
    soon = null
    void syncDevice()
  }, ms)
  soon = { timer, at }
}
