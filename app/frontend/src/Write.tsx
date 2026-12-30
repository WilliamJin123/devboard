// Text in hand: the Pencil writes, and once it rests the writing turns into text; a tap opens a text box, as a finger's
// does. The strokes are ordinary ink until the Mac has read them (inkLines.ts sorts them, src/server/handwriting.ts
// reads), so with no answer the ink stays, and one undo brings it back. Ink beside or below the last text goes on with
// it; ink on a text or in a shape goes in there. Words that are open: inBox.ts.
import { CaptureUpdateAction, convertToExcalidrawElements, restoreElements } from '@excalidraw/excalidraw'
import type {
  ExcalidrawElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawTextElement,
} from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { getJson, post } from './api'
import { edited } from './edits'
import { hand, inHand, lent } from './hand'
import { inBox, nearInk } from './inBox'
import { dabbed, endWriting, inkState, penNow, takeUp, undraw } from './ink'
import { forReader, isMark, type Piece, piecesOf, type Stroke } from './inkLines'
import { inkOver } from './inkOver'
import { nearestSize, reworded, wordsPicked } from './letters'
import { boxHere } from './listing'
import { fromInk, listed } from './lists'
import { DEVICE } from './names'
import { holds } from './reach'
import { say } from './toast'
import { INK_TO_SIZE, WRITE_REST_MS } from './tune'
import { fontsFor } from './utils/fonts'
import { type Point, scenePoint } from './view'

type El = ExcalidrawElement
/** The text that new ink may go on with. right, top, bottom: where the ink of its last line was. */
type Last = { id: string; right: number; top: number; bottom: number }

const LABEL_PART = 5
const KEY = 'canvas-reads-ink'
/** Whether the Mac can read handwriting; known from the last time while it is away. Only an iPad asks: it has a Pencil. */
function useReader(connected: boolean): boolean {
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

/** What this ink is written on, when it does not go on with the last text: a text, or a shape with nothing else in it. */
function under(all: readonly El[], ink: Piece): { text?: ExcalidrawTextElement; box?: El } {
  const [x, y] = [(ink.x1 + ink.x2) / 2, (ink.y1 + ink.y2) / 2]
  const on = all.filter(e => !e.locked && !e.angle && x > e.x && x < e.x + e.width && y > e.y && y < e.y + e.height)
  const text = on.findLast((e): e is ExcalidrawTextElement => e.type === 'text')
  if (text && !all.some(e => e.id === text.containerId && e.locked)) return { text }
  const box = on
    .filter(e => ['rectangle', 'ellipse', 'diamond'].includes(e.type) && !holds(all, e))
    .sort((a, b) => a.width * a.height - b.width * b.height)[0]
  if (!box) return {}
  const label = all.find((e): e is ExcalidrawTextElement => e.type === 'text' && e.containerId === box.id)
  // a few letters in the corner of a big area are a note there, not its name
  return label ? { text: label } : ink.x2 - ink.x1 > box.width / LABEL_PART ? { box } : {}
}

/** This ink in Excalidraw's own form. */
const asStrokes = (ink: Stroke[], color: string): ExcalidrawFreeDrawElement[] =>
  restoreElements(
    ink.map(points => {
      const [x, y] = points[0] ?? [0, 0]
      const look = { strokeColor: color, strokeWidth: inkState('write').currentItemStrokeWidth, simulatePressure: true }
      return { type: 'freedraw', x, y, points: points.map(p => [p[0] - x, p[1] - y]), pressures: [], ...look }
    }) as never,
    null,
    { refreshDimensions: true },
  ) as ExcalidrawFreeDrawElement[]

type Props = { api: ExcalidrawImperativeAPI; flush: () => Promise<void>; connected: boolean }
export function Write({ api, flush, connected }: Props) {
  const reads = useReader(connected) && connected
  const now = useRef({ flush, reads })
  now.current = { flush, reads }
  useEffect(() => {
    const drawn = new Set<string>() // strokes not read yet, on any page: they wait for the next rest there
    let last: Last | null = null
    let timer = 0
    let down = false
    let writes: Point | null = null // the stroke under way is Text's, from here
    let round = 0 // a new stroke makes an answer under way too old
    let unanswered = false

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
      unanswered = !words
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
        const read = words.slice(line, line + piece.lines.length).flatMap(w => w.trim() || [])
        let said = read.map(fromInk).join('\n')
        line += piece.lines.length
        const [first, foot] = [piece.lines[0], piece.lines.at(-1)]
        const own = piece.strokes.flatMap(i => strokes[i] ?? [])
        const pen = own[0]
        if (!said || !first || !foot || !pen) continue
        const go = (text: ExcalidrawTextElement, to: string) => {
          for (const e of reworded(all, text, to)) next.set(e.id, e)
          all = all.map(e => next.get(e.id) ?? e)
          return text.id
        }
        const rest = () => all.filter(e => !strokes.some(s => s.id === e.id))
        const before = all.find((e): e is ExcalidrawTextElement => e.type === 'text' && e.id === last?.id)
        let between = before && last ? joint(all, before, last, piece) : null
        const { text, box } = before && between !== null ? { text: before } : under(rest(), piece)
        // an item starts a line of its own; a dash after words on their line is a dash
        if (text?.originalText && between !== '\n' && listed(said.split('\n')[0] ?? '')) {
          const y = (first.top + first.bottom) / 2
          const beside = text.id === last?.id && y < last.bottom
          if (!beside && y > text.y + text.height) between = '\n'
          else said = [read[0], ...read.slice(1).map(fromInk)].join('\n')
        }
        let id = ''
        if (text) id = go(text, text.originalText ? text.originalText + (between ?? ' ') + said : said)
        else {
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
          const inside = box && {
            containerId: box.id,
            textAlign: listed(said) ? 'left' : 'center',
            verticalAlign: 'middle',
          }
          const placed = { ...el, frameId: pen.frameId, ...inside } as ExcalidrawTextElement
          made.push(placed)
          all = [...all, placed]
          id = placed.id
          if (box) {
            const boundElements = [...(box.boundElements ?? []), { type: 'text' as const, id }]
            next.set(box.id, edited(box, { boundElements } as Partial<El>))
            all = all.map(e => next.get(e.id) ?? e)
            go(placed, said)
          }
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
      const over = inkOver(api)
      for (const e of gone)
        over?.add(
          e.points.map(([x, y]) => [e.x + x, e.y + y] as const),
          e.strokeColor,
          e.strokeWidth,
        )
      over?.fade()
      void now.current.flush() // words and ink go up together, before anyone else writes in this text
    }

    const goOnWith = (t: ExcalidrawTextElement) => {
      last = { id: t.id, right: t.x + t.width, top: t.y, bottom: t.y + t.height }
    }
    // before Touch.tsx hears of it: it lets go of what is picked
    const land = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !onCanvas(e)) return
      down = true
      round++
      window.clearTimeout(timer)
      const s = api.getAppState()
      if (e.pointerType !== 'pen' || inHand(s.activeTool.type) !== 'text' || s.editingTextElement) return
      if (e.button || !now.current.reads) return
      const [text, more] = wordsPicked(api)
      if (text && !more) goOnWith(text)
      flushSync(() => takeUp(api, 'write', s.currentItemStrokeColor))
      writes = { x: e.clientX, y: e.clientY }
    }
    // Over the page the Pencil is about to write, not to place a box: no guides. Excalidraw leaves them out while Cmd is
    // held, so it is told that.
    const hover = (e: PointerEvent) => {
      if (e.pointerType !== 'pen' || down || !onCanvas(e)) return
      const s = api.getAppState()
      if (!s.objectsSnapModeEnabled || inHand(s.activeTool.type) !== 'text') return
      for (const key of ['metaKey', 'ctrlKey']) Object.defineProperty(e, key, { value: true })
    }
    const lift = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !down) return
      down = false
      if (writes) {
        const [at, lifted] = [writes, e.type === 'pointerup']
        writes = null
        const under = api.getAppState().newElement?.id
        const waiting = ink().filter(s => s.id !== under)
        // beside ink that waits to be read it is the dot of an i
        const dot =
          !unanswered &&
          nearInk(
            waiting.map(s => s.points.map(([x, y]) => [s.x + x, s.y + y] as const)),
            scenePoint(api, at),
            api.getAppState().zoom.value,
          )
        const tap = lifted && dabbed(api) && !dot
        if (tap) undraw(api)
        else unanswered = false
        // Excalidraw ends the stroke on this same event, after us
        setTimeout(() => {
          endWriting(api)
          if (!tap) return
          const ticks = boxHere(api, at)
          if (ticks) return ticks()
          hand.last = 'pen'
          lent.tap?.(at.x, at.y)
        })
      }
      if (drawn.size) later()
    }
    // Words closed with ink not read yet: it is ink on the canvas now, to be read into the same text
    const give = (id: string, strokes: Stroke[]) => {
      const all: readonly El[] = api.getSceneElementsIncludingDeleted()
      const text = all.find((e): e is ExcalidrawTextElement => e.type === 'text' && e.id === id)
      if (!text) return // another page
      const made = asStrokes(strokes, text.strokeColor)
      for (const e of made) drawn.add(e.id)
      if (!text.isDeleted) goOnWith(text)
      api.updateScene({ elements: [...all, ...made], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
      round++
      later()
    }
    const box = inBox(api, { reads: () => now.current.reads, read, give })
    lent.box = box.take
    const off = api.onChange(() => {
      const stroke = api.getAppState().newElement
      if (stroke?.type === 'freedraw' && penNow() === 'write') drawn.add(stroke.id)
    })
    window.addEventListener('pointerdown', land, true)
    window.addEventListener('pointermove', hover, true)
    window.addEventListener('pointerup', lift, true)
    window.addEventListener('pointercancel', lift, true)
    return () => {
      off()
      box.stop()
      lent.box = null
      window.clearTimeout(timer)
      window.removeEventListener('pointerdown', land, true)
      window.removeEventListener('pointermove', hover, true)
      window.removeEventListener('pointerup', lift, true)
      window.removeEventListener('pointercancel', lift, true)
    }
  }, [api])
  return null
}
