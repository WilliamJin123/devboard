// A notebook is a hollow cover: a wash of its colour, a thin rim, a crease. A chapter is a pile, its first page on top.
// The name stands under both, as under a page. After Goodnotes (small pale covers) and Notability (one shape of tile).
// The cover opens for a page dropped on it. Colours: .cloth in notebook.css.
import { Chapter, Notebook, Subchapter } from './icons'
import { COVERS, type Cover, coverOf, inside, isChapter, type PageNode, usePages } from './pages'
import { Thumb } from './Thumb'

/** Its icon, in its cloth. A chapter is a sheet with a tab, not a book. */
export const BookIcon = ({ node, size = 18 }: { node: PageNode; size?: number }) => {
  const Icon = !isChapter(node) ? Notebook : node.path.split('/').length > 2 ? Subchapter : Chapter
  return <Icon size={size} className={`book-icon cloth ${coverOf(node)}`} />
}

/** A notebook's cover; a chapter's pile of pages. `bare`: the small mark by a title, with no picture in it. */
export function Book({ node, bare }: { node: PageNode; bare?: boolean }) {
  const t = usePages()
  const pages = inside(t, node)
  const first = bare ? undefined : (pages.find(p => p.thumb) ?? pages[0])
  if (isChapter(node))
    return (
      <span className={`pile cloth ${coverOf(node)}`} data-under={Math.min(2, Math.max(1, pages.length - 1))}>
        {first ? <Thumb page={first} /> : <span className="thumb" />}
      </span>
    )
  return (
    <span className={`book cloth ${coverOf(node)}`}>
      {first && (
        <span className="book-pages">
          <Thumb page={first} />
        </span>
      )}
      <span className="book-cover" />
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
