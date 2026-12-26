// The two ends of an arrow: what may be there, what is there now, and how to change it.
import type { Arrowhead, ExcalidrawArrowElement, ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { restyle } from './edits'

export type Head = string | null
/** undefined: the picked arrows differ */
export type Heads = { start: Head | undefined; end: Head | undefined }

const [ONE, MANY] = ['cardinality_one', 'cardinality_many']
/** One tap sets both ends. The second row is for tables in a database. */
export const PAIRS: readonly (readonly [string, Head, Head])[] = [
  ['Plain line', null, null],
  ['One way', null, 'arrow'],
  ['Both ways', 'arrow', 'arrow'],
  ['One to one', ONE, ONE],
  ['One to many', ONE, MANY],
  ['Many to many', MANY, MANY],
]
/** Every end, five to a row: the open ones under the filled ones, then how many rows of a table. */
export const HEADS: readonly (readonly [Head, string])[] = [
  [null, 'Nothing'],
  ['arrow', 'Arrow'],
  ['triangle', 'Triangle'],
  ['circle', 'Dot'],
  ['diamond', 'Diamond'],
  ['bar', 'Bar'],
  ['cardinality_one', 'One'],
  ['triangle_outline', 'Open triangle'],
  ['circle_outline', 'Ring'],
  ['diamond_outline', 'Open diamond'],
  ['cardinality_exactly_one', 'Exactly one'],
  ['cardinality_zero_or_one', 'Zero or one'],
  ['cardinality_many', 'Many'],
  ['cardinality_one_or_many', 'One or many'],
  ['cardinality_zero_or_many', 'Zero or many'],
]

const isArrow = (e: ExcalidrawElement): e is ExcalidrawArrowElement => e.type === 'arrow'
// drawn with Excalidraw's older names
const today = (head: Arrowhead | null): Head =>
  head === 'dot' ? 'circle' : (head?.replace('crowfoot_', 'cardinality_') ?? null)

export function headsNow(s: AppState, picked: readonly ExcalidrawElement[]): Heads {
  const arrows = picked.filter(isArrow)
  const same = (heads: Head[]) => (heads.every(h => h === heads[0]) ? heads[0] : undefined)
  if (!arrows.length) return { start: today(s.currentItemStartArrowhead), end: today(s.currentItemEndArrowhead) }
  return {
    start: same(arrows.map(a => today(a.startArrowhead))),
    end: same(arrows.map(a => today(a.endArrowhead))),
  }
}

/** Each picked arrow by its own ends. */
export function swapHeads(api: ExcalidrawImperativeAPI): void {
  const s = api.getAppState()
  restyle(
    api,
    { currentItemStartArrowhead: s.currentItemEndArrowhead, currentItemEndArrowhead: s.currentItemStartArrowhead },
    e => (isArrow(e) ? { startArrowhead: e.endArrowhead, endArrowhead: e.startArrowhead } : {}),
    'IMMEDIATELY',
    isArrow,
  )
}

/** On the picked arrows, and on the next one drawn. */
export function setHeads(api: ExcalidrawImperativeAPI, heads: Partial<Heads>): void {
  const [start, end] = [heads.start as Arrowhead | null, heads.end as Arrowhead | null]
  const [s, e] = ['start' in heads, 'end' in heads]
  restyle(
    api,
    { ...(s && { currentItemStartArrowhead: start }), ...(e && { currentItemEndArrowhead: end }) },
    { ...(s && { startArrowhead: start }), ...(e && { endArrowhead: end }) } as Partial<ExcalidrawElement>,
    'IMMEDIATELY',
    isArrow,
  )
}
