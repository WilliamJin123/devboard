import { randomUUID as uuid } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { startRig } from '../../scripts/offline-rig.mjs'
import { drawn, take } from './fixtures.mjs'

// The Mac came back from its backup: what this device has and the backup lacks goes up, and nothing here goes.
const LONG = { timeout: 25000 }
const PUSH = '**/api/elements/push'
const rect = (id, x = 0, more = {}) => ({ id, type: 'rectangle', x, y: 0, width: 120, height: 80, ...more })

test.describe.configure({ timeout: 90000 })

let rig
test.beforeEach(async () => {
  rig = await startRig(['main', 'notes/a', 'notes/b'])
})
test.afterEach(() => rig.stop())

const id = async path => (await rig.nodes()).find(n => n.path === path)?.id
const add = (board, ...elements) => rig.call('/api/elements/batch', { method: 'POST', board, body: { elements } })
const onMac = async board => (await rig.elements(board)).map(e => e.id).sort()
/** Everything this device keeps, by key. */
const kept = page =>
  page.evaluate(
    () =>
      new Promise((done, fail) => {
        const open = indexedDB.open('excalidraw-canvas', 1)
        open.onerror = () => fail(open.error)
        open.onsuccess = () => {
          const st = open.result.transaction('kv').objectStore('kv')
          const [keys, all] = [st.getAllKeys(), st.getAll()]
          all.onsuccess = () => {
            open.result.close()
            done(Object.fromEntries(keys.result.map((k, i) => [k, all.result[i]])))
          }
        }
      }),
  )
const here = async (page, board) =>
  ((await kept(page))[`page:${board}`]?.elements ?? [])
    .filter(e => !e.isDeleted)
    .map(e => e.id)
    .sort()
const saved = page => expect(page.locator('.save-state')).toHaveAttribute('aria-label', 'Saved', LONG)
async function open(page, board) {
  await page.goto('about:blank')
  await page.goto(`${rig.url}/#page=${board}`)
  await drawn(page)
}
const storeOnMac = async () => (await rig.call('/api/tree')).store
const level = async page => expect.poll(async () => (await kept(page)).store === (await storeOnMac()), LONG).toBe(true)
async function draw(page, x, y) {
  await take(page, 'Box')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 90, y + 60, { steps: 4 })
  await page.mouse.up()
}
async function nudge(page, steps) {
  await page.mouse.click(1100, 740)
  await page.keyboard.press('v')
  await page.keyboard.press('ControlOrMeta+a')
  for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
}
const op = o => rig.call('/api/tree/ops', { method: 'POST', body: { ops: [{ op: uuid(), ...o }] } })

/** After the backup: a shape on each of two pages, a move, an agent's box with a label, and a page in a new notebook. */
async function work(page) {
  const [a, b] = [await id('notes/a'), await id('notes/b')]
  await add(a, rect('a1'))
  await add(b, rect('b1'))
  await open(page, a)
  await saved(page)
  await expect.poll(() => here(page, b), LONG).toEqual(['b1'])
  rig.backup()
  const [book, made] = [uuid(), uuid()]
  await op({ do: 'create', id: book, kind: 'notebook', name: 'Later', parent: null })
  await op({ do: 'create', id: made, kind: 'page', name: 'Made', parent: book })
  await add(made, rect('m1'), rect('m2', 200, { label: { text: 'Words' } }))
  await add(b, rect('b2', 300))
  await nudge(page, 4)
  await draw(page, 500, 400)
  await add(a, rect('part', 700, { label: { text: 'A part' } })) // the tab sizes it and writes its label
  await expect.poll(async () => (await here(page, a)).length, LONG).toBe(4)
  await expect.poll(async () => (await here(page, made)).length, LONG).toBeGreaterThan(1)
  await expect.poll(() => here(page, b), LONG).toEqual(['b1', 'b2'])
  await saved(page)
  await expect.poll(async () => (await onMac(a)).length, LONG).toBe(4)
  const { x } = (await rig.elements(a)).find(e => e.id === 'a1')
  expect(x).toBeGreaterThan(0)
  return { a, b, made, x, onA: await here(page, a), onMade: await here(page, made) }
}

test('a Mac restored from its backup gets what it lacks from this device', async ({ page }) => {
  const { a, b, made, x, onA, onMade } = await work(page)
  await rig.restore()
  await expect.poll(() => onMac(a), LONG).toEqual(onA)
  await expect.poll(() => onMac(b), LONG).toEqual(['b1', 'b2'])
  await expect.poll(async () => (await onMac(made)).length, LONG).toBeGreaterThan(1)
  expect((await rig.nodes()).find(n => n.id === made).path).toBe('Later/Made')
  expect((await rig.elements(a)).find(e => e.id === 'a1').x).toBe(x)
  await level(page)
  await saved(page)
  expect(await here(page, a)).toEqual(onA)
  expect(await here(page, b)).toEqual(['b1', 'b2'])
  expect(await here(page, made)).toEqual(expect.arrayContaining(onMade))
  // level: a delete by an agent takes the shape away here again
  await rig.call('/api/elements/b2', { method: 'DELETE', board: b })
  await expect.poll(() => here(page, b), LONG).toEqual(['b1'])
})

test('a round cut off halfway goes on after the app starts again, and nothing goes meanwhile', async ({ page }) => {
  const { a, b, made, onA } = await work(page)
  const before = (await kept(page)).store
  await page.route(PUSH, route =>
    route.request().headers()['x-canvas-project'] === a ? route.continue() : route.fulfill({ status: 503, json: {} }),
  )
  await rig.restore()
  await expect.poll(() => onMac(a), LONG).toEqual(onA)
  await page.waitForTimeout(2500) // a whole run
  expect((await kept(page)).store).toBe(before)
  expect(await here(page, b)).toEqual(['b1', 'b2'])
  await open(page, a)
  await page.waitForTimeout(2500)
  expect((await kept(page)).store).toBe(before)
  expect(await here(page, b)).toEqual(['b1', 'b2'])
  expect((await here(page, made)).length).toBeGreaterThan(1)
  await page.unroute(PUSH)
  await expect.poll(() => onMac(b), LONG).toEqual(['b1', 'b2'])
  await expect.poll(async () => (await onMac(made)).length, LONG).toBeGreaterThan(1)
  await level(page)
})

test('page actions that waited run after the pages the restored Mac lacks are there', async ({ page }) => {
  const { b, made } = await work(page)
  const book = (await rig.nodes()).find(n => n.path === 'Later').id
  await open(page, b)
  await saved(page)
  // he puts a page into the new notebook as the Mac goes: it waits in the outbox
  await page.route('**/api/tree/ops', route => route.abort())
  await page.evaluate(
    ([pageId, parent]) =>
      new Promise((done, fail) => {
        const open = indexedDB.open('excalidraw-canvas', 1)
        open.onerror = () => fail(open.error)
        open.onsuccess = () => {
          const st = open.result.transaction('kv', 'readwrite').objectStore('kv')
          const got = st.get('tree')
          got.onsuccess = () => {
            const move = { op: crypto.randomUUID(), id: pageId, do: 'move', parent, order: 'a9' }
            st.put({ ...got.result, outbox: [move] }, 'tree').onsuccess = () => {
              open.result.close()
              done()
            }
          }
        }
      }),
    [b, book],
  )
  await page.goto('about:blank')
  await rig.restore()
  await page.unroute('**/api/tree/ops')
  await open(page, b)
  await expect.poll(async () => (await rig.nodes()).find(n => n.id === b)?.path, LONG).toBe('Later/b')
  await expect.poll(async () => (await rig.nodes()).find(n => n.id === made)?.path, LONG).toBe('Later/Made')
  await expect.poll(() => onMac(b), LONG).toEqual(['b1', 'b2'])
})

test('a device that never saw an id takes the first one as it is: a delete it had not heard of stays', async ({
  page,
}) => {
  const b = await id('notes/b')
  await add(b, rect('b1'), rect('b2', 300))
  await open(page, b)
  await saved(page)
  await level(page)
  await page.goto('about:blank')
  await page.goto(`${rig.url}/health`) // the same origin, and no app
  await page.evaluate(
    () =>
      new Promise(done => {
        const open = indexedDB.open('excalidraw-canvas', 1)
        open.onsuccess = () => {
          const tx = open.result.transaction('kv', 'readwrite')
          tx.objectStore('kv').delete('store')
          tx.oncomplete = () => done(open.result.close())
        }
      }),
  )
  await rig.call('/api/elements/b2', { method: 'DELETE', board: b })
  let pushes = 0
  await page.route(PUSH, route => {
    pushes++
    return route.continue()
  })
  await open(page, b)
  await level(page)
  await expect.poll(() => here(page, b), LONG).toEqual(['b1'])
  await page.waitForTimeout(1500)
  expect(pushes).toBe(0)
})

test('a shape an agent deleted does not come back: by a push sent again, or by a restored Mac', async ({ page }) => {
  const a = await id('notes/a')
  await add(a, rect('a1'), rect('a2', 300))
  // the echo of his own push is an answer too: it is lost with the other
  await page.routeWebSocket(/scene=pull/, client => {
    const mac = client.connectToServer()
    mac.onMessage(m => JSON.parse(m).type !== 'elements_merged' && client.send(m))
  })
  await open(page, a)
  await saved(page)
  // the push lands, its answer is lost, and the agent deletes the shape
  await page.route(PUSH, async route => {
    await route.fetch()
    await route.abort()
  })
  await draw(page, 500, 400)
  await expect.poll(async () => (await onMac(a)).length, LONG).toBe(3)
  const mine = (await onMac(a)).find(e => !['a1', 'a2'].includes(e))
  await rig.call(`/api/elements/${mine}`, { method: 'DELETE', board: a })
  await page.waitForTimeout(500)
  expect(await here(page, a)).toContain(mine) // work not confirmed stays until the Mac has said it
  await page.unroute(PUSH)
  await expect.poll(() => here(page, a), LONG).toEqual(['a1', 'a2'])
  expect(await onMac(a)).toEqual(['a1', 'a2'])
  await saved(page)
  // deleted while the app is away, then the backup, then a new Mac: the round brings a2 up, and the Mac says no
  await page.goto('about:blank')
  await rig.call('/api/elements/a2', { method: 'DELETE', board: a })
  rig.backup()
  await rig.restore()
  await open(page, a)
  await level(page)
  await expect.poll(() => here(page, a), LONG).toEqual(['a1'])
  expect(await onMac(a)).toEqual(['a1'])
})
