// Every drawn shape: what it is, its size, where its label goes and its lines. One table for the picker in the
// app, for agents ({shape: "bucket"}) and for the library file. It runs in the browser too.
// A new shape: add it to shapes-systems.ts or shapes-general.ts, look at `node scripts/shape-sheet.mjs`, then
// run build-shapes.mjs and library/build.py.

import type { Shape } from './shape-kinds.js'
import { GENERAL } from './shapes-general.js'
import { SYSTEMS } from './shapes-systems.js'

export { GROUPS, type Group, type Shape } from './shape-kinds.js'
export type { Part, Pt } from './shape-pieces.js'

const TABLE = { ...SYSTEMS, ...GENERAL } satisfies Record<string, Shape>

/** The label a shape comes with from the picker. */
const SAYS: Partial<Record<keyof typeof TABLE, string>> = {
  shards: 'Databases',
  job: 'Job',
  topic: 'Topic',
  limiter: 'Rate limiter',
  repo: 'Repo',
}
export type ShapeName = keyof typeof TABLE
export const SHAPES: Record<ShapeName, Shape> = TABLE
export const SHAPE_NAMES = Object.keys(TABLE) as [ShapeName, ...ShapeName[]]
export const titleOf = (name: ShapeName): string => SHAPES[name].title ?? name.charAt(0).toUpperCase() + name.slice(1)
export const wordsOf = (name: ShapeName): string => SHAPES[name].words ?? SAYS[name] ?? titleOf(name)
