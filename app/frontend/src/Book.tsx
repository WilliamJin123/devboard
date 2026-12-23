// A notebook as a book on a shelf: one flat pale cloth, a quiet spine, its name, and a page edge as thick as what
// it holds. The cover lifts under a finger and opens for a page dropped on it. After Goodnotes (spine) and Paper
// (thickness), with less on it (William, 12-22: cleaner, more minimal, softer text). The cloth colours: .cloth in notebook.css.
import type { ReactNode } from 'react'
import { Notebook } from './icons'
import { COVERS, type Cover, coverOf, inside, type PageNode, usePages } from './pages'
import { Thumb } from './Thumb'

/** Its icon, in its cloth. */
export const BookIcon = ({ node, size = 18 }: { node: PageNode; size?: number }) => (
  <Notebook size={size} className={`book-icon cloth ${coverOf(node)}`} />
)

export function Book({ node, children }: { node: PageNode; children?: ReactNode }) {
  const pages = inside(usePages(), node)
  const first = pages.find(p => p.thumb) ?? pages[0]
  // 1 page shows an edge; 150 are three times as thick. Of the book's width, so the small one in the title fits too
  const edge = pages.length ? 1.6 + Math.log2(pages.length) * 0.6 : 0
  return (
    <span className={`book cloth ${coverOf(node)}`} style={{ '--edge': `${edge.toFixed(1)}%` } as React.CSSProperties}>
      <span className="book-pages">{first && <Thumb page={first} />}</span>
      <span className="book-cover">{children && <span className="book-name">{children}</span>}</span>
    </span>
  )
}

const WORDS: Record<Cover, string> = {
  plum: 'Plum',
  sky: 'Sky',
  sage: 'Sage',
  butter: 'Butter',
  peach: 'Peach',
  rose: 'Rose',
  sand: 'Sand',
  slate: 'Slate',
}
export function CoverPicks({ cover, pick }: { cover: Cover; pick: (c: Cover) => void }) {
  return (
    <div className="covers" role="radiogroup" aria-label="Cover">
      {COVERS.map(c => (
        // biome-ignore lint/a11y/useSemanticElements: a small book, not a dot in a form
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={c === cover}
          aria-label={WORDS[c]}
          title={WORDS[c]}
          onClick={() => pick(c)}
        >
          <span className={`book cloth ${c}`}>
            <span className="book-cover" />
          </span>
        </button>
      ))}
    </div>
  )
}
