// The library's left side: the notebooks and, under each, its chapters. A chevron at the right folds them away. Each row is
// dragged as a tile is, and moves with Alt and an arrow.
import { BookIcon } from './Book'
import { fold, useFolded } from './folds'
import { ChevronRight } from './icons'
import { useTileMotion } from './motion'
import { Name, useIsNaming } from './naming'
import { chaptersIn, inside, type PageNode, usePages } from './pages'
import { Drop, tap, useShelfItem } from './shelf-drag'
import { moveByKey } from './Tile'

/** `open`: the notebook shown on the right. */
export function Shelves({ open, go }: { open: string | null; go: (id: string) => void }) {
  const t = usePages()
  const folded = useFolded()
  const list = useTileMotion<HTMLDivElement>(true)
  const rows = (parent: string | null, deep: number): JSX.Element[] =>
    chaptersIn(t, parent).flatMap(n => {
      const shut = chaptersIn(t, n.id).length ? folded.has(`side:${n.id}`) : undefined
      return [
        <Row key={n.id} n={n} deep={deep} shut={shut} here={open === n.id} go={() => go(n.id)} />,
        ...(shut === false ? rows(n.id, deep + 1) : []),
      ]
    })
  return (
    <>
      <div className="lib-rows" ref={list}>
        {rows(null, 0)}
      </div>
      <Drop id="side:tail" to={{ node: null, tail: true }} className="lib-tail" />
    </>
  )
}

function Row(props: { n: PageNode; deep: number; shut: boolean | undefined; here: boolean; go: () => void }) {
  const { n, deep, shut } = props
  const t = usePages()
  const { box, look } = useShelfItem(`side>${n.id}`, { node: n.id, along: 'y', open: shut === false })
  const naming = useIsNaming('side', n.id)
  const words = (
    <>
      <BookIcon node={n} /> <Name node={n} place="side" />
      {!naming && <i>{inside(t, n).length}</i>}
    </>
  )
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys are those of the button in it
    <div
      {...box}
      onKeyDown={moveByKey(n, 'ArrowUp', 'ArrowDown')}
      className={`lib-drop${deep ? ' level-2' : ''}${deep > 1 ? ' deep' : ''}${look}`}
      aria-current={props.here ? 'page' : undefined}
    >
      {naming ? (
        <div className="lib-row">{words}</div>
      ) : (
        <button type="button" className="lib-row" title={n.name} onClick={tap(props.go)}>
          {words}
        </button>
      )}
      {shut !== undefined && !naming && (
        <button
          type="button"
          className="lib-fold"
          aria-expanded={!shut}
          aria-label={`Chapters of ${n.name}`}
          onClick={() => fold('side', [n.id], !shut)}
        >
          <ChevronRight size={16} />
        </button>
      )}
    </div>
  )
}
