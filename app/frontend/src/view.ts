// Scene coordinates <-> screen coordinates, from the canvas's current scroll and zoom.
// Screen points are page coordinates (clientX/clientY).
import { getCommonBounds } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { ONE_ROW } from './tune'

export type Point = { x: number; y: number }
export type Box = { x: number; y: number; w: number; h: number }

export const boxStyle = (b: Box) => ({ left: b.x, top: b.y, width: b.w, height: b.h })

export function toScreen(api: ExcalidrawImperativeAPI, b: Box): Box {
  const s = api.getAppState(),
    z = s.zoom.value
  return { x: (b.x + s.scrollX) * z + s.offsetLeft, y: (b.y + s.scrollY) * z + s.offsetTop, w: b.w * z, h: b.h * z }
}

export function toScene(api: ExcalidrawImperativeAPI, b: Box): Box {
  const s = api.getAppState(),
    z = s.zoom.value
  return { x: (b.x - s.offsetLeft) / z - s.scrollX, y: (b.y - s.offsetTop) / z - s.scrollY, w: b.w / z, h: b.h / z }
}

export function scenePoint(api: ExcalidrawImperativeAPI, p: Point): Point {
  const { x, y } = toScene(api, { ...p, w: 0, h: 0 })
  return { x, y }
}

// The middle of the visible canvas, in scene coordinates.
export function viewCentre(api: ExcalidrawImperativeAPI): Point {
  const s = api.getAppState(),
    z = s.zoom.value
  return { x: s.width / 2 / z - s.scrollX, y: s.height / 2 / z - s.scrollY }
}

// Each page keeps its own place and zoom on this device. A page never seen here shows all of its content.
type View = Pick<AppState, 'scrollX' | 'scrollY' | 'zoom'>
export function rememberView(page: string, api: ExcalidrawImperativeAPI): void {
  const { scrollX, scrollY, zoom } = api.getAppState()
  try {
    localStorage.setItem(`view:${page}`, JSON.stringify({ x: scrollX, y: scrollY, z: zoom.value }))
  } catch {
    /* private mode */
  }
}
const viewAt = (x: number, y: number, z: number): View => ({
  scrollX: x,
  scrollY: y,
  zoom: { value: z as AppState['zoom']['value'] },
})
/** All of the shapes, in the part of the screen the bars leave free. */
export function fitView(elements: readonly ExcalidrawElement[], api: ExcalidrawImperativeAPI): View {
  const { width, height } = api.getAppState()
  const live = elements.filter(el => !el.isDeleted)
  if (!live.length) return viewAt(0, 0, 1)
  const [top, bottom, side] = [width >= ONE_ROW ? 84 : 140, 80, 40]
  const [x1, y1, x2, y2] = getCommonBounds(live)
  const z = Math.max(
    0.1,
    Math.min(1, (width - 2 * side) / Math.max(1, x2 - x1), (height - top - bottom) / Math.max(1, y2 - y1)),
  )
  return viewAt(width / 2 / z - (x1 + x2) / 2, (top + height - bottom) / 2 / z - (y1 + y2) / 2, z)
}
export function viewFor(page: string, elements: readonly ExcalidrawElement[], api: ExcalidrawImperativeAPI): View {
  try {
    const v = JSON.parse(localStorage.getItem(`view:${page}`) ?? 'null') as { x: number; y: number; z: number } | null
    if (v && [v.x, v.y, v.z].every(Number.isFinite) && v.z > 0) return viewAt(v.x, v.y, v.z)
  } catch {
    /* no view kept */
  }
  return fitView(elements, api)
}
