#!/usr/bin/env node
// Drawn shapes, as an agent uses them: one id to add, move, relabel, copy and delete, before and after a tab
// has opened the board. Runs dist/ on a throwaway folder, through the CLI.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const root = fs.mkdtempSync(path.join(tmpdir(), 'devboard-shapes-'))
const port = Number(process.env.PORT || 37600 + Math.floor(Math.random() * 900))
const base = `http://127.0.0.1:${port}`
fs.mkdirSync(path.join(root, 'projects/main'), { recursive: true })
fs.writeFileSync(path.join(root, 'current'), 'main')
const { prepareScene } = await import(path.join(app, 'dist/core/render/excalidraw-node/index.js'))
const { INK, partsOf, SHAPE_NAMES } = await import(path.join(app, 'dist/core/shapes.js'))

const server = spawn(process.execPath, [path.join(app, 'dist/server.js')], {
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    LOG_LEVEL: 'silent',
    EXCALIDRAW_PROJECTS_DIR: path.join(root, 'projects'),
    EXCALIDRAW_CURRENT_FILE: path.join(root, 'current'),
  },
  stdio: 'inherit',
})
const run = promisify(execFile)
const cli = async (...args) => {
  const { stdout } = await run(process.execPath, [path.join(app, 'dist/bin.js'), ...args], {
    env: {
      ...process.env,
      EXPRESS_SERVER_URL: base,
      EXCALIDRAW_NO_AUTOSTART: '1',
      DRAW_BOARD: 'main',
      LOG_LEVEL: 'silent',
    },
  })
  return stdout
}
const patch = async body => {
  const file = path.join(root, 'patch.json')
  fs.writeFileSync(file, JSON.stringify(body))
  return JSON.parse(await cli('apply', file))
}
const tab = { 'content-type': 'application/json', 'x-devboard-tab': '1', 'x-canvas-project': 'main' }
const all = async () => (await (await fetch(`${base}/api/elements`, { headers: tab })).json()).elements
const get = async id => (await all()).find(e => e.id === id)
const linesOf = async id => {
  const scene = await all()
  return partsOf(
    scene.find(e => e.id === id),
    scene,
  )
}
// What a tab does: turn shorthand into real elements and send back what changed.
const openInTab = async () => {
  const scene = (await prepareScene(await all())).map(e => ({ ...e, label: undefined, version: (e.version ?? 1) + 1 }))
  const r = await fetch(`${base}/api/elements/push`, {
    method: 'POST',
    headers: tab,
    body: JSON.stringify({ elements: scene }),
  })
  assert.equal((await r.json()).rejected.length, 0)
}
const middle = e => [e.x + e.width / 2, e.y + e.height / 2]
const near = (a, b, by = 1.5) => assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`)

const tests = {
  'an unfinished element takes the house style, a finished one keeps its own': async () => {
    await patch([
      { id: 'plain', type: 'rectangle', x: 0, y: 900, width: 160, height: 80, text: 'Plain' },
      { id: 'loud', type: 'rectangle', x: 300, y: 900, width: 160, height: 80, strokeColor: '#e03131', strokeWidth: 4 },
      { id: 'words', type: 'text', x: 0, y: 1040, text: 'Words' },
    ])
    const [plain, loud, words] = [await get('plain'), await get('loud'), await get('words')]
    assert.deepEqual([plain.strokeColor, plain.strokeWidth, plain.label.fontFamily], [INK, 1, 8])
    assert.deepEqual([loud.strokeColor, loud.strokeWidth], ['#e03131', 4])
    assert.deepEqual([words.strokeColor, words.fontFamily, words.fontSize], [INK, 8, 20])
    await cli('delete', 'plain', 'loud', 'words')
  },
  'every shape draws, and answers as one element': async () => {
    const made = await patch(
      SHAPE_NAMES.map((shape, i) => ({
        id: `k-${shape}`,
        shape,
        x: (i % 6) * 300,
        y: 2000 + Math.floor(i / 6) * 320,
        text: shape,
      })),
    )
    assert.equal(made.created, SHAPE_NAMES.length)
    const text = await cli('describe')
    for (const shape of SHAPE_NAMES) assert.match(text, new RegExp(`\\[k-${shape}\\] ${shape} .*label: "${shape}"`))
    assert.match(text, new RegExp(`Total elements: ${SHAPE_NAMES.length}\\b`))
    await cli('delete', ...SHAPE_NAMES.map(s => `k-${s}`))
    assert.equal((await all()).length, 0, 'a deleted shape leaves nothing')
  },
  'arrows bind to a shape, keep their middle points, and follow it': async () => {
    await patch([
      { id: 'api', shape: 'service', x: 0, y: 0, text: 'API' },
      { id: 's3', shape: 'bucket', x: 500, y: 0, text: 'Photos' },
      { id: 'put', type: 'arrow', x: 0, y: 0, startElementId: 'api', endElementId: 's3', text: 'PUT' },
      {
        id: 'round',
        type: 'arrow',
        x: 0,
        y: 0,
        points: [
          [0, 0],
          [340, -120],
          [0, 0],
        ],
        startElementId: 'api',
        endElementId: 's3',
      },
    ])
    const round = await get('round')
    assert.equal(round.points.length, 3)
    near(round.x + round.points[1][0], 340)
    near(round.y + round.points[1][1], -120)
    assert.equal(round.roundness.type, 2, 'an arrow round something is curved')
    const before = await get('put')
    await cli('update', 's3', '--set', '{"y": 300}')
    const after = await get('put')
    assert.ok(after.points.at(-1)[1] > before.points.at(-1)[1] + 100)
  },
  'one edit moves the lines and the words with it': async () => {
    for (const opened of [false, true]) {
      if (opened) await openInTab()
      const [was, lines] = [await get('s3'), await linesOf('s3')]
      await cli('update', 's3', '--set', JSON.stringify({ x: was.x + 60, text: opened ? 'After' : 'Before' }))
      const now = await linesOf('s3')
      for (const l of lines) near(now.find(n => n.id === l.id).x, l.x + 60)
      const body = await get('s3')
      const [cx, cy] = middle(body)
      const label = (await prepareScene(await all())).find(e => e.containerId === 's3')
      assert.equal(label.text, opened ? 'After' : 'Before')
      near(middle(label)[0], cx)
      near(middle(label)[1], cy)
      assert.match(await cli('describe'), new RegExp(`\\[s3\\] bucket .*label: "${label.text}"`))
    }
    assert.equal((await all()).filter(e => e.containerId === 's3').length, 1, 'one label, not two')
  },
  'longer words widen a shape; colour goes to its lines': async () => {
    await cli('update', 's3', '--set', '{"text": "Photos and their small copies", "strokeColor": "#1971c2"}')
    const body = await get('s3')
    const label = (await all()).find(e => e.containerId === 's3')
    assert.ok(body.width > label.width + 40)
    assert.equal(body.opacity, 0, 'the box behind the lines never shows')
    assert.equal(label.strokeColor, '#1971c2')
    for (const l of await linesOf('s3')) assert.equal(l.strokeColor, '#1971c2')
  },
  'a copy is a whole shape with its own id': async () => {
    const r = JSON.parse(await cli('arrange', 'duplicate', '--ids', 's3', '--offset', '0,400'))
    const copy = (await all()).find(e => e.customData?.shape === 'bucket' && e.id !== 's3')
    assert.ok(copy, JSON.stringify(r))
    assert.equal((await linesOf(copy.id)).length, (await linesOf('s3')).length)
    assert.equal(copy.label.text, 'Photos and their small copies')
    await cli('delete', copy.id)
  },
  'a copy made on the iPad is a shape of its own': async () => {
    // Excalidraw's own copy: new ids, one new group, everything else the same
    await openInTab()
    const made = [await get('s3'), ...(await linesOf('s3'))].map((e, i) => ({
      ...e,
      id: `c${i}`,
      groupIds: ['g2'],
      y: e.y + 500,
      boundElements: null,
    }))
    await fetch(`${base}/api/elements/push`, { method: 'POST', headers: tab, body: JSON.stringify({ elements: made }) })
    const theirs = await linesOf('s3')
    await cli('update', 'c0', '--set', JSON.stringify({ x: made[0].x + 90 }))
    assert.deepEqual(await linesOf('s3'), theirs, 'the first one stays')
    const mine = await linesOf('c0')
    assert.deepEqual(
      mine.map(e => e.id),
      made.slice(1).map(e => e.id),
      'its own lines, none twice',
    )
    near(mine[0].x, made[1].x + 90)
    await cli('delete', 'c0')
    assert.equal((await linesOf('s3')).length, theirs.length)
    assert.equal((await all()).filter(e => /^c\d$/.test(e.id)).length, 0)
  },
  'a line of a shape is not edited alone; a shape is changed by adding it again': async () => {
    await assert.rejects(cli('update', 's3~1', '--set', '{"x": 0}'), /line of/)
    const old = await get('s3')
    await patch([{ id: 's3', shape: 'database', x: 500, y: 300, text: 'Photo rows' }])
    const now = await get('s3')
    assert.equal(now.customData.shape, 'database')
    assert.ok(now.version > old.version, 'a tab takes the newer one')
    assert.equal((await all()).filter(e => e.containerId === 's3').length, 0, 'the old label is gone')
    assert.equal((await linesOf('s3')).length, 4)
  },
  'an exported file holds real elements': async () => {
    const file = JSON.parse(await cli('export'))
    const label = file.elements.find(e => e.containerId === 's3')
    assert.deepEqual([label.text, label.strokeColor, label.fontFamily], ['Photo rows', INK, 8])
  },
}

let failed = 0
try {
  for (let i = 0; i < 300; i++) {
    if (
      await fetch(`${base}/health`).then(
        r => r.ok,
        () => false,
      )
    )
      break
    await new Promise(r => setTimeout(r, 100))
  }
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test()
      console.log(`ok    ${name}`)
    } catch (error) {
      failed++
      console.log(`FAIL  ${name}\n      ${error.stack?.split('\n').slice(0, 6).join('\n      ')}`)
    }
  }
} finally {
  server.kill('SIGTERM')
  fs.rmSync(root, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
