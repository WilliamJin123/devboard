#!/usr/bin/env node
// The app with no Mac: it opens, turns pages and takes edits; everything arrives later, once.
// Usage: node scripts/check-offline.mjs [webkit|chromium]. Needs a build (dist/).
import assert from 'node:assert/strict'
import { chromium, webkit } from '@playwright/test'
import { startRig, until } from './offline-rig.mjs'

const name = process.argv[2] ?? 'webkit'
const rig = await startRig(['main', 'notes/a', 'notes/b'])
const rect = (id, x = 0) => ({ id, type: 'rectangle', x, y: 0, width: 80, height: 60 })
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
for (const [board, id] of [
  ['main', 'm1'],
  ['notes/a', 'a1'],
  ['notes/b', 'b1'],
])
  await rig.call('/api/elements', { method: 'POST', board, body: rect(id) })
await rig.call('/api/files', {
  method: 'POST',
  board: 'notes/a',
  body: { files: [{ id: 'pix', dataURL: PIXEL, mimeType: 'image/png', created: 1 }] },
})
await rig.call('/api/elements', {
  method: 'POST',
  board: 'notes/a',
  body: {
    id: 'a-img',
    type: 'image',
    x: 120,
    y: 0,
    width: 40,
    height: 40,
    fileId: 'pix',
    status: 'saved',
    scale: [1, 1],
  },
})
const byPath = Object.fromEntries((await rig.nodes()).map(n => [n.path, n.id]))

const browser = await { chromium, webkit }[name].launch()
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true })
ctx.setDefaultTimeout(8000)
const page = await ctx.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
const copies = () =>
  page.evaluate(
    () =>
      new Promise((done, fail) => {
        const open = indexedDB.open('excalidraw-canvas', 1)
        open.onerror = () => fail(open.error)
        open.onsuccess = () => {
          const st = open.result.transaction('kv').objectStore('kv')
          const keys = st.getAllKeys()
          const all = st.getAll()
          all.onsuccess = () => {
            open.result.close()
            done(
              Object.fromEntries(
                keys.result.map((k, i) => [
                  k,
                  String(k).startsWith('page:')
                    ? all.result[i].elements.filter(e => !e.isDeleted).map(e => e.id)
                    : true,
                ]),
              ),
            )
          }
        }
      }),
  )
const state = () =>
  page
    .getByRole('status')
    .filter({ hasText: /Saved|Saving|On this/ })
    .innerText()
const openAt = async path => {
  await page.goto('about:blank')
  await page.goto(`${rig.url}/#page=${byPath[path]}`)
  await page.locator('.excalidraw canvas').first().waitFor()
}
const draw = async (x, y) => {
  const before = (await copies())[`page:${byPath[at]}`]?.length ?? 0
  await page.getByTestId('toolbar-rectangle').click({ force: true })
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 90, y + 60, { steps: 4 })
  await page.mouse.up()
  return until(
    "the shape in this device's copy",
    async () => ((await copies())[`page:${byPath[at]}`]?.length ?? 0) > before,
  )
}
let at = 'main'
const step = async (what, run) => {
  const t = Date.now()
  await run()
  console.log(`ok   ${what} (${Date.now() - t} ms)`)
}

try {
  await step('first open: every page and image lands on this device', async () => {
    await openAt('main')
    await until('three copies', async () => {
      const c = await copies()
      return ['main', 'notes/a', 'notes/b'].every(p => c[`page:${byPath[p]}`]?.length) && c['file:pix']
    })
    await until('the app is cached', () =>
      page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active),
    )
    await until('Saved', async () => /Saved/.test(await state()))
  })
  await step('Mac gone: reload opens the app, and another page', async () => {
    rig.cut()
    at = 'notes/b'
    await openAt(at)
    await until('the page says where the edits are', async () => /On this/.test(await state()))
    assert.equal(await page.evaluate(() => performance.getEntriesByName('devboard:scene').at(-1)?.detail.n), 1)
  })
  await step('Mac gone: draw on two pages, reload between', async () => {
    await draw(500, 400)
    at = 'notes/a'
    await openAt(at)
    await draw(500, 500)
    await until('two pages wait', async () => /2 pages to send/.test(await state()))
  })
  await step('meanwhile an agent draws on the same page', async () => {
    await rig.call('/api/elements', { method: 'POST', board: 'notes/b', body: rect('agent', 300) })
  })
  await step('Mac back: both sides have everything, once', async () => {
    rig.wake()
    await until('page a on the Mac', async () => (await rig.elements('notes/a')).length === 3)
    await until('page b on the Mac', async () => (await rig.elements('notes/b')).length === 3)
    await until("the agent's shape on this device", async () =>
      (await copies())[`page:${byPath['notes/b']}`].includes('agent'),
    )
    await until('Saved', async () => /Saved/.test(await state()))
  })
  await step('Mac hangs (answers nothing): the pen still works, and the edit arrives after', async () => {
    rig.stall()
    await draw(700, 300)
    rig.wake()
    await until('the edit on the Mac', async () => (await rig.elements('notes/a')).length === 4, 30_000)
  })
  assert.deepEqual(errors, [])
} catch (error) {
  await page.screenshot({ path: `${process.env.SHOTS ?? rig.root}/offline-fail-${name}.png` }).catch(() => {})
  console.error(
    `FAIL ${name}: ${error.message}\nstate: ${await state().catch(() => '?')}\nerrors: ${errors.join('\n')}`,
  )
  process.exitCode = 1
} finally {
  await browser.close()
  await rig.stop()
}
