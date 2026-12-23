// Where this page sits in its notebook: ‹ 3 / 12 ›. The count opens the strip of pages; past the last page the
// arrow is a plus. A swipe along it turns the page.
import { Popover } from '@base-ui/react/popover'
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { placeNode, useBoard } from './board'
import { useDevice } from './device'
import { ChevronDown, ChevronLeft, ChevronRight, Pencil, Plus } from './icons'
import { FIRST, useRest } from './later'
import { NodeMenu } from './NodeMenu'
import { Name, useIsNaming } from './naming'
import { notebookOf, type PageNode, usePages } from './pages'
import { Thumb } from './Thumb'
import type { TurnHandle } from './Turn'

export function Pager({ turner, history }: { turner: RefObject<TurnHandle | null>; history: (p: PageNode) => void }) {
  const board = useBoard()
  const pages = notebookOf(usePages(), board.page)
  const [open, setOpen] = useState(false)
  const swiped = useRef(false)
  const at = pages.findIndex(p => p.id === board.page)
  if (at < 0) return null
  const last = at === pages.length - 1
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <nav
        className="pager"
        aria-label="Pages"
        onPointerDown={e => {
          swiped.current = false
          const from = e.clientX
          const note = (m: PointerEvent) => {
            if (Math.abs(m.clientX - from) > 10) swiped.current = true
          }
          window.addEventListener('pointermove', note)
          window.addEventListener('pointerup', () => window.removeEventListener('pointermove', note), { once: true })
          turner.current?.pull(e.nativeEvent)
        }}
        onClickCapture={e => {
          if (swiped.current) e.stopPropagation() // the lift of a swipe is no tap
        }}
      >
        <button type="button" aria-label="Page before" disabled={at === 0} onClick={() => turner.current?.turn(-1)}>
          <ChevronLeft size={20} />
        </button>
        <Popover.Trigger className="pager-count" aria-label={`Page ${at + 1} of ${pages.length}. All pages`}>
          <b key={at}>{at + 1}</b>
          <i>/</i>
          <span key={`n${pages.length}`}>{pages.length}</span>
        </Popover.Trigger>
        <button type="button" aria-label={last ? 'New page' : 'Page after'} onClick={() => turner.current?.turn(1)}>
          {last ? <Plus size={20} key="new" /> : <ChevronRight size={20} key="after" />}
        </button>
      </nav>
      <Popover.Portal>
        <Popover.Positioner className="over" side="top" sideOffset={10} collisionPadding={12}>
          <Popover.Popup className="strip" initialFocus={false} aria-label="Pages in this notebook">
            <Strip pages={pages} here={board.page} close={() => setOpen(false)} history={history} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

function Strip(props: { pages: PageNode[]; here: string | null; close: () => void; history: (p: PageNode) => void }) {
  const board = useBoard()
  const { pages, here } = props
  const row = useRef<HTMLDivElement>(null)
  const at = pages.findIndex(p => p.id === here)
  const rest = useRest(pages.length)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  useEffect(() => {
    row.current?.querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [])
  const drop = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const from = pages.findIndex(p => p.id === active.id)
    const to = pages.findIndex(p => p.id === over.id)
    const moved = pages[from]
    if (moved) placeNode(moved, (to > from ? pages[to] : pages[to - 1]) ?? null)
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}>
      <SortableContext items={pages.map(p => p.id)} strategy={horizontalListSortingStrategy}>
        <div className="strip-row" ref={row}>
          {pages.map((p, i) =>
            rest || Math.abs(i - at) < FIRST / 2 ? (
              <StripTile
                key={p.id}
                page={p}
                n={i + 1}
                here={p.id === here}
                open={() => {
                  void board.openPage(p.id)
                  props.close()
                }}
                history={props.history}
              />
            ) : (
              <div key={p.id} className="strip-tile" /> // holds the place, so the strip does not jump
            ),
          )}
          <button
            type="button"
            className="strip-new"
            onClick={() => {
              void board.addPage(pages[0]?.parent ?? null)
              props.close()
            }}
          >
            <span className="thumb">
              <Plus size={24} />
            </span>
            New page
          </button>
        </div>
      </SortableContext>
    </DndContext>
  )
}

function StripTile(props: {
  page: PageNode
  n: number
  here: boolean
  open: () => void
  history: (p: PageNode) => void
}) {
  const { page } = props
  const { touched } = useDevice()
  const s = useSortable({ id: page.id, animateLayoutChanges: () => true }) // the others slide when one comes or goes
  const naming = useIsNaming('strip', page.id)
  return (
    <div
      ref={s.setNodeRef}
      className={`strip-tile${s.isDragging ? ' lifted' : ''}`}
      aria-current={props.here ? 'page' : undefined}
      style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}
    >
      <button
        type="button"
        className="strip-open"
        onClick={props.open}
        aria-label={`Page ${props.n}: ${page.name}`}
        {...s.listeners}
      >
        <Thumb page={page} />
      </button>
      {naming ? (
        <div className="tile-foot">
          <Name node={page} place="strip" />
        </div>
      ) : (
        <NodeMenu
          node={page}
          place="strip"
          align="center"
          history={props.history}
          trigger={
            <button type="button" className="tile-foot" aria-label={`Menu for ${page.name}`}>
              <b>
                <i>{props.n}</i>
                <span className="name">{page.name}</span> <ChevronDown size={14} />
              </b>
            </button>
          }
        />
      )}
      {touched.has(page.id) && (
        <span className="touched">
          <Pencil size={12} /> New from Claude
        </span>
      )}
    </div>
  )
}
