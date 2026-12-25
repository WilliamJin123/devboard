// The writing pen: what the Pencil writes turns into text once it rests. The strokes are ordinary ink until the Mac has
// read them (inkLines.ts sorts them, src/server/handwriting.ts reads), so with no answer the ink stays, and one undo
// brings it back. Ink on, beside or below the last text, or a picked one, goes on with that text.
import { CaptureUpdateAction, convertToExcalidrawElements } from '@excalidraw/excalidraw'
import type {
  ExcalidrawElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawTextElement,
} from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useRef, useState } from 'react'
import { getJson, post } from './api'
import { edited } from './edits'
import { penNow } from './ink'
import { forReader, isMark, type Piece, piecesOf } from './inkLines'
import { nearestSize, reworded, wordsPicked } from './letters'
import { DEVICE } from './names'
import { say } from './toast'
import { INK_FADE_MS, INK_TO_SIZE, WRITE_REST_MS } from './tune'
import { fontsFor } from './utils/fonts'
import { toScreen } from './view'

type El = ExcalidrawElement
/** The text that new ink may go on with. right, top, bottom: where the ink of its last line was. */
type Last = { id: string; right: number; top: number; bottom: number }

const KEY = 'canvas-reads-ink'
/** Whether the Mac can read handwriting; known from the last time while it is away. Only an iPad asks: it has a Pencil. */
export function useReader(connected: boolean): boolean {
  const [reads, setReads] = useState(() => {
    try {
      return DEVICE === 'iPad' && localStorage.getItem(KEY) === '1'
    } catch {
      return false // private mode
    }
  })
  useEffect(() => {
    if (!connected || DEVICE !== 'iPad') return
    void getJson<{ reads: boolean }>('/api/handwriting').then(r => {
      if (!r) return
      setReads(r.reads)
      try {
        localStorage.setItem(KEY, r.reads ? '1' : '0')
      } catch {
        /* private mode */
      }
    })
  }, [connected])
  return reads
}

const read = async (pieces: Piece[]): Promise<string[] | null> => {
  const lines = pieces.flatMap(p => p.lines.map(forReader))
  const reply = await post<{ lines?: string[] }>('/api/handwriting', { lines }).catch(() => null)
  return (reply?.ok && reply.data.lines) || null
}

/** What goes between the text's words and this ink's; null when the ink stands on its own. */
function joint(all: readonly El[], text: ExcalidrawTextElement, last: Last, ink: Piece): ' ' | '\n' | null {
  const [line] = ink.lines
  if (!line) return null
  const y = (line.top + line.bottom) / 2
  const box = all.find(e => e.id === text.containerId)
  if (text.locked || text.angle || box?.locked || box?.angle) return null
  if (box && box.type !== 'arrow') {
    const x = (ink.x1 + ink.x2) / 2
    return x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height ? ' ' : null
  }
  const [em, tall] = [text.fontSize, text.fontSize * text.lineHeight]
  const [right, foot] = [Math.max(text.x + text.width, last.right), text.y + text.height]
  if (ink.x2 < text.x || ink.x1 > right + 4 * em) return null
  if (y > text.y && y < foot + 0.2 * tall) return ' '
  // the ink was bigger than the text it became: he may go on where its last line ended
  if (y > last.top && y < last.bottom && ink.x1 > last.right - em) return ' '
  return y > foot && line.top < Math.max(foot, last.bottom) + 1.5 * tall && ink.x1 < right ? '\n' : null
}

/** The ink fades where it was, over the text that took its place. */
function fade(api: ExcalidrawImperativeAPI, ink: readonly ExcalidrawFreeDrawElement[]): void {
  const root = document.querySelector('.canvas-hold .excalidraw')
  const first = ink[0]
  if (!root || !first) return
  const { offsetLeft, offsetTop, zoom } = api.getAppState()
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', 'ink-fade')
  const g = svg.appendChild(document.createElementNS(svg.namespaceURI, 'g')) as SVGGElement
  for (const e of ink) {
    const path = g.appendChild(document.createElementNS(svg.namespaceURI, 'path'))
    const at = e.points.map(([x, y]) => {
      const p = toScreen(api, { x: e.x + x, y: e.y + y, w: 0, h: 0 })
      return `${(p.x - offsetLeft).toFixed(1)} ${(p.y - offsetTop).toFixed(1)}`
    })
    path.setAttribute('d', `M${at.join('L')}`)
    path.setAttribute('stroke', e.strokeColor)
    path.setAttribute('stroke-width', String(e.strokeWidth * 3 * zoom.value)) // about what a light hand draws
  }
  root.append(svg)
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const end = still ? { opacity: 0 } : { opacity: 0, filter: 'blur(4px)' }
  g.animate([{ opacity: 1, ...(!still && { filter: 'blur(0)' }) }, end], {
    duration: INK_FADE_MS,
    easing: 'cubic-bezier(.23, 1, .32, 1)',
    fill: 'forwards',
  }).finished.finally(() => svg.remove())
}

export function Write({ api, flush }: { api: ExcalidrawImperativeAPI; flush: () => Promise<void> }) {
  const send = useRef(flush)
  send.current = flush
  useEffect(() => {
    const drawn = new Set<string>() // strokes not read yet, on any page: they wait for the next rest there
    let last: Last | null = null
    let timer = 0
    let down = false
    let round = 0 // a new stroke makes an answer under way too old

    const onCanvas = (e: Event) => e.target instanceof HTMLCanvasElement && e.target.classList.contains('interactive')
    const later = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void turn(), WRITE_REST_MS)
    }
    const busy = () => {
      const s = api.getAppState()
      return !!(down || s.newElement || s.editingTextElement || s.selectedElementsAreBeingDragged || s.resizingElement)
    }
    const ink = () => {
      const all: readonly El[] = api.getSceneElements()
      return all.filter((e): e is ExcalidrawFreeDrawElement => e.type === 'freedraw' && drawn.has(e.id))
    }

    const stamp = () =>
      ink()
        .map(e => `${e.id} ${e.version} ${e.versionNonce}`)
        .join()

    async function turn(): Promise<void> {
      if (!drawn.size) return
      if (busy()) return later()
      const strokes = ink()
      const mine = round
      const px = 1 / api.getAppState().zoom.value
      const pieces = piecesOf(strokes.map(e => e.points.map(([x, y]) => [e.x + x, e.y + y] as const))).filter(p => {
        if (!isMark(p, px)) return true
        for (const i of p.strokes) drawn.delete(strokes[i]?.id ?? '')
        return false
      })
      if (!pieces.length) return
      const asked = stamp() // before the wait: Excalidraw changes elements in place
      const fontFamily = api.getAppState().currentItemFontFamily
      const [words] = await Promise.all([read(pieces), fontsFor([{ type: 'text', fontFamily } as { type: string }])])
      if (mine !== round) return // the lift of the new stroke asks again, for all of it
      if (busy() || stamp() !== asked) return later() // moved, undone or erased meanwhile
      if (words) return put(pieces, strokes, words)
      say('The Mac did not answer. Your ink stays.', { 'Try again': () => void turn() })
    }

    function put(pieces: Piece[], strokes: ExcalidrawFreeDrawElement[], words: string[]): void {
      for (const p of pieces) for (const i of p.strokes) drawn.delete(strokes[i]?.id ?? '')
      let all: readonly El[] = api.getSceneElements()
      const next = new Map<string, El>()
      const made: El[] = []
      const gone: ExcalidrawFreeDrawElement[] = []
      let line = 0
      for (const piece of pieces) {
        const said = words
          .slice(line, line + piece.lines.length)
          .map(w => w.trim())
          .filter(Boolean)
          .join('\n')
        line += piece.lines.length
        const [first, foot] = [piece.lines[0], piece.lines.at(-1)]
        const own = piece.strokes.flatMap(i => strokes[i] ?? [])
        const pen = own[0]
        if (!said || !first || !foot || !pen) continue
        const text = all.find((e): e is ExcalidrawTextElement => e.type === 'text' && e.id === last?.id)
        const between = text && last ? joint(all, text, last, piece) : null
        let id = text?.id ?? ''
        if (text && between !== null) {
          const old = text.originalText
          const changed = reworded(all, text, old ? old + between + said : said)
          for (const e of changed) next.set(e.id, e)
          all = all.map(e => next.get(e.id) ?? e)
        } else {
          const fontSize = nearestSize(piece.letter * INK_TO_SIZE)
          const [el] = convertToExcalidrawElements([
            {
              type: 'text',
              x: piece.x1,
              y: (first.top + first.bottom) / 2 - fontSize * 0.625, // half a line of text
              text: said,
              fontSize,
              fontFamily: api.getAppState().currentItemFontFamily,
              strokeColor: pen.strokeColor,
            },
          ])
          if (!el) continue
          const placed = { ...el, frameId: pen.frameId } as El
          made.push(placed)
          all = [...all, placed]
          id = placed.id
        }
        last = { id, right: piece.x2, top: foot.top, bottom: foot.bottom }
        for (const e of own) next.set(e.id, edited(e, { isDeleted: true } as Partial<typeof e>))
        gone.push(...own)
      }
      if (!gone.length) {
        say('No words found in this ink')
        return
      }
      const fresh = made.map(e => next.get(e.id) ?? e)
      api.updateScene({
        elements: [...api.getSceneElementsIncludingDeleted().map(e => next.get(e.id) ?? e), ...fresh],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      })
      fade(api, gone)
      void send.current() // words and ink go up together, before anyone else writes in this text
    }

    // before Touch.tsx hears of it: it lets go of what is picked
    const land = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !onCanvas(e)) return
      down = true
      round++
      window.clearTimeout(timer)
      const [text, more] = wordsPicked(api)
      if (penNow() === 'write' && text && !more)
        last = { id: text.id, right: text.x + text.width, top: text.y, bottom: text.y + text.height }
    }
    const lift = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !down) return
      down = false
      if (drawn.size) later()
    }
    const off = api.onChange(() => {
      const stroke = api.getAppState().newElement
      if (stroke?.type === 'freedraw' && penNow() === 'write') drawn.add(stroke.id)
    })
    window.addEventListener('pointerdown', land, true)
    window.addEventListener('pointerup', lift, true)
    window.addEventListener('pointercancel', lift, true)
    return () => {
      off()
      window.clearTimeout(timer)
      window.removeEventListener('pointerdown', land, true)
      window.removeEventListener('pointerup', lift, true)
      window.removeEventListener('pointercancel', lift, true)
    }
  }, [api])
  return null
}
