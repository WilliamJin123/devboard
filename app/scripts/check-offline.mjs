#!/usr/bin/env node
// The app with no Mac: it opens, turns pages and takes edits; everything arrives later, once.
// Usage: node scripts/check-offline.mjs [webkit|chromium]. Needs a build (dist/).
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { chromium, webkit } from '@playwright/test'
import { startRig, takeBox, until } from './offline-rig.mjs'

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
/** What waits to go up: the page actions, in order. */
const actions = () =>
  page.evaluate(
    () =>
      new Promise((done, fail) => {
        const open = indexedDB.open('excalidraw-canvas', 1)
        open.onerror = () => fail(open.error)
        open.onsuccess = () => {
          const tree = open.result.transaction('kv').objectStore('kv').get('tree')
          tree.onsuccess = () => {
            open.result.close()
            done(tree.result.outbox.map(o => o.do))
          }
        }
      }),
  )
const state = () => page.locator('.save-state').getAttribute('aria-label')
const openAt = async path => {
  await page.goto('about:blank')
  await page.goto(`${rig.url}/#page=${byPath[path]}`)
  await page.locator('.excalidraw canvas').first().waitFor()
}
/** What the page drew first after a load: { n: shapes, fonts: were their fonts there }. */
const firstDraw = async () =>
  (await page.waitForFunction(() => performance.getEntriesByName('devboard:scene')[0]?.detail)).jsonValue()
const draw = async (x, y) => {
  const before = (await copies())[`page:${byPath[at]}`]?.length ?? 0
  await takeBox(page)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 90, y + 60, { steps: 4 })
  await page.mouse.up()
  return until(
    "the shape in this device's copy",
    async () => ((await copies())[`page:${byPath[at]}`]?.length ?? 0) > before,
  )
}
const fromMenu = async item => {
  await page.getByRole('button', { name: /^Page menu/ }).click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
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
  await step('text is in its own font from the first picture of a page this device kept', async () => {
    const words = { id: 'words', type: 'text', x: 200, y: 0, text: 'By hand', fontFamily: 5 }
    await rig.call('/api/elements', { method: 'POST', board: 'main', body: words })
    await until('the text on this device', async () => (await copies())[`page:${byPath.main}`].includes('words'))
    await openAt('main')
    const first = await firstDraw()
    assert.deepEqual([first.n, first.fonts], [2, true])
    await rig.call('/api/elements/words', { method: 'DELETE', board: 'main' })
    await until('the text gone', async () => !(await copies())[`page:${byPath.main}`].includes('words'))
  })
  await step('an agent leaves an empty text: the page still opens', async () => {
    const blank = { id: 'no-words', type: 'text', x: 200, y: 0, text: '' }
    await rig.call('/api/elements', { method: 'POST', board: 'main', body: blank })
    await openAt('main')
    await until('Saved', async () => /Saved/.test(await state()))
    assert.equal(await page.getByText('did not load').count(), 0)
    await rig.call('/api/elements/no-words', { method: 'DELETE', board: 'main' })
  })
  await step('Mac gone: reload opens the app, and another page', async () => {
    rig.cut()
    at = 'notes/b'
    await openAt(at)
    await until('the page says where the edits are', async () => (await state()) === 'Offline')
    assert.equal((await firstDraw()).n, 1)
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
  await step('he and an agent change one shape: the newer one stays, his is kept in conflicts.jsonl', async () => {
    rig.cut()
    await until('offline', async () => (await state()) === 'Offline')
    await page.mouse.click(1000, 700)
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.press('ArrowRight')
    await until('his edit waits', async () => /to send/.test(await state()))
    for (let y = 1; y < 6; y++)
      await rig.call('/api/elements/a1', { method: 'PUT', board: 'notes/a', body: { y: y * 10 } })
    rig.wake()
    const lost = await until('his edit, kept', () =>
      fs
        .readFileSync(path.join(rig.projects, '.tree/conflicts.jsonl'), 'utf8')
        .split('\n')
        .map(l => l && JSON.parse(l))
        .find(l => l && l.lost.id === 'a1'),
    )
    assert.deepEqual([lost.path, lost.won.y], ['notes/a', 50])
    assert.notEqual(lost.lost.x, lost.won.x)
    await until('Saved', async () => /Saved/.test(await state()))
    assert.equal((await rig.elements('notes/a')).find(e => e.id === 'a1').y, 50)
  })
  await step('the Mac cannot write one page: the others still go up, and it follows', async () => {
    rig.cut()
    const were = (await rig.elements('notes/b')).length
    await draw(300, 300)
    at = 'notes/b'
    await openAt(at)
    await draw(300, 300)
    await openAt('main')
    await until('two pages wait', async () => /2 pages to send/.test(await state()))
    fs.chmodSync(path.join(rig.projects, 'notes/a'), 0o500)
    rig.wake()
    await until('page b on the Mac', async () => (await rig.elements('notes/b')).length === were + 1)
    fs.chmodSync(path.join(rig.projects, 'notes/a'), 0o700)
    await until('page a on the Mac', async () => (await rig.elements('notes/a')).length === 5, 40_000)
    await rig.call('/api/elements/agent', { method: 'DELETE', board: 'notes/b' }) // the count below
    at = 'notes/a'
    await openAt(at)
    await until('Saved', async () => /Saved/.test(await state()))
  })
  await step('Mac gone: make, name and draw on a page; delete another; draw on a third; reload', async () => {
    rig.cut()
    await until('offline', async () => (await state()) === 'Offline')
    await page.getByRole('button', { name: 'New page' }).first().click()
    byPath.made = await until('a page of its own', async () => {
      const id = await page.evaluate(() => /page=([\w-]+)/.exec(location.hash)?.[1])
      return Object.values(byPath).includes(id) ? null : id
    })
    at = 'made'
    await fromMenu('Rename')
    await page.locator('.name input:focus').waitFor()
    await page.keyboard.type('Made away')
    await page.keyboard.press('Enter')
    await until('its name in the header', async () =>
      /Made away/.test(await page.getByRole('button', { name: /^Page menu/ }).innerText()),
    )
    await draw(500, 400)
    at = 'notes/b'
    await openAt(at)
    await draw(300, 600)
    await openAt('main')
    await fromMenu('Delete')
    await until("the delete in this device's list", async () => (await actions()).includes('delete'))
    at = 'made'
    await openAt(at)
    await until('both edited pages wait', async () => /2 pages to send/.test(await state()))
  })
  await step('meanwhile the Mac deletes a page he drew on', async () => {
    const op = { op: randomUUID(), id: byPath['notes/b'], do: 'delete' }
    const { results } = await rig.call('/api/tree/ops', { method: 'POST', body: { ops: [op] } })
    assert.ok(results[0].ok, JSON.stringify(results))
  })
  await step('Mac back: the new page is there once, the deleted one is gone, the drawn one is kept', async () => {
    rig.wake()
    const pages = async () => (await rig.nodes()).filter(n => n.kind === 'page')
    await until('the new page, by name', async () => (await pages()).some(n => n.id === byPath.made))
    const made = (await pages()).find(n => n.id === byPath.made)
    await until('its name', async () => (await pages()).find(n => n.id === byPath.made)?.name === 'Made away')
    await until('its drawing', async () => (await rig.elements(made.id)).length === 1)
    await until(`main is gone (${await actions()})`, async () => !(await pages()).some(n => n.id === byPath.main))
    await until('b is kept, with every shape', async () => (await rig.elements(byPath['notes/b'])).length === 4)
    await until('Saved', async () => /Saved/.test(await state()))
    assert.deepEqual((await pages()).map(n => n.name).sort(), ['Made away', 'a', 'b'])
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
