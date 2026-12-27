// Ink that shows over the canvas and is no element of it: what the Pencil writes in open words (inBox.ts), and ink that
// fades over the text it became (Write.tsx).
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { Stroke } from './inkLines'
import { INK_FADE_MS } from './tune'

export type Over = {
  /** One stroke, in scene coordinates; call what it gives back after each new point. */
  add: (points: Stroke, color: string, width: number) => { draw: () => void; remove: () => void }
  /** After the page moved. */
  place: () => void
  fade: () => void
}

const make = <K extends keyof SVGElementTagNameMap>(parent: Element, name: K) =>
  parent.appendChild(document.createElementNS('http://www.w3.org/2000/svg', name))

export function inkOver(api: ExcalidrawImperativeAPI): Over | null {
  const root = document.querySelector('.canvas-hold .excalidraw')
  if (!root) return null
  const svg = make(root, 'svg')
  svg.setAttribute('class', 'ink-over')
  const all = make(svg, 'g')
  const page = make(all, 'g')
  const place = () => {
    const { scrollX, scrollY, zoom } = api.getAppState()
    page.setAttribute('transform', `scale(${zoom.value}) translate(${scrollX} ${scrollY})`)
  }
  place()
  return {
    place,
    add(points, color, width) {
      const path = make(page, 'path')
      path.setAttribute('stroke', color)
      path.setAttribute('stroke-width', String(width * 3)) // about what a light hand draws
      const draw = () =>
        path.setAttribute('d', `M${points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}`)
      draw()
      return { draw, remove: () => path.remove() }
    },
    fade() {
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches
      const end = still ? { opacity: 0 } : { opacity: 0, filter: 'blur(4px)' }
      all
        .animate([{ opacity: 1, ...(!still && { filter: 'blur(0)' }) }, end], {
          duration: INK_FADE_MS,
          easing: 'cubic-bezier(.23, 1, .32, 1)',
          fill: 'forwards',
        })
        .finished.finally(() => svg.remove())
    },
  }
}
