import type { Request, Response } from 'express'
import { board } from '../core/board-store.js'
import type { ServerElement } from '../types.js'
import { fail } from './reply.js'

// Local patch: scratch areas. A frame named "Scratch…" holds rough work that must never reach a model.
// Agents (CLI, MCP, curl) never see what is inside one; only the canvas tab (header x-devboard-tab: 1) does.
// The frame itself stays visible, so an agent knows not to draw there, but an agent cannot move or delete it.
export const SCRATCH_NAME = /^scratch/i
export const isTab = (req: Request) => req.get('x-devboard-tab') === '1'
export const isScratchFrame = (e: ServerElement | undefined) =>
  !!e && e.type === 'frame' && SCRATCH_NAME.test(String(e.name ?? ''))
/** What lies in a scratch frame: on the board now, or in the elements given. */
export function scratchHidden(all: ServerElement[] = [...board().elements.values()]): Set<string> {
  const frames = all.filter(isScratchFrame)
  const hidden = new Set<string>()
  if (!frames.length) return hidden
  const frameIds = new Set(frames.map(f => f.id))
  // Inside = assigned to the frame, or centre inside it (Excalidraw assigns only shapes drawn fully inside).
  const inside = (e: ServerElement) => {
    const cx = e.x + (e.width ?? 0) / 2,
      cy = e.y + (e.height ?? 0) / 2
    return frames.some(f => cx >= f.x && cx <= f.x + (f.width ?? 0) && cy >= f.y && cy <= f.y + (f.height ?? 0))
  }
  for (const e of all) {
    if (!frameIds.has(e.id) && ((e.frameId && frameIds.has(e.frameId)) || inside(e))) hidden.add(e.id)
  }
  for (const e of all) if (e.containerId && hidden.has(e.containerId)) hidden.add(e.id)
  return hidden
}
// What an agent's clear, replace or overwrite keeps: scratch frames and their contents. A tab keeps nothing.
// `restored`: a snapshot the agent brings back. What was scratch in it is not in what the agent got, so what he
// took out of the frame since stays too: the restore could not bring it back.
export function scratchKept(req: Request, restored: ServerElement[] = []): ServerElement[] {
  if (isTab(req)) return []
  const hidden = new Set([...scratchHidden(), ...scratchHidden(restored)])
  return Array.from(board().elements.values()).filter(e => hidden.has(e.id) || isScratchFrame(e))
}
export function visibleTo<T extends { id: string }>(req: Request, list: T[]): T[] {
  if (isTab(req)) return list
  const hidden = scratchHidden()
  return hidden.size ? list.filter(e => !hidden.has(e.id)) : list
}
/** A snapshot's elements: what was scratch when it was taken stays hidden too, though the frame may be gone now. */
export function visibleThen(req: Request, list: ServerElement[]): ServerElement[] {
  if (isTab(req)) return list
  const hidden = scratchHidden(list)
  return visibleTo(req, list).filter(e => !hidden.has(e.id))
}
// Images only scratch work uses, on the board or in a snapshot. An agent gets neither the bytes nor the ids.
export function filesHidden(req: Request): Set<string> {
  if (isTab(req)) return new Set()
  const used = (list: ServerElement[], inside: boolean) => {
    const hidden = scratchHidden(list)
    return list.flatMap(e => (e.fileId && hidden.has(e.id) === inside ? [String(e.fileId)] : []))
  }
  const now = [...board().elements.values()]
  const seen = new Set(used(now, false))
  const lists = [now, ...[...board().snapshots.values()].map(s => s.elements)]
  return new Set(lists.flatMap(l => used(l, true)).filter(id => !seen.has(id)))
}
// An agent may not read, change or delete scratch work, nor move or delete a scratch frame.
export function scratchBlock(req: Request, res: Response, id: string, write: boolean): boolean {
  if (isTab(req)) return false
  if (scratchHidden().has(id)) {
    fail(res, 404, `Element with ID ${id} not found`)
    return true
  }
  if (write && isScratchFrame(board().elements.get(id))) {
    fail(res, 403, 'This is a scratch area. Only William changes it.')
    return true
  }
  return false
}
