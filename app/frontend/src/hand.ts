// What is in the person's hand: their own tool while a finger borrows hand or selection (Touch.tsx sets it), and
// what last touched the canvas.
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { DEVICE } from './names'

export type ToolType = ReturnType<ExcalidrawImperativeAPI['getAppState']>['activeTool']['type']
export const hand: { held: ToolType | null; owed: boolean; last: string; pinching: () => boolean } = {
  held: null,
  /** A shape or a text was made: the pen comes back when it is done (Tools.tsx). */
  owed: false,
  last: 'mouse',
  /** Two fingers or more move the page (Touch.tsx). */
  pinching: () => false,
}
/** The person's tool: theirs while a finger borrows selection, else the canvas's. */
export const inHand = (now: ToolType): ToolType => (now === 'selection' && hand.held) || now

/** Set by Touch.tsx. selection: a finger's tool for now, the person's own when the Pencil lands. pen: the finger has
 *  selection already, and the Pencil gets the pen. tap: Excalidraw is told of a tap here.
 *  box is set by Write.tsx: the Pencil in words that are open; true when it took the event. */
export const lent: {
  selection: (() => void) | null
  pen: (() => void) | null
  tap: ((x: number, y: number) => void) | null
  box: ((e: PointerEvent) => boolean) | null
} = { selection: null, pen: null, tap: null, box: null }
/** The field with the words being typed on the canvas. */
export const wordsOpen = () => document.querySelector<HTMLTextAreaElement>('textarea.excalidraw-wysiwyg')
/** Something new is selected: a finger or the mouse moves it. The Pencil still writes with the tool it had. */
export function holdSelection(api: ExcalidrawImperativeAPI): void {
  if (DEVICE === 'iPad' && lent.selection) lent.selection()
  else api.setActiveTool({ type: 'selection' })
}
/** Keys go to the canvas again: after a menu or the picker, Delete and the tool keys work at once. */
export const focusCanvas = (): void =>
  document.querySelector<HTMLElement>('.excalidraw-container')?.focus({ preventScroll: true })
/** Safari gives a clicked button no focus and takes it from the canvas, so Cmd+A or E would do nothing after a tap on the
 *  bar. The canvas gets it back when nothing else has it. */
export function keepKeys(): () => void {
  const back = () => document.activeElement === document.body && focusCanvas()
  window.addEventListener('click', back)
  return () => window.removeEventListener('click', back)
}
const WAKE_MS = 250
/** The mouse click that brings the window to the front does only that: words left open stay open. */
export function keepWords(): () => void {
  let woke = Number.NEGATIVE_INFINITY
  let held = false
  const focus = (e: Event) => {
    if (e.target === window) woke = e.timeStamp
  }
  const down = (e: MouseEvent) => {
    if (e instanceof PointerEvent)
      held =
        e.pointerType === 'mouse' &&
        e.timeStamp - woke < WAKE_MS &&
        e.target instanceof HTMLCanvasElement &&
        !!wordsOpen()
    if (!held) return
    e.stopImmediatePropagation()
    e.preventDefault() // the mousedown after it would take the keyboard from the words
  }
  window.addEventListener('focus', focus, true)
  window.addEventListener('pointerdown', down, true)
  window.addEventListener('mousedown', down, true)
  return () => {
    window.removeEventListener('focus', focus, true)
    window.removeEventListener('pointerdown', down, true)
    window.removeEventListener('mousedown', down, true)
  }
}
