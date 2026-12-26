// Local patch: the six crow's feet of a database diagram as arrow ends. Excalidraw 0.18.1 draws three of them; its next
// version has all six, and the names here are its names, so a page needs no change at the upgrade: then delete this.
// Used by vite.config.js (the canvas) and build-excalidraw-node.mjs (the Mac's pictures).

/* Runs inside Excalidraw. `at` is its one-bar end: the tip, then both ends of a bar 18.126 px back along the line. */
function drawCrowFoot(at, kind, el, rough, options, paper) {
  if (!at) return []
  const [tx, ty, ax, ay, bx, by] = at
  const [mx, my] = [(ax + bx) / 2 - tx, (ay + by) / 2 - ty]
  const far = Math.hypot(mx, my)
  if (!far) return []
  const k = far / 18.126 // under 1 on a short arrow
  const p = (back, side) => [tx + ((mx * back - my * side) / far) * k, ty + ((my * back + mx * side) / far) * k]
  const pen = { ...options, roughness: Math.min(1, options.roughness || 0) }
  delete pen.strokeLineDash
  const bar = back => rough.line(...p(back, -8.5), ...p(back, 8.5), pen)
  const foot = () => [-9, 9].map(side => rough.line(...p(20, 0), ...p(0, side), pen))
  const ring = back =>
    rough.circle(...p(back, 0), 12 * k, {
      ...pen,
      fill: paper,
      fillStyle: 'solid',
      stroke: el.strokeColor,
      roughness: Math.min(0.5, pen.roughness),
    })
  if (kind === 'one') return [bar(10)]
  if (kind === 'exactly_one') return [bar(8), bar(15)]
  if (kind === 'zero_or_one') return [bar(8), ring(20)]
  if (kind === 'one_or_many') return [...foot(), bar(25)]
  if (kind === 'zero_or_many') return [...foot(), ring(26)]
  return foot()
}

const V = '[\\w$]+'
const ENDS = new RegExp(
  `(\\((?<el>${V}),(?<shape>${V}),(?<side>${V}),(?<head>${V}),(?<rough>${V}),(?<options>${V}),(?<paper>${V})\\)=>\\{)` +
    `(let (?<at>${V})=(?<points>${V})\\(\\k<el>,\\k<shape>,\\k<side>,\\k<head>\\);if\\(\\k<at>===null\\)return\\[\\];)`,
)

/** Excalidraw's code with the crow's feet in it; null when this file does not draw arrow ends. */
export function crowFeet(code) {
  if (!code.includes('"crowfoot_one"') || !ENDS.test(code)) return null
  return code.replace(ENDS, (...m) => {
    const { el, shape, side, head, rough, options, paper, points } = m.at(-1)
    return (
      m[1] +
      // the canvas is clear: an open end is filled with the paper, or the line shows inside it
      `if(${paper}==="transparent")${paper}="#ffffff";` +
      `if(${head}?.startsWith("cardinality_"))return(${drawCrowFoot})` +
      `(${points}(${el},${shape},${side},"crowfoot_one"),${head}.slice(12),${el},${rough},${options},${paper});` +
      m[9]
    )
  })
}
