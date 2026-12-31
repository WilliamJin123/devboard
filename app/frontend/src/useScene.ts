// The page on screen: opens from this device's copy, merges what the Mac has, pushes what changed here.
// Pages off screen: device.ts. Design: designs/2026-12-22-ipad-notebooks.md (3).
import { CaptureUpdateAction, newElementWith, reconcileElements } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, BinaryFileData, ExcalidrawImperativeAPI, SceneData } from '@excalidraw/excalidraw/types'
import type { MermaidConfig } from '@excalidraw/mermaid-to-excalidraw'
import { useEffect, useRef, useState } from 'react'
import { isGone, onGate, probeGate, setShownPage } from './api'
import {
  answered,
  calm,
  isWaiting,
  loadDevice,
  markTouched,
  markWaiting,
  pictureOld,
  pullDelta,
  pushElements,
  setOnScreen,
  setPen,
  syncDevice,
  syncSoon,
} from './device'
import { type ExportImageOptions, exportForServer } from './export'
import { hand } from './hand'
import { marked, onOtherStore, roundNow } from './macStore'
import { dayName } from './names'
import { act, bookOf, flush, loadPages, noteRev, orderAfter, pullPages, tree } from './pages'
import {
  asFileMap,
  fetchFile,
  lapse,
  mustStay,
  pendingIn,
  readFile,
  readReplica,
  type ServerFiles,
  sceneVersion,
  stamp,
  writeFile,
  writeReplica,
} from './store'
import { thumbFromCanvas } from './thumbs'
import { canvasFontsLoaded, fontsFor, haveFonts, preloadCanvasFonts } from './utils/fonts'
import type { ServerElement } from './utils/scene'
import { assertScenePreserved, cleanElementForExcalidraw, isWork, prepareServerScene, unframed } from './utils/scene'
import { rememberView, viewFor } from './view'
import { applyViewport } from './viewport'

interface WebSocketMessage {
  type: string
  /** The page a board message is about. */
  page?: string
  rev?: number
  by?: 'tab' | 'agent'
  format?: 'png' | 'svg'
  background?: boolean
  options?: ExportImageOptions
  element?: ServerElement
  elements?: ServerElement[]
  elementId?: string
  files?: ServerFiles | BinaryFileData[]
  fileIds?: string[]
  fileId?: string
  count?: number
  mermaidDiagram?: string
  config?: MermaidConfig
  requestId?: string
  scrollToContent?: boolean
  scrollToElementId?: string
  scrollToElementIds?: string[]
  viewportZoomFactor?: number
  zoom?: number
  offsetX?: number
  offsetY?: number
}

export type SceneStatus = 'loading' | 'ready' | 'failed'
/** What the canvas shows for the page asked for. */
export type Showing = 'page' | 'opening' | 'absent'
const PUSH_AFTER_MS = 1200
const PUSH_AGAIN_MS = 3000 // after a refused save; doubles up to the limit
const PUSH_AGAIN_MAX_MS = 30_000
const THUMB_AFTER_MS = 1500
const LOAD_AGAIN_MS = 5000
const AHEAD_AFTER_MS = 600
const SCENE_MUTATIONS = new Set([
  'element_created',
  'element_updated',
  'element_deleted',
  'elements_batch_created',
  'elements_merged',
  'canvas_cleared',
])
const LAST_PAGE = 'devboard-page'
const lastPage = (): string | null => {
  try {
    return localStorage.getItem(LAST_PAGE)
  } catch {
    return null
  }
}

export function useScene(api: ExcalidrawImperativeAPI | null) {
  // Handlers live in stale closures (socket, listeners): they read the latest state through refs.
  const apiRef = useRef(api)
  apiRef.current = api

  const [page, setPage] = useState<string | null>(null) // asked for
  const [shown, setShown] = useState<string | null>(null) // the page whose shapes are on the canvas
  const [showing, setShowing] = useState<Showing>('opening')
  const [connected, setConnected] = useState(false)
  // an invite in the link: this device is not in yet, so ask at once
  const [signedIn, setSignedIn] = useState(() => !window.location.hash.startsWith('#join='))
  const [sceneStatus, setSceneStatus] = useState<SceneStatus>('loading')
  const [unsent, setUnsent] = useState(0)
  const [refused, setRefused] = useState(false) // the Mac answered the last save with an error
  const [notice, setNotice] = useState<string | null>(null)

  const wantRef = useRef<string | null>(null) // the page asked for
  const shownRef = useRef<string | null>(null) // the page whose shapes are on the canvas
  const revRef = useRef(0) // the Mac's number for what is on screen
  const lateFontsRef = useRef(false)
  // per element: the Mac's version it is, or for an unsent edit, was made from
  const ackedRef = useRef<Map<string, string>>(new Map())
  const measuredRef = useRef<Set<string>>(new Set()) // pages sized with this device's fonts
  const statusRef = useRef<SceneStatus>('loading')
  const generationRef = useRef(0)
  const socketRef = useRef<WebSocket | null>(null)
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const triesRef = useRef(0)
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pushingRef = useRef(false)
  const pushAgainRef = useRef(false)
  const refusalsRef = useRef(0) // refused saves in a row
  const quietRef = useRef(0) // > 0: a scene we put up ourselves is no edit
  const touchedRef = useRef(false) // the person acted on the canvas
  const penRef = useRef(false)
  const macFilesRef = useRef<Set<string>>(new Set())
  const keptFilesRef = useRef<Set<string>>(new Set())
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const copyVersionRef = useRef(-1)
  const thumbTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isPending = (el: ExcalidrawElement): boolean => ackedRef.current.get(el.id) !== stamp(el)
  const isUnsentWork = (el: ExcalidrawElement): boolean => mustStay(el, ackedRef.current.get(el.id))
  const canSync = (): boolean => statusRef.current === 'ready' && socketRef.current?.readyState === WebSocket.OPEN

  const pause = (status: SceneStatus = 'loading'): number => {
    generationRef.current += 1
    statusRef.current = status
    setSceneStatus(status)
    if (pushTimerRef.current) clearTimeout(pushTimerRef.current)
    pushTimerRef.current = null
    return generationRef.current
  }
  const failLoad = (error: unknown, generation = generationRef.current): void => {
    if (generation !== generationRef.current) return
    console.error('Scene load failed; sync is paused:', error)
    pause('failed')
  }

  const putScene = <K extends keyof AppState>(scene: {
    elements?: SceneData['elements']
    appState?: Pick<AppState, K> | null
    captureUpdate?: SceneData['captureUpdate']
  }): void => {
    quietRef.current += 1
    try {
      apiRef.current?.updateScene(scene)
    } finally {
      setTimeout(() => {
        quietRef.current = Math.max(0, quietRef.current - 1)
      }, 0)
    }
  }

  // ---- this device's copy of the page on screen

  const saveCopy = (force = false): void => {
    const a = apiRef.current,
      id = shownRef.current
    if (!a || !id) return
    const all = a.getSceneElementsIncludingDeleted()
    const version = sceneVersion(all)
    if (!force && version === copyVersionRef.current) return
    copyVersionRef.current = version
    const pending = all.filter(isPending).length
    setUnsent(pending)
    if (!pending) setRefused(false)
    markWaiting(id, pending > 0)
    writeReplica(id, {
      elements: all.filter(el => !el.isDeleted || isPending(el)),
      acked: Object.fromEntries(ackedRef.current),
      rev: revRef.current,
      measured: measuredRef.current.has(id),
    }).catch(() => setNotice('This iPad is out of space: new edits are not kept here'))
    for (const f of Object.values(a.getFiles())) {
      if (keptFilesRef.current.has(f.id)) continue
      keptFilesRef.current.add(f.id)
      void writeFile(f)
    }
  }
  // An IndexedDB write clones the page on the main thread: it waits for the pen to lift.
  const saveCopySoon = (): void => {
    if (copyTimerRef.current) return
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null
      if (penRef.current) return saveCopySoon()
      saveCopy()
      // with no Mac there is no push to ask for the picture
      if (!canSync() && apiRef.current?.getSceneElementsIncludingDeleted().some(isPending)) thumbSoon()
    }, 400)
  }
  const thumbSoon = (): void => {
    if (thumbTimerRef.current) clearTimeout(thumbTimerRef.current)
    thumbTimerRef.current = setTimeout(() => {
      const a = apiRef.current,
        id = shownRef.current
      if (penRef.current) thumbSoon()
      else if (a && id) void thumbFromCanvas(a, id).catch(() => {})
    }, THUMB_AFTER_MS)
  }

  /** A page that came to this device while it was on screen has no picture yet, or an old one. */
  const thumbIfOld = async (id: string): Promise<void> => {
    if ((await pictureOld(id)) && id === shownRef.current) thumbSoon()
  }

  // ---- put a page on the canvas

  // Images a scene uses that the canvas lacks: this device first, then the Mac.
  const loadFiles = async (els: readonly ExcalidrawElement[], id: string): Promise<void> => {
    const a = apiRef.current
    if (!a) return
    const have = a.getFiles()
    const ids = [
      ...new Set(els.flatMap(el => (el.type === 'image' && el.fileId && !have[el.fileId] ? [el.fileId] : []))),
    ]
    const found = await Promise.all(ids.map(async f => (await readFile(f)) ?? (await fetchFile(f, id))))
    const list = found.filter((f): f is BinaryFileData => !!f)
    for (const f of list) keptFilesRef.current.add(f.id)
    if (list.length) a.addFiles(list)
  }

  /** The stroke or shape he draws at this moment. */
  const underPen = (): ExcalidrawElement | undefined => {
    const id = apiRef.current?.getAppState().newElement?.id
    return id ? apiRef.current?.getSceneElements().find(el => el.id === id) : undefined
  }

  // Replace the visible scene with a prepared one. restoreElements() can silently filter elements,
  // so the API readback is checked. Deletes this device has not pushed yet stay in the scene.
  const show = (id: string, made: readonly ExcalidrawElement[], generation: number, files?: ServerFiles): void => {
    const a = apiRef.current
    if (!a || generation !== generationRef.current) return
    const previous = a.getSceneElementsIncludingDeleted()
    const turned = shownRef.current !== id
    if (turned) saveCopy() // the pen was live on the page before until now
    let prepared = made
    const live = turned ? undefined : underPen()
    if (live) {
      // Excalidraw goes on drawing on this very object: a copy in its place would end the stroke here
      if (live.frameId && !made.some(el => el.id === live.frameId)) Object.assign(live, { frameId: null })
      const others = made.filter(el => el.id !== live.id)
      const above = others.findIndex(el => (el.index ?? '') > (live.index ?? ''))
      prepared = others.toSpliced(above < 0 ? others.length : above, 0, live)
    }
    const ids = new Set(prepared.map(el => el.id))
    const unsentDeletes = turned ? [] : previous.filter(el => el.isDeleted && !ids.has(el.id) && isPending(el))
    try {
      if (files) {
        a.addFiles(Object.values(files))
        for (const f of Object.keys(files)) macFilesRef.current.add(f)
      }
      putScene({
        elements: [...prepared, ...unsentDeletes],
        ...(turned ? { appState: { selectedElementIds: {}, ...viewFor(id, prepared, a) } as unknown as AppState } : {}),
        captureUpdate: CaptureUpdateAction.NEVER,
      })
      assertScenePreserved(prepared, a.getSceneElements())
    } catch (error) {
      putScene({ elements: previous, captureUpdate: CaptureUpdateAction.NEVER })
      throw error
    }
    if (turned) {
      refusalsRef.current = 0
      setRefused(false)
      a.history.clear() // its undo steps would replay the old page's shapes here
      const left = shownRef.current
      shownRef.current = id
      if (left && isWaiting(left)) syncSoon()
      setShownPage(id)
      setShown(id)
      // a reload opens this page again; an invite link keeps its code until it is used
      if (!location.hash.startsWith('#join=')) window.history.replaceState(null, '', `#page=${id}`)
      copyVersionRef.current = -1
    }
    setShowing('page')
    // for scripts/switch-bench.mjs and check-offline.mjs
    performance.mark('devboard:scene', { detail: { board: id, n: prepared.length, fonts: haveFonts(prepared) } })
  }
  const ready = (): void => {
    statusRef.current = 'ready'
    setSceneStatus('ready')
    if (lateFontsRef.current) repaintText()
    if (shownRef.current) void thumbIfOld(shownRef.current)
  }
  // Text drawn before its font was there stays in the fallback font: size it again and draw it again.
  const repaintText = (): void => {
    const a = apiRef.current,
      id = shownRef.current
    lateFontsRef.current = statusRef.current !== 'ready' // not now: when the page is level with the Mac
    if (!a || !id || lateFontsRef.current) return
    const live = underPen()
    const current = a.getSceneElements().filter(el => el !== live)
    if (!current.some(el => el.type === 'text')) return
    try {
      show(id, prepareServerScene(current, { refreshDimensions: true }), generationRef.current)
    } catch (error) {
      console.warn('Could not re-measure text after fonts loaded:', error)
    }
  }

  // The Mac's whole scene of the page. Merge per element with what this device has not sent yet: the newer
  // version wins (Excalidraw's reconcileElements). A confirmed element the Mac no longer has was deleted
  // there, so it goes, and so does what this tab made of it; his own unsent work stays.
  const landScene = async (
    id: string,
    incoming: readonly Partial<ExcalidrawElement>[],
    generation: number,
    { files, rev }: { files?: ServerFiles; rev?: number } = {},
  ): Promise<void> => {
    const a = apiRef.current
    const same = shownRef.current === id
    const copy = same ? undefined : await readReplica(id)
    if (!a || generation !== generationRef.current) return
    // Images first: the pen is live while they come, so what is on screen is read after the last wait.
    await loadFiles([...(incoming as readonly ExcalidrawElement[]), ...(copy ? pendingIn(copy) : [])], id)
    if (generation !== generationRef.current) return
    const base = same ? a.getSceneElementsIncludingDeleted() : (copy?.elements ?? [])
    const acked = same ? ackedRef.current : new Map(Object.entries(copy?.acked ?? {}))
    const local = base.filter(el => mustStay(el, acked.get(el.id)))
    const measured = canvasFontsLoaded()
    // stored sizes come from other font metrics (server, another browser): re-measure with this tab's fonts
    const prepared = prepareServerScene(incoming, { refreshDimensions: measured })
    // reconcileElements wants fractional indexes and a brand on the remote side; both sides are full elements here.
    const merged: readonly ExcalidrawElement[] = local.length
      ? unframed(
          reconcileElements(
            local as Parameters<typeof reconcileElements>[0],
            prepared as unknown as Parameters<typeof reconcileElements>[1],
            a.getAppState(),
          ),
        )
      : prepared
    const won = new Map(merged.map(el => [el.id, stamp(el)]))
    keepBeaten(
      id,
      local.filter(el => won.has(el.id) && won.get(el.id) !== stamp(el)),
    )
    show(id, merged, generation, files)
    // Acked: what the Mac holds, but for an edit that stays the version it was made from: what the Mac has since is
    // an edit he never saw. Labels made here from an agent's shape are not on the Mac yet: they go up.
    const fromMac = new Map(incoming.map(el => [el.id, stamp(el)]))
    const mine = new Map(local.map(el => [el.id, stamp(el)]))
    ackedRef.current = new Map(
      merged.flatMap(el => {
        const theirs = fromMac.get(el.id)
        const at = mine.get(el.id) === stamp(el) && theirs !== stamp(el) ? acked.get(el.id) : theirs
        return at ? [[el.id, at]] : []
      }),
    )
    if (rev !== undefined) revRef.current = rev
    if (measured) measuredRef.current.add(id)
    ready()
    saveCopy(true)
    if (a.getSceneElementsIncludingDeleted().some(isPending)) void push()
  }

  // Ask the Mac for the page by delta: name what is held unchanged, get every id and only what differs.
  const refresh = async (id: string, generation: number): Promise<void> => {
    const a = apiRef.current
    if (!a) return
    const same = shownRef.current === id
    const copy = same ? undefined : await readReplica(id)
    const acked = same ? ackedRef.current : new Map(Object.entries(copy?.acked ?? {}))
    const base = same ? a.getSceneElementsIncludingDeleted() : (copy?.elements ?? [])
    const held = new Map(base.filter(el => acked.get(el.id) === stamp(el)).map(el => [el.id, el]))
    const r = await pullDelta(id, Object.fromEntries([...held.values()].map(el => [el.id, stamp(el)])))
    if (generation !== generationRef.current) return
    if (!r) return refresh(id, generation)
    macFilesRef.current = new Set(r.fileIds)
    // Nothing changed on the Mac and the text is already sized here: the scene on screen stays as it is.
    const live = new Set(a.getSceneElements().map(el => el.id))
    if (
      same &&
      !r.changed.length &&
      measuredRef.current.has(id) &&
      held.size === r.ids.length &&
      r.ids.every(x => live.has(x))
    ) {
      revRef.current = r.rev
      ready()
      saveCopy(true)
      if (a.getSceneElementsIncludingDeleted().some(isPending)) void push()
      return
    }
    const changed = new Map(r.changed.map(el => [el.id, el]))
    const scene = r.ids.map(x => changed.get(x) ?? (held.get(x) as unknown as ServerElement))
    if (scene.some(el => !el)) throw new Error('Scene delta missed an element')
    await preloadCanvasFonts()
    if (generation !== generationRef.current) return
    await landScene(id, scene.map(cleanElementForExcalidraw), generation, { rev: r.rev })
  }

  // Deleted elsewhere, by itself or with its notebook, while he had unsent work on it: a push takes it out of the
  // trash. A read does not, so without this the page would never be level again and nothing would go up.
  const bringBack = async (id: string): Promise<boolean> => {
    const a = apiRef.current
    if (!a || shownRef.current !== id) return false
    const sent = a.getSceneElementsIncludingDeleted().filter(isPending)
    if (!sent.some(isUnsentWork)) return false
    saveCopy() // its images go up from the copy
    const r = await pushElements(id, sent, Object.fromEntries(ackedRef.current))
    if (r.ok && wantRef.current === id) tell({ type: 'show', page: id }) // the Mac could not put this tab on it before
    return r.ok
  }

  const load = async (): Promise<void> => {
    const id = wantRef.current
    if (!apiRef.current || !id) return
    const generation = pause()
    try {
      await refresh(id, generation)
    } catch (error) {
      // with the page on screen the pen stays live; the next connect tries again
      if (shownRef.current === id && socketRef.current?.readyState !== WebSocket.OPEN) return
      const gone = isGone(error)
      if (gone && (await bringBack(id).catch(() => false))) {
        if (generation === generationRef.current) void load()
        return
      }
      failLoad(error, generation)
      // connected, but the Mac refused or was too slow: edits wait, so ask again
      if (generation + 1 !== generationRef.current) return
      const failed = generationRef.current
      setTimeout(() => {
        if (generationRef.current !== failed || socketRef.current?.readyState !== WebSocket.OPEN) return
        if (gone) tell({ type: 'show', page: id }) // back since: its edits must reach this tab
        void load()
      }, LOAD_AGAIN_MS)
    }
  }

  const tell = (message: object): void => {
    if (socketRef.current?.readyState === WebSocket.OPEN) socketRef.current.send(JSON.stringify(message))
  }

  /** Turn to a page. It draws from this device at once; the Mac's part merges after. */
  const openPage = async (id: string): Promise<void> => {
    if (id === wantRef.current && shownRef.current === id) return
    performance.mark('devboard:switch', { detail: { board: id } })
    const a = apiRef.current
    const old = shownRef.current
    if (a && old) {
      rememberView(old, a)
      const edited = copyVersionRef.current !== sceneVersion(a.getSceneElementsIncludingDeleted())
      saveCopy()
      void push()
      if (edited || thumbTimerRef.current) {
        if (thumbTimerRef.current) clearTimeout(thumbTimerRef.current)
        thumbTimerRef.current = null
        void thumbFromCanvas(a, old).catch(() => {})
      }
    }
    wantRef.current = id
    // not level with the Mac, so the push above did not go: the copy syncs on its own
    if (old && isWaiting(old)) syncSoon()
    setPage(id)
    markTouched(id, false)
    try {
      localStorage.setItem(LAST_PAGE, id)
    } catch {
      /* private mode */
    }
    const generation = pause()
    await marked()
    const round = roundNow()
    const copy = await readReplica(id)
    if (!a || generation !== generationRef.current) return
    if (copy) {
      await Promise.all([loadFiles(copy.elements, id), fontsFor(copy.elements)])
      if (generation !== generationRef.current) return
      if (copy.measured) measuredRef.current.add(id)
      show(id, copy.elements, generation) // first: it saves the page before, with that page's acks
      // another store answered since the copy was read: its acks count no more
      const acked = roundNow() && roundNow() !== round ? lapse(copy.elements, copy.acked) : copy.acked
      ackedRef.current = new Map(Object.entries(acked))
      revRef.current = copy.rev
      setUnsent(pendingIn(copy).length)
    } else setShowing(socketRef.current?.readyState === WebSocket.OPEN ? 'opening' : 'absent')
    tell({ type: 'show', page: id })
    if (socketRef.current?.readyState === WebSocket.OPEN) void load() // on screen already: nobody waits for the Mac
    void readAhead(id)
  }

  /** The pages beside this one, in memory before he turns: a big one is slow to read. */
  const readAhead = async (id: string): Promise<void> => {
    await new Promise(r => setTimeout(r, AHEAD_AFTER_MS)) // the turn has landed
    const pages = bookOf(tree(), id)
    const at = pages.findIndex(p => p.id === id)
    for (const next of [pages[at + 1], pages[at - 1]]) {
      await calm()
      if (id !== shownRef.current) return
      if (next) await readReplica(next.id)
    }
  }

  /** A new page after `after` (or at the end of a notebook), on screen at once, with or without the Mac. */
  const addPage = async (parent: string | null, name = dayName(), after?: string): Promise<string> => {
    const t = tree()
    const beside = t.nodes.filter(n => n.parent === parent)
    const pages = beside.filter(n => n.kind === 'page')
    const before = (after ? pages.find(n => n.id === after) : undefined) ?? pages.at(-1)
    const id = crypto.randomUUID()
    await writeReplica(id, { elements: [], acked: {}, rev: 0, measured: true })
    act(id, {
      do: 'create',
      kind: 'page',
      name,
      parent,
      order: orderAfter(beside, before ?? beside.at(-1)),
      ...(before && before.paper !== 'plain' ? { paper: before.paper } : {}),
    })
    await openPage(id)
    return id
  }

  // ---- edits: from the Mac one by one, and up to the Mac

  // Edits made here that a newer one from the Mac replaces. The Mac refuses them too, and keeps both in
  // conflicts.jsonl, as it does for a push that loses.
  const keepBeaten = (id: string, beaten: ExcalidrawElement[]): void => {
    const his = beaten.filter(isWork)
    if (his.length)
      void pushElements(id, his, Object.fromEntries(ackedRef.current), macFilesRef.current).catch(() => {})
  }

  // An element this device changed and not sent yet stays when it is the newer one; the echo of our own
  // push is a no-op. `known`: the Mac's answer to a push. A shape it sends back as deleted was no newer than the one
  // deleted there, so it goes, unless he changed it again meanwhile.
  const mergeRemote = (incoming: Partial<ExcalidrawElement>[], known = false): void => {
    const a = apiRef.current,
      id = shownRef.current
    if (!a || !id || !incoming.length) return
    const current = new Map(a.getSceneElementsIncludingDeleted().map(el => [el.id, el]))
    const newer = (x: Partial<ExcalidrawElement>, y: ExcalidrawElement) =>
      (x.version ?? 0) > y.version || (x.version === y.version && (x.versionNonce ?? 0) < y.versionNonce)
    const take = new Map<string, Partial<ExcalidrawElement>>()
    const beaten: ExcalidrawElement[] = []
    for (const el of incoming) {
      if (!el.id) continue
      const cur = current.get(el.id)
      const refusedAsDeleted = known && !!el.isDeleted
      if (cur && stamp(cur) === stamp(el) && !refusedAsDeleted) {
        ackedRef.current.set(cur.id, stamp(cur))
        continue
      }
      if (cur && isPending(cur)) {
        const stays = refusedAsDeleted
          ? stamp(cur) !== stamp(el) && !newer(el, cur)
          : !newer(el, cur) || (el.isDeleted && !cur.isDeleted && isWork(cur)) // work beats a delete
        if (stays) continue
        beaten.push(cur)
      }
      if (!cur && el.isDeleted) continue
      take.set(el.id, el)
      ackedRef.current.set(el.id, stamp(el))
    }
    if (!known) keepBeaten(id, beaten)
    if (!take.size) return
    const next: Partial<ExcalidrawElement>[] = []
    const gone = new Set([...take.values()].flatMap(el => (el.isDeleted ? [el.id] : [])))
    const live = underPen()
    for (const el of a.getSceneElements()) {
      if (el === live) continue
      const inc = take.get(el.id)
      if (!inc) {
        next.push(el.frameId && gone.has(el.frameId) ? { ...el, frameId: null } : el)
        continue
      }
      take.delete(el.id)
      if (!inc.isDeleted) next.push({ ...el, ...inc })
    }
    next.push(...[...take.values()].filter(el => !el.isDeleted))
    // `refreshDimensions` re-wraps bound text from its `originalText`: an agent may have resized its container.
    show(id, prepareServerScene(next, { refreshDimensions: true }), pause())
    ready()
    saveCopy(true)
    thumbSoon()
    if (a.getSceneElementsIncludingDeleted().some(isPending)) pushSoon()
  }

  /** An agent took these away. Work is worth more than a delete: what he has not sent yet stays, and goes up. */
  const takeAway = (goes: (id: string) => boolean): void => {
    const a = apiRef.current,
      id = shownRef.current
    if (!a || !id) return
    const live = underPen()
    const rest = a.getSceneElements().filter(el => el !== live && (!goes(el.id) || isUnsentWork(el)))
    show(id, prepareServerScene(unframed(rest)), pause())
    for (const x of [...ackedRef.current.keys()]) if (goes(x)) ackedRef.current.delete(x)
    ready()
    saveCopy(true)
    thumbSoon()
    if (a.getSceneElementsIncludingDeleted().some(isPending)) pushSoon()
  }

  // Send the elements the Mac has not confirmed, deletes included. Ack each by the version sent, so an edit
  // made while the request runs stays pending. Losers come back and replace ours.
  const push = async (): Promise<void> => {
    const a = apiRef.current,
      id = shownRef.current
    if (!a || !id || !canSync()) return
    if (pushingRef.current) {
      pushAgainRef.current = true
      return
    }
    if (pushTimerRef.current) clearTimeout(pushTimerRef.current)
    pushTimerRef.current = null
    const sent = a.getSceneElementsIncludingDeleted().filter(isPending)
    if (!sent.length) return
    pushingRef.current = true
    try {
      saveCopy() // its images go up from the copy
      const r = await pushElements(id, sent, Object.fromEntries(ackedRef.current), macFilesRef.current)
      if (!r.ok) throw new Error(r.data.error ?? `HTTP ${r.status}`)
      if (shownRef.current !== id) return syncSoon(0) // turned meanwhile: the copy syncs on its own
      for (const x of r.data.applied) ackedRef.current.set(x.id, stamp(x))
      if (r.data.rejected.length) mergeRemote(r.data.rejected.map(cleanElementForExcalidraw), true)
      refusalsRef.current = 0
      setRefused(false)
      saveCopy(true)
      answered(id)
      thumbSoon()
    } catch (error) {
      console.warn('Push failed; the edits wait on this device:', error)
      if (shownRef.current !== id) syncSoon()
      else if (canSync()) {
        // still connected: nothing else would send them again until the next edit
        setRefused(true)
        pushSoon(Math.min(PUSH_AGAIN_MAX_MS, PUSH_AGAIN_MS * 2 ** refusalsRef.current++))
      }
    } finally {
      pushingRef.current = false
      if (pushAgainRef.current) {
        pushAgainRef.current = false
        pushSoon()
      }
    }
  }
  const pushSoon = (ms = PUSH_AFTER_MS): void => {
    if (!canSync()) return
    if (pushTimerRef.current) clearTimeout(pushTimerRef.current)
    pushTimerRef.current = setTimeout(() => {
      pushTimerRef.current = null
      void push()
    }, ms)
  }

  // ---- the socket

  const connect = (): void => {
    const s = socketRef.current
    if (s && (s.readyState === WebSocket.CONNECTING || s.readyState === WebSocket.OPEN)) return
    const { protocol, host } = window.location
    const want = wantRef.current ? `&page=${wantRef.current}` : ''
    const socket = new WebSocket(`${protocol === 'https:' ? 'wss:' : 'ws:'}//${host}/?scene=pull${want}`)
    socketRef.current = socket

    socket.onopen = () => {
      if (socketRef.current !== socket) return
      triesRef.current = 0
      setConnected(true)
      setSignedIn(true)
      void (async () => {
        await flush() // a page made on this device must be there before its shapes
        if (!wantRef.current || !tree().known) {
          const { current } = await pullPages().catch(() => ({ current: null }))
          if (!wantRef.current && current) return void (await openPage(current))
        }
        tell({ type: 'show', page: wantRef.current })
        await load()
      })().finally(() => syncSoon(300))
    }
    socket.onmessage = event => {
      if (socketRef.current !== socket) return
      try {
        void handle(JSON.parse(event.data) as WebSocketMessage)
      } catch (error) {
        failLoad(error)
      }
    }
    const down = (event?: CloseEvent) => {
      if (socketRef.current !== socket) return
      setConnected(false)
      if (shownRef.current)
        statusRef.current = 'loading' // the pen stays live; pushes wait for the next load
      else setShowing(wantRef.current ? 'absent' : 'opening')
      if (event?.code === 1000) return
      void probeGate()
      if (retryRef.current) clearTimeout(retryRef.current)
      const wait = Math.min(15_000, 500 * 2 ** triesRef.current++)
      retryRef.current = setTimeout(connect, wait)
    }
    socket.onclose = down
    socket.onerror = () => down()
  }

  const handle = async (data: WebSocketMessage): Promise<void> => {
    const a = apiRef.current
    if (!a) return
    if (data.type === 'page_changed' && data.page && data.rev) {
      noteRev(data.page, data.rev)
      if (data.page === shownRef.current) {
        if (statusRef.current === 'ready') revRef.current = data.rev
      } else {
        if (data.by === 'agent') markTouched(data.page, true)
        syncSoon()
      }
      return
    }
    if (data.type === 'tree_changed') return syncSoon(200)
    // about the page this tab just left: its copy syncs on its own
    if (data.page && data.type !== 'show_page' && data.page !== wantRef.current) return
    if (SCENE_MUTATIONS.has(data.type) && statusRef.current !== 'ready') {
      // An incremental event cannot prove that a failed or pending full load was complete: load again.
      return void load()
    }
    const id = wantRef.current
    try {
      switch (data.type) {
        case 'show_page':
          if (data.page) {
            if (!tree().byId.has(data.page)) await pullPages().catch(() => {})
            await openPage(data.page)
          }
          break
        case 'initial_elements': {
          const generation = pause()
          if (!Array.isArray(data.elements)) throw new Error('Invalid initial scene')
          await preloadCanvasFonts()
          if (!id || generation !== generationRef.current) return
          for (const f of data.fileIds ?? []) macFilesRef.current.add(f)
          await landScene(id, data.elements.map(cleanElementForExcalidraw), generation, {
            files: asFileMap(data.files),
          })
          break
        }
        case 'files_added':
          if (Array.isArray(data.files)) {
            a.addFiles(data.files)
            for (const f of data.files) macFilesRef.current.add(f.id)
          }
          break
        case 'file_deleted':
          if (data.fileId) macFilesRef.current.delete(data.fileId) // up again if an image still uses it
          break
        case 'element_created':
        case 'element_updated':
          if (!data.element) throw new Error('Missing element')
          mergeRemote([cleanElementForExcalidraw(data.element)])
          break
        case 'element_deleted':
          if (!data.elementId) throw new Error('Missing deleted element ID')
          takeAway(x => x === data.elementId)
          break
        case 'elements_batch_created':
        case 'elements_merged':
          if (!Array.isArray(data.elements)) throw new Error('Invalid elements')
          mergeRemote(data.elements.map(cleanElementForExcalidraw))
          break
        case 'elements_synced':
          void load() // a full overwrite by an agent
          break
        case 'canvas_cleared':
          takeAway(() => true)
          break
        case 'export_image_request':
          if (data.requestId) await exportForServer(a, { ...data, requestId: data.requestId }, canSync())
          break
        case 'set_viewport':
          if (data.requestId)
            await applyViewport(a, { ...data, requestId: data.requestId }, appState => putScene({ appState }))
          break
        case 'mermaid_convert': {
          if (!data.mermaidDiagram) break
          if (!canSync()) throw new Error('Scene is not fully loaded; Mermaid import is paused')
          const generation = generationRef.current
          const { importMermaid } = await import('./utils/mermaidConverter') // big, and rarely needed
          const made = await importMermaid(
            a,
            data.mermaidDiagram,
            data.config,
            scene => putScene(scene),
            () => canSync() && generation === generationRef.current,
          )
          if (made) await push()
          break
        }
      }
    } catch (error) {
      console.error('Error processing WebSocket message:', error, data.type)
      if (data.type === 'initial_elements' || SCENE_MUTATIONS.has(data.type)) failLoad(error)
    }
  }

  // ---- lifecycle

  // Leaving the tab (app switch, lock screen, close): keep the copy and push now. iPad Safari suspends
  // hidden tabs, so a pending timer may never fire.
  const leaveRef = useRef<() => void>(() => {})
  leaveRef.current = () => {
    if (apiRef.current && shownRef.current) rememberView(shownRef.current, apiRef.current)
    saveCopy()
    void push()
  }
  // Back online, or back on the tab: connect now, not at the next retry; then push.
  const resumeRef = useRef<() => void>(() => {})
  resumeRef.current = () => {
    const s = socketRef.current
    if (!s || s.readyState === WebSocket.CLOSED || s.readyState === WebSocket.CLOSING) {
      if (retryRef.current) clearTimeout(retryRef.current)
      triesRef.current = 0
      connect()
    } else {
      void push()
      syncSoon()
    }
  }
  // Another store on the Mac: nothing on the canvas is confirmed any more. The load that follows sends it.
  const lapseRef = useRef<() => void>(() => {})
  lapseRef.current = () => {
    const a = apiRef.current
    if (!a || !shownRef.current) return
    const acked = Object.fromEntries(ackedRef.current)
    ackedRef.current = new Map(Object.entries(lapse(a.getSceneElementsIncludingDeleted(), acked)))
    revRef.current = 0
    saveCopy(true)
    pushSoon()
  }
  // runs once at mount; the handlers read the latest state through refs
  useEffect(() => {
    onOtherStore(() => lapseRef.current())
    // while he turns to a page that is not here yet, the one before syncs from its copy
    setOnScreen(() => (shownRef.current === wantRef.current ? shownRef.current : null))
    setPen(() => penRef.current || hand.pinching())
    onGate(setSignedIn)
    const onVisibility = () => (document.visibilityState === 'hidden' ? leaveRef.current() : resumeRef.current())
    const onPageHide = () => leaveRef.current()
    const onOnline = () => resumeRef.current()
    // The socket can stay half open after the network goes; close it, so the header and retries follow.
    const onOffline = () => socketRef.current?.close()
    const penUp = () => {
      penRef.current = false
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    window.addEventListener('pointerup', penUp)
    window.addEventListener('pointercancel', penUp)
    // Ask the browser not to evict the copies under storage pressure.
    void navigator.storage?.persist?.().catch(() => {})
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('pointerup', penUp)
      window.removeEventListener('pointercancel', penUp)
      generationRef.current += 1
      const socket = socketRef.current
      socketRef.current = null
      socket?.close()
      if (retryRef.current) clearTimeout(retryRef.current)
      if (pushTimerRef.current) clearTimeout(pushTimerRef.current)
    }
  }, [])

  // The canvas is up: open the last page from this device, then connect.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the canvas API arrives; the loaders read the latest state through refs
  useEffect(() => {
    if (!api) return
    void (async () => {
      await Promise.all([loadPages(), loadDevice()])
      const asked = /^#page=([0-9a-f-]{36})$/.exec(window.location.hash)?.[1]
      const last = asked ?? lastPage()
      const first =
        last && (tree().byId.has(last) || !tree().known) ? last : tree().nodes.find(n => n.kind === 'page')?.id
      if (first) await openPage(first)
      connect()
      void preloadCanvasFonts() // the other pages' fonts
    })()
  }, [api])

  // The first scene waits for the Latin fonts (preloadCanvasFonts). Fonts that arrive later, such as CJK
  // subsets or a preload that timed out, find text already measured with a fallback font, which leaves it
  // clipped. Excalidraw itself only redraws then, so re-measure once fonts load.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once at mount; the handler reads the latest state through refs
  useEffect(() => {
    const fontSet = document.fonts
    if (!fontSet?.addEventListener) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const remeasure = (): void => {
      clearTimeout(timer)
      timer = setTimeout(repaintText, 50)
    }
    fontSet.addEventListener('loadingdone', remeasure)
    return () => {
      fontSet.removeEventListener('loadingdone', remeasure)
      clearTimeout(timer)
    }
  }, [])

  return {
    page,
    shown,
    showing,
    connected,
    signedIn,
    sceneStatus,
    unsent,
    refused,
    notice,
    clearNotice: () => setNotice(null),
    openPage,
    addPage,
    retry: () => void load(),
    signedInNow: () => {
      setSignedIn(true)
      resumeRef.current()
      void syncDevice()
    },
    /** A button edit has no canvas touch, so autosave would wait; save now. */
    flush: push,
    pages: () => bookOf(tree(), wantRef.current),
    /** Excalidraw's onChange. */
    changed: (elements: readonly { version: number }[]): void => {
      if (touchedRef.current && quietRef.current === 0) pushSoon()
      if (shownRef.current && sceneVersion(elements) !== copyVersionRef.current) saveCopySoon()
    },
    /** The person touched the canvas (`pen`: with something that draws). */
    touch: (pen: boolean): void => {
      touchedRef.current = true
      if (pen) penRef.current = true
    },
    /** An ordinary edit: every shape deleted in one undo step, then saved. Undo brings them back. */
    clear: (): void => {
      const a = apiRef.current
      if (!a) return
      a.updateScene({
        elements: a
          .getSceneElementsIncludingDeleted()
          .map(el => (el.isDeleted ? el : newElementWith(el, { isDeleted: true }))),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      })
      saveCopySoon()
      void push()
    },
  }
}
