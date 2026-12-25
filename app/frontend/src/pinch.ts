// Two fingers move and zoom the page. The point under the fingers stays under them, 1:1, and the page glides on a
// little when they lift. Excalidraw's own pinch moves twice as far as the fingers and drops the selection.
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { GLIDE } from './tune'
import type { Point } from './view'

const [MIN, MAX] = [0.1, 30] // Excalidraw's own
const START_PX = 4
const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const apart = (a: Point, b: Point) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))

export function pinching(api: ExcalidrawImperativeAPI) {
  let landed: [Point, Point] | null = null // where the two fingers touched, until they move
  let from: { page: Point; apart: number; zoom: number } | null = null
  let trail: { t: number; at: Point }[] = []
  let frame = 0
  let next: (() => void) | null = null

  // `shouldCacheIgnoreZoom`: Excalidraw stretches what it has drawn while the zoom moves, and redraws it sharp after
  const show = (view: Partial<Pick<AppState, 'scrollX' | 'scrollY' | 'zoom'>>, moving = true) =>
    api.updateScene({ appState: { ...view, shouldCacheIgnoreZoom: moving } as never })
  const each = (step: () => void) => {
    next = step
    frame ||= requestAnimationFrame(() => {
      frame = 0
      next?.()
    })
  }
  const halt = () => {
    cancelAnimationFrame(frame)
    frame = 0
    next = null
  }
  const anchor = (a: Point, b: Point) => {
    const { scrollX, scrollY, zoom, offsetLeft, offsetTop } = api.getAppState()
    const m = middle(a, b)
    from = {
      page: { x: (m.x - offsetLeft) / zoom.value - scrollX, y: (m.y - offsetTop) / zoom.value - scrollY },
      apart: apart(a, b),
      zoom: zoom.value,
    }
    trail = []
  }

  return {
    /** Two fingers are down, or two are left of three. */
    start(a: Point, b: Point) {
      this.stop()
      landed = [a, b]
    },
    move(a: Point, b: Point, t: number) {
      if (landed) {
        const [p, q] = landed
        if (Math.max(Math.hypot(a.x - p.x, a.y - p.y), Math.hypot(b.x - q.x, b.y - q.y)) < START_PX) return
        landed = null
        anchor(a, b)
      }
      if (!from) return
      const { page, zoom } = from
      const m = middle(a, b)
      const z = Math.min(MAX, Math.max(MIN, (zoom * apart(a, b)) / from.apart))
      trail = [...trail.filter(p => t - p.t < 80), { t, at: m }]
      each(() => {
        const { offsetLeft, offsetTop } = api.getAppState()
        show({
          scrollX: (m.x - offsetLeft) / z - page.x,
          scrollY: (m.y - offsetTop) / z - page.y,
          zoom: { value: z as AppState['zoom']['value'] },
        })
      })
    },
    /** The fingers lift: the page keeps their speed for a moment. */
    end(t: number) {
      const first = trail[0]
      const last = trail.at(-1)
      const moved = !!from
      landed = from = null
      trail = []
      if (!moved) return
      next?.()
      halt()
      const ms = first && last ? last.t - first.t : 0
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches
      if (!first || !last || ms < 8 || t - last.t > 60 || still) return show({}, false)
      let [vx, vy] = [(last.at.x - first.at.x) / ms, (last.at.y - first.at.y) / ms]
      let before = performance.now()
      const step = () => {
        const now = performance.now()
        const dt = Math.min(40, now - before)
        before = now
        const { scrollX, scrollY, zoom } = api.getAppState()
        show({ scrollX: scrollX + (vx * dt) / zoom.value, scrollY: scrollY + (vy * dt) / zoom.value })
        const left = GLIDE ** dt
        vx *= left
        vy *= left
        if (Math.hypot(vx, vy) > 0.03) each(step)
        else show({}, false)
      }
      each(step)
    },
    /** A touch, or the Pencil: the page stops where it is. */
    stop() {
      const busy = !!frame || !!from
      halt()
      landed = from = null
      trail = []
      if (busy) show({}, false)
    },
  }
}
