#!/usr/bin/env node
// The drawn shapes (src/core/shape-drawings.ts) as a library source, for `draw icon` and Excalidraw's own library.
// The app's picker draws them from the table itself. After a change: npm run build:server && node scripts/build-shapes.mjs && python3 -I ../library/build.py
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { titleOf } from '../dist/core/shape-drawings.js'
import { drawShape, SHAPES } from '../dist/core/shapes.js'

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../library/src/drawn-shapes')
const libraryItems = Object.keys(SHAPES).map(name => ({
  id: `shape-${name}`,
  status: 'published',
  created: 1,
  name: titleOf(name),
  elements: drawShape(name, { id: name, type: 'rectangle', x: 0, y: 0 }).map((e, i) => ({
    ...e,
    seed: i + 1,
    version: 1,
    versionNonce: i + 1,
    isDeleted: false,
  })),
}))
fs.writeFileSync(out, JSON.stringify({ type: 'excalidrawlib', version: 2, source: 'devboard', libraryItems }))
console.log(`${libraryItems.length} shapes -> ${out}`)
