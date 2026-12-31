import * as fs from 'node:fs'
import { board, onSaved } from '../core/board-store.js'
import logger from '../logger.js'
import { PROJECTS_DIR, treeFile } from './boards.js'

// The stamp each deleted shape had, for 90 days. Without it a push sent again after its answer was lost brings a
// shape back that an agent deleted meanwhile. One line per delete; the last line of a shape counts.
export const DELETED_FILE = 'deleted.jsonl'
const DAY = 86_400_000
const KEEP_MS = 90 * DAY

export interface Deleted {
  id: string
  version: number
  versionNonce: number
}
type Line = Deleted & { at: number; page: string }
const keyOf = (page: string, id: string) => `${page} ${id}`

let known: { at: number; lines: Map<string, Line> } | null = null
/** Read at the start and once a day after: what is over 90 days old goes. */
function lines(): Map<string, Line> {
  const now = Date.now()
  if (known && now - known.at < DAY) return known.lines
  const file = treeFile(DELETED_FILE)
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const found = new Map<string, Line>()
  const all = text.split('\n').filter(Boolean)
  for (const line of all) {
    try {
      const l = JSON.parse(line) as Line
      if (now - l.at < KEEP_MS) found.set(keyOf(l.page, l.id), l)
    } catch {
      logger.warn(`A line of ${DELETED_FILE} cannot be read; the others count`) // cut off by a crash
    }
  }
  if (found.size < all.length) {
    const tmp = `${file}.tmp-${process.pid}`
    fs.writeFileSync(tmp, [...found.values()].map(l => `${JSON.stringify(l)}\n`).join(''), { flush: true })
    fs.renameSync(tmp, file)
  }
  known = { at: now, lines: found }
  return found
}

/** How this shape of the page was when it was last deleted. */
export const deletedAs = (id: string): Deleted | undefined => {
  const page = board().id
  return page && PROJECTS_DIR ? lines().get(keyOf(page, id)) : undefined
}
/** A shape made again under its old id is newer than the one deleted: a device's edit of it must not look old. */
export const aboveDeleted = (id: string, version: number): number =>
  Math.max(version, (deletedAs(id)?.version ?? 0) + 1)

// After the page is on the disk: a stop between the two brings a shape back, never the other way round.
onSaved((store, before) => {
  const page = store.id
  if (!page || !PROJECTS_DIR) return
  const at = Date.now()
  const gone = [...before.values()]
    .filter(el => !store.elements.has(el.id))
    .map(el => ({ at, page, id: el.id, version: el.version ?? 0, versionNonce: el.versionNonce ?? 0 }))
  if (!gone.length) return
  try {
    const all = lines()
    fs.appendFileSync(treeFile(DELETED_FILE), gone.map(l => `${JSON.stringify(l)}\n`).join(''))
    for (const l of gone) all.set(keyOf(page, l.id), l)
  } catch (error) {
    logger.warn('Could not note what was deleted:', error)
  }
})
