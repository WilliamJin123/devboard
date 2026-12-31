import { appendFileSync } from 'node:fs'
import type { Express, Request, Response } from 'express'
import { z } from 'zod'
import { board } from '../core/board-store.js'
import { commitCanvasMutation } from '../core/canvas-persistence.js'
import { normalizePoints } from '../core/normalize.js'
import { bodyOf, isPart, SHAPE_NAMES, shapeOf } from '../core/shapes.js'
import { lookOf, moved, plain, unhung, withLook } from '../core/text-look.js'
import logger from '../logger.js'
import {
  type BatchCreatedMessage,
  type ElementCreatedMessage,
  type ElementDeletedMessage,
  type ElementUpdatedMessage,
  EXCALIDRAW_ELEMENT_TYPES,
  type ExcalidrawElementType,
  generateId,
  HELD_ELEMENT_TYPES,
  normalizeFontFamily,
  type ServerElement,
} from '../types.js'
import { boardName, PROJECTS_DIR, treeFile } from './boards.js'
import { aboveDeleted, type Deleted, deletedAs } from './deleted.js'
import { asStored, dependents, follow, freshNonce } from './follow.js'
import { fail, mutationErrorStatus } from './reply.js'
import { isTab, scratchBlock, scratchKept, visibleTo } from './scratch.js'
import { broadcast } from './ws.js'

function normalizeLineBreakMarkup(text: string): string {
  return text.replace(/<\s*b\s*r\s*\/?\s*>/gi, '\n').replace(/\n{3,}/g, '\n\n')
}

// Schema validation. The fields an element may carry are one list; create requires type, x and y,
// update requires an id and takes the rest as optional. Both pass unknown Excalidraw fields through.
const elementFields = {
  width: z.number().optional(),
  height: z.number().optional(),
  backgroundColor: z.string().optional(),
  strokeColor: z.string().optional(),
  strokeWidth: z.number().optional(),
  strokeStyle: z.string().optional(),
  roughness: z.number().optional(),
  opacity: z.number().optional(),
  text: z.string().optional(),
  label: z
    .object({
      text: z.string(),
      fontSize: z.number().optional(),
      fontFamily: z.union([z.string(), z.number()]).optional(),
      strokeColor: z.string().optional(),
      textAlign: z.string().optional(),
      verticalAlign: z.string().optional(),
      groupIds: z.array(z.string()).optional(),
    })
    .optional(),
  fontSize: z.number().optional(),
  fontFamily: z.union([z.string(), z.number()]).optional(),
  // Bound-text back-pointer — without it, zod strips containerId on import
  // and re-imported bound labels detach from their containers
  containerId: z.string().nullable().optional(),
  // Excalidraw identity fields — preserve through import so re-exported
  // scenes keep their stacking order, roughness seeds, and timestamps, and
  // no-op import→export cycles stay byte-stable
  index: z.string().nullable().optional(),
  seed: z.number().optional(),
  versionNonce: z.number().optional(),
  updated: z.number().optional(),
  groupIds: z.array(z.string()).optional(),
  locked: z.boolean().optional(),
  roundness: z.object({ type: z.number(), value: z.number().optional() }).nullable().optional(),
  fillStyle: z.string().optional(),
  // Arrow-specific properties (points: see the two schemas)
  start: z.object({ id: z.string() }).optional(),
  end: z.object({ id: z.string() }).optional(),
  startArrowhead: z.string().nullable().optional(),
  endArrowhead: z.string().nullable().optional(),
  elbowed: z.boolean().optional(),
  // Arrow binding properties (preserved for Excalidraw frontend)
  startBinding: z
    .object({
      elementId: z.string(),
      focus: z.number().optional(),
      gap: z.number().optional(),
      fixedPoint: z.tuple([z.number(), z.number()]).nullable().optional(),
      mode: z.string().optional(),
    })
    .nullable()
    .optional(),
  endBinding: z
    .object({
      elementId: z.string(),
      focus: z.number().optional(),
      gap: z.number().optional(),
      fixedPoint: z.tuple([z.number(), z.number()]).nullable().optional(),
      mode: z.string().optional(),
    })
    .nullable()
    .optional(),
  boundElements: z
    .array(
      z.object({
        id: z.string(),
        type: z.enum(['arrow', 'text']),
      }),
    )
    .nullable()
    .optional(),
  // Image-specific properties
  fileId: z.string().optional(),
  status: z.string().optional(),
  scale: z.tuple([z.number(), z.number()]).optional(),
}

const elementType = z.enum(
  Object.values(EXCALIDRAW_ELEMENT_TYPES) as [ExcalidrawElementType, ...ExcalidrawElementType[]],
)

const point = z.union([z.tuple([z.number(), z.number()]), z.object({ x: z.number(), y: z.number() })])

// A drawn shape (core/shapes.ts) needs no type: {"shape": "bucket", "x": 0, "y": 0, "label": {"text": "Photos"}}
const createSchema = (types: typeof elementType) =>
  z.preprocess(
    el => (el && typeof el === 'object' && 'shape' in el ? { ...el, type: 'rectangle' } : el),
    z
      .object({
        id: z.string().optional(), // Allow passing ID for MCP sync
        type: types,
        shape: z.enum(SHAPE_NAMES).optional(),
        x: z.number(),
        y: z.number(),
        points: z.any().optional(),
        ...elementFields,
      })
      .passthrough(),
  )
const CreateElementSchema = createSchema(elementType)
// elements that come back from a saved board or file
const LoadedElementSchema = createSchema(z.enum(HELD_ELEMENT_TYPES))

const UpdateElementSchema = z
  .object({
    id: z.string(),
    type: elementType.optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    originalText: z.string().optional(),
    points: z.array(point).optional(),
    ...elementFields,
  })
  .passthrough()

// API Routes

// Helper: compute edge point for an element given a direction toward a target
function computeEdgePoint(el: ServerElement, targetCenterX: number, targetCenterY: number): { x: number; y: number } {
  const cx = el.x + (el.width || 0) / 2
  const cy = el.y + (el.height || 0) / 2
  const dx = targetCenterX - cx
  const dy = targetCenterY - cy

  if (el.type === 'diamond') {
    // Diamond edge: use diamond geometry (rotated square)
    const hw = (el.width || 0) / 2
    const hh = (el.height || 0) / 2
    if (dx === 0 && dy === 0) return { x: cx, y: cy + hh }
    const absDx = Math.abs(dx)
    const absDy = Math.abs(dy)
    // Scale factor to reach diamond edge
    const scale = absDx / hw + absDy / hh > 0 ? 1 / (absDx / hw + absDy / hh) : 1
    return { x: cx + dx * scale, y: cy + dy * scale }
  }

  if (el.type === 'ellipse') {
    // Ellipse edge: parametric intersection
    const a = (el.width || 0) / 2
    const b = (el.height || 0) / 2
    if (dx === 0 && dy === 0) return { x: cx, y: cy + b }
    const angle = Math.atan2(dy, dx)
    return { x: cx + a * Math.cos(angle), y: cy + b * Math.sin(angle) }
  }

  // Rectangle: find intersection with edges
  const hw = (el.width || 0) / 2
  const hh = (el.height || 0) / 2
  if (dx === 0 && dy === 0) return { x: cx, y: cy + hh }
  const angle = Math.atan2(dy, dx)
  const tanA = Math.tan(angle)
  // Check if ray intersects top/bottom edge or left/right edge
  if (Math.abs(tanA * hw) <= hh) {
    // Intersects left or right edge
    const signX = dx >= 0 ? 1 : -1
    return { x: cx + signX * hw, y: cy + signX * hw * tanA }
  } else {
    // Intersects top or bottom edge
    const signY = dy >= 0 ? 1 : -1
    return { x: cx + (signY * hh) / tanA, y: cy + signY * hh }
  }
}

// Helper: resolve arrow bindings in a batch. An arrow with 3 or more points keeps its middle ones, so a bound
// arrow can go round a shape. `bound`: also read the bindings a tab wrote, which have no start/end.
function resolveArrowBindings(batchElements: ServerElement[], includeExisting = true, bound = false): void {
  const elementMap = new Map<string, ServerElement>()
  for (const el of batchElements) elementMap.set(el.id, el)

  // Also check existing elements for cross-batch references
  if (includeExisting) {
    board().elements.forEach((el, id) => {
      if (!elementMap.has(id)) elementMap.set(id, el)
    })
  }

  for (const el of batchElements) {
    if (el.type !== 'arrow' && el.type !== 'line') continue
    const startRef = el.start ?? (bound && el.startBinding ? { id: el.startBinding.elementId } : undefined)
    const endRef = el.end ?? (bound && el.endBinding ? { id: el.endBinding.elementId } : undefined)

    if (!startRef && !endRef) continue

    const startEl = startRef ? elementMap.get(startRef.id) : undefined
    const endEl = endRef ? elementMap.get(endRef.id) : undefined

    // Calculate arrow path from edge to edge
    const startCenter = startEl
      ? { x: startEl.x + (startEl.width || 0) / 2, y: startEl.y + (startEl.height || 0) / 2 }
      : { x: el.x, y: el.y }
    const endCenter = endEl
      ? { x: endEl.x + (endEl.width || 0) / 2, y: endEl.y + (endEl.height || 0) / 2 }
      : { x: el.x + 100, y: el.y }

    const last = el.points?.at(-1)
    const via = (el.points ?? []).slice(1, -1).map(([x, y]) => ({ x: el.x + x, y: el.y + y }))
    // a free end stays where it is
    if (!endEl && last) Object.assign(endCenter, { x: el.x + last[0], y: el.y + last[1] })

    const GAP = 8
    const startAim = via[0] ?? endCenter
    const endAim = via.at(-1) ?? startCenter
    const startPt = startEl ? computeEdgePoint(startEl, startAim.x, startAim.y) : startCenter
    const endPt = endEl ? computeEdgePoint(endEl, endAim.x, endAim.y) : endCenter

    // Apply gap: move start point slightly away from source, end point slightly away from target
    const startTo = via[0] ?? endPt
    const endTo = via.at(-1) ?? startPt
    const startDx = startEl ? startTo.x - startPt.x : 0
    const startDy = startEl ? startTo.y - startPt.y : 0
    const startDist = Math.sqrt(startDx * startDx + startDy * startDy) || 1
    const endDx = endEl ? endTo.x - endPt.x : 0
    const endDy = endEl ? endTo.y - endPt.y : 0
    const endDist = Math.sqrt(endDx * endDx + endDy * endDy) || 1

    const finalStart = {
      x: startPt.x + (startDx / startDist) * GAP,
      y: startPt.y + (startDy / startDist) * GAP,
    }
    const finalEnd = {
      x: endPt.x + (endDx / endDist) * GAP,
      y: endPt.y + (endDy / endDist) * GAP,
    }

    // Set arrow position and points
    el.x = finalStart.x
    el.y = finalStart.y
    el.points = [finalStart, ...via, finalEnd].map((p): [number, number] => [p.x - finalStart.x, p.y - finalStart.y])

    // Do NOT delete `start` and `end` here.
    // Excalidraw's frontend `convertToExcalidrawElements` method looks for these exact properties
    // to calculate mathematically sound `startBinding`, `endBinding`, `focus`, `gap`, and `boundElements`.
  }
}

// After a shape's geometry changes, recompute every arrow bound to it so the
// visual connection follows the shape — bindings are otherwise only resolved
// at creation time, which left arrows floating at stale coordinates when
// update/align/distribute moved their endpoints. Returns the re-routed arrows.
function rerouteBoundArrows(movedId: string): ServerElement[] {
  const rerouted: ServerElement[] = []
  board().elements.forEach(el => {
    if (el.type !== 'arrow' && el.type !== 'line') return
    // a right-angled arrow a tab routed stays: only Excalidraw knows how to route it again
    const drawn = el.elbowed ? [] : [el.startBinding?.elementId, el.endBinding?.elementId]
    if (![el.start?.id, el.end?.id, ...drawn].includes(movedId)) return
    resolveArrowBindings([el], true, true)
    el.updatedAt = new Date().toISOString()
    el.version = (el.version || 0) + 1
    el.versionNonce = freshNonce()
    rerouted.push(el)
  })
  return rerouted
}

// An element drawn again under its old id is an edit of it: the version goes up, or the tabs keep the old one.
// A shape also drops the lines and the label it had. Returns the ids that are gone.
function store(made: ServerElement[]): string[] {
  const { elements } = board()
  const was = new Map(made.map(el => [el.id, elements.get(el.id)?.version ?? 0]))
  const gone = made.filter(shapeOf).flatMap(el => dependents(el.id).map(old => old.id))
  for (const id of gone) elements.delete(id)
  for (const el of made) {
    el.version = aboveDeleted(el.id, (was.get(el.id) ?? 0) + 1)
    elements.set(el.id, el)
  }
  return gone.filter(id => !elements.has(id))
}
const tellGone = (ids: string[]) => {
  for (const elementId of ids) broadcast({ type: 'element_deleted', elementId } as ElementDeletedMessage)
}

// Merge push from a tab: only the shapes it changed, deletes included (isDeleted). Excalidraw's rule
// picks the winner per shape: the higher version, then the lower versionNonce. The same push sent twice
// is a no-op, so a tab can retry after a lost reply. The losers come back so the tab can take them.
type PushedElement = ServerElement & { version: number }
/** `source` of a shape a device wrote last. */
const FROM_DEVICE = 'frontend_push'

const isPushedElement = (e: unknown): e is PushedElement =>
  !!e &&
  typeof e === 'object' &&
  typeof (e as PushedElement).id === 'string' &&
  Number.isFinite((e as PushedElement).version)

// Two edits of one element met and one lost: both go to conflicts.jsonl, so nothing drawn is ever gone.
interface Clash {
  lost: ServerElement
  won: ServerElement | (Deleted & { isDeleted: true })
}
function keepLost(clashes: Clash[]): void {
  if (!clashes.length || !PROJECTS_DIR) return
  const at = new Date().toISOString()
  try {
    const lines = clashes.map(clash => JSON.stringify({ at, page: board().id, path: boardName(), ...clash }))
    appendFileSync(treeFile('conflicts.jsonl'), `${lines.join('\n')}\n`)
  } catch (error) {
    logger.warn('Could not keep a lost edit:', error)
  }
}

// An agent's write over a shape a device wrote last: what the device wrote is kept too. The stamps and the times say
// nothing about the drawing.
const NO_FIELD = new Set(['version', 'versionNonce', 'updated', 'updatedAt', 'createdAt', 'syncedAt', 'source'])
function overHis(cur: ServerElement | undefined, next: ServerElement, but: string[] = []): Clash[] {
  if (cur?.source !== FROM_DEVICE) return []
  const [was, now] = [cur, next] as unknown as Record<string, unknown>[]
  const differs = Object.keys({ ...was, ...now }).some(
    k => !NO_FIELD.has(k) && !but.includes(k) && JSON.stringify(was?.[k]) !== JSON.stringify(now?.[k]),
  )
  return differs ? [{ lost: cur, won: next }] : []
}
/** The same for shapes drawn again under their old ids, and for the labels and lines that go with the old ones. */
function drawnOver(made: ServerElement[]): Clash[] {
  const { elements } = board()
  const ids = new Set(made.map(el => el.id))
  return made.flatMap(el => [
    ...overHis(elements.get(el.id), el),
    ...(shapeOf(el) ? dependents(el.id) : []).flatMap(old => (ids.has(old.id) ? [] : overHis(old, el))),
  ])
}

export function mountElements(app: Express): void {
  // Get all elements
  app.get('/api/elements', (req: Request, res: Response) => {
    try {
      const elementsArray = visibleTo(req, Array.from(board().elements.values()))
      // The board name comes with its scene, so a tab that missed a switch never merges into the wrong one.
      res.json({
        success: true,
        elements: elementsArray,
        count: elementsArray.length,
        project: boardName(),
      })
    } catch (error) {
      logger.error('Error fetching elements:', error)
      fail(res, 500, (error as Error).message)
    }
  })

  // Create new element
  app.post('/api/elements', (req: Request, res: Response) => {
    try {
      const params = CreateElementSchema.parse(req.body)
      logger.info('Creating element via API', { type: params.type })

      // Prioritize passed ID (for MCP sync), otherwise generate new ID
      const id = params.id || generateId()
      const made = asStored({ id, ...params, fontFamily: normalizeFontFamily(params.fontFamily) })
      resolveArrowBindings(made)
      const [element] = made as [ServerElement]
      if (made.some(e => scratchBlock(req, res, e.id, true))) return
      const clashes = drawnOver(made)
      const gone = commitCanvasMutation(() => store(made))
      keepLost(clashes)

      // Broadcast to all connected clients
      tellGone(gone)
      if (made.length > 1) broadcast({ type: 'elements_batch_created', elements: made } as BatchCreatedMessage)
      else broadcast({ type: 'element_created', element } as ElementCreatedMessage)

      res.json({
        success: true,
        element: element,
      })
    } catch (error) {
      logger.error('Error creating element:', error)
      fail(res, mutationErrorStatus(error, 400), (error as Error).message)
    }
  })

  // Update element
  app.put('/api/elements/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params
      const body = req.body && typeof req.body === 'object' ? req.body : {}
      const updates = UpdateElementSchema.parse({ id, ...body })
      if (id && scratchBlock(req, res, id, true)) return

      if (!id) {
        return fail(res, 400, 'Element ID is required')
      }

      const existingElement = board().elements.get(id)
      if (!existingElement) {
        return fail(res, 404, `Element with ID ${id} not found`)
      }

      const owner = bodyOf(existingElement, Array.from(board().elements.values()))
      if (owner) return fail(res, 400, `Element ${id} is a line of "${owner.id}"; update "${owner.id}"`)
      if (updates.shape) return fail(res, 400, `To change its shape, add "${id}" again with the new one`)

      const edited: ServerElement = {
        ...existingElement,
        ...updates,
        // Points come as [x, y] tuples or {x, y}; the canvas stores tuples.
        points: updates.points ? normalizePoints(updates.points) : existingElement.points,
        fontFamily:
          updates.fontFamily !== undefined ? normalizeFontFamily(updates.fontFamily) : existingElement.fontFamily,
        updatedAt: new Date().toISOString(),
        version: (existingElement.version || 0) + 1,
        versionNonce: freshNonce(),
      }
      const { element: updatedElement, also } = follow(existingElement, edited, updates as Partial<ServerElement>)

      // Keep Excalidraw text source in sync when clients update text via REST.
      // If originalText lags behind text, rendered wrapping/position can drift.
      const hasTextUpdate = Object.hasOwn(body, 'text')
      const hasOriginalTextUpdate = Object.hasOwn(body, 'originalText')
      if (hasTextUpdate && updates.text) updatedElement.text = unhung(updates.text)
      if (updatedElement.type === EXCALIDRAW_ELEMENT_TYPES.TEXT && hasTextUpdate && !hasOriginalTextUpdate) {
        const incomingText = unhung(updates.text ?? '')
        const existingText = typeof existingElement.text === 'string' ? existingElement.text : ''
        const existingOriginalText =
          typeof existingElement.originalText === 'string' ? existingElement.originalText : ''
        const existingOriginalHasBr = /<\s*b\s*r\s*\/?\s*>/i.test(existingOriginalText)
        const normalizedExistingText = normalizeLineBreakMarkup(existingText)
        const normalizedExistingOriginalText = normalizeLineBreakMarkup(existingOriginalText)

        // Handle common cleanup flow: caller normalizes the rendered text value.
        // In this case, prefer normalized originalText so words aren't split by stale wraps.
        if (existingOriginalHasBr && incomingText === normalizedExistingText && normalizedExistingOriginalText) {
          updatedElement.text = normalizedExistingOriginalText
          updatedElement.originalText = normalizedExistingOriginalText
        } else {
          updatedElement.originalText = incomingText
        }
      }
      // bold and links stay on their words, unless the agent says where they go
      if (updatedElement.type === EXCALIDRAW_ELEMENT_TYPES.TEXT && updates.customData === undefined) {
        const look = lookOf(existingElement)
        const was = existingElement.originalText ?? existingElement.text ?? ''
        const now = updatedElement.originalText ?? updatedElement.text ?? ''
        if (!plain(look) && was !== now)
          updatedElement.customData = withLook(existingElement.customData, moved(look, was, now))
      }

      // Moving/resizing a shape must drag its bound arrows along. Keep the
      // element update and every in-place arrow reroute in one durable mutation.
      const geometryChanged = (['x', 'y', 'width', 'height'] as const).some(
        k => updatedElement[k] !== existingElement[k],
      )
      // what goes along with the shape only moves: that is no edit of it
      const clashes = [
        ...overHis(existingElement, updatedElement),
        ...also.flatMap(el => overHis(board().elements.get(el.id), el, ['x', 'y'])),
      ]
      for (const { won } of clashes) if ('source' in won) delete won.source // the last write is the agent's now
      const reroutedArrows = commitCanvasMutation(() => {
        board().elements.set(id, updatedElement)
        for (const el of also) {
          if (el.isDeleted) board().elements.delete(el.id)
          else board().elements.set(el.id, el)
        }
        return geometryChanged && updatedElement.type !== 'arrow' && updatedElement.type !== 'line'
          ? rerouteBoundArrows(id)
          : []
      })

      keepLost(clashes)

      // Publish only after the complete mutation has been checkpointed, as one message: a tab draws it once.
      const changed = [updatedElement, ...also, ...reroutedArrows]
      if (changed.length > 1) broadcast({ type: 'elements_merged', elements: changed })
      else broadcast({ type: 'element_updated', element: updatedElement } as ElementUpdatedMessage)

      res.json({
        success: true,
        element: updatedElement,
      })
    } catch (error) {
      logger.error('Error updating element:', error)
      fail(res, mutationErrorStatus(error, 400), (error as Error).message)
    }
  })

  // Clear all elements (must be before /:id route)
  app.delete('/api/elements/clear', (req: Request, res: Response) => {
    try {
      const kept = scratchKept(req)
      const count = board().elements.size - kept.length
      commitCanvasMutation(() => {
        board().elements.clear()
        for (const e of kept) board().elements.set(e.id, e)
      })

      broadcast({
        type: 'canvas_cleared',
        timestamp: new Date().toISOString(),
      })
      if (kept.length) broadcast({ type: 'elements_batch_created', elements: kept } as BatchCreatedMessage)

      logger.info(`Canvas cleared: ${count} elements removed`)

      res.json({
        success: true,
        message: `Cleared ${count} elements`,
        count,
      })
    } catch (error) {
      logger.error('Error clearing canvas:', error)
      fail(res, mutationErrorStatus(error, 500), (error as Error).message)
    }
  })

  // Delete element
  app.delete('/api/elements/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params

      if (!id) {
        return fail(res, 400, 'Element ID is required')
      }

      if (!board().elements.has(id)) {
        return fail(res, 404, `Element with ID ${id} not found`)
      }
      if (scratchBlock(req, res, id, true)) return

      const gone = [id, ...dependents(id).map(el => el.id)]
      commitCanvasMutation(() => {
        for (const one of gone) board().elements.delete(one)
      })

      // Broadcast to all connected clients
      tellGone(gone)

      res.json({
        success: true,
        message: `Element ${id} deleted successfully`,
      })
    } catch (error) {
      logger.error('Error deleting element:', error)
      fail(res, mutationErrorStatus(error, 500), (error as Error).message)
    }
  })

  // Query elements with filters
  app.get('/api/elements/search', (req: Request, res: Response) => {
    try {
      const { type, x_min, x_max, y_min, y_max, ...filters } = req.query
      let results = visibleTo(req, Array.from(board().elements.values()))

      // Filter by type if specified
      if (type && typeof type === 'string') {
        results = results.filter(element => element.type === type)
      }

      // Filter by bounding box if specified
      if (x_min !== undefined || x_max !== undefined || y_min !== undefined || y_max !== undefined) {
        const xMin = x_min !== undefined ? Number(x_min) : -Infinity
        const xMax = x_max !== undefined ? Number(x_max) : Infinity
        const yMin = y_min !== undefined ? Number(y_min) : -Infinity
        const yMax = y_max !== undefined ? Number(y_max) : Infinity

        results = results.filter(el => el.x >= xMin && el.x <= xMax && el.y >= yMin && el.y <= yMax)
      }

      // Apply additional exact-match filters
      if (Object.keys(filters).length > 0) {
        results = results.filter(element => {
          return Object.entries(filters).every(([key, value]) => {
            return element[key] === value
          })
        })
      }

      res.json({
        success: true,
        elements: results,
        count: results.length,
      })
    } catch (error) {
      logger.error('Error querying elements:', error)
      fail(res, 500, (error as Error).message)
    }
  })

  // Get element by ID
  app.get('/api/elements/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params

      if (!id) {
        return fail(res, 400, 'Element ID is required')
      }

      const element = board().elements.get(id)

      if (!element) {
        return fail(res, 404, `Element with ID ${id} not found`)
      }
      if (scratchBlock(req, res, id, false)) return

      res.json({
        success: true,
        element: element,
      })
    } catch (error) {
      logger.error('Error fetching element:', error)
      fail(res, 500, (error as Error).message)
    }
  })

  // Batch create elements
  app.post('/api/elements/batch', (req: Request, res: Response) => {
    try {
      const { elements: elementsToCreate, replace = false, loaded = false, snapshot } = req.body ?? {}

      if (!Array.isArray(elementsToCreate)) {
        return fail(res, 400, 'Expected an array of elements')
      }
      if (typeof replace !== 'boolean') {
        return fail(res, 400, 'replace must be a boolean')
      }

      const kept = replace ? scratchKept(req, board().snapshots.get(snapshot)?.elements) : []
      const createdElements: ServerElement[] = []
      // only a restore or an import replaces a board
      const schema = replace || loaded === true ? LoadedElementSchema : CreateElementSchema

      elementsToCreate.forEach(elementData => {
        const params = schema.parse(elementData)
        // Prioritize passed ID (for MCP sync), otherwise generate new ID
        const id = params.id || generateId()
        if (kept.some(e => e.id === id)) return // an export holds the scratch frame: ours stays
        createdElements.push(...asStored({ id, ...params, fontFamily: normalizeFontFamily(params.fontFamily) }))
      })

      // Fully prepare the batch before mutating storage. Replacement imports do
      // not resolve bindings against elements that are about to be discarded.
      resolveArrowBindings(createdElements, !replace)
      if (createdElements.some(e => scratchBlock(req, res, e.id, true))) return

      const replacedCount = replace ? board().elements.size - kept.length : 0
      const clashes = replace ? [] : drawnOver(createdElements)
      const gone = commitCanvasMutation(() => {
        if (replace) {
          board().elements.clear()
          for (const e of kept) board().elements.set(e.id, e)
        }
        return store(createdElements)
      })

      keepLost(clashes)

      // Publish only after clear + replacement have reached one checkpoint.
      if (replace) {
        broadcast({
          type: 'canvas_cleared',
          timestamp: new Date().toISOString(),
        })
        logger.info(`Canvas replaced: ${replacedCount} existing elements removed`)
      }

      // Broadcast to all connected clients
      tellGone(gone)
      const message: BatchCreatedMessage = {
        type: 'elements_batch_created',
        elements: [...kept.filter(e => !createdElements.some(c => c.id === e.id)), ...createdElements],
      }
      broadcast(message)

      res.json({
        success: true,
        // a drawn shape answers as one element: its lines are not the agent's business
        elements: createdElements.filter(e => !isPart(e)),
        count: createdElements.filter(e => !isPart(e)).length,
      })
    } catch (error) {
      logger.error('Error batch creating elements:', error)
      fail(res, mutationErrorStatus(error, 400), (error as Error).message)
    }
  })

  // Convert Mermaid diagram to Excalidraw elements
  app.post('/api/elements/from-mermaid', (req: Request, res: Response) => {
    try {
      const { mermaidDiagram, config } = req.body

      if (!mermaidDiagram || typeof mermaidDiagram !== 'string') {
        return fail(res, 400, 'Mermaid diagram definition is required')
      }

      logger.info('Received Mermaid conversion request', {
        diagramLength: mermaidDiagram.length,
        hasConfig: !!config,
      })

      // Broadcast to all WebSocket clients to process the Mermaid diagram
      broadcast({
        type: 'mermaid_convert',
        mermaidDiagram,
        config: config || {},
        timestamp: new Date().toISOString(),
      })

      // Return the diagram for frontend processing
      res.json({
        success: true,
        mermaidDiagram,
        config: config || {},
        message: 'Mermaid diagram sent to frontend for conversion.',
      })
    } catch (error) {
      logger.error('Error processing Mermaid diagram:', error)
      fail(res, 400, (error as Error).message)
    }
  })

  // Sync elements from frontend (overwrite sync)
  app.post('/api/elements/sync', (req: Request, res: Response) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {}
      const { elements: frontendElements, timestamp } = body

      // A save is an overwrite: a tab still showing another board is refused by the board guard (server.ts).

      // Validate input data
      if (!Array.isArray(frontendElements)) {
        return fail(res, 400, 'Expected elements to be an array')
      }

      logger.info(`Sync request received: ${frontendElements.length} elements`, {
        timestamp,
        elementCount: frontendElements.length,
      })

      // Record element count before sync
      const count = () => visibleTo(req, [...board().elements.values()]).length
      const beforeCount = count()
      let successCount = 0
      const processedElements: ServerElement[] = []

      const kept = scratchKept(req)
      commitCanvasMutation(() => {
        board().elements.clear()
        for (const e of kept) board().elements.set(e.id, e)
        frontendElements.forEach((element: ServerElement, index: number) => {
          try {
            // Ensure element has ID, generate one if missing
            const elementId = element.id || generateId()
            if (kept.some(e => e.id === elementId)) return // scratch work: ours stays

            // Add server metadata
            const processedElement: ServerElement = {
              ...element,
              id: elementId,
              syncedAt: new Date().toISOString(),
              source: 'frontend_sync',
              syncTimestamp: timestamp,
              version: aboveDeleted(elementId, element.version || 1),
            }

            board().elements.set(elementId, processedElement)
            processedElements.push(processedElement)
            successCount++
          } catch (elementError) {
            logger.warn(`Failed to process element ${index}:`, elementError)
          }
        })
      })

      logger.info(`Cleared existing elements: ${beforeCount} elements removed`)
      logger.info(`Sync completed: ${successCount}/${frontendElements.length} elements synced`)

      // 3. Broadcast sync event to all WebSocket clients
      broadcast({
        type: 'elements_synced',
        count: successCount,
        timestamp: new Date().toISOString(),
        source: 'manual_sync',
      })

      // 4. Return sync results
      res.json({
        success: true,
        message: `Successfully synced ${successCount} elements`,
        count: successCount,
        syncedAt: new Date().toISOString(),
        beforeCount,
        afterCount: count(),
      })
    } catch (error) {
      logger.error('Sync error:', error)
      res.status(500).json({
        success: false,
        error: (error as Error).message,
        details: 'Internal server error during sync operation',
      })
    }
  })

  app.post('/api/elements/push', (req: Request, res: Response) => {
    if (!isTab(req)) return fail(res, 403, 'canvas tab only') // the losers it sends back may be scratch work
    try {
      const incoming: unknown = req.body?.elements
      if (!Array.isArray(incoming) || !incoming.every(isPushedElement)) {
        return fail(res, 400, 'Expected elements with id and version')
      }
      // Per element, the `version:nonce` stamps this device knows: the Mac's last one it had, and its own pushes
      // with no answer yet. An app from before 12-31 sends none.
      const seen = (req.body.seen ?? {}) as Record<string, unknown>
      // Ids of shapes that go up for the first time though their stamp is old: from a file he opened, or a label a tab
      // wrote again. That one like them was deleted here once says nothing about them.
      const fresh = new Set<unknown>(Array.isArray(req.body.fresh) ? req.body.fresh : [])
      const unseen = (cur: ServerElement): boolean => {
        const known = Object.hasOwn(seen, cur.id) ? seen[cur.id] : undefined
        return Array.isArray(known) && !known.includes(`${cur.version ?? 0}:${cur.versionNonce ?? 0}`)
      }
      const applied: { id: string; version: number; versionNonce: number }[] = []
      const rejected: ServerElement[] = []
      const lost: ServerElement[] = [] // the tab's edits a newer one beat
      const clashes: Clash[] = []
      const changed: ServerElement[] = []
      commitCanvasMutation(
        () => {
          for (const el of incoming) {
            const cur = board().elements.get(el.id)
            const nonce = (e: { versionNonce?: number }) => e.versionNonce ?? 0
            const curVersion = cur?.version ?? 0 // every stored element carries one
            const same = cur && curVersion === el.version && nonce(cur) === nonce(el)
            const wins = !cur || el.version > curVersion || (el.version === curVersion && nonce(el) < nonce(cur))
            if (!same && !wins) {
              rejected.push(cur)
              lost.push(el)
              clashes.push({ lost: el, won: cur })
              continue
            }
            // Deleted here, and this is that very shape or an older one: the push came twice, or the device had not
            // heard. It goes back as deleted, and the device drops it. It is kept beside: it may be work that never
            // came through. A newer edit still beats a delete.
            const dead = cur || el.isDeleted || fresh.has(el.id) ? undefined : deletedAs(el.id)
            if (
              dead &&
              (el.version < dead.version || (el.version === dead.version && nonce(el) >= dead.versionNonce))
            ) {
              const { id, version, versionNonce } = dead
              rejected.push({ ...el, version, versionNonce, isDeleted: true })
              clashes.push({ lost: el, won: { id, version, versionNonce, isDeleted: true } })
              continue
            }
            const box = el.type === 'text' && el.containerId ? board().elements.get(el.containerId) : undefined
            // The box beat the tab's: its label may say something else now. The tab makes the text again from it.
            if (box?.label && !el.isDeleted && lost.some(l => l.id === box.id)) continue
            applied.push({ id: el.id, version: el.version, versionNonce: nonce(el) })
            if (same) continue
            if (cur && unseen(cur)) clashes.push({ lost: cur, won: el })
            if (el.isDeleted) {
              if (cur) {
                board().elements.delete(el.id)
                changed.push(el)
              }
              continue
            }
            const next: ServerElement = { ...el, syncedAt: new Date().toISOString(), source: FROM_DEVICE }
            board().elements.set(el.id, next)
            changed.push(next)
            // A real label now exists: the container drops its skeleton label, or the next load makes it twice.
            if (box?.label) {
              const { label: _label, ...rest } = box
              board().elements.set(box.id, rest)
              changed.push(rest)
            }
          }
        },
        () => changed.length > 0,
      ) // the same push again, or only losers: the file stays as it is
      // Deletes go out as the deleted element, so each tab can weigh its version like any edit.
      if (changed.length) broadcast({ type: 'elements_merged', elements: changed })
      keepLost(clashes)
      res.json({ success: true, applied, rejected, rev: board().rev })
    } catch (error) {
      logger.error('Push error:', error)
      fail(res, mutationErrorStatus(error, 500), (error as Error).message)
    }
  })
}
