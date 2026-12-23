// One shape or icon in the picker: tap it, or drag it onto the page.
import { exportToSvg, restoreElements } from '@excalidraw/excalidraw'
import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import type { PackItem } from './api'
import type { Drop } from './place'
import { ShapeArt } from './ShapeArt'
import { type ShapeName, titleOf } from './shapes'

const previews = new Map<string, Promise<string>>()
const preview = (item: PackItem): Promise<string> => {
  const cached = previews.get(item.id)
  if (cached) return cached
  const made: Promise<string> = exportToSvg({
    elements: restoreElements(item.elements, null),
    appState: { exportBackground: false, exportPadding: 4 },
    files: null,
    skipInliningFonts: true,
  })
    .then((svg: SVGSVGElement) => svg.outerHTML)
    .catch(() => '')
  previews.set(item.id, made)
  return made
}

/** The picture of a pack icon, drawn when it scrolls into sight. */
function IconArt({ item }: { item: PackItem }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [svg, setSvg] = useState('')
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          io.disconnect()
          void preview(item).then(setSvg)
        }
      },
      { rootMargin: '200px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [item])
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG comes from Excalidraw's own exporter over the local pack
  return <span ref={ref} className="icon-art" dangerouslySetInnerHTML={{ __html: svg }} />
}

export const ShapeTile = ({ name, onPick }: { name: ShapeName; onPick: (n: ShapeName, at?: Drop) => void }) => (
  <Tile title={titleOf(name)} onPick={at => onPick(name, at)}>
    <span className="icon-art drawn">
      <ShapeArt name={name} />
    </span>
  </Tile>
)
export const IconTile = ({ item, onPick }: { item: PackItem; onPick: (i: PackItem, at?: Drop) => void }) => (
  <Tile title={item.name} onPick={at => onPick(item, at)}>
    <IconArt item={item} />
  </Tile>
)

// Finger: a sideways drag past 8px starts a drag; a vertical move stays a list scroll (touch-action: pan-y). Pen: any move past 6px.
function Tile(props: { title: string; onPick: (at?: Drop) => void; children: React.ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null)
  const dragged = useRef(false)
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    // A pen does not scroll the list: any move drags. preventDefault stops Safari taking the stroke for a scroll or text select.
    const pen = e.pointerType === 'pen'
    if (pen) {
      e.preventDefault()
      try {
        ref.current?.setPointerCapture(e.pointerId)
      } catch {
        /* pointer already gone */
      }
    }
    const x0 = e.clientX,
      y0 = e.clientY
    let ghost: HTMLDivElement | null = null
    dragged.current = false
    const move = (m: PointerEvent) => {
      if (!ghost) {
        const dx = Math.abs(m.clientX - x0),
          dy = Math.abs(m.clientY - y0)
        if (pen ? Math.hypot(dx, dy) < 6 : dx < 8 || dx < dy) return
        ghost = document.createElement('div')
        ghost.className = 'icon-ghost'
        ghost.append(...[...(ref.current?.querySelectorAll('svg') ?? [])].map(svg => svg.cloneNode(true)))
        document.body.appendChild(ghost)
        dragged.current = true
      }
      ghost.style.left = `${m.clientX}px`
      ghost.style.top = `${m.clientY}px`
    }
    const end = (u: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      if (!ghost) return
      ghost.remove()
      const over = document.elementFromPoint(u.clientX, u.clientY)
      if (u.type === 'pointerup' && !over?.closest('.icon-panel, .shape-menu'))
        props.onPick({ x: u.clientX, y: u.clientY })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  return (
    <button
      type="button"
      ref={ref}
      className="icon-tile"
      title={props.title}
      onPointerDown={down}
      onClick={() => {
        if (!dragged.current) props.onPick()
        dragged.current = false
      }}
    >
      {props.children}
      <span className="icon-name">{props.title}</span>
    </button>
  )
}
