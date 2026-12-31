#!/usr/bin/env node
// Each patch of Excalidraw (vite.config.js) stops the build when its place in the code is gone.
import assert from 'node:assert/strict'
import config from '../vite.config.js'

const NAMES = [
  'marker-pen',
  'crow-feet',
  'arrow-words',
  'text-look',
  'guides-skip-arrows',
  'keep-words',
  'white-export',
]
const plugins = config.plugins.flat(Infinity)
for (const name of NAMES) {
  const patch = plugins.find(p => p.name === name)
  // a new version of Excalidraw, with nothing in it that the patch knows
  patch.transform('export const thinning = 0.7', '/node_modules/@excalidraw/excalidraw/dist/prod/index.js')
  assert.throws(() => patch.buildEnd(), new RegExp(name))
  patch.buildEnd(new Error('another one')) // that error is the one to show
  console.log(`ok   ${name}`)
}
