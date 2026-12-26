import { expect, test } from '@playwright/test'
import { extractPngScene } from '../../dist/core/png-scene.js'
import { drawn, frameScene, mixedScene, pixelFile, take } from './fixtures.mjs'

const saveState = page => page.locator('.save-state')
const saved = page => expect(saveState(page)).toHaveAttribute('aria-label', 'Saved')
const failed = page => expect(saveState(page)).toHaveAttribute('aria-label', 'Not saved to the Mac')

async function serverScene(request) {
  const response = await request.get('/api/elements')
  expect(response.ok()).toBeTruthy()
  return (await response.json()).elements
}

async function seed(request, elements) {
  // an image is refused before its file is there
  if (elements.some(e => e.fileId === pixelFile.id)) {
    expect((await request.post('/api/files', { data: [pixelFile] })).ok()).toBeTruthy()
  }
  const response = await request.post('/api/elements/sync', { data: { elements } })
  expect(response.ok()).toBeTruthy()
}

/** The page open, its scene back from the server and on the canvas. */
async function open(page, load = () => page.goto('/')) {
  const loaded = page.waitForResponse(r => r.url().endsWith('/api/projects/scene') && r.ok())
  await load()
  await loaded
  await drawn(page)
  await saved(page)
}
const reopen = page => open(page, () => page.reload())

/** The shapes of the tab's own copy of the page, as it keeps them on the device. */
const onDevice = page =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const db = indexedDB.open('excalidraw-canvas', 1)
        db.onerror = () => reject(db.error)
        db.onsuccess = () => {
          const kv = db.result.transaction('kv').objectStore('kv')
          const copy = kv.get(`page:${localStorage.getItem('devboard-page')}`) // other tests leave pages too
          copy.onsuccess = () => resolve((copy.result?.elements ?? []).filter(e => !e.isDeleted))
        }
      }),
  )
const holds = (page, count) => expect.poll(async () => (await onDevice(page)).length).toBe(count)

/** Move every shape there and back, so the tab writes its whole scene to the server. */
async function writeBack(page, request) {
  const before = new Map((await serverScene(request)).map(e => [e.id, e.version ?? 0]))
  await page.mouse.click(850, 650) // keyboard shortcuts are scoped to the editor
  await page.keyboard.press('v')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await expect
    .poll(async () => (await serverScene(request)).filter(e => (e.version ?? 0) <= (before.get(e.id) ?? 0)))
    .toEqual([])
  await page.keyboard.press('Escape')
  await saved(page)
  return serverScene(request)
}

/** The tab's requests that save shapes. */
function watchWrites(page) {
  const writes = []
  page.on('request', r => {
    if (r.method() === 'POST' && /\/api\/elements\/(push|sync)$/.test(r.url())) writes.push(r)
  })
  return writes
}

async function drag(page, from, to) {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps: 5 })
  await page.mouse.up()
}

/** A file let go over the canvas, as a drag from another app ends. */
const drop = (page, data, name) =>
  page.evaluate(
    ([data, name]) => {
      const bytes = Uint8Array.from(atob(data), character => character.charCodeAt(0))
      const transfer = new DataTransfer()
      transfer.items.add(new File([bytes], name, { type: 'image/png' }))
      const target = document.querySelector('canvas.interactive')
      for (const type of ['dragenter', 'dragover', 'drop']) {
        target.dispatchEvent(
          new DragEvent(type, { bubbles: true, cancelable: true, clientX: 500, clientY: 400, dataTransfer: transfer }),
        )
      }
    },
    [data, name],
  )

function expectFrame(elements) {
  expect(elements.find(e => e.id === 'frame-repro-1')).toMatchObject({
    type: 'frame',
    name: 'repro-frame',
    x: 0,
    y: 0,
    width: 400,
    height: 300,
  })
  for (const id of ['text-repro-1', 'text-repro-2']) {
    expect(elements.find(e => e.id === id)).toMatchObject({ type: 'text', frameId: 'frame-repro-1' })
  }
}

// Use the real backend except where a specific corrupt/delayed wire message is
// injected. No Excalidraw mocks or production-only test API are involved.
async function interceptSocket(page) {
  let client
  let upstream
  await page.routeWebSocket('**', socket => {
    client = socket
    upstream = socket.connectToServer()
    upstream.onMessage(message => socket.send(message))
  })
  return {
    send: message => client.send(JSON.stringify(message)),
    reconnect: () => {
      upstream.close()
      client.close({ code: 1012, reason: 'test reconnect' })
    },
  }
}

test.beforeEach(async ({ request }) => {
  await seed(request, [])
})

test('native frame survives loading, repeated reload and writing back', async ({ page, request }) => {
  await seed(request, frameScene())
  await open(page)
  for (let i = 0; i < 3; i++) {
    await expect(page.getByText('repro-frame', { exact: true })).toBeVisible()
    const scene = await writeBack(page, request)
    expect(scene).toHaveLength(3)
    expectFrame(scene)
    if (i < 2) await reopen(page)
  }
})

test('a frame drawn with the UI survives saving, reload and another edit', async ({ page, request }) => {
  await open(page)
  await page.mouse.click(850, 650) // keyboard shortcuts are scoped to the editor
  await page.keyboard.press('f')
  await drag(page, [350, 250], [750, 550])
  const made = async type => (await serverScene(request)).find(e => e.type === type)
  await expect.poll(() => made('frame')).toBeDefined()
  await saved(page)
  const frame = await made('frame')
  await reopen(page)
  await take(page, 'Box')
  await drag(page, [450, 350], [550, 450])
  await expect.poll(async () => (await made('rectangle'))?.frameId).toBe(frame.id)
  expect(await made('frame')).toMatchObject({ x: frame.x, y: frame.y, width: frame.width, height: frame.height })
})

// Excalidraw's fonts come from a CDN. Delay them, as a slow network would, so
// text reaches the tab before its font does.
async function slowFonts(page) {
  await page.route(/\.(woff2|ttf)(\?.*)?$/, async route => {
    await new Promise(resolve => setTimeout(resolve, 1500))
    await route.continue()
  })
}

const fontCases = [
  { id: 'hand', type: 'text', x: 100, y: 100, text: 'Hello fonts', fontSize: 28 },
  { id: 'centre', type: 'text', x: 100, y: 160, text: 'Centred text', textAlign: 'center', fontSize: 28 },
  { id: 'code', type: 'text', x: 100, y: 220, text: 'code()', fontFamily: '3', fontSize: 28 },
  { id: 'auto-box', type: 'rectangle', x: 400, y: 100, label: { text: 'Agent label' } },
]

async function expectMeasuredWithRealFonts(page) {
  // Width each text needs with whatever font the browser ended up with
  const expected = await page.evaluate(async () => {
    await document.fonts.ready
    const ctx = document.createElement('canvas').getContext('2d')
    const width = (family, text) => {
      ctx.font = `28px ${family}, Segoe UI Emoji`
      return ctx.measureText(text).width
    }
    return {
      hand: width('Excalifont', 'Hello fonts'),
      centre: width('Excalifont', 'Centred text'),
      code: width('Cascadia', 'code()'),
    }
  })
  await expect(async () => {
    const scene = await onDevice(page)
    for (const [id, width] of Object.entries(expected)) {
      const element = scene.find(e => e.id === id)
      expect(Math.abs(element.width - width), `${id} width`).toBeLessThan(1)
      expect(element.x, `${id} keeps its x`).toBe(100)
    }
    // A shape sized from its label fits the label on one line
    const box = scene.find(e => e.id === 'auto-box')
    const label = scene.find(e => e.type === 'text' && e.containerId === 'auto-box')
    expect(label.text).toBe('Agent label')
    expect(box.width).toBeGreaterThan(label.width)
  }).toPass()
}

test('text in the first scene is measured with its real font', async ({ page, request }) => {
  await seed(request, [])
  expect((await request.post('/api/elements/batch', { data: { elements: fontCases } })).ok()).toBeTruthy()
  await slowFonts(page)
  await open(page)
  await expectMeasuredWithRealFonts(page)
})

test('text an agent adds to an open tab is measured with its real font', async ({ page, request }) => {
  await seed(request, [])
  await slowFonts(page)
  await open(page)
  expect((await request.post('/api/elements/batch', { data: { elements: fontCases } })).ok()).toBeTruthy()
  await expect.poll(async () => page.evaluate(() => document.querySelectorAll('canvas').length)).toBeGreaterThan(0)
  await expectMeasuredWithRealFonts(page)
})

test('a shape sized from its label is saved with that size', async ({ page, request }) => {
  await open(page)
  expect((await request.post('/api/elements/batch', { data: { elements: fontCases } })).ok()).toBeTruthy()
  // without it, another device sizes the shape anew and wraps the label
  await expect
    .poll(async () => {
      const scene = await serverScene(request)
      const label = scene.find(e => e.containerId === 'auto-box')
      return scene.find(e => e.id === 'auto-box')?.width > label?.width
    })
    .toBe(true)
})

for (const [socket, name] of [
  [true, 'an open tab'],
  [false, 'a tab that misses the update'],
]) {
  test(`an agent's edit made while ${name} sizes a new shape is kept`, async ({ page, request }) => {
    await seed(request, [{ id: 'box', type: 'rectangle', x: 100, y: 100, version: 1, label: { text: 'A long label' } }])
    let release
    const edited = new Promise(resolve => {
      release = resolve
    })
    let held = 0
    await page.route('**/api/elements/push', async route => {
      held++
      await edited
      await route.continue()
    })
    if (!socket) {
      await page.routeWebSocket('**', ws => {
        const server = ws.connectToServer()
        server.onMessage(m => {
          if (JSON.parse(m).type !== 'element_updated') ws.send(m)
        })
      })
    }
    await page.goto('/')
    await expect.poll(() => held).toBeGreaterThan(0)
    const put = await request.put('/api/elements/box', {
      data: { backgroundColor: '#ffc9c9', label: { text: 'Other much longer words' } },
    })
    expect(put.ok()).toBeTruthy()
    release()
    await saved(page)
    await expect
      .poll(async () => {
        const scene = await serverScene(request)
        const box = scene.find(e => e.id === 'box')
        const labels = scene.filter(e => e.containerId === 'box')
        const words = labels.map(e => e.originalText)
        return { colour: box.backgroundColor, words, fits: box.width > labels[0]?.width }
      })
      .toEqual({ colour: '#ffc9c9', words: ['Other much longer words'], fits: true })
  })
}

test('a dropped image uploads its file once and survives reload', async ({ page, request }) => {
  const uploads = []
  page.on('request', r => {
    if (r.url().endsWith('/api/files') && r.method() === 'POST') uploads.push(r.postDataJSON())
  })
  await open(page)
  // A new colour per run gives a new file id: the server keeps files, and a
  // file it already holds is (correctly) not uploaded again
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 40
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = `#${Math.floor(Math.random() * 0xffffff)
      .toString(16)
      .padStart(6, '0')}`
    ctx.fillRect(0, 0, 40, 40)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await drop(page, png, 'square.png')
  const serverImage = async () => (await serverScene(request)).find(e => e.type === 'image')
  await expect.poll(async () => (await serverImage())?.fileId).toBeTruthy()
  const image = await serverImage()
  const stored = (await (await request.get('/api/files')).json()).files
  expect(stored[image.fileId]?.dataURL).toMatch(/^data:image\/png;base64,/)
  expect(uploads.flatMap(u => u.files.map(f => f.id))).toEqual([image.fileId])

  // A later save does not upload it again; after a reload the tab loads it back
  await writeBack(page, request)
  expect(uploads).toHaveLength(1)
  await reopen(page)
  const reloaded = await writeBack(page, request)
  expect(reloaded.find(e => e.id === image.id)).toMatchObject({ type: 'image', fileId: image.fileId })
  expect(uploads).toHaveLength(1)
})

test('reconnect and server incremental updates preserve an existing frame', async ({ page, request }) => {
  await seed(request, frameScene())
  const socket = await interceptSocket(page)
  await open(page)
  socket.reconnect()
  await expect(saveState(page)).toHaveText('Offline')
  await saved(page)
  const created = await request.post('/api/elements', {
    data: { id: 'server-added', type: 'rectangle', x: 500, y: 350, width: 120, height: 80 },
  })
  expect(created.ok()).toBeTruthy()
  await holds(page, 4)
  expect((await writeBack(page, request)).map(e => e.id)).toContain('server-added')
  expectFrame(await serverScene(request))
})

test('successful Mermaid import and SVG export retain the frame scene', async ({ page, request }) => {
  await seed(request, frameScene())
  await open(page)
  const completion = page.waitForResponse(
    r => r.url().endsWith('/api/elements/push') && r.request().method() === 'POST',
  )
  const imported = await request.post('/api/elements/from-mermaid', {
    data: { mermaidDiagram: 'flowchart LR; A[One]-->B[Two]' },
  })
  expect(imported.ok()).toBeTruthy()
  expect((await completion).ok()).toBeTruthy()
  const scene = await serverScene(request)
  expectFrame(scene)
  expect(scene.length).toBeGreaterThan(3)
  const exported = await request.post('/api/export/image', { data: { format: 'svg' } })
  expect(exported.ok()).toBeTruthy()
  const result = await exported.json()
  expect(result.data).toContain('<svg')
  expect(result.data).toContain('Hello inside frame')
  // Default renderer is headless even with a tab open; the tab path stays
  // available on request and renders the same scene.
  expect(result.renderer).toBe('node')
  const viaTab = await request.post('/api/export/image', { data: { format: 'svg', renderer: 'browser' } })
  expect(viaTab.ok()).toBeTruthy()
  const tabResult = await viaTab.json()
  expect(tabResult.renderer).toBe('browser')
  expect(tabResult.data).toContain('Hello inside frame')
  expectFrame(await serverScene(request))
})

test('image export renders headless with no browser tab', async ({ request }) => {
  await seed(request, mixedScene())

  const png = await request.post('/api/export/image', { data: { format: 'png', scale: 2 } })
  expect(png.ok()).toBeTruthy()
  const pngResult = await png.json()
  expect(pngResult.renderer).toBe('node')
  expect(Buffer.from(pngResult.data, 'base64').subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  expect(pngResult.width).toBeGreaterThan(0)

  const svg = await request.post('/api/export/image', { data: { format: 'svg', frameId: 'frame-repro-1' } })
  expect(svg.ok()).toBeTruthy()
  const svgResult = await svg.json()
  expect(svgResult.renderer).toBe('node')
  expect(svgResult.data).toContain('Hello inside frame')
  expect(svgResult.data).not.toContain('Bound label')
  expect(svgResult.data).toContain('@font-face')

  // Only the explicit browser renderer still needs a tab
  expect((await request.post('/api/export/image', { data: { format: 'svg', renderer: 'browser' } })).status()).toBe(503)
  expect((await request.post('/api/export/image', { data: { format: 'png', scale: 9 } })).status()).toBe(400)
  expect((await request.post('/api/export/image', { data: { format: 'svg', elementIds: ['nope'] } })).status()).toBe(
    404,
  )
})

test('a failed load pauses saving and a successful retry recovers the scene', async ({ page, request }) => {
  await seed(request, frameScene())
  const writes = watchWrites(page)
  await page.route('**/api/projects/scene', route => route.fulfill({ status: 503, json: { success: false } }))
  await page.goto('/')
  await failed(page)
  expect(writes).toHaveLength(0)
  await page.unroute('**/api/projects/scene')
  await page.getByRole('button', { name: 'Try again' }).click()
  await saved(page)
  await holds(page, 3)
  expectFrame(await writeBack(page, request))
})

test('mixed native elements retain stacking order, bindings and shorthand labels', async ({ page, request }) => {
  const original = mixedScene()
  await seed(request, original)
  await open(page)
  await holds(page, original.length + 1)
  const result = await writeBack(page, request)
  expectFrame(result)
  const device = await onDevice(page)
  expect(device.filter(e => original.some(source => source.id === e.id)).map(e => e.id)).toEqual(
    original.map(e => e.id),
  )
  expect(result.find(e => e.id === 'label').containerId).toBe('shape')
  expect(result.find(e => e.id === 'arrow').startBinding.elementId).toBe('shape')
  expect(result.find(e => e.id === 'image').fileId).toBe('pixel')
  expect(result.find(e => e.id === 'freehand').points).toEqual([
    [0, 0],
    [20, 20],
    [40, 0],
  ])
  expect(result.some(e => e.type === 'text' && e.text === 'Agent label' && e.containerId === 'shorthand')).toBeTruthy()
})

for (const [name, badElement] of [
  ['unknown element type', { id: 'bad', type: 'future-element', x: 0, y: 0, width: 100, height: 100 }],
  ['silently filtered tiny frame', { id: 'bad', type: 'frame', x: 0, y: 0, width: 0, height: 0 }],
]) {
  test(`${name} blocks saving, by hand or by Mermaid, without changing server data`, async ({ page, request }) => {
    await seed(request, [...frameScene(), badElement])
    const before = await serverScene(request)
    const writes = watchWrites(page)
    await page.goto('/')
    await failed(page)
    await page.mouse.click(500, 400)
    await page.keyboard.press('Delete')
    await take(page, 'Box')
    await drag(page, [750, 450], [850, 550])
    await request.post('/api/elements/from-mermaid', { data: { mermaidDiagram: 'flowchart LR; A-->B' } })
    await page.waitForTimeout(1600) // cover the actual 1200 ms autosave debounce
    expect(writes).toHaveLength(0)
    expect(await serverScene(request)).toEqual(before)
    await seed(request, frameScene())
    await saved(page)
    await holds(page, 3)
    expectFrame(await writeBack(page, request))
  })
}

test('failed remote restore preserves visible scene and cancels a pending autosave', async ({ page, request }) => {
  await seed(request, frameScene())
  const socket = await interceptSocket(page)
  await open(page)
  await holds(page, 3)
  const before = await serverScene(request)
  const writes = watchWrites(page)
  await take(page, 'Box')
  await drag(page, [750, 450], [850, 550])
  socket.send({ type: 'initial_elements', elements: [...frameScene(), { id: 'broken', type: 'frame', x: null, y: 0 }] })
  await failed(page)
  await expect(page.getByText('repro-frame', { exact: true })).toBeVisible()
  await page.waitForTimeout(1600)
  expect(writes).toHaveLength(0)
  expect(await serverScene(request)).toEqual(before)
})

// Holds each scene load, with the answer the server gave when it was asked.
/** Loads of the open page wait; the sync may fetch the pages other tests left. */
async function holdLoads(page) {
  const pending = []
  let open // it is asked for first
  await page.route('**/api/projects/scene', async route => {
    const asked = route.request().postDataJSON().page
    open ??= asked
    if (asked !== open) return route.continue()
    pending.push({ route, response: await route.fetch() })
  })
  return pending
}

test('an older HTTP success cannot unlock saving after a newer WebSocket failure', async ({ page, request }) => {
  await seed(request, frameScene())
  const socket = await interceptSocket(page)
  const pending = await holdLoads(page)
  await page.goto('/')
  await expect.poll(() => pending.length).toBeGreaterThan(0)
  socket.send({ type: 'initial_elements', elements: [{ id: 'bad', type: 'frame', x: 0, y: 0, width: 0, height: 0 }] })
  await failed(page)
  for (const { route, response } of pending) await route.fulfill({ response })
  await page.waitForTimeout(300)
  await failed(page)
  expectFrame(await serverScene(request))
})

test('a newer empty WebSocket scene wins over an older HTTP scene', async ({ page, request }) => {
  await seed(request, frameScene())
  const socket = await interceptSocket(page)
  const pending = await holdLoads(page)
  await page.goto('/')
  await expect.poll(() => pending.length).toBeGreaterThan(0)
  const asked = pending.length
  await seed(request, [])
  await expect.poll(() => pending.length).toBeGreaterThan(asked) // the overwrite asks again
  socket.send({ type: 'initial_elements', elements: [] })
  await drawn(page)
  for (const { route } of pending) await route.fulfill({ response: pending[0].response }) // all get the old scene
  await saved(page)
  await page.waitForTimeout(300)
  await expect(page.getByText('repro-frame', { exact: true })).toHaveCount(0)
  expect(await serverScene(request)).toEqual([])
})

async function clearPage(page) {
  await page.getByRole('button', { name: /^Page menu for / }).click()
  await page.getByRole('menuitem', { name: 'Clear page' }).click()
}

test('explicit clear succeeds after loading and remains empty on reload', async ({ page, request }) => {
  await seed(request, frameScene())
  await open(page)
  await holds(page, 3)
  await clearPage(page)
  await expect.poll(() => serverScene(request)).toEqual([])
  await saved(page)
  await reopen(page)
  expect(await onDevice(page)).toEqual([])
  expect(await serverScene(request)).toEqual([])
})

test('normal select-all deletion can still autosave an empty scene', async ({ page, request }) => {
  await seed(request, frameScene())
  await open(page)
  await holds(page, 3)
  await page.mouse.click(850, 650)
  await page.keyboard.press('v')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Delete')
  // Excalidraw deletes the selected frame first and selects its remaining
  // children. A second Delete removes those children as well.
  await page.keyboard.press('Delete')
  await expect.poll(() => serverScene(request)).toEqual([])
  await saved(page)
  await reopen(page)
  expect(await onDevice(page)).toEqual([])
})

test('a clear that fails to save leaves the saved scene, and Undo brings the shapes back', async ({
  page,
  request,
}) => {
  await seed(request, frameScene())
  await open(page)
  await holds(page, 3)
  const before = await serverScene(request)
  await page.route('**/api/elements/push', route => route.fulfill({ status: 503, json: { error: 'unavailable' } }))
  const refused = page.waitForResponse(r => r.url().endsWith('/api/elements/push'))
  await clearPage(page)
  await refused
  await failed(page)
  expect(await serverScene(request)).toEqual(before)
  await page.unroute('**/api/elements/push')
  await page.getByRole('button', { name: 'Undo' }).last().click()
  await expect(page.getByText('repro-frame', { exact: true })).toBeVisible()
  await saved(page)
  expectFrame(await serverScene(request))
})

/** Requests to `url` wait for `release`; later ones pass. */
async function hold(page, url) {
  const held = []
  let open = false
  await page.route(url, route => (open ? route.continue() : held.push(route)))
  const release = async () => {
    open = true
    for (const route of held) await route.continue()
  }
  return { held, release }
}
const refuse = route => route.fulfill({ status: 503, json: { error: 'unavailable' } })

test('a refused save says so and goes up again with no new edit', async ({ page, request }) => {
  await seed(request, [])
  await open(page)
  await page.route('**/api/elements/push', refuse)
  await take(page, 'Box')
  await drag(page, [300, 300], [450, 400])
  await failed(page)
  await page.unroute('**/api/elements/push')
  await expect.poll(async () => (await serverScene(request)).length).toBe(1)
  await saved(page)
})

test('a refused save of a page that is turned away goes up again too', async ({ page, request }) => {
  await seed(request, [])
  await open(page)
  const first = new URL(page.url()).hash.slice('#page='.length)
  await page.route('**/api/elements/push', refuse)
  await take(page, 'Box')
  await drag(page, [300, 300], [450, 400])
  await failed(page)
  const refused = page.waitForResponse(r => r.url().endsWith('/api/elements/push'))
  await page.getByRole('button', { name: 'New page', exact: true }).first().click()
  await refused
  await expect.poll(() => new URL(page.url()).hash).not.toContain(first)
  await page.waitForTimeout(2500) // the run that follows the turn is refused as well
  await page.unroute('**/api/elements/push')
  const there = async () => {
    const r = await request.get('/api/elements', { headers: { 'x-canvas-project': first } })
    return (await r.json()).elements?.length
  }
  await expect.poll(there, { timeout: 15000 }).toBe(1)
})

test('"Saved" waits for the page to be on the canvas', async ({ page, request }) => {
  await seed(request, frameScene())
  await page.addInitScript(() => {
    const look = () => {
      const label = document.querySelector('.save-state')?.getAttribute('aria-label')
      if (performance.getEntriesByName('devboard:scene').length) return
      if (label === 'Saved') window.savedEarly = true
      requestAnimationFrame(look)
    }
    look()
  })
  const loads = await hold(page, '**/api/projects/scene')
  await page.goto('/')
  await expect.poll(() => loads.held.length).toBeGreaterThan(0)
  await expect(saveState(page)).toHaveAttribute('aria-label', 'Syncing')
  await loads.release()
  await drawn(page)
  await saved(page)
  expect(await page.evaluate(() => window.savedEarly)).toBeUndefined()
})

test('a shape drawn while an image of the page comes in stays', async ({ page, request }) => {
  // the file is there first: one that comes while the tab is open arrives over its socket
  await seed(request, mixedScene())
  await seed(request, frameScene())
  await open(page)
  const images = await hold(page, `**/api/files/${pixelFile.id}*`)
  expect((await request.post('/api/elements/sync', { data: { elements: mixedScene() } })).ok()).toBeTruthy()
  await expect.poll(() => images.held.length).toBeGreaterThan(0)
  await take(page, 'Box')
  await drag(page, [900, 500], [1000, 600])
  await images.release()
  const boxes = async () => (await serverScene(request)).filter(e => e.type === 'rectangle').length
  await expect.poll(boxes).toBe(mixedScene().filter(e => e.type === 'rectangle').length + 1)
  await saved(page)
})

function expectEditableMixedScene(elements) {
  expect(elements).toHaveLength(mixedScene().length + 1) // shorthand expands to a bound label
  expect(elements.map(e => e.id)).toEqual(expect.arrayContaining(mixedScene().map(e => e.id)))
  expectFrame(elements)
  expect(elements.find(e => e.id === 'shape')).toMatchObject({
    type: 'rectangle',
    boundElements: expect.arrayContaining([
      { id: 'label', type: 'text' },
      { id: 'arrow', type: 'arrow' },
    ]),
  })
  expect(elements.find(e => e.id === 'label')).toMatchObject({
    type: 'text',
    text: 'Bound label',
    containerId: 'shape',
  })
  expect(elements.find(e => e.id === 'arrow')).toMatchObject({
    type: 'arrow',
    startBinding: { elementId: 'shape' },
    endBinding: null,
  })
  expect(elements.find(e => e.id === 'freehand')).toMatchObject({
    type: 'freedraw',
    points: [
      [0, 0],
      [20, 20],
      [40, 0],
    ],
  })
  expect(elements.filter(e => e.type === 'image')).toEqual([
    expect.objectContaining({ id: 'image', fileId: pixelFile.id }),
  ])
  const shorthandLabel = elements.find(e => e.type === 'text' && e.containerId === 'shorthand')
  expect(shorthandLabel).toMatchObject({ text: 'Agent label' })
  expect(elements.find(e => e.id === 'shorthand')).toMatchObject({
    type: 'rectangle',
    boundElements: expect.arrayContaining([{ id: shorthandLabel.id, type: 'text' }]),
  })
}

test('browser PNG export embeds native editable metadata and respects frame scope', async ({ page, request }) => {
  await seed(request, mixedScene())
  await open(page)
  // the tab saves the label it made from the shorthand
  await expect.poll(() => serverScene(request)).toHaveLength(mixedScene().length + 1)
  expectEditableMixedScene(await serverScene(request))

  const fullResponse = await request.post('/api/export/image', {
    data: { format: 'png', renderer: 'browser', embedScene: true },
  })
  expect(fullResponse.ok()).toBeTruthy()
  const fullResult = await fullResponse.json()
  expect(fullResult.renderer).toBe('browser')
  const fullScene = JSON.parse(extractPngScene(Buffer.from(fullResult.data, 'base64')))
  expect(fullScene.type).toBe('excalidraw')
  expectEditableMixedScene(fullScene.elements)
  expect(fullScene.files[pixelFile.id]).toMatchObject({ mimeType: pixelFile.mimeType, dataURL: pixelFile.dataURL })

  const frameResponse = await request.post('/api/export/image', {
    data: { format: 'png', renderer: 'browser', embedScene: true, frameId: 'frame-repro-1' },
  })
  expect(frameResponse.ok()).toBeTruthy()
  const frameResult = await frameResponse.json()
  expect(frameResult.renderer).toBe('browser')
  const scopedScene = JSON.parse(extractPngScene(Buffer.from(frameResult.data, 'base64')))
  expect(scopedScene.type).toBe('excalidraw')
  expectFrame(scopedScene.elements)
  expect(scopedScene.elements.map(e => e.id)).toEqual(frameScene().map(e => e.id))

  const childResponse = await request.post('/api/export/image', {
    data: { format: 'png', renderer: 'browser', embedScene: true, elementIds: ['text-repro-1'] },
  })
  expect(childResponse.ok()).toBeTruthy()
  const childScene = JSON.parse(extractPngScene(Buffer.from((await childResponse.json()).data, 'base64')))
  expect(childScene.elements.map(e => e.id)).toEqual(['text-repro-1'])
  expect(childScene.elements[0]).toMatchObject({ text: 'Hello inside frame', frameId: null })
  // Every non-frame fixture element lies outside this frame. Exporting it
  // must not include those editable elements or flatten the frame to an image.
  expectEditableMixedScene(await writeBack(page, request))
})

test('headless embedded PNG opens as an editable native scene through a file drop', async ({ page, request }) => {
  await seed(request, mixedScene())
  // No tab has connected to the canvas server when this PNG is rendered.
  const response = await request.post('/api/export/image', {
    data: { format: 'png', renderer: 'node', embedScene: true },
  })
  expect(response.ok()).toBeTruthy()
  const result = await response.json()
  expect(result.renderer).toBe('node')

  // Remove the source before opening the editor: the imported editable
  // elements must come from the file, not the server's initial scene.
  await seed(request, [])
  await open(page)
  expect(await onDevice(page)).toEqual([])
  await drop(page, result.data, 'editable-scene.png')
  // Embedded-PNG loading is asynchronous. The native frame-name DOM node
  // proves it completed; then the tab saves what it opened.
  await expect(page.getByText('repro-frame', { exact: true })).toBeVisible()
  await expect.poll(() => serverScene(request)).toHaveLength(mixedScene().length + 1)
  expectEditableMixedScene(await serverScene(request))
})
