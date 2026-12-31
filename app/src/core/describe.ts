import type { ServerElement } from '../types.js'
import { bodyOf, groupsOf, INK, shapeOf } from './shapes.js'
import { unhung } from './text-look.js'

// Build an AI-readable description of the current canvas: element types,
// positions, connections, labels, spatial layout, and bounding box.
// A label counts as part of the element it sits in, and a drawn shape as one
// element: its id is the one to update, move or delete.
export function describeScene(scene: ServerElement[]): string {
  if (scene.length === 0) {
    return 'The canvas is empty. No elements to describe.'
  }
  const ids = new Set(scene.map(el => el.id))
  const labels = new Map(scene.filter(el => el.containerId && el.type === 'text').map(el => [el.containerId, el]))
  const allElements = scene.filter(
    el => !(el.type === 'text' && el.containerId && ids.has(el.containerId)) && !bodyOf(el, scene),
  )
  const kind = (el: ServerElement) => shapeOf(el) ?? el.type

  // Count by type
  const typeCounts: Record<string, number> = {}
  for (const el of allElements) {
    typeCounts[kind(el)] = (typeCounts[kind(el)] || 0) + 1
  }

  // Bounding box
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (const el of allElements) {
    minX = Math.min(minX, el.x)
    minY = Math.min(minY, el.y)
    maxX = Math.max(maxX, el.x + (el.width || 0))
    maxY = Math.max(maxY, el.y + (el.height || 0))
  }

  // Build element descriptions sorted top-to-bottom, left-to-right
  const sorted = [...allElements].sort((a, b) => {
    const rowDiff = Math.floor(a.y / 50) - Math.floor(b.y / 50)
    return rowDiff !== 0 ? rowDiff : a.x - b.x
  })

  const elementDescs: string[] = []
  for (const el of sorted) {
    const parts: string[] = []
    parts.push(`[${el.id}] ${kind(el)}`)
    parts.push(`at (${Math.round(el.x)}, ${Math.round(el.y)})`)
    if (el.width || el.height) {
      parts.push(`size ${Math.round(el.width || 0)}x${Math.round(el.height || 0)}`)
    }
    if (el.text) parts.push(`text: "${unhung(el.text)}"`)
    const label = labels.get(el.id)
    const said = label ? (label.originalText ?? label.text) : el.label?.text
    if (said) parts.push(`label: "${said}"`)
    if (el.backgroundColor && el.backgroundColor !== 'transparent') {
      parts.push(`bg: ${el.backgroundColor}`)
    }
    if (el.strokeColor && !['#000000', INK].includes(el.strokeColor)) {
      parts.push(`stroke: ${el.strokeColor}`)
    }
    if (el.locked) parts.push('(locked)')
    if (groupsOf(el).length > 0) {
      parts.push(`groups: [${groupsOf(el).join(', ')}]`)
    }
    elementDescs.push(`  ${parts.join(' | ')}`)
  }

  // Find connections (arrows)
  const arrows = allElements.filter(el => el.type === 'arrow')
  const connectionDescs: string[] = []
  for (const arrow of arrows) {
    // an arrow an agent drew carries start/end until a tab binds it
    const from = arrow.startBinding?.elementId ?? arrow.start?.id
    const to = arrow.endBinding?.elementId ?? arrow.end?.id
    if (from || to) {
      connectionDescs.push(`  ${from ?? '?'} --> ${to ?? '?'} (arrow: ${arrow.id})`)
    }
  }

  // Build description
  const lines: string[] = []
  lines.push(`## Canvas Description`)
  lines.push(`Total elements: ${allElements.length}`)
  lines.push(
    `Types: ${Object.entries(typeCounts)
      .map(([t, c]) => `${t}(${c})`)
      .join(', ')}`,
  )
  lines.push(
    `Bounding box: (${Math.round(minX)}, ${Math.round(minY)}) to (${Math.round(maxX)}, ${Math.round(maxY)}) = ${Math.round(maxX - minX)}x${Math.round(maxY - minY)}`,
  )
  lines.push('')
  lines.push('### Elements (top-to-bottom, left-to-right):')
  lines.push(...elementDescs)

  if (connectionDescs.length > 0) {
    lines.push('')
    lines.push('### Connections:')
    lines.push(...connectionDescs)
  }

  // Groups
  const groupedElements = allElements.filter(el => groupsOf(el).length > 0)
  if (groupedElements.length > 0) {
    const groupMap: Record<string, string[]> = {}
    for (const el of groupedElements) {
      for (const gid of groupsOf(el)) {
        const members = groupMap[gid] ?? []
        members.push(el.id)
        groupMap[gid] = members
      }
    }
    lines.push('')
    lines.push('### Groups:')
    for (const [gid, ids] of Object.entries(groupMap)) {
      lines.push(`  Group ${gid}: [${ids.join(', ')}]`)
    }
  }

  return lines.join('\n')
}
