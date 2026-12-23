#!/usr/bin/env node
// Every drawn shape with its label on one picture, to judge by eye after a change to src/core/shape-drawings.ts.
// npm run build:server && node scripts/shape-sheet.mjs out.png [group]
import fs from 'node:fs'
import { renderScene } from '../dist/core/render/index.js'
import { GROUPS, SHAPES, wordsOf } from '../dist/core/shape-drawings.js'
import { drawShape, SHAPE_NAMES } from '../dist/core/shapes.js'

const [out = 'shapes.png', only] = process.argv.slice(2)
const elements = []
let y = 0
for (const group of GROUPS.filter(g => !only || g === only)) {
  elements.push({ id: `t-${group}`, type: 'text', x: 0, y, text: group, fontSize: 28, fontFamily: 8 })
  y += 60
  let [x, tall] = [0, 0]
  for (const name of SHAPE_NAMES.filter(n => SHAPES[n].group === group)) {
    const small = SHAPES[name].w >= 400 ? { width: 240, height: 150 } : {}
    const text = wordsOf(name)
    const made = drawShape(name, { id: name, type: 'rectangle', x, y, text, ...small })
    const [body] = made
    if (x + body.width > 1900) {
      ;[x, y, tall] = [0, y + tall + 50, 0]
      made.splice(0, made.length, ...drawShape(name, { id: name, type: 'rectangle', x, y, text, ...small }))
    }
    elements.push(...made)
    x += body.width + 60
    tall = Math.max(tall, body.height)
  }
  y += tall + 70
}
const { data } = await renderScene({ elements }, { format: 'png', scale: 1 })
fs.writeFileSync(out, Buffer.from(data, 'base64'))
console.log(`${SHAPE_NAMES.length} shapes -> ${out}`)
