import { convertToExcalidrawElements, exportToCanvas, FONT_FAMILY } from '@excalidraw/excalidraw'

// Printable ASCII and the marks of a list: what agents draw with almost always. Other scripts (CJK,
// emoji) load on demand, and the tab re-measures text when they arrive.
const LATIN = `${Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('')}•`
const CHECKS = '☐☑' // our own (look.css)

// Excalidraw sizes text and shorthand-labelled shapes when it converts them,
// using whatever font the browser has at that moment. Its fonts come from a
// CDN and register lazily, so a scene converted first is measured with a
// fallback font: text clips, and auto-sized boxes come out too small. The
// exporter loads the fonts its elements use through Excalidraw's own loader,
// so a tiny off-screen export of every family loads them up front.
const ALL = Object.values(FONT_FAMILY)
const nameOf = new Map(Object.entries(FONT_FAMILY).map(([name, family]) => [family, name]))
export const fontName = (family: number): string | undefined => nameOf.get(family)
const asked = new Map<number, Promise<unknown>>()
const usable = new Set<number>()

const load = (families: readonly number[]): Promise<unknown> => {
  const fresh = families.filter(f => !asked.has(f))
  if (fresh.length) {
    const sample = fresh.map((fontFamily, i) => ({ type: 'text' as const, x: 0, y: i * 40, text: LATIN, fontFamily }))
    const coming = exportToCanvas({ elements: convertToExcalidrawElements(sample), appState: {}, files: null })
      // WebKit: the export can resolve before canvas text may use the face; the text is then drawn in Times
      .then(() => Promise.all(fresh.map(f => document.fonts?.load(`20px "${nameOf.get(f)}"`, LATIN + CHECKS))))
      .then(() => {
        for (const f of fresh) usable.add(f)
      })
      .catch((error: unknown) => {
        console.warn('Could not load canvas fonts:', error)
        for (const f of fresh) asked.delete(f)
      })
    for (const f of fresh) asked.set(f, coming)
  }
  return Promise.all(families.map(f => asked.get(f)))
}
// An unreachable server must not hold the scene back
const within = (ms: number, work: Promise<unknown>): Promise<void> =>
  Promise.race([work.then(() => {}), new Promise<void>(resolve => setTimeout(resolve, ms))])

// true once every family is there, not timed out: text measured now gets the real font
export const canvasFontsLoaded = (): boolean => ALL.every(f => usable.has(f))
export const preloadCanvasFonts = (timeoutMs = 4000): Promise<void> => within(timeoutMs, load(ALL))
const familiesIn = (elements: readonly { type: string }[]): number[] => [
  ...new Set(elements.flatMap(el => ('fontFamily' in el ? [el.fontFamily as number] : []))),
]
export const haveFonts = (elements: readonly { type: string }[]): boolean =>
  familiesIn(elements).every(f => usable.has(f) || !nameOf.has(f))
/** Only what these elements use: a page kept on this device opens as soon as its own fonts can draw. */
export const fontsFor = async (elements: readonly { type: string }[], timeoutMs = 2500): Promise<void> => {
  const missing = familiesIn(elements).filter(f => nameOf.has(f) && !usable.has(f))
  if (missing.length) await within(timeoutMs, load(missing))
}
