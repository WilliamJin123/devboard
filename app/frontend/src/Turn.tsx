// The page turn. Two sheets slide over the canvas: a copy of what is on screen, and what comes in. Below them
// the canvas already holds the new page. A finger from the side of the screen pulls the page, so does a swipe
// on the pager; the arrows and ⌥← ⌥→ turn it. States: turn-machine.ts. Values: tune.ts.
import { getCommonBounds } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { animate } from 'motion'
import { type RefObject, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { createActor } from 'xstate'
import { useBoard } from './board'
import { thumbOf } from './device'
import { Plus } from './icons'
import { stillness } from './motion'
import { startNaming } from './naming'
import { paperVars } from './Paper'
import { bookOf, tree } from './pages'
import { withoutScratch } from './Scratch'
import { readReplica } from './store'
import { EDGE_PX, FLICK, TURN_MS } from './tune'
import { type Coming, type Dir, turnMachine } from './turn-machine'
import { rememberView, viewFor } from './view'

export type TurnHandle = {
  turn: (dir: Dir) => void
  /** A new page after this one, wherever it stands. */
  fresh: () => void
  /** A finger that pulls the page from another part (the pager). */
  pull: (e: PointerEvent) => void
}
const GAP = 14 // px of table between two sheets
const LOCK = 10 // px before a drag has a direction (GS-5)
// Past an end the sheet resists more the further it goes (GS-13)
const resist = (x: number, width: number) => (x * width * 0.55) / (width + 0.55 * Math.abs(x))

// The last look of pages seen this session, at half size: drawn in as the page slides, then the page itself.
const looks = new Map<string, HTMLCanvasElement>()
const keepLook = (page: string, from: HTMLCanvasElement): HTMLCanvasElement => {
  const c = document.createElement('canvas')
  c.width = from.clientWidth
  c.height = from.clientHeight
  c.getContext('2d')?.drawImage(from, 0, 0, c.width, c.height)
  looks.delete(page)
  looks.set(page, c)
  if (looks.size > 8) looks.delete(looks.keys().next().value as string)
  return c
}
export const forgetLook = (page: string): void => void looks.delete(page)

export function Turn(props: {
  api: ExcalidrawImperativeAPI
  handle: RefObject<TurnHandle | null>
  /** The page whose shapes are on the canvas, or whose cover says why they are not. */
  shown: string | null
}) {
  const { api } = props
  const board = useBoard()
  const latest = useRef({ board, shown: props.shown })
  latest.current = { board, shown: props.shown }
  const root = useMemo(() => document.querySelector('.excalidraw'), [])
  const box = useRef<HTMLDivElement>(null)
  const sheets = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)] as const
  const [outRef, inRef] = sheets
  const tailRef = useRef<HTMLDivElement>(null) // the page before the last turn, while a new turn overtakes it
  const arrived = useRef(false) // the canvas holds the page that was coming
  const base = useRef(0) // where the page on screen stands when a turn or a pull starts
  const x = useRef(0)
  const speed = useRef(0) // px per ms, at release
  const playing = useRef<{ stop: () => void } | null>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: one actor for the life of the canvas; it reads the rest through refs
  const [actor, move, here] = useMemo(() => {
    const width = () => box.current?.clientWidth ?? 1
    let dir: Dir = 1
    let phase: 'rest' | 'pulled' | 'landing' | 'returning' = 'rest'
    let pace = 0 // px per ms, live
    let then = 0
    const put = (to: number) => {
      x.current = to
      if (tailRef.current) tailRef.current.style.transform = `translate3d(${to - dir * (width() + GAP)}px,0,0)`
      if (outRef.current) outRef.current.style.transform = `translate3d(${to}px,0,0)`
      if (inRef.current) inRef.current.style.transform = `translate3d(${to + dir * (width() + GAP)}px,0,0)`
    }
    const glide = (to: number) => {
      playing.current?.stop()
      if (stillness()) {
        put(to)
        return void setTimeout(() => actor.send({ type: 'SETTLED' }), 0)
      }
      playing.current = animate(x.current, to, {
        type: 'spring',
        bounce: 0,
        visualDuration: TURN_MS / 1000,
        velocity: speed.current * 1000,
        onUpdate: at => {
          const t = performance.now()
          pace = (at - x.current) / Math.max(1, t - then)
          then = t
          put(at)
          // the last pixels of a spring take as long as the rest of it
          if (Math.abs(at - to) > 2 || Math.abs(x.current) < 1) return
          playing.current?.stop()
          put(to)
          actor.send({ type: 'SETTLED' })
        },
        onComplete: () => actor.send({ type: 'SETTLED' }),
      })
    }
    const sheetFor = (el: HTMLDivElement | null, page: string | null, view: ReturnType<typeof viewFor>) => {
      if (!el) return
      const paper =
        (page && tree().byId.get(page)?.paper) || tree().byId.get(latest.current.shown ?? '')?.paper || 'plain'
      el.className = `turn-sheet paper ${paper}`
      for (const [k, v] of Object.entries(paperVars(view))) el.style.setProperty(k, v)
    }
    // What the page that comes in looks like: as it was last seen here, else its picture where its shapes will be.
    const lookOf = async (id: string, el: HTMLDivElement) => {
      const slot = el.querySelector('.turn-look')
      const seen = looks.get(id)
      if (seen && seen.width === width()) return void slot?.replaceChildren(seen)
      const [copy, thumb] = await Promise.all([readReplica(id), thumbOf(id)])
      const drawn = copy ? withoutScratch(copy.elements.filter(e => !e.isDeleted)) : []
      if (!thumb || el.dataset.page !== id) return
      const img = new Image()
      img.src = URL.createObjectURL(thumb.blob)
      img.onload = () => URL.revokeObjectURL(img.src)
      if (!drawn.length) {
        img.className = 'whole' // its shapes are not here yet: all of it, in the middle
        return void slot?.replaceChildren(img)
      }
      const [x1, y1, x2, y2] = getCommonBounds(drawn)
      const v = viewFor(id, drawn, api)
      const pad = 10 // around an exported picture
      const z = v.zoom.value
      Object.assign(img.style, {
        left: `${(x1 - pad + v.scrollX) * z}px`,
        top: `${(y1 - pad + v.scrollY) * z}px`,
        width: `${(x2 - x1 + pad * 2) * z}px`,
        height: `${(y2 - y1 + pad * 2) * z}px`,
      })
      slot?.replaceChildren(img)
    }
    const here = () =>
      requestAnimationFrame(() => {
        arrived.current = true
        actor.send({ type: 'SHOWN' })
      })
    const actor = createActor(
      turnMachine.provide({
        actions: {
          lay: ({ context }) => {
            playing.current?.stop()
            // A turn that overtakes one still moving starts where the page on screen stands, at its speed.
            const step = dir * (width() + GAP)
            const over = phase === 'landing' && arrived.current
            base.current = over
              ? x.current + step
              : phase === 'returning'
                ? x.current
                : phase === 'pulled'
                  ? base.current
                  : 0
            const same = over && dir === context.dir
            speed.current = same ? pace : 0
            if (phase !== 'pulled') tailRef.current?.querySelector('.turn-look')?.replaceChildren()
            if (same && tailRef.current && outRef.current) {
              tailRef.current.className = outRef.current.className
              tailRef.current.style.cssText = outRef.current.style.cssText
              tailRef.current
                .querySelector('.turn-look')
                ?.replaceChildren(...(outRef.current.querySelector('.turn-look')?.childNodes ?? []))
            }
            if (tailRef.current) tailRef.current.hidden = !same && !(phase === 'pulled' && !tailRef.current.hidden)
            arrived.current = false
            phase = 'pulled'
            dir = context.dir
            const from = latest.current.shown
            const live = root?.querySelector<HTMLCanvasElement>('canvas.static')
            const [out, next] = [outRef.current, inRef.current]
            if (!box.current || !out || !next) return
            ;(document.activeElement as HTMLElement | null)?.blur?.() // a text box ends its edit
            if (from) rememberView(from, api)
            sheetFor(out, from, api.getAppState())
            if (live && from) out.querySelector('.turn-look')?.replaceChildren(keepLook(from, live))
            const { coming } = context
            const id = coming.kind === 'page' ? coming.id : null
            const copyView = id ? viewFor(id, [], api) : { scrollX: 0, scrollY: 0, zoom: api.getAppState().zoom }
            sheetFor(next, id, copyView)
            next.dataset.page = id ?? ''
            next.dataset.kind = coming.kind
            next.querySelector('.turn-look')?.replaceChildren()
            if (id) void lookOf(id, next)
            box.current.dataset.on = coming.kind
            box.current.style.opacity = '1'
            put(base.current)
          },
          open: ({ context }) => {
            phase = 'landing'
            const { coming } = context
            const { board, shown } = latest.current
            if (coming.kind === 'page') {
              void board.openPage(coming.id)
              if (coming.id === shown) here() // turned back before the other page came
            }
            if (coming.kind === 'new') {
              const beside = shown ? tree().byId.get(shown) : undefined
              const made = board.addPage(beside?.parent ?? null, undefined, shown ?? undefined)
              void made.then(id => startNaming('new', id))
            }
          },
          slide: ({ context }) => glide(-context.dir * (width() + GAP)),
          back: () => {
            phase = 'returning'
            glide(0)
          },
          fade: () => {
            playing.current?.stop()
            playing.current = animate(1, 0, {
              duration: 0.11,
              onUpdate: o => {
                if (box.current) box.current.style.opacity = String(o)
              },
              onComplete: () => actor.send({ type: 'SETTLED' }),
            })
          },
          clear: () => {
            phase = 'rest'
            playing.current?.stop()
            if (box.current) delete box.current.dataset.on
          },
        },
      }),
    )
    return [actor, put, here] as const
  }, [api])

  useEffect(() => {
    actor.start()
  }, [actor])

  // The canvas holds the page that was coming: the sheets can go.
  useEffect(() => {
    const { coming } = actor.getSnapshot().context
    if (props.shown && (coming.kind === 'new' || (coming.kind === 'page' && coming.id === props.shown))) here()
  }, [props.shown, actor, here])

  const toward = (dir: Dir): Coming => {
    const page = latest.current.board.page
    const pages = bookOf(tree(), page)
    const next = pages[pages.findIndex(p => p.id === page) + dir]
    if (next) return { kind: 'page', id: next.id }
    return dir === 1 ? { kind: 'new' } : { kind: 'end' }
  }
  const turn = (dir: Dir) => {
    const coming = toward(dir)
    if (coming.kind !== 'end') actor.send({ type: 'TURN', dir, coming })
  }

  const fresh = () => actor.send({ type: 'TURN', dir: 1, coming: { kind: 'new' } })

  // One finger pulls; it keeps its grip until it lifts, wherever it goes.
  const pull = (e: PointerEvent) => {
    const start = { x: e.clientX, y: e.clientY }
    let last: { x: number; t: number }[] = [{ x: e.clientX, t: e.timeStamp }]
    let dir: Dir | null = null
    const onMove = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return
      const dx = m.clientX - start.x
      if (dir === null) {
        if (Math.abs(m.clientY - start.y) > LOCK && Math.abs(dx) < LOCK) return stop()
        if (Math.abs(dx) < LOCK) return
      }
      m.stopImmediatePropagation()
      m.preventDefault()
      // the other way past the start: the other neighbour comes in
      const now: Dir = dx < 0 ? 1 : -1
      if (dir !== now) {
        dir = now
        actor.send({ type: 'PULL', dir, coming: toward(dir) })
      }
      last = [...last.filter(p => m.timeStamp - p.t < 80), { x: m.clientX, t: m.timeStamp }]
      const w = box.current?.clientWidth ?? 1
      move(base.current + (actor.getSnapshot().context.coming.kind === 'end' ? resist(dx, w) : dx))
    }
    const onUp = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return
      stop()
      if (dir === null) return
      u.stopImmediatePropagation()
      const [a, b] = [last[0], last.at(-1)]
      const v = a && b && b.t > a.t && u.timeStamp - b.t < 60 ? (b.x - a.x) / (b.t - a.t) : 0
      speed.current = v
      const w = box.current?.clientWidth ?? 1
      const far = -dir * x.current
      const flick = -dir * v
      // a new page takes a longer pull: a slip must not make one
      const isNew = actor.getSnapshot().context.coming.kind === 'new'
      const commit =
        u.type === 'pointerup' &&
        (isNew ? far > w * 0.25 && flick > -FLICK : flick > FLICK || (far > w / 2 && flick > -FLICK))
      actor.send({ type: 'LET_GO', commit })
    }
    const stop = () => {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onUp, true)
    }
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onUp, true)
  }
  useImperativeHandle(props.handle, () => ({ turn, fresh, pull }))

  // biome-ignore lint/correctness/useExhaustiveDependencies: listeners live as long as the canvas; they read the rest through refs
  useEffect(() => {
    const atEdge = (px: number) => {
      const r = root?.getBoundingClientRect()
      return !!r && (px - r.left < EDGE_PX || r.right - px < EDGE_PX)
    }
    const onCanvas = (t: EventTarget | null) => t instanceof HTMLCanvasElement && t.classList.contains('interactive')
    const down = (e: PointerEvent) => {
      // the canvas below is the new page already: let the pen at it
      if (actor.getSnapshot().value !== 'rest') actor.send({ type: 'TOUCHED' })
      if (e.pointerType !== 'touch' || !e.isPrimary || !onCanvas(e.target) || !atEdge(e.clientX)) return
      e.stopImmediatePropagation()
      pull(e)
    }
    // Safari's own swipe back starts at the same edge
    const noBack = (e: TouchEvent) => {
      const t = e.touches[0]
      if (t && e.touches.length === 1 && onCanvas(e.target) && atEdge(t.clientX)) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
      if (
        e.target instanceof HTMLElement &&
        e.target.closest('input, textarea, [contenteditable="true"], [role="dialog"]')
      )
        return
      e.preventDefault()
      e.stopImmediatePropagation()
      turn(e.key === 'ArrowRight' ? 1 : -1)
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('touchstart', noBack, { capture: true, passive: false })
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('touchstart', noBack, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [actor])

  if (!root) return null
  return createPortal(
    <div className="turn" ref={box} aria-hidden="true">
      <div className="turn-sheet paper" ref={tailRef} hidden>
        <div className="turn-look" />
      </div>
      <div className="turn-sheet paper" ref={outRef}>
        <div className="turn-look" />
      </div>
      <div className="turn-sheet paper" ref={inRef}>
        <div className="turn-look" />
        <div className="turn-new">
          <Plus size={22} /> New page
        </div>
      </div>
    </div>,
    root,
  )
}
