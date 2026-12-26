// Local patch: a picture of a page for the strip and the library; scratch areas are left out. Drawn on this
// device, kept here, and sent to the Mac by the next sync (device.ts).
import { convertToExcalidrawElements, exportToBlob, exportToCanvas, getCommonBounds } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, BinaryFileData, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { keepThumb, rest } from './device'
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

const PIECE = 30 // shapes drawn in one go
// what one piece cannot draw right without the others
const WHOLE = new Set(['frame', 'magicframe', 'iframe', 'embeddable'])
/** The picture of a big page, a piece at a time: Excalidraw draws all of it in one go, and the pen would wait. */
async function drawInPieces(
  elements: readonly ExcalidrawElement[],
  files: BinaryFiles,
  size: number,
  old: () => boolean,
): Promise<Blob | null> {
  await fontsFor(elements)
  const byId = new Map(elements.map(e => [e.id, e]))
  const [x, y, x2, y2] = getCommonBounds(elements)
  // clear, and as large as the page: each piece gets the same size and place
  const edge = convertToExcalidrawElements([{ type: 'rectangle', x, y, width: x2 - x, height: y2 - y, opacity: 0 }])
  // words on a shape are drawn with it
  const own = elements.filter(e => !(e.type === 'text' && e.containerId && byId.has(e.containerId)))
  const wordsOn = (e: ExcalidrawElement) =>
    (e.boundElements ?? []).flatMap(b => (b.type === 'text' && byId.get(b.id)) || [])
  let sheet: HTMLCanvasElement | null = null
  for (let i = 0; i < own.length; i += PIECE) {
    await rest()
    if (old()) return null
    const piece = own.slice(i, i + PIECE).flatMap(e => [e, ...wordsOn(e)])
    const canvas: HTMLCanvasElement = await exportToCanvas({
      elements: [...edge, ...piece] as typeof edge,
      files,
      maxWidthOrHeight: size,
      appState: { exportBackground: !sheet, viewBackgroundColor: '#ffffff', exportWithDarkMode: false },
    })
    // not onto the first piece: Excalidraw leaves its scale on what it drew
    sheet ??= Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height })
    sheet.getContext('2d')?.drawImage(canvas, 0, 0)
  }
  return new Promise(done => (sheet ? sheet.toBlob(done, 'image/png') : done(null)))
}

const asked = new Map<string, number>() // per page: the last picture asked for; an older one is dropped
export async function drawThumb(page: string, all: readonly ExcalidrawElement[], files: BinaryFiles): Promise<void> {
  const mine = (asked.get(page) ?? 0) + 1
  asked.set(page, mine)
  const old = () => asked.get(page) !== mine
  const live = withoutScratch(all).filter(e => !e.isDeleted)
  const blob =
    live.length > PIECE && !live.some(e => WHOLE.has(e.type))
      ? await drawInPieces(live, files, 480, old)
      : await draw(live, files, 480)
  if (blob && !old()) await keepThumb(page, blob)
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
