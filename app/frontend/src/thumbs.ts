// Local patch: a picture of a page for the strip and the library; scratch areas are left out. Drawn on this
// device, kept here, and sent to the Mac by the next sync (device.ts).
import { exportToBlob, getCommonBounds } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, BinaryFileData, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { keepThumb } from './device'
import { areaFrame } from './export'
import { withoutScratch } from './Scratch'
import { fetchFile, readFile, readReplica } from './store'
import { fontsFor } from './utils/fonts'
import { prepareServerScene } from './utils/scene'

async function draw(
  all: readonly ExcalidrawElement[],
  files: BinaryFiles,
  size: number,
  appState: Partial<AppState> = {},
  frame: ReturnType<typeof areaFrame> | null = null,
): Promise<Blob | null> {
  const elements = all.filter(el => !el.isDeleted)
  if (!elements.length) return null
  await fontsFor(elements)
  return exportToBlob({
    elements,
    files,
    maxWidthOrHeight: size,
    exportingFrame: frame,
    mimeType: 'image/png',
    appState: { ...appState, exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: false },
  })
}

export async function drawThumb(
  page: string,
  all: readonly ExcalidrawElement[],
  files: BinaryFiles,
  appState: Partial<AppState> = {},
): Promise<void> {
  const blob = await draw(withoutScratch(all), files, 480, appState)
  if (blob) await keepThumb(page, blob)
}

/** From a page's copy: for a page an agent changed while another one is on screen. */
export async function thumbFromCopy(page: string, elements: readonly ExcalidrawElement[]): Promise<void> {
  await drawThumb(page, elements, await filesIn(elements))
}
type Shapes = readonly ExcalidrawElement[]
export const shapesNow = async (page: string): Promise<Shapes> => (await readReplica(page))?.elements ?? []
/** A version, large, in the frame that holds it and today's page both: from one to the next only the drawing changes. */
export async function drawVersion(page: string, then: Shapes, now: Shapes): Promise<Blob | null> {
  // the Mac's file may still hold an agent's shorthand: labels not yet text elements, styles left out
  const [live, today] = [prepareServerScene(then.filter(e => !e.isDeleted)), now.filter(e => !e.isDeleted)]
  if (!live.length) return null
  const [x1, y1, x2, y2] = getCommonBounds([...live, ...today])
  const files = await filesIn(live)
  // an image only the old version holds
  for (const e of live)
    if (e.type === 'image' && e.fileId && !files[e.fileId]) {
      const f = await fetchFile(e.fileId, page)
      if (f) files[e.fileId] = f
    }
  return draw(live, files, 2400, {}, areaFrame({ x: x1 - 24, y: y1 - 24, w: x2 - x1 + 48, h: y2 - y1 + 48 }))
}
async function filesIn(elements: readonly ExcalidrawElement[]): Promise<BinaryFiles> {
  const ids = [
    ...new Set(elements.flatMap(el => (el.type === 'image' && !el.isDeleted && el.fileId ? [el.fileId] : []))),
  ]
  const files = (await Promise.all(ids.map(readFile))).filter((f): f is BinaryFileData => !!f)
  return Object.fromEntries(files.map(f => [f.id, f]))
}

/** From the canvas. Read at once, so a page turn right after does not change what is drawn. */
export const thumbFromCanvas = (api: ExcalidrawImperativeAPI, page: string): Promise<void> =>
  drawThumb(page, [...api.getSceneElements()], { ...api.getFiles() })
