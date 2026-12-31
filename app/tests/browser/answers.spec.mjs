import { randomUUID as uuid } from 'node:crypto'
import { connect, createServer } from 'node:net'
import { expect, test } from '@playwright/test'
import { openBlank, take } from './fixtures.mjs'

// Each tap shows something, and what the page says is so: style, the note to Claude, the pictures of pages, the pager.
const box = { id: 'box', type: 'rectangle', x: 0, y: 0, width: 200, height: 120, strokeColor: '#1971c2' }
const button = (page, name) => page.getByRole('button', { name, exact: true })

for (const tool of ['Select', 'Eraser'])
  test(`Style opens with ${tool} in hand`, async ({ page, request }) => {
    await openBlank(page, request)
    await take(page, tool)
    await button(page, 'Style').click()
    await expect(button(page, 'Pen')).toHaveAttribute('aria-pressed', 'true')
    await page.waitForTimeout(300) // it closed again at once
    await expect(page.getByRole('slider', { name: 'Stroke width' })).toBeVisible()
    await button(page, 'Hand').click()
    await expect(page.getByRole('slider', { name: 'Stroke width' })).toBeHidden()
  })

test('two quick taps send a note once', async ({ page, request }) => {
  await openBlank(page, request)
  let sent = 0
  await page.route('**/api/notify', async r => {
    sent++
    await new Promise(done => setTimeout(done, 400))
    await r.fulfill({ json: { reached: 1, entered: false } })
  })
  await button(page, 'Send to Claude').click()
  await page.getByLabel('Message to Claude').fill('make it bigger')
  await button(page, 'Send').evaluate(b => {
    b.click()
    setTimeout(() => b.click(), 60)
  })
  await expect(page.getByText('Sent to 1 session')).toBeVisible()
  await page.waitForTimeout(500)
  expect(sent).toBe(1)
})

test('with the Mac away the note says so, and keeps his words', async ({ page, request }) => {
  await openBlank(page, request)
  await page.route(/\/api\/(sessions|notify)/, r => r.abort())
  await button(page, 'Send to Claude').click()
  const pane = page.getByRole('dialog', { name: 'Send to Claude' })
  await expect(pane).toContainText('The Mac does not answer')
  await expect(pane).not.toContainText('None is listening')
  await page.getByLabel('Message to Claude').fill('make it bigger')
  await button(page, 'Send').click()
  await expect(pane.locator('.pane-note')).toHaveText('Not sent: the Mac does not answer. Your note stays here.')
  await expect(page.getByLabel('Message to Claude')).toHaveValue('make it bigger')
})

/** A notebook with one page, open, and its picture on the shelf. */
async function onShelf(page, request, elements, at = '') {
  const [book, id] = [uuid(), uuid()]
  const name = `Shelf ${book.slice(0, 6)}`
  const ops = [
    { op: uuid(), do: 'create', id: book, kind: 'notebook', name, parent: null },
    { op: uuid(), do: 'create', id, kind: 'page', name: 'Only', parent: book },
  ]
  expect((await request.post('/api/tree/ops', { data: { ops } })).ok()).toBeTruthy()
  if (elements.length)
    await request.post('/api/elements/batch', { headers: { 'x-canvas-project': id }, data: { elements } })
  await page.goto(`${at}/#page=${id}`)
  await expect(page.locator('.save-state')).toHaveAttribute('aria-label', 'Saved')
  await expect(page.locator('.cover')).toBeHidden() // the page itself is here
  return page.locator('.lib .tile.page .thumb img')
}

test('the page that is open has its picture on the shelf', async ({ page, request }) => {
  const picture = await onShelf(page, request, [box])
  await button(page, 'Library').click()
  await expect(picture).toBeVisible()
})

test('a picture older than its page is drawn again, also on a device that never had the page', async ({
  page,
  request,
  baseURL,
}) => {
  await onShelf(page, request, [box])
  const nodes = async () => (await (await request.get('/api/tree')).json()).nodes
  const id = page.url().split('#page=')[1]
  const node = async () => (await nodes()).find(n => n.id === id)
  await expect.poll(async () => (await node()).thumb).toBeGreaterThan(0)
  await page.goto('about:blank') // no device looks
  const before = (await node()).thumb
  await request.post('/api/elements/batch', {
    headers: { 'x-canvas-project': id },
    data: { elements: [{ ...box, id: 'box2', y: 400 }] },
  })
  expect((await node()).rev).toBeGreaterThan(before)
  const fresh = await page.context().browser().newContext()
  try {
    const other = await fresh.newPage()
    await other.goto(new URL('/', baseURL).href)
    await expect.poll(async () => (await node()).thumb, { timeout: 20000 }).toBeGreaterThan(before)
    await other.waitForTimeout(3000) // once is enough
    const { rev, thumb } = await node()
    expect(thumb).toBeGreaterThanOrEqual(rev)
  } finally {
    await fresh.close()
  }
})

/** A way to the server that can be cut. WebKit's setOffline also stops the page from reading its own Blobs. */
async function line(baseURL) {
  const { hostname, port } = new URL(baseURL)
  const open = new Set()
  const server = createServer(near => {
    const far = connect(Number(port), hostname)
    for (const [a, b] of [
      [near, far],
      [far, near],
    ]) {
      open.add(a)
      a.on('error', () => {}).on('close', () => b.destroy())
      a.pipe(b)
    }
  })
  await new Promise(done => server.listen(0, hostname, done))
  const cut = () => {
    server.close()
    for (const s of open) s.destroy()
  }
  return { url: `http://${hostname}:${server.address().port}`, cut }
}

test('what is drawn with the Mac away shows on the shelf', async ({ page, request, baseURL }) => {
  const { url, cut } = await line(baseURL)
  const picture = await onShelf(page, request, [], url)
  cut()
  await expect(page.locator('.save-state')).toContainText('Offline')
  await take(page, 'Pen')
  await page.mouse.move(400, 400)
  await page.mouse.down()
  await page.mouse.move(600, 480, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(700) // its copy is saved
  await button(page, 'Library').click()
  await expect(picture).toBeVisible()
})

test('the pager answers a finger over 44 px', async ({ page, request }) => {
  await onShelf(page, request, [box])
  for (const name of ['New page', /All pages$/]) {
    const high = await page
      .locator('.pager')
      .getByRole('button', { name })
      .evaluate(b => {
        const r = b.getBoundingClientRect()
        const on = y => b.contains(document.elementFromPoint(r.left + r.width / 2, y))
        return Array.from({ length: 80 }, (_, i) => r.top - 20 + i).filter(on).length
      })
    expect(high).toBeGreaterThanOrEqual(44)
  }
})
