import { board } from '../core/board-store.js'
import { drawParts, drawShape, fitShape, isSolid, partsOf, type ShapeName, shapeOf, textSize } from '../core/shapes.js'
import { moved as lookAfter, lookOf, plain, withLook } from '../core/text-look.js'
import { normalizeFontFamily, type ServerElement } from '../types.js'

// What moves, grows or goes with an element: the label bound in it and, for a drawn shape, its lines.
// Every write by an agent goes through here, so it names one id and never hunts for the pieces.

export const freshNonce = () => Math.floor(Math.random() * 2 ** 31)
export const stamped = (el: ServerElement, version = 1): ServerElement => ({
  ...el,
  updatedAt: new Date().toISOString(),
  version,
  versionNonce: freshNonce(),
})

const everyElement = () => Array.from(board().elements.values())
const labelOf = (id: string) => everyElement().find(e => e.type === 'text' && e.containerId === id)

/** A new element as stored: itself, or a drawn shape as its body and lines. */
export function asStored(el: ServerElement): ServerElement[] {
  const at = new Date().toISOString()
  const made = el.shape ? drawShape(el.shape as ShapeName, el) : [el]
  return made.map(e => ({ ...stamped(e), createdAt: at }))
}

/** What goes when this element goes. A shape drawn again under its old id drops the lines it no longer has. */
export const dependents = (id: string): ServerElement[] => {
  const label = labelOf(id)
  const body = board().elements.get(id)
  return [...(label ? [label] : []), ...(body ? partsOf(body, everyElement()) : [])]
}

const next = (el: ServerElement, patch: Partial<ServerElement>): ServerElement =>
  stamped({ ...el, ...patch }, (el.version ?? 0) + 1)

/**
 * An agent's edit of `cur`, and everything it carries along. The label is one of two things: shorthand on the
 * element until a tab opens the board, then a text element of its own; the words go to whichever is there.
 */
export function follow(
  cur: ServerElement,
  edited: ServerElement,
  updates: Partial<ServerElement>,
): { element: ServerElement; also: ServerElement[] } {
  if (edited.type === 'text') return { element: edited, also: [] }
  const name = shapeOf(cur)
  const text = labelOf(cur.id)
  const words = updates.label?.text ?? updates.text
  const { text: _text, ...element } = edited

  const said = words ?? text?.originalText ?? text?.text ?? cur.label?.text ?? ''
  if (name && words !== undefined) {
    // grow for longer words, unless the agent sized it in the same edit; never shrink what a person sized
    const [w, h] = fitShape(name, words)
    if (updates.width === undefined) element.width = Math.max(element.width ?? 0, w)
    if (updates.height === undefined) element.height = Math.max(element.height ?? 0, h)
  }

  const font = {
    ...(updates.fontSize !== undefined && { fontSize: updates.fontSize }),
    ...(updates.fontFamily !== undefined && { fontFamily: normalizeFontFamily(updates.fontFamily) }),
  }
  const color = updates.strokeColor
  const solid = name !== null && isSolid(name)
  const paint = color === undefined || solid ? {} : { strokeColor: color }
  if (solid && color !== undefined && updates.backgroundColor === undefined) element.backgroundColor = color
  const also: ServerElement[] = []

  if (text) {
    delete element.label
    const moved = (k: 'x' | 'y', size: 'width' | 'height') =>
      (element[k] ?? 0) + (element[size] ?? 0) / 2 - (cur[k] + (cur[size] ?? 0) / 2)
    const patch: Partial<ServerElement> = {
      ...font,
      ...(name && paint),
      ...(updates.locked !== undefined && { locked: updates.locked }),
    }
    let { x, y } = text
    x += moved('x', 'width')
    y += moved('y', 'height')
    if (words !== undefined || Object.keys(font).length) {
      const [w, h] = textSize(said, patch.fontSize ?? text.fontSize, patch.fontFamily ?? text.fontFamily)
      x += ((text.width ?? 0) - w) / 2
      y += ((text.height ?? 0) - h) / 2
      const [look, was] = [lookOf(text), text.originalText ?? text.text ?? '']
      Object.assign(patch, { text: said, originalText: said, width: w, height: h })
      if (!plain(look)) patch.customData = withLook(text.customData, lookAfter(look, was, said))
    }
    if (words === '') also.push(next(text, { isDeleted: true }))
    else if (x !== text.x || y !== text.y || Object.keys(patch).length) also.push(next(text, { ...patch, x, y }))
  } else if (cur.label || words !== undefined) {
    element.label = { ...cur.label, ...updates.label, text: said, ...font, ...(name && paint) }
  }

  if (name) {
    const old = partsOf(cur, everyElement())
    if (old.length) element.opacity = cur.opacity // the lines take an opacity, not the hidden box behind them
    const style = {
      ...(old[0] ?? cur),
      ...pick(updates, ['strokeColor', 'strokeWidth', 'strokeStyle', 'opacity', 'roughness']),
    }
    const byId = new Map(old.map(e => [e.id, e]))
    for (const part of drawParts(element, style, said ? said.split('\n').length : 0, old)) {
      also.push(next({ ...byId.get(part.id), ...part }, {}))
    }
  }
  return { element, also }
}

const pick = (from: Partial<ServerElement>, keys: (keyof ServerElement)[]): Partial<ServerElement> =>
  Object.fromEntries(keys.filter(k => from[k] !== undefined).map(k => [k, from[k]]))
