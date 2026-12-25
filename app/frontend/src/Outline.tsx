// The contents of a notebook, as a book has them: its pages, then each chapter with its pages under it. A chapter folds.
import type { ReactNode } from 'react'
import { useDevice } from './device'
import { fold, useFolded } from './folds'
import { Check, ChevronRight, More, Pencil } from './icons'
import { useTileMotion } from './motion'
import { NodeMenu } from './NodeMenu'
import { Name, useIsNaming } from './naming'
import { chapterNumber, chaptersIn, childrenOf, inside, isChapter, type PageNode, type Tree, usePages } from './pages'
import { tap, useShelfItem } from './shelf-drag'
import { Thumb } from './Thumb'
import { type MenuMore, moveByKey } from './Tile'

/** Every chapter in it, however deep. */
export const allChapters = (t: Tree, id: string): PageNode[] =>
  chaptersIn(t, id).flatMap(c => [c, ...allChapters(t, c.id)])

export function Outline(props: {
  top: PageNode
  /** `place` of the names in it. */
  on: string
  here: string | null
  /** The page numbers of the whole notebook. */
  numbers: ReadonlyMap<string, number>
  picked?: ReadonlySet<string> | null
  pick?: (n: PageNode) => void
  open: (page: PageNode) => void
  menu: MenuMore
}) {
  const { top, picked } = props
  const t = usePages()
  const folded = useFolded()
  const list = useTileMotion<HTMLDivElement>(true)
  const rows = (parent: string, deep: number): ReactNode[] => [
    ...childrenOf(t.nodes, parent)
      .filter(n => n.kind === 'page')
      .map(n => (
        <Row
          key={n.id}
          {...props}
          n={n}
          deep={deep}
          end={props.numbers.get(n.id)}
          tapped={() => (picked ? props.pick?.(n) : props.open(n))}
        />
      )),
    ...chaptersIn(t, parent).flatMap(n => {
      const shut = folded.has(`contents:${n.id}`)
      return [
        <Row
          key={n.id}
          {...props}
          n={n}
          deep={deep}
          shut={shut}
          end={props.numbers.get(inside(t, n)[0]?.id ?? '')} // as a printed contents has it: where it starts
          tapped={() => (picked ? props.pick?.(n) : fold('contents', [n.id], !shut))}
        />,
        ...(shut ? [] : rows(n.id, deep + 1)),
      ]
    }),
  ]
  return (
    <div className={`toc${picked ? ' picking' : ''}`} ref={list}>
      {rows(top.id, 0)}
    </div>
  )
}

function Row(props: {
  n: PageNode
  on: string
  deep: number
  here: string | null
  shut?: boolean
  end: number | undefined
  picked?: ReadonlySet<string> | null
  tapped: () => void
  menu: MenuMore
}) {
  const { n, on, shut } = props
  const t = usePages()
  const { touched } = useDevice()
  const chapter = isChapter(n)
  const open = chapter && !shut && childrenOf(t.nodes, n.id).length > 0
  const { box, look } = useShelfItem(`${on}:row>${n.id}`, { node: n.id, along: 'y', open })
  const naming = useIsNaming(on, n.id)
  const here = n.id === props.here && !props.picked
  const picked = props.picked?.has(n.id)
  const news = touched.has(n.id) || (shut && inside(t, n).some(p => touched.has(p.id)))
  const words = (
    <>
      <span className="toc-mark">{chapter ? <ChevronRight size={18} className="toc-fold" /> : <Thumb page={n} />}</span>
      {chapter && <i>{chapterNumber(t, n)}</i>}
      <Name node={n} place={on} />
      {news && <Pencil size={13} className="toc-news" aria-label="New from Claude" />}
    </>
  )
  const deep = props.deep > 1 ? ' in deep' : props.deep ? ' in' : ''
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys are those of the button in it
    <div
      {...box}
      onKeyDown={moveByKey(n, 'ArrowUp', 'ArrowDown')}
      className={`toc-row ${chapter ? 'chapter' : 'page'}${chapter && !shut ? ' unfolded' : ''}${deep}${picked ? ' picked' : ''}${look}`}
      aria-current={here ? 'page' : undefined}
    >
      {naming ? (
        <div className="toc-open">{words}</div>
      ) : (
        <button
          type="button"
          className="toc-open"
          onClick={tap(props.tapped)}
          aria-expanded={chapter && !props.picked ? !shut : undefined}
          aria-pressed={props.picked ? picked : undefined}
        >
          {words}
          <em>{props.end}</em>
          {props.picked && <span className="tile-check">{picked && <Check size={16} />}</span>}
        </button>
      )}
      {!props.picked && (
        <NodeMenu
          node={n}
          place={on}
          {...props.menu}
          trigger={
            <button type="button" className="kebab" aria-label={`Menu for ${n.name}`}>
              <More size={18} />
            </button>
          }
        />
      )}
    </div>
  )
}
