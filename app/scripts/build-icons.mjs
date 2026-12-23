#!/usr/bin/env node
// The home screen icon and the iPad launch screens, from one drawing. Run after a change here; the output is
// committed (frontend/public/app/). vite.config.js links the launch screens into index.html.
import { mkdirSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

const out = new URL('../frontend/public/app/', import.meta.url)
mkdirSync(out, { recursive: true })
const png = (svg, width) => new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng()

// A sheet with a folded corner and one stroke of the pen.
const sheet = (paper, fold, ink) => `
  <path d="M150 118 q0 -22 22 -22 H300 L372 168 V394 q0 22 -22 22 H172 q-22 0 -22 -22 Z" fill="${paper}"/>
  <path d="M300 96 V146 q0 22 22 22 H372 Z" fill="${fold}"/>
  <path d="M192 318 c22 -62 48 -74 62 -42 s26 40 44 8 26 -34 38 -20" fill="none" stroke="${ink}" stroke-width="19" stroke-linecap="round" stroke-linejoin="round"/>`
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#6a5a93"/>${sheet('#fdfcff', '#cfc6e4', '#1e1a2b')}</svg>`
writeFileSync(
  new URL('icon.svg', out),
  icon.replace('<rect width="512" height="512"', '<title>Devboard</title><rect width="512" height="512" rx="112"'),
)
for (const s of [180, 192, 512]) writeFileSync(new URL(`icon-${s}.png`, out), png(icon, s))

// [width, height] in points at 2x: every iPad since 2017
export const SCREENS = [
  [1024, 1366],
  [1032, 1376],
  [834, 1194],
  [834, 1210],
  [834, 1112],
  [820, 1180],
  [810, 1080],
  [744, 1133],
  [768, 1024],
]
const launch = (w, h, dark) => {
  const m = 120
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${dark ? '#121212' : '#ffffff'}"/>
    <svg x="${(w - m) / 2}" y="${(h - m) / 2}" width="${m}" height="${m}" viewBox="130 80 262 352">${dark ? sheet('#2b2738', '#4b4366', '#c9bdf0') : sheet('#ece7f6', '#cfc6e4', '#6a5a93')}</svg></svg>`
}
if (process.argv[1] === new URL(import.meta.url).pathname)
  for (const [a, b] of SCREENS)
    for (const [w, h] of [
      [a, b],
      [b, a],
    ])
      for (const look of ['light', 'dark'])
        writeFileSync(new URL(`launch-${w}x${h}-${look}.png`, out), png(launch(w, h, look === 'dark'), w * 2))
