// The sheet under the drawing. The canvas is clear, so this is CSS: it costs nothing per stroke. It moves and
// scales with the page; far out, every second line drops away so it never turns grey.
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useRef } from 'react'
import { PAPERS, type Paper } from './pages'
import { PAPER_STEP } from './tune'

type View = { scrollX: number; scrollY: number; zoom: AppState['zoom'] }
export const paperVars = ({ scrollX, scrollY, zoom }: View): Record<string, string> => {
  let step = PAPER_STEP * zoom.value
  while (step < PAPER_STEP / 2) step *= 2
  while (step > PAPER_STEP * 2) step /= 2
  return {
    '--step': `${step}px`,
    '--px': `${(scrollX * zoom.value) % step}px`,
    '--py': `${(scrollY * zoom.value) % step}px`,
  }
}

export function PaperSheet({ api, paper }: { api: ExcalidrawImperativeAPI | null; paper: Paper }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!api) return
    const place = (v: View) => {
      for (const [k, x] of Object.entries(paperVars(v))) ref.current?.style.setProperty(k, x)
    }
    place(api.getAppState())
    return api.onScrollChange((scrollX, scrollY, zoom) => place({ scrollX, scrollY, zoom }))
  }, [api])
  return <div ref={ref} className={`sheet paper ${paper}`} aria-hidden="true" />
}

const WORDS: Record<Paper, string> = { plain: 'Plain', dots: 'Dots', lines: 'Lines', grid: 'Grid' }
export function PaperPicks({ paper, pick }: { paper: Paper; pick: (p: Paper) => void }) {
  return (
    <div className="papers" role="radiogroup" aria-label="Paper">
      {PAPERS.map(p => (
        // biome-ignore lint/a11y/useSemanticElements: a swatch, not a dot in a form
        <button
          key={p}
          type="button"
          role="radio"
          aria-checked={p === paper}
          aria-label={WORDS[p]}
          onClick={() => pick(p)}
        >
          <span className={`paper ${p}`} />
          {WORDS[p]}
        </button>
      ))}
    </div>
  )
}
