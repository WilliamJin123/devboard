// One page or notebook on a shelf: its picture or its cover, its name, its menu. The strip and the library share it.
import type { ComponentProps, KeyboardEvent, ReactNode } from 'react'
import { Book, BookIcon } from './Book'
import { nudge } from './board'
import { useDevice } from './device'
import { Check, ChevronDown, Pencil, Star } from './icons'
import { NodeMenu } from './NodeMenu'
import { ago, DEVICE, pagesWord } from './names'
import { Name, NameButton, useIsNaming } from './naming'
import { inside, type PageNode, usePages } from './pages'
import { tap, useShelfItem } from './shelf-drag'
import { Thumb } from './Thumb'

export type MenuMore = Pick<ComponentProps<typeof NodeMenu>, 'history' | 'add'>

/** Alt and an arrow moves it, as a drag does; it keeps the focus. */
export const moveByKey = (n: PageNode, back: string, on: string) => (e: KeyboardEvent<HTMLElement>) => {
  if (!e.altKey || !e.currentTarget.contains(e.target as Node) || (e.key !== back && e.key !== on)) return
  e.preventDefault()
  e.stopPropagation()
  const from = e.target as HTMLElement
  nudge(n, e.key === back ? -1 : 1)
  requestAnimationFrame(() => from.focus())
}

export const NewFromClaude = () => (
  <span className="touched">
    <Pencil size={12} /> New from Claude
  </span>
)

type Props = {
  n: PageNode
  /** Where it stands: `place` of its name, and the start of its drag id. */
  on: string
  here: boolean
  /** Its page or chapter number, where they are in reading order. */
  number?: number | string
  /** Its neighbours stand in their own order, so something can land beside it. */
  ordered: boolean
  /** Say which notebook it is from. */
  where?: boolean
  /** He is picking several: is this one picked? */
  picked?: boolean
  open: () => void
  menu: MenuMore
  className?: string
  children?: ReactNode
}
export function Tile(props: Props) {
  const { n, on, picked } = props
  const t = usePages()
  const { touched, waiting } = useDevice()
  const book = n.kind === 'notebook'
  const { box, look } = useShelfItem(`${on}>${n.id}`, { node: n.id, ...(props.ordered && { along: 'x' }) })
  const naming = useIsNaming(on, n.id)
  const pages = book ? inside(t, n) : []
  const home = props.where && n.parent ? t.byId.get(n.parent) : undefined
  const news = touched.has(n.id) || pages.some(p => touched.has(p.id))
  const line =
    home && !props.here ? (
      <span className="tile-home" title={home.path.replaceAll('/', ' › ')}>
        <BookIcon node={home} size={14} /> <span>{home.name}</span>
      </span>
    ) : book ? (
      <span>{pages.length ? pagesWord(pages.length) : 'Empty'}</span>
    ) : on === 'strip' ? null : (
      <span>{props.here ? 'Open now' : waiting.has(n.id) || !n.rev ? `On this ${DEVICE}` : ago(n.rev)}</span>
    )
  const picking = picked !== undefined
  return (
    <article
      {...box}
      onKeyDown={props.ordered ? moveByKey(n, 'ArrowLeft', 'ArrowRight') : undefined}
      data-node={on === 'library' ? n.id : undefined}
      className={`tile ${n.kind} ${props.className ?? ''}${picked ? ' picked' : ''}${look}`}
      aria-current={props.here && !picking ? 'page' : undefined}
    >
      {props.children}
      <button
        type="button"
        className="tile-open"
        onClick={tap(props.open)}
        aria-pressed={picking ? picked : undefined}
        aria-label={picking ? n.name : on === 'strip' ? `Page ${props.number}: ${n.name}` : `Open ${n.name}`}
      >
        {book ? <Book node={n} /> : <Thumb page={n} />}
        {picking && <span className="tile-check">{picked && <Check size={16} />}</span>}
      </button>
      <div className="tile-foot">
        {props.number !== undefined && !naming && <i>{props.number}</i>}
        {naming ? (
          <Name node={n} place={on} />
        ) : picking ? (
          <span className="name">{n.name}</span>
        ) : (
          <NameButton node={n} place={on} />
        )}
        {!picking && !naming && (
          <NodeMenu
            node={n}
            place={on}
            align="end"
            {...props.menu}
            trigger={
              <button type="button" className="tile-act" aria-label={`Menu for ${n.name}`}>
                <ChevronDown size={16} />
              </button>
            }
          />
        )}
        {(n.star || news || line) && (
          <small>
            {n.star && <Star size={12} fill="currentColor" className="starred" aria-label="Starred" />}
            {news ? <NewFromClaude /> : line}
          </small>
        )}
      </div>
    </article>
  )
}
