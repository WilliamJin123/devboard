// What is in the person's hand: their own tool while a finger borrows hand or selection (Touch.tsx sets it), and
// what last touched the canvas.
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { DEVICE } from './names'

export type ToolType = ReturnType<ExcalidrawImperativeAPI['getAppState']>['activeTool']['type']
export const hand: { held: ToolType | null; last: string; pinching: () => boolean } = {
  held: null,
  last: 'mouse',
  /** Two fingers or more move the page (Touch.tsx). */
  pinching: () => false,
}
/** The person's tool: theirs while a finger borrows selection, else the canvas's. */
export const inHand = (now: ToolType): ToolType => (now === 'selection' && hand.held) || now

/** Set by Touch.tsx. selection: a finger's tool for now, the person's own when the Pencil lands. pen: the finger has
 *  selection already, and the Pencil gets the pen. */
export const lent: { selection: (() => void) | null; pen: (() => void) | null } = { selection: null, pen: null }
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
