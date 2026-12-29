#!/usr/bin/env node
// Can the boards come back from their backup alone? Clones the backup into a throwaway folder, starts a server on
// it and reads every page, image and video through it. Then says what the live folder has that the backup lacks.
// Reads only: the live boards and the backup stay as they are. `npm run test:restore [-- <git url>]`
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runFolder } from './test-run.mjs'

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const live = path.resolve(app, '../projects')
const root = runFolder()
const projects = path.join(root, 'projects')
const port = Number(process.env.PORT || 39500 + Math.floor(Math.random() * 400))
const base = `http://127.0.0.1:${port}`
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }).trim()

const from = process.argv[2] ?? git(live, 'remote', 'get-url', 'origin')
const began = Date.now()
git(root, 'clone', '-q', from, projects)
const at = git(projects, 'log', '-1', '--format=%h %cI')
console.log(`backup ${at}, cloned in ${((Date.now() - began) / 1000).toFixed(1)} s`)

// what the files say, read without the server
const STATE = 'canvas-state-v1.json'
const files = fs.readdirSync(projects, { recursive: true }).filter(f => !f.startsWith('.git'))
const saved = files.filter(f => path.basename(f) === STATE).map(f => path.dirname(f).normalize('NFC'))
assert.ok(saved.length > 0, 'the backup holds no page')

const child = spawn(process.execPath, [path.join(app, 'dist/server.js')], {
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    LOG_LEVEL: 'error',
    EXCALIDRAW_PROJECTS_DIR: projects,
    EXCALIDRAW_CURRENT_FILE: path.join(root, 'current'),
  },
  stdio: 'inherit',
})
const json = async (url, init) => {
  const r = await fetch(base + url, init)
  assert.equal(r.status, 200, `${url}: ${r.status}`)
  return r.json()
}
const tab = { 'content-type': 'application/json', 'x-devboard-tab': '1' }
try {
  for (let i = 0; ; i++) {
    const up = await fetch(`${base}/health`).then(
      r => r.ok,
      () => false,
    )
    if (up) break
    assert.ok(i < 300 && child.exitCode === null, 'the server did not start on the backup')
    await new Promise(r => setTimeout(r, 100))
  }
  const { nodes } = await json('/api/tree')
  const pages = nodes.filter(n => n.kind === 'page')
  assert.deepEqual(pages.map(n => n.path).sort(), saved.sort(), 'pages on the server and in the backup differ')

  let elements = 0
  let images = 0
  const media = new Set()
  for (const n of pages) {
    const want = JSON.parse(fs.readFileSync(path.join(projects, n.path, STATE), 'utf8'))
    // a page loads only when each of its images has the bytes its checksum names (canvas-persistence.ts)
    const got = await json('/api/projects/scene', {
      method: 'POST',
      headers: tab,
      body: JSON.stringify({ page: n.id, have: {} }),
    })
    assert.deepEqual(got.changed.map(e => e.id).sort(), want.elements.map(e => e.id).sort(), n.path)
    elements += got.changed.length
    images += got.fileIds.length
    for (const [, sha] of JSON.stringify(want.elements).matchAll(/\/media\/([0-9a-f]{64})/g)) media.add(sha)
  }
  for (const sha of media) {
    const r = await fetch(`${base}/media/${sha}.mp4`)
    assert.equal(r.status, 200, `video ${sha}`)
    const bytes = Buffer.from(await r.arrayBuffer())
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha, `video ${sha} has other bytes`)
  }
  console.log(
    `restored: ${pages.length} pages, ${nodes.length - pages.length} notebooks, ${elements} elements, ` +
      `${images} images, ${media.size} videos`,
  )
} finally {
  child.kill('SIGKILL')
}

// read as files, never through git: `git status` would write its index beside a running server
const lacks = fs
  .readdirSync(live, { recursive: true })
  .filter(f => !/^\.git(\/|$)|(^|\/)(thumb\.png|\.DS_Store|canvas-state\.lock(\/.*)?|\.tmp-.*)$/.test(f))
  .filter(f => fs.statSync(path.join(live, f), { throwIfNoEntry: false })?.isFile())
  .filter(f => {
    const copy = path.join(projects, f)
    return !fs.existsSync(copy) || !fs.readFileSync(copy).equals(fs.readFileSync(path.join(live, f)))
  })
console.log(
  lacks.length ? `newer on this Mac (${lacks.length}):\n  ${lacks.join('\n  ')}` : 'nothing newer on this Mac',
)
