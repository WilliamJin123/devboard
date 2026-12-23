#!/usr/bin/env node
// The drawn shapes (src/core/shapes.ts) as a library source, so William can place the same ones from the Icons
// panel. After a change: npm run build:server && node scripts/build-shapes.mjs && python3 -I ../library/build.py
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { drawShape, SHAPES } from '../dist/core/shapes.js'

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../library/src/drawn-shapes')
const libraryItems = Object.keys(SHAPES).map(name => ({
  id: `shape-${name}`,
  status: 'published',
  created: 1,
  name: name[0].toUpperCase() + name.slice(1),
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
