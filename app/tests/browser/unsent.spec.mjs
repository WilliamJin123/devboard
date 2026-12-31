import { randomUUID as uuid } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { pixelFile, take } from './fixtures.mjs'

// An edit that is not on the Mac yet: what an agent, a delete, a turned page or a refusal does to it.
const PUSH = '**/api/elements/push'
const SCENE = '**/api/projects/scene'
const LONG = { timeout: 20000 }
const refuse = route => route.fulfill({ status: 503, json: { error: 'unavailable' } })
const on = id => ({ headers: { 'x-canvas-project': id } })
const rect = (id, x = 0, more = {}) => ({ id, type: 'rectangle', x, y: 0, width: 120, height: 80, ...more })
const frame = { ...rect('frame'), type: 'frame', name: 'Part', width: 600, height: 400 }

test.describe.configure({ mode: 'parallel', timeout: 60000 }) // one by one in a run; a shard takes its part

const act = async (request, ...list) => {
  const r = await request.post('/api/tree/ops', { data: { ops: list.map(o => ({ op: uuid(), ...o })) } })
  expect((await r.json()).results.every(x => x.ok)).toBeTruthy()
}
/** Pages in a notebook of their own. */
async function book(request, many = 1) {
  const id = uuid()
  const pages = Array.from({ length: many }, () => uuid())
  await act(
    request,
    { do: 'create', id, kind: 'notebook', name: `Unsent ${id.slice(0, 6)}`, parent: null },
    ...pages.map((p, i) => ({ do: 'create', id: p, kind: 'page', name: `P${i}`, parent: id })),
  )
  return { id, pages }
}
const live = async (request, id) => (await (await request.get('/api/tree')).json()).nodes.some(n => n.id === id)
const add = async (request, id, ...elements) =>
  expect((await request.post('/api/elements/batch', { data: { elements }, ...on(id) })).ok()).toBeTruthy()
const clear = async (request, id) => expect((await request.delete('/api/elements/clear', on(id))).ok()).toBeTruthy()
const onMac = async (request, id) => (await (await request.get('/api/elements', on(id))).json()).elements ?? []
const ids = els => els.map(e => e.id).sort()
/** What conflicts.jsonl has for a page. */
const clashes = id => {
  const file = join(process.env.DEVBOARD_TEST_BOARDS, 'projects/.tree/conflicts.jsonl')
  const lines = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : []
  return lines.map(l => JSON.parse(l)).filter(l => l.page === id)
}

/** The shapes in this device's copy of a page. */
const onDevice = (page, id) =>
  page.evaluate(
    key =>
      new Promise((done, fail) => {
        const open = indexedDB.open('excalidraw-canvas', 1)
        open.onerror = () => fail(open.error)
        open.onsuccess = () => {
          const copy = open.result.transaction('kv').objectStore('kv').get(key)
          copy.onsuccess = () => {
            open.result.close()
            done((copy.result?.elements ?? []).filter(e => !e.isDeleted))
          }
        }
      }),
    `page:${id}`,
  )
const has = (page, id, want) => expect.poll(async () => ids(await onDevice(page, id)), LONG).toEqual([...want].sort())
const saved = page => expect(page.locator('.save-state')).toHaveAttribute('aria-label', 'Saved', LONG)
const shown = (page, id) =>
  page.waitForFunction(b => performance.getEntriesByName('devboard:scene').at(-1)?.detail.board === b, id)
/** Close the app with no network: the push it sends as it goes would pass a route by. */
async function leave(page) {
  await page.context().setOffline(true)
  await page.goto('about:blank')
  await page.context().setOffline(false)
}
async function open(page, id) {
  await leave(page)
  await page.goto(`/#page=${id}`)
  await shown(page, id)
}
/** Turn the page in the app, with no load. */
async function turn(page, way, id) {
  await page.getByRole('button', { name: `Page ${way}`, exact: true }).click()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('devboard-page'))).toBe(id)
}
async function draw(page, x = 500, y = 400) {
  await take(page, 'Box')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 90, y + 60, { steps: 4 })
  await page.mouse.up()
}
/** Move every shape on the page this many steps. */
async function nudge(page, steps) {
  await page.mouse.click(1100, 740) // keyboard shortcuts are scoped to the editor
  await page.keyboard.press('v')
  await page.keyboard.press('ControlOrMeta+a')
  for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600) // the copy on this device
}
/** The app's socket; the answer breaks it. */
async function socketOf(page) {
  let sides
  await page.routeWebSocket(/scene=pull/, client => {
    sides = { client, mac: client.connectToServer() }
  })
  return () => {
    sides.mac.close()
    sides.client.close({ code: 1012, reason: 'test' })
  }
}

test('an agent deletes a shape he changed: it stays and goes up; one he only looked at goes', async ({
  page,
  request,
}) => {
  const [id] = (await book(request)).pages
  await add(request, id, rect('mine'))
  await open(page, id)
  await saved(page)
  await page.route(PUSH, refuse)
  await nudge(page, 3)
  await add(request, id, rect('looked', 300))
  await has(page, id, ['looked', 'mine'])
  const { x } = (await onDevice(page, id)).find(e => e.id === 'mine')
  expect(x).not.toBe(0)
  for (const gone of ['mine', 'looked']) await request.delete(`/api/elements/${gone}`, on(id))
  await has(page, id, ['mine'])
  await page.unroute(PUSH)
  await expect.poll(async () => (await onMac(request, id)).map(e => [e.id, e.x]), LONG).toEqual([['mine', x]])
  await saved(page)
  await has(page, id, ['mine'])
})

test('an agent clears the page and draws it again: his unsent work stays, parts he only looked at go', async ({
  page,
  request,
}) => {
  const [id] = (await book(request)).pages
  await add(request, id, rect('mine'))
  await open(page, id)
  await saved(page)
  await page.route(PUSH, refuse)
  await nudge(page, 5)
  await draw(page)
  // the tab sizes this one and writes its label: that is no work of his
  await add(request, id, rect('part', 400, { label: { text: 'A part' } }), rect('old', 600))
  await expect.poll(async () => (await onDevice(page, id)).length).toBe(5)
  const before = await onDevice(page, id)
  const mine = before.find(e => e.id === 'mine')
  const drawn = before.find(e => !['mine', 'part', 'old'].includes(e.id) && e.type !== 'text')
  await clear(request, id)
  await has(page, id, ['mine', drawn.id])
  await add(request, id, rect('mine', 900), rect('new', 700))
  await has(page, id, ['mine', drawn.id, 'new'])
  await page.unroute(PUSH)
  await expect.poll(async () => ids(await onMac(request, id)), LONG).toEqual(['mine', drawn.id, 'new'].sort())
  expect((await onMac(request, id)).find(e => e.id === 'mine').x).toBe(mine.x)
  await expect.poll(() => clashes(id).map(l => [l.lost.x, l.won.x])).toEqual([[900, mine.x]])
  await saved(page)
})

test('a page cleared while the app is away keeps his unsent work, also when its frame is gone', async ({
  page,
  request,
}) => {
  const [id, other] = (await book(request, 2)).pages
  await add(request, id, frame)
  await add(
    request,
    id,
    rect('in-it', 40, { y: 40, frameId: 'frame' }),
    rect('part', 700, { label: { text: 'Words' } }),
  )
  await page.route(PUSH, refuse)
  await open(page, id)
  await expect.poll(async () => (await onDevice(page, id)).length).toBe(4)
  await draw(page, 600, 400)
  await expect.poll(async () => (await onDevice(page, id)).length).toBe(5)
  const drawn = (await onDevice(page, id)).find(e => e.type === 'rectangle' && !['in-it', 'part'].includes(e.id))
  expect(drawn.frameId).toBe('frame')
  await leave(page)
  await clear(request, id)
  // from another page, so the sync does it with no screen; then on the screen
  await open(page, other)
  await has(page, id, [drawn.id])
  await open(page, id)
  await page.waitForTimeout(500)
  await has(page, id, [drawn.id])
  await page.unroute(PUSH)
  await expect.poll(async () => ids(await onMac(request, id)), LONG).toEqual([drawn.id])
  await saved(page)
})

test('his work in a frame survives a clear, and a delete of the frame, on the open page', async ({ page, request }) => {
  const [id] = (await book(request)).pages
  for (const wipe of [() => clear(request, id), () => request.delete('/api/elements/frame', on(id))]) {
    await add(request, id, frame)
    await open(page, id)
    await saved(page)
    const had = (await onDevice(page, id)).filter(e => e.type === 'rectangle').length
    await page.route(PUSH, refuse)
    await draw(page, 600, 400)
    const boxes = async () => (await onDevice(page, id)).filter(e => e.type === 'rectangle')
    await expect.poll(async () => (await boxes()).at(-1)?.frameId).toBe('frame')
    await wipe()
    await expect.poll(async () => (await onDevice(page, id)).filter(e => e.type === 'frame').length).toBe(0)
    await page.unroute(PUSH)
    await expect.poll(async () => (await onMac(request, id)).length, LONG).toBe(had + 1)
    await saved(page)
    await clear(request, id)
    await has(page, id, [])
  }
})

for (const [what, tell] of [
  ['clears the page', (request, id) => clear(request, id)],
  ['adds a shape', (request, id) => add(request, id, rect('new', 300))],
])
  test(`an agent ${what} while his pen is down: the stroke stays whole`, async ({ page, request }) => {
    const [id] = (await book(request)).pages
    await add(request, id, rect('a1'))
    await open(page, id)
    await saved(page)
    await take(page, 'Pen')
    await page.mouse.move(300, 300)
    await page.mouse.down()
    await page.mouse.move(400, 350, { steps: 5 })
    await tell(request, id)
    await page.waitForTimeout(400)
    await page.mouse.move(600, 500, { steps: 10 })
    await page.mouse.up()
    const stroke = async () => (await onMac(request, id)).find(e => e.type === 'freedraw')
    await expect.poll(async () => (await stroke())?.points.length, LONG).toBeGreaterThan(14)
    await saved(page)
    expect((await onDevice(page, id)).find(e => e.type === 'freedraw').width).toBe((await stroke()).width)
  })

test('a clear of the page he turns to does not touch the one still on the screen', async ({ page, request }) => {
  const [a, b] = (await book(request, 2)).pages
  await page.route(SCENE, route => (route.request().postDataJSON().page === b ? refuse(route) : route.continue()))
  await open(page, a)
  await saved(page)
  await page.route(PUSH, refuse)
  await draw(page)
  await expect.poll(async () => (await onDevice(page, a)).length).toBe(1)
  await turn(page, 'after', b)
  await page.waitForTimeout(300)
  await clear(request, b)
  await page.waitForTimeout(700)
  expect(await onDevice(page, a)).toHaveLength(1)
})

test('the page on the screen comes back with its deleted notebook when he drew on it', async ({ page, request }) => {
  const { id: notebook, pages } = await book(request, 2)
  const drop = await socketOf(page)
  await open(page, pages[0])
  await saved(page)
  await page.route(PUSH, refuse)
  await draw(page)
  await expect.poll(async () => (await onDevice(page, pages[0])).length).toBe(1)
  await act(request, { do: 'delete', id: notebook })
  drop() // the page loads again, and is not there
  await expect(page.getByText('did not load')).toBeVisible()
  expect(await live(request, pages[0])).toBe(false)
  await page.unroute(PUSH)
  await expect.poll(() => live(request, pages[0]), LONG).toBe(true)
  await saved(page)
  expect(await onMac(request, pages[0])).toHaveLength(1)
  expect(await live(request, pages[1])).toBe(true)
  // and it hears of edits again
  await add(request, pages[0], rect('later'))
  await expect.poll(async () => ids(await onDevice(page, pages[0]))).toContain('later')
})

test('a deleted notebook stays deleted while he only looks at a page of it', async ({ page, request }) => {
  const { id: notebook, pages } = await book(request)
  await page.route(PUSH, refuse)
  const drop = await socketOf(page)
  await open(page, pages[0])
  await add(request, pages[0], rect('part', 0, { label: { text: 'Words' } }))
  await expect.poll(async () => (await onDevice(page, pages[0])).length).toBe(2)
  await act(request, { do: 'delete', id: notebook })
  drop()
  await page.unroute(PUSH)
  await page.waitForTimeout(7000)
  expect(await live(request, pages[0])).toBe(false)
})

test('a page off the screen brings its deleted notebook back, with a picture on it', async ({ page, request }) => {
  const { id: notebook, pages } = await book(request)
  const other = (await book(request)).pages[0]
  await open(page, pages[0])
  await saved(page)
  await page.route(PUSH, refuse)
  await page.evaluate(data => {
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([bytes], 'dot.png', { type: 'image/png' }))
    const at = { bubbles: true, cancelable: true, clientX: 500, clientY: 400, dataTransfer }
    const canvas = document.querySelector('canvas.interactive')
    for (const type of ['dragenter', 'dragover', 'drop']) canvas.dispatchEvent(new DragEvent(type, at))
  }, pixelFile.dataURL.split(',')[1])
  await expect.poll(async () => (await onDevice(page, pages[0])).map(e => e.type)).toEqual(['image'])
  await page.waitForTimeout(500)
  await open(page, other)
  await act(request, { do: 'delete', id: notebook })
  await page.unroute(PUSH)
  await expect.poll(() => live(request, pages[0]), LONG).toBe(true)
  await expect.poll(async () => (await onMac(request, pages[0])).length, LONG).toBe(1)
})

test('his edit wins over one he never saw: that one is kept, and his own steps are not', async ({ page, request }) => {
  const [id] = (await book(request)).pages
  const macX = async () => (await onMac(request, id))[0].x
  const myX = async () => (await onDevice(page, id))[0].x
  await add(request, id, rect('a1', 0, { label: { text: 'Words' } })) // the tab sizes it: no clash either
  await open(page, id)
  await saved(page)
  await nudge(page, 2)
  await saved(page)
  // the Mac has this one, but its answer is lost; the app starts again, and he goes on
  await page.route(PUSH, async route => {
    await route.fetch()
    await route.abort()
  })
  await nudge(page, 2)
  await expect.poll(async () => (await macX()) === (await myX())).toBe(true)
  await page.unroute(PUSH)
  await page.route(PUSH, refuse)
  await nudge(page, 1)
  await open(page, id)
  await nudge(page, 1)
  await page.unroute(PUSH)
  await expect.poll(async () => (await macX()) === (await myX()), LONG).toBe(true)
  await saved(page)
  expect(clashes(id)).toEqual([])

  const agent = y => request.put('/api/elements/a1', { data: { y }, ...on(id) })
  // the agent's writes over his are kept too: those are not counted here
  const his = () => clashes(id).filter(l => l.lost.id === 'a1' && l.lost.source !== 'frontend_push')
  const boxes = want => expect.poll(() => his().map(l => l.lost.y), LONG).toEqual(want)
  // over the socket
  await page.route(PUSH, refuse)
  await nudge(page, 4)
  await agent(70)
  await page.waitForTimeout(500)
  await page.unroute(PUSH)
  await boxes([70])
  await saved(page)
  // by a load
  await page.route(PUSH, refuse)
  await nudge(page, 4)
  await leave(page)
  await agent(140)
  await open(page, id)
  await page.waitForTimeout(1000)
  await page.unroute(PUSH)
  await boxes([70, 140])
  await saved(page)
  // by the sync of a page off the screen
  const other = (await book(request)).pages[0]
  await page.route(PUSH, refuse)
  await nudge(page, 4)
  await agent(210)
  await open(page, other)
  await page.waitForTimeout(2000)
  await page.unroute(PUSH)
  await boxes([70, 140, 210])
})

test('a page turned before it was level with the Mac goes up by itself', async ({ page, request }) => {
  const [a, b] = (await book(request, 2)).pages
  for (const id of [a, b]) {
    await open(page, id)
    await saved(page)
  }
  await page.route(SCENE, route => (route.request().postDataJSON().page === a ? refuse(route) : route.continue()))
  await open(page, a)
  await expect(page.getByText('did not load')).toBeVisible()
  await page.waitForTimeout(5000) // the sync that follows a connect is over, and so are its pictures
  await draw(page)
  await turn(page, 'after', b)
  await expect.poll(async () => (await onMac(request, a)).length, { timeout: 8000 }).toBe(1)
})

test('a page off the screen whose push is refused keeps his edit when an agent has a newer one', async ({
  page,
  request,
}) => {
  const [a, b] = (await book(request, 2)).pages
  const box = async () => (await onDevice(page, a)).find(e => e.id === 'a1')
  await add(request, a, rect('a1'))
  await open(page, a)
  await saved(page)
  await page.route(PUSH, refuse)
  await nudge(page, 1)
  const { x } = await box()
  expect(x).not.toBe(0)
  await turn(page, 'after', b)
  for (let y = 1; y < 12; y++) await request.put('/api/elements/a1', { data: { y: y * 10 }, ...on(a) })
  await add(request, a, rect('agent', 300))
  await expect.poll(async () => ids(await onDevice(page, a)), LONG).toContain('agent')
  expect(await box()).toMatchObject({ x, y: 0 })
  await page.unroute(PUSH)
  await expect.poll(() => clashes(a).map(l => [l.lost.x, l.won.y]), LONG).toEqual([[x, 110]])
  await expect.poll(async () => (await box())?.y, LONG).toBe(110)
})

test('a shape drawn while the page goes up off the screen is not lost', async ({ page, request }) => {
  const [a, b] = (await book(request, 2)).pages
  await open(page, a)
  await saved(page)
  await page.route(PUSH, refuse)
  await draw(page, 400, 300)
  await expect.poll(async () => (await onDevice(page, a)).length).toBe(1)
  await turn(page, 'after', b)
  await page.unroute(PUSH)
  const held = []
  let free = false
  await page.route(PUSH, route => (free ? route.continue() : held.push(route)))
  await expect.poll(() => held.length, LONG).toBeGreaterThan(0)
  await turn(page, 'before', a) // back, one more, and away, while the first is still under way
  await shown(page, a)
  await page.waitForTimeout(300)
  await draw(page, 700, 500)
  await expect.poll(async () => (await onDevice(page, a)).length).toBe(2)
  await turn(page, 'after', b)
  await shown(page, b)
  free = true
  for (const route of held) await route.continue()
  await expect.poll(async () => (await onMac(request, a)).length, LONG).toBe(2)
  expect(await onDevice(page, a)).toHaveLength(2)
})

test('a page action is on this device before it is sent', async ({ page, request }) => {
  await page.addInitScript(() => {
    const onDisk = new Set()
    window.early = []
    window.sent = 0
    const { put } = IDBObjectStore.prototype
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === 'tree')
        this.transaction.addEventListener('complete', () => {
          for (const o of value.outbox) onDisk.add(o.op)
        })
      return put.call(this, value, key)
    }
    const { fetch } = window
    window.fetch = (url, init) => {
      if (String(url).endsWith('/api/tree/ops'))
        for (const o of JSON.parse(init.body).ops) {
          window.sent++
          if (!onDisk.has(o.op)) window.early.push(o.do)
        }
      return fetch(url, init)
    }
  })
  const [id] = (await book(request)).pages
  await add(request, id, rect('a1')) // an empty page makes no other
  await open(page, id)
  await saved(page)
  await page.getByRole('button', { name: 'New page', exact: true }).first().click()
  await expect.poll(() => page.evaluate(() => window.sent)).toBeGreaterThan(0)
  expect(await page.evaluate(() => window.early)).toEqual([])
})

test('a page that did not come down once comes a little later, with nothing to send', async ({ page, request }) => {
  const [id, other] = (await book(request, 2)).pages
  await add(request, other, rect('theirs'))
  let lost = 0
  await page.route(SCENE, route =>
    route.request().postDataJSON().page === other && !lost++ ? route.abort('connectionreset') : route.continue(),
  )
  await open(page, id)
  await expect.poll(() => lost, LONG).toBeGreaterThan(0)
  await has(page, other, ['theirs'])
  await saved(page)
})
