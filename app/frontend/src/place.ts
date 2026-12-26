// Puts a shape or an icon from the picker on the canvas. A shape keeps its own size; an icon follows the zoom:
// a small one shows at least MIN_PX on screen, a big one keeps its own size on screen.

import { CaptureUpdateAction, getCommonBounds, restoreElements } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { animate } from 'motion/react'
import { nonce } from './edits'
import { focusCanvas, holdSelection } from './hand'
import { penNow } from './ink'
import { newShape, type ShapeName, used } from './shapes'
import { ONE_ROW, PEN_COLORS, PHONE } from './tune'
import { type Point, scenePoint, toScene } from './view'

export type Drop = Point

const MIN_PX = 120
const COPY_PX = 24 // between a copy and its original

const newId = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4)
// Fresh ids for a set of old ones: the same old id maps to the same new one.
const remap = () => {
  const made = new Map<string, string>()
  return (old: string): string => {
    const next = made.get(old) ?? newId()
    made.set(old, next)
    return next
  }
}

// A pack shape read field by field: points, labels and bindings sit on some element kinds only.
type PackShape = ExcalidrawElement & {
  points?: readonly (readonly [number, number])[]
  fontSize?: number
  containerId?: string | null
  startBinding?: { elementId: string } | null
  endBinding?: { elementId: string } | null
}

// Copies shapes with fresh ids (groups, text containers and arrow bindings remapped), scaled by k about their centre, centred at cx,cy.
function cloneAt(shapes: readonly ExcalidrawElement[], cx: number, cy: number, k: number): ExcalidrawElement[] {
  const elements = shapes as readonly PackShape[]
  const id = remap(),
    gid = remap()
  const x0 = Math.min(...elements.map(e => e.x)),
    y0 = Math.min(...elements.map(e => e.y))
  const x1 = Math.max(...elements.map(e => e.x + (e.width || 0))),
    y1 = Math.max(...elements.map(e => e.y + (e.height || 0)))
  const mx = (x0 + x1) / 2,
    my = (y0 + y1) / 2
  const known = new Set(elements.map(e => e.id))
  const keep = (old?: string | null) => (old && known.has(old) ? id(old) : null)
  return elements.map(e => ({
    ...e,
    id: id(e.id),
    x: cx + (e.x - mx) * k,
    y: cy + (e.y - my) * k,
    width: (e.width || 0) * k,
    height: (e.height || 0) * k,
    ...(e.points && { points: e.points.map(([px, py]) => [px * k, py * k]) }),
    ...(e.fontSize && { fontSize: e.fontSize * k }),
    groupIds: (e.groupIds || []).map(gid),
    frameId: keep(e.frameId),
    containerId: keep(e.containerId),
    boundElements: e.boundElements?.filter(b => known.has(b.id)).map(b => ({ ...b, id: id(b.id) })) ?? null,
    startBinding:
      e.startBinding && known.has(e.startBinding.elementId)
        ? { ...e.startBinding, elementId: id(e.startBinding.elementId) }
        : null,
    endBinding:
      e.endBinding && known.has(e.endBinding.elementId)
        ? { ...e.endBinding, elementId: id(e.endBinding.elementId) }
        : null,
    seed: nonce(),
    version: 1,
    versionNonce: nonce(),
    updated: Date.now(),
    isDeleted: false,
    locked: false,
  })) as unknown as ExcalidrawElement[]
}

type Rect = { x: number; y: number; w: number; h: number }
const boxOf = (els: readonly ExcalidrawElement[]): Rect => {
  const [x1, y1, x2, y2] = getCommonBounds(els)
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

// The part of the page in sight: not under the bars, nor under the open panel.
function inSight(api: ExcalidrawImperativeAPI): Rect {
  const { width, height, offsetLeft, offsetTop } = api.getAppState()
  const phone = width <= PHONE
  let [right, bottom] = [width - 16, height - (phone ? 176 : 76)]
  const panel = document.querySelector('.icon-panel')?.getBoundingClientRect()
  if (panel && phone) bottom = panel.top - offsetTop
  else if (panel) right = panel.left - offsetLeft
  const top = width >= ONE_ROW || phone ? 76 : 132
  return toScene(api, { x: offsetLeft + 16, y: offsetTop + top, w: right - 16, h: bottom - top })
}

const GAP = 40 // room for an arrow
const STEP = 40
// The spot nearest the middle where the new shape covers nothing. A shape around the spot (an area, a frame) is
// where it goes, not in its way. A full view moves on to the nearest free spot outside it.
function freeSpot(api: ExcalidrawImperativeAPI, { w, h }: Rect): Point {
  const sight = inSight(api)
  const middle = { x: sight.x + sight.w / 2, y: sight.y + sight.h / 2 }
  const taken = api.getSceneElements().map(e => boxOf([e]))
  const free = (c: Point) => {
    const [x1, y1, x2, y2] = [c.x - w / 2, c.y - h / 2, c.x + w / 2, c.y + h / 2]
    return taken.every(
      t =>
        x2 + GAP <= t.x ||
        t.x + t.w + GAP <= x1 ||
        y2 + GAP <= t.y ||
        t.y + t.h + GAP <= y1 ||
        (t.x < x1 && t.y < y1 && t.x + t.w > x2 && t.y + t.h > y2),
    )
  }
  // to the side before up or down, right before left: the way a diagram is read
  const far = (p: Point) => Math.hypot(p.x, p.y * 1.5) - (p.x > 0 ? 0.1 : 0)
  const within = (across: number, down: number) => {
    const spots: Point[] = []
    for (let i = -across; i <= across; i++) for (let j = -down; j <= down; j++) spots.push({ x: i, y: j })
    return spots
      .sort((a, b) => far(a) - far(b))
      .map(p => ({ x: middle.x + p.x * STEP, y: middle.y + p.y * STEP }))
      .find(free)
  }
  const steps = (room: number) => Math.max(0, Math.floor(room / 2 / STEP))
  const near = within(steps(sight.w - w), steps(sight.h - h))
  if (near) return near
  const next = within(steps(sight.w) + 30, steps(sight.h) + 30)
  if (!next) return middle
  glide(api, middle.x - next.x, middle.y - next.y)
  return next
}

/** Move the view, so what was just placed is in sight. */
function glide(api: ExcalidrawImperativeAPI, dx: number, dy: number): void {
  const { scrollX, scrollY } = api.getAppState()
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  animate(0, 1, {
    duration: still ? 0 : 0.28,
    ease: [0.23, 1, 0.32, 1],
    onUpdate: t => api.updateScene({ appState: { scrollX: scrollX + dx * t, scrollY: scrollY + dy * t } as never }),
  })
}

// The new things come in selected, as one undo step, ready to drag.
function add(api: ExcalidrawImperativeAPI, added: readonly ExcalidrawElement[]): void {
  holdSelection(api)
  const outer = added.flatMap(e => e.groupIds.at(-1) ?? [])
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...added],
    appState: {
      selectedElementIds: Object.fromEntries(added.filter(e => !isLabel(e)).map(e => [e.id, true] as const)),
      selectedGroupIds: Object.fromEntries(outer.map(g => [g, true] as const)),
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  })
  focusCanvas()
}
const isLabel = (e: ExcalidrawElement) => e.type === 'text' && Boolean(e.containerId)

/** A drawn shape, at its own size and in the ink in hand. at = the drop point on screen; none = a free spot. */
export async function placeShape(api: ExcalidrawImperativeAPI, name: ShapeName, at?: Drop): Promise<void> {
  used(name)
  const ink = penNow() !== 'marker' ? api.getAppState().currentItemStrokeColor : PEN_COLORS[0]
  const made = await newShape(name, ink)
  const box = boxOf(made)
  const c = at ? scenePoint(api, at) : freeSpot(api, box)
  const [dx, dy] = [c.x - box.x - box.w / 2, c.y - box.y - box.h / 2]
  add(
    api,
    made.map(e => ({ ...e, x: e.x + dx, y: e.y + dy })),
  )
}

// An icon from the pack. at = the drop point on screen; none = a free spot.
export function placeOnCanvas(api: ExcalidrawImperativeAPI, elements: readonly ExcalidrawElement[], at?: Drop): void {
  const live = elements.filter(e => !e.isDeleted)
  if (!live.length) return
  const { w, h } = boxOf(live)
  const big = Math.max(w, h, 1)
  const k = Math.max(big, MIN_PX) / big / api.getAppState().zoom.value
  const c = at ? scenePoint(api, at) : freeSpot(api, { x: 0, y: 0, w: w * k, h: h * k })
  add(api, restoreElements(cloneAt(live, c.x, c.y, k), null))
}

// How far a copy moves: to the right of its original, else below, left or above, where that is in sight and in its frame.
// With no such room it lies a little off, over the original.
function besides(api: ExcalidrawImperativeAPI, old: readonly ExcalidrawElement[]): Point {
  const gap = COPY_PX / api.getAppState().zoom.value
  const { x, y, w, h } = boxOf(old)
  const goes = new Set(old.map(e => e.id))
  const frames = new Set(old.flatMap(e => (e.frameId && !goes.has(e.frameId) ? e.frameId : [])))
  const room = [inSight(api), ...api.getSceneElements().flatMap(e => (frames.has(e.id) ? boxOf([e]) : []))]
  const fits = (by: Point) =>
    room.every(r =>
      by.x ? x + by.x >= r.x && x + by.x + w <= r.x + r.w : y + by.y >= r.y && y + by.y + h <= r.y + r.h,
    )
  const ways = [
    { x: w + gap, y: 0 },
    { x: 0, y: h + gap },
    { x: -w - gap, y: 0 },
    { x: 0, y: -h - gap },
  ]
  return ways.find(fits) ?? { x: gap, y: gap }
}

/** What is picked, once more beside itself, with its labels and what a frame holds. */
export function copyPicked(api: ExcalidrawImperativeAPI): void {
  const goes = withPicked(api)
  const old = api.getSceneElements().filter(goes)
  const made = cloneAt(old, 0, 0, 1)
  const [a, b] = [old[0], made[0]]
  if (!a || !b) return
  const by = besides(api, old)
  const [dx, dy] = [a.x - b.x + by.x, a.y - b.y + by.y]
  add(
    api,
    // a copy of one thing in a frame stays in that frame
    made.map((e, i) => ({ ...e, x: e.x + dx, y: e.y + dy, frameId: e.frameId ?? old[i]?.frameId ?? null })),
  )
}
/** The picked shapes, the words bound in them, and what a picked frame holds, but for what is locked. */
export function withPicked(api: ExcalidrawImperativeAPI): (e: ExcalidrawElement) => boolean {
  const ids = api.getAppState().selectedElementIds
  const has = (id: string | null | undefined) => !!id && !!ids[id]
  const locked = new Set(api.getSceneElements().flatMap(e => (e.locked ? e.id : [])))
  return e => {
    const box = 'containerId' in e ? e.containerId : null
    return has(e.id) || has(box) || (has(e.frameId) && !locked.has(e.id) && !(box && locked.has(box)))
  }
}
