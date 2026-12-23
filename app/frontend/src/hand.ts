// What is in the person's hand: their own tool while a finger borrows hand or selection (Touch.tsx sets it), and
// what last touched the canvas.
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { DEVICE } from './names'

export type ToolType = ReturnType<ExcalidrawImperativeAPI['getAppState']>['activeTool']['type']
export const hand: { held: ToolType | null; last: string } = { held: null, last: 'mouse' }

/** Set by Touch.tsx: selection for one gesture, the person's own tool after it. */
export const lent: { selection: (() => void) | null } = { selection: null }
/** Something new is selected: a finger or the mouse moves it. The Pencil still writes with the tool it had. */
export function holdSelection(api: ExcalidrawImperativeAPI): void {
  if (DEVICE === 'iPad' && lent.selection) lent.selection()
  else api.setActiveTool({ type: 'selection' })
}
/** Keys go to the canvas again: after a menu or the picker, Delete and the tool keys work at once. */
export const focusCanvas = (): void =>
  document.querySelector<HTMLElement>('.excalidraw-container')?.focus({ preventScroll: true })
