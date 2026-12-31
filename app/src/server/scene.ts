import type { Express, Request, Response } from 'express'
import { board, onBoard } from '../core/board-store.js'
import { compact } from '../core/compact.js'
import type { ExcalidrawFile } from '../types.js'
import { findNode, storeId, storeOf } from './boards.js'
import { fail } from './reply.js'
import { filesHidden, isTab } from './scratch.js'

// Local patch: any page's scene by delta, for an instant turn and for the copies a device keeps.
// Designs: 2026-11-02-board-pins.md (Switch), 2026-12-22-ipad-notebooks.md (3).

const stampOf = (el: { version?: number; versionNonce?: number }) => `${el.version}:${el.versionNonce ?? 0}`

// one image: of the page `ref` names, else of this request's board; none when only scratch work there uses it
export function boardFile(req: Request, ref: unknown, id: string): ExcalidrawFile | null {
  const node = ref ? findNode(ref) : null
  if (ref && node?.kind !== 'page') return null
  const store = node ? storeOf(node) : board()
  return onBoard(store, () => (filesHidden(req).has(id) ? null : (store.files.get(id) ?? null)))
}

export function mountScene(app: Express): void {
  // body {page, have: {id: "version:nonce"}}: every id, and only the elements the tab lacks or holds older
  // tab only: it holds scratch areas, which agents never read
  app.post('/api/projects/scene', (req: Request, res: Response) => {
    if (!isTab(req)) return fail(res, 403, 'canvas tab only')
    const node = findNode(req.body?.page ?? req.body?.name)
    if (node?.kind !== 'page') return fail(res, 404, 'no such page')
    const have = (req.body?.have ?? {}) as Record<string, string>
    onBoard(storeOf(node), () => {
      const { elements, files, rev } = board()
      const els = [...elements.values()].map(compact)
      res.json({
        success: true,
        store: storeId(),
        page: node.id,
        project: node.path,
        rev,
        ids: els.map(e => e.id),
        changed: els.filter(e => have[e.id] !== stampOf(e)),
        fileIds: [...files.keys()],
      })
    })
  })
}
