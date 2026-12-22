// What is in the person's hand: their own tool while a finger borrows hand or selection (Touch.tsx sets it), and
// what last touched the canvas.
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'

export type ToolType = ReturnType<ExcalidrawImperativeAPI['getAppState']>['activeTool']['type']
export const hand: { held: ToolType | null; last: string } = { held: null, last: 'mouse' }
