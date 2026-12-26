// The eraser on the bar. A second tap on it asks: whole strokes, Excalidraw's own way, or part of one, in three sizes.
// Part is ours: the Pencil or the mouse leaves a trail, and the lift cuts the ink under it (cut.ts), one undo step.
import { Popover } from '@base-ui/react/popover'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawFreeDrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BoardContext } from './board'
import { cut } from './cut'
import { edited, nonce } from './edits'
import { focusCanvas } from './hand'
import { Eraser as EraserIcon } from './icons'
import { DEVICE } from './names'
import { type Point, scenePoint, toScreen } from './view'

// Values to tune, in screen px
const SIZES = [
  ['Small', 8],
  ['Medium', 20],
  ['Large', 40],
] as const
const CRUMB = 2 // a piece shorter than this goes too
const FADE_MS = 150 // the trail, after the lift

type Kind = { part: boolean; size: number }
const KEY = 'canvas-eraser'
const kept = (): Kind => {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Kind>
    return { part: k.part === true, size: SIZES.find(([, px]) => px === k.size)?.[1] ?? 20 }
  } catch {
    return { part: false, size: 20 }
  }
}

function erase(api: ExcalidrawImperativeAPI, trail: Point[], radius: number, crumb: number): void {
  const touched = new Set<string>()
  const elements = api.getSceneElementsIncludingDeleted().flatMap((e): ExcalidrawElement[] => {
    if (e.isDeleted || e.locked || e.type !== 'freedraw') return [e]
    const pieces = cut(e, trail, radius, crumb)
    if (!pieces) return [e]
    touched.add(e.id)
    return [
      edited(e as ExcalidrawElement, { isDeleted: true }),
      ...pieces.map(
        p =>
          ({
            ...e,
            ...p,
            id: crypto.randomUUID(),
            index: null, // Excalidraw gives it one, by its place in the list
            version: 1,
            versionNonce: nonce(),
            updated: Date.now(),
            lastCommittedPoint: p.points[p.points.length - 1],
          }) as unknown as ExcalidrawFreeDrawElement,
      ),
    ]
  })
  if (!touched.size) return
  // Excalidraw leaves out of an undo step what is newer than its last one, and a highlight tucked under a stroke renews
  // that stroke (ink.ts): undo would not bring it back. So a cut stroke is first made old, for this moment only.
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map(e => (touched.has(e.id) ? { ...e, version: 0 } : e)),
    captureUpdate: CaptureUpdateAction.EVENTUALLY,
  })
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}

/** The ring, the trail and the cut. Excalidraw does not hear of the press. */
function Part({ api, size }: { api: ExcalidrawImperativeAPI; size: number }) {
  const page = useContext(BoardContext)?.page
  const ring = useRef<HTMLDivElement>(null)
  const line = useRef<SVGPolylineElement>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: a page turned under the eraser drops the trail
  useEffect(() => {
    const hold = document.querySelector<HTMLElement>('.canvas-hold')
    if (!hold) return
    let now: { id: number; trail: Point[]; radius: number } | null = null
    let space = false // held, the mouse moves the page
    let fading: Animation | undefined
    const canvas = (e: Event) => e.target instanceof HTMLCanvasElement && e.target.classList.contains('interactive')
    const ours = () => {
      const s = api.getAppState()
      return s.activeTool.type === 'eraser' && !s.viewModeEnabled && !space
    }
    const show = (on: boolean) => ring.current?.classList.toggle('on', on)
    const point = (e: PointerEvent) => {
      show(!!now || (ours() && canvas(e) && e.pointerType !== 'touch'))
      ring.current?.style.setProperty('translate', `${e.clientX - size / 2}px ${e.clientY - size / 2}px`)
    }
    const draw = () => {
      if (!now) return
      const ps = now.trail.map(p => toScreen(api, { ...p, w: 0, h: 0 }))
      const [a] = ps
      if (a && ps.length === 1) ps.push({ ...a, x: a.x + 0.01 }) // a line of one point does not show
      line.current?.setAttribute('points', ps.map(p => `${p.x},${p.y}`).join(' '))
    }
    const end = (e: PointerEvent | null) => {
      if (!now) return
      const { trail, radius } = now
      now = null
      fading = line.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, fill: 'forwards' })
      if (e && ours()) erase(api, trail, radius, CRUMB / api.getAppState().zoom.value)
      if (e?.pointerType !== 'mouse') show(false)
    }

    // On the canvas's own box: Touch.tsx has sorted out palms and fingers, autosave has heard, Excalidraw has not.
    const down = (e: PointerEvent) => {
      if (!ours() || !canvas(e) || e.pointerType === 'touch' || e.button !== 0) return
      e.stopPropagation()
      end(null) // a press whose lift never came
      fading?.cancel()
      now = { id: e.pointerId, trail: [scenePoint(api, { x: e.clientX, y: e.clientY })], radius: 0 }
      now.radius = size / 2 / api.getAppState().zoom.value
      point(e)
      draw()
    }
    const move = (e: PointerEvent) => {
      if (now && e.pointerId !== now.id) return
      if (now && !e.buttons) end(e) // the button went up outside the window
      point(e)
      if (!now) return
      now.trail.push(scenePoint(api, { x: e.clientX, y: e.clientY }))
      draw()
    }
    const up = (e: PointerEvent) => {
      if (e.pointerId !== now?.id) return
      now.trail.push(scenePoint(api, { x: e.clientX, y: e.clientY }))
      end(e)
    }
    const cancel = (e: PointerEvent) => e.pointerId === now?.id && end(null)
    const out = () => now || show(false)
    const key = (e: KeyboardEvent) => {
      if (e.key === ' ') space = e.type === 'keydown'
      if (e.key === 'Escape') end(null)
    }
    const blur = () => {
      space = false
    }
    hold.addEventListener('pointerdown', down)
    hold.addEventListener('pointerout', out)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key, true)
    window.addEventListener('keyup', key, true)
    window.addEventListener('blur', blur)
    return () => {
      end(null)
      show(false)
      hold.removeEventListener('pointerdown', down)
      hold.removeEventListener('pointerout', out)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('keyup', key, true)
      window.removeEventListener('blur', blur)
    }
  }, [api, size, page])

  return createPortal(
    <>
      <svg className="erase-trail" aria-hidden="true">
        <polyline ref={line} strokeWidth={size} />
      </svg>
      <div ref={ring} className="erase-ring" style={{ width: size, height: size }} />
    </>,
    document.querySelector('.canvas-container') ?? document.body,
  )
}

export function Eraser({ api, on, take }: { api: ExcalidrawImperativeAPI; on: boolean; take: () => void }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState(kept)
  // a key took another tool: the next time the eraser comes back closed
  useEffect(() => {
    if (!on) setOpen(false)
  }, [on])
  // any press on the page puts the sizes away, a finger's too: Touch.tsx keeps those from the popover
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => e.target instanceof HTMLCanvasElement && setOpen(false)
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [open])
  const set = (next: Kind) => {
    setKind(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      /* private mode */
    }
  }
  const button = {
    className: 'bar-btn',
    'aria-label': 'Eraser',
    'aria-pressed': on || undefined,
    title: 'Eraser  E',
  }
  // on a phone the finger erases, and only whole strokes
  if (DEVICE === 'iPhone')
    return (
      <button type="button" {...button} onClick={take}>
        <EraserIcon size={20} />
      </button>
    )
  return (
    <>
      <Popover.Root
        open={open}
        onOpenChange={next => {
          if (on) return setOpen(next)
          take()
          focusCanvas()
        }}
        onOpenChangeComplete={o => !o && focusCanvas()}
      >
        <Popover.Trigger {...button}>
          <EraserIcon size={20} />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner className="over" sideOffset={8} collisionPadding={12}>
            <Popover.Popup className="menu erase-menu" initialFocus={false} finalFocus={false} aria-label="Eraser">
              <div className="erase-kinds">
                {[false, true].map(part => (
                  <button
                    key={String(part)}
                    type="button"
                    aria-pressed={kind.part === part}
                    onClick={() => set({ ...kind, part })}
                  >
                    {part ? 'Part' : 'Whole'}
                  </button>
                ))}
              </div>
              <div className="erase-sizes">
                {SIZES.map(([name, px]) => (
                  <button
                    key={px}
                    type="button"
                    aria-label={name}
                    title={name}
                    aria-pressed={kind.part && kind.size === px}
                    disabled={!kind.part}
                    onClick={() => set({ ...kind, size: px })}
                  >
                    <span style={{ width: px, height: px }} />
                  </button>
                ))}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {on && kind.part && <Part api={api} size={kind.size} />}
    </>
  )
}
