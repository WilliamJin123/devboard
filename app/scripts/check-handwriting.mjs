#!/usr/bin/env node
// Handwriting to text through the server (src/server/handwriting.ts) with this Mac's own reader: two lines of printed
// letters come back as words, bad ink is refused, and a reader that was killed comes back.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startRig } from './offline-rig.mjs'

const LETTERS = {
  H: ['0,0 0,20', '12,0 12,20', '0,10 12,10'],
  E: ['0,0 0,20', '0,0 11,0', '0,10 9,10', '0,20 11,20'],
  L: ['0,0 0,20 10,20'],
  O: ['6,0 2,3 0,10 2,17 6,20 10,17 12,10 10,3 6,0'],
  M: ['0,20 0,0 7,12 14,0 14,20'],
  T: ['0,0 14,0', '7,0 7,20'],
}
const steps = 6
const drawn = word =>
  [...word].flatMap((letter, i) =>
    LETTERS[letter].map(stroke => {
      const at = stroke.split(' ').map(p => p.split(',').map(Number))
      return at.flatMap(([x, y], k) => {
        const [x2, y2] = at[k + 1] ?? [x, y]
        return Array.from({ length: steps }, (_, n) => [
          (x + ((x2 - x) * n) / steps + i * 19) * 5,
          (y + ((y2 - y) * n) / steps) * 5,
        ])
      })
    }),
  )

const rig = await startRig()
const url = `${rig.direct}/api/handwriting`
const ask = async lines => {
  const body = JSON.stringify({ lines })
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
  return { status: r.status, ...(await r.json()) }
}
try {
  for (const bad of [undefined, [], 'x', [[[[1, 'a']]]], [[[[1]]]], Array(61).fill([])])
    assert.equal((await ask(bad)).status, 400)
  const { reads } = await (await fetch(url)).json()
  const built = existsSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/native/read-ink'))
  if (!built) {
    assert.equal(reads, false)
    assert.equal((await ask([drawn('HELLO')])).status, 503)
    console.log('no reader on this machine: the server says so')
  } else {
    assert.equal(reads, true, 'the reader is built but macOS no longer has the engine it uses')
    const both = await Promise.all([ask([drawn('HELLO'), drawn('HOME')]), ask([drawn('HOTEL')])])
    const said = both.map(b => b.lines.map(l => l.toUpperCase()))
    assert.deepEqual(said, [['HELLO', 'HOME'], ['HOTEL']])
    execFileSync('pkill', ['-f', path.resolve('dist/native/read-ink')])
    await new Promise(r => setTimeout(r, 200))
    assert.equal((await ask([drawn('HELLO')])).lines[0].toUpperCase(), 'HELLO')
    console.log('handwriting: ok')
  }
} finally {
  await rig.stop()
}
