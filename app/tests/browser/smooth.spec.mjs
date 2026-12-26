import { randomUUID as uuid } from 'node:crypto'
import { expect, test } from '@playwright/test'

// The page answers while the app works behind it: pictures of big pages, and the sync of a big notebook.
const strokes = many =>
  Array.from({ length: many }, (_, i) => ({
    id: `s${i}`,
    type: 'freedraw',
    x: (i % 60) * 24,
    y: Math.floor(i / 60) * 34,
    width: 24,
    height: 24,
    strokeColor: '#1e1e1e',
    strokeWidth: 0.5,
    points: Array.from({ length: 28 }, (_, k) => [k * 0.8, Math.sin(k / 3 + i) * 11 + 12]),
    pressures: Array(28).fill(0.5),
    simulatePressure: false,
  }))
/** A notebook with this many pages, the first one open. */
async function book(page, request, many, elements) {
  const id = uuid()
  const pages = Array.from({ length: many }, () => uuid())
  const ops = [
    { op: uuid(), do: 'create', id, kind: 'notebook', name: `Book ${id.slice(0, 6)}`, parent: null },
    ...pages.map((p, i) => ({ op: uuid(), do: 'create', id: p, kind: 'page', name: `P${i}`, parent: id, created: i })),
  ]
  const made = await (await request.post('/api/tree/ops', { data: { ops } })).json()
  expect(made.results.every(r => r.ok)).toBeTruthy()
  for (const p of pages) await put(request, p, elements)
  await page.goto(`/#page=${pages[0]}`)
  await expect(page.locator('.save-state')).toHaveAttribute('aria-label', 'Saved')
  return pages
}
const put = async (request, board, elements) =>
  expect(
    (await request.post('/api/elements/batch', { headers: { 'x-canvas-project': board }, data: { elements } })).ok(),
  ).toBeTruthy()

/** The shapes in this device's copy of a page. */
const kept = (page, id) =>
  page.evaluate(
    id =>
      new Promise(done => {
        const open = indexedDB.open('excalidraw-canvas')
        open.onsuccess = () => {
          const one = open.result.transaction('kv').objectStore('kv').getAll(`page:${id}`)
          one.onsuccess = () => done(one.result[0]?.elements.map(e => e.id) ?? [])
        }
      }),
    id,
  )
/** `window.reads`: each copy of a page that is read from this device. */
const countReads = page =>
  page.addInitScript(() => {
    window.reads = []
    const get = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (key) {
      if (String(key).startsWith('page:')) window.reads.push(String(key).slice(5))
      return get.call(this, key)
    }
  })

test('the page answers while the picture of a big page is drawn', async ({ page, request, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can slow its CPU')
  await page.addInitScript(() => {
    window.waits = []
    let then = performance.now()
    setInterval(() => {
      const now = performance.now()
      window.waits.push(now - then)
      then = now
    }, 4)
  })
  await book(page, request, 1, strokes(3000))
  const drawn = () =>
    page.evaluate(
      () =>
        new Promise(done => {
          const real = HTMLCanvasElement.prototype.toBlob
          window.waits = []
          HTMLCanvasElement.prototype.toBlob = function (...args) {
            HTMLCanvasElement.prototype.toBlob = real
            setTimeout(() => done(Math.max(...window.waits)), 20) // after the task that drew it
            return real.apply(this, args)
          }
        }),
    )
  await page.waitForTimeout(2500) // the first sync draws its own picture
  await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.keyboard.press('p')
  await page.mouse.move(600, 500)
  await page.mouse.down()
  await page.mouse.move(700, 540, { steps: 5 })
  await page.mouse.up()
  expect(await drawn()).toBeLessThan(900)
})

test('news of one page does not read every page of this device again', async ({ page, request }) => {
  await countReads(page)
  const pages = await book(page, request, 16, strokes(3))
  for (const p of pages) await expect.poll(() => kept(page, p)).toHaveLength(3)
  // the first sync is done: its last work is the pictures
  let reads = -1
  await expect(async () => {
    const before = reads
    reads = await page.evaluate(() => window.reads.length)
    expect(reads).toBe(before)
  }).toPass({ intervals: [1000] })
  await page.evaluate(() => {
    window.reads = []
  })
  const news = pages.at(-1)
  await put(request, news, [{ id: 'news', type: 'rectangle', x: 0, y: 200, width: 90, height: 40 }])
  await expect.poll(() => kept(page, news)).toContain('news') // it came down
  const read = new Set(await page.evaluate(() => window.reads))
  expect(pages.filter(p => read.has(p)).length).toBeLessThan(4) // of 16
})

test('the page opens before the icon library is read', async ({ page, request }) => {
  await page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (key) {
      // once the page is up; reading and unpacking some megabytes would hold it back
      if (key === 'excalidraw-canvas-library')
        window.libraryRead ??= performance.getEntriesByName('devboard:scene').length ? 'after' : 'before'
      return get.call(this, key)
    }
  })
  await book(page, request, 1, strokes(3))
  await page.reload()
  await expect.poll(() => page.evaluate(() => window.libraryRead)).toBe('after')
})

test('the next page is in memory before he turns to it', async ({ page, request }) => {
  await countReads(page)
  const pages = await book(page, request, 16, strokes(3))
  for (const p of pages) await expect.poll(() => kept(page, p)).toHaveLength(3)
  await page.reload()
  await expect(page.locator('.save-state')).toHaveAttribute('aria-label', 'Saved')
  await expect.poll(() => page.evaluate(() => window.reads)).toContain(pages[1])
  await page.waitForTimeout(2500) // the sync looks at every page; it must not push this one out
  await page.evaluate(() => {
    window.reads = []
  })
  await page.getByRole('button', { name: 'Page after' }).click()
  await expect(page).toHaveURL(new RegExp(pages[1]))
  expect(await page.evaluate(() => window.reads)).not.toContain(pages[1])
})

test('the picture of a big page has every shape in its place', async ({ page, request }) => {
  const corner = (id, x, y, color) => ({
    id,
    type: 'rectangle',
    x,
    y,
    width: 300,
    height: 300,
    strokeColor: color,
    backgroundColor: color,
    fillStyle: 'solid',
    roughness: 0,
  })
  // the first and the last shape drawn, at two corners, and a crowd between them
  const crowd = strokes(200).map(s => ({ ...s, x: s.x + 400, y: s.y + 500 }))
  const [id] = await book(page, request, 1, [
    corner('first', 0, 0, '#ff0000'),
    ...crowd,
    corner('last', 2100, 1500, '#0000ff'),
  ])
  /** The colors in the middle of each quarter-corner of the kept picture. */
  const colors = () =>
    page.evaluate(
      id =>
        new Promise(done => {
          const open = indexedDB.open('excalidraw-canvas')
          open.onsuccess = () => {
            const get = open.result.transaction('kv').objectStore('kv').get(`thumb:${id}`)
            get.onsuccess = async () => {
              if (!get.result) return done(null)
              const map = await createImageBitmap(new Blob([get.result.png]))
              const c = document.createElement('canvas').getContext('2d')
              Object.assign(c.canvas, { width: map.width, height: map.height })
              c.drawImage(map, 0, 0)
              const at = (x, y) => [...c.getImageData(x * map.width, y * map.height, 1, 1).data.slice(0, 3)].join()
              done([at(0.06, 0.08), at(0.94, 0.92), at(0.94, 0.08)])
            }
          }
        }),
      id,
    )
  await expect.poll(colors, { timeout: 20000 }).toEqual(['255,0,0', '0,0,255', '255,255,255'])
})

test('edits of other pages come down while he keeps drawing', async ({ page, request }) => {
  const pages = await book(page, request, 3, strokes(120))
  for (const p of pages) await expect.poll(() => kept(page, p)).toHaveLength(120)
  await page.keyboard.press('p')
  let busy = true
  const drawing = (async () => {
    while (busy) {
      await page.mouse.move(600, 500)
      await page.mouse.down()
      await page.mouse.move(660, 520, { steps: 3 })
      await page.mouse.up()
      await page.waitForTimeout(150)
    }
  })()
  try {
    // the first news asks for a new picture, which waits until he rests; the second must not wait with it
    for (const [i, p] of [pages[1], pages[2]].entries()) {
      await put(request, p, [{ id: `news${i}`, type: 'rectangle', x: 0, y: 200, width: 90, height: 40 }])
      await expect.poll(() => kept(page, p)).toContain(`news${i}`)
    }
  } finally {
    busy = false
    await drawing
  }
})
