import { randomUUID as uuid } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { still } from './fixtures.mjs'

// Notebooks, chapters and pages in the library and on the pager. What he does is checked against the server's own tree.
const tree = async request => (await (await request.get('/api/tree')).json()).nodes
/** The names in this one, in order. */
const kids = (request, parent, kind) => async () =>
  (await tree(request))
    .filter(n => n.kind === kind && (n.path.split('/').slice(0, -1).pop() ?? null) === parent)
    .map(n => n.name)
    .join(', ')

/** A notebook: pages A and B, then chapter One with a page, then Two with five. Opened at its shelf. */
let count = 0
async function shelf(page, request) {
  const book = `Course ${++count} ${test.info().project.name || 'x'}${test.info().workerIndex}`
  const [id, one, two] = [uuid(), `One ${book}`, `Two ${book}`]
  const ops = []
  const add = (kind, name, parent, own = uuid()) => {
    ops.push({ op: uuid(), do: 'create', id: own, kind, name, parent, created: Date.now() - 1e6 + ops.length * 1000 })
    return own
  }
  add('notebook', book, null, id)
  add('page', 'A', id)
  add('page', 'B', id)
  const first = add('notebook', one, id)
  add('page', 'One 1', first)
  const second = add('notebook', two, id)
  for (let i = 1; i <= 5; i++) add('page', `Two ${i}`, second)
  const made = await (await request.post('/api/tree/ops', { data: { ops } })).json()
  expect(made.results.every(r => r.ok)).toBeTruthy()
  await page.goto('/')
  await expect(page.locator('.save-state')).toHaveAttribute('aria-label', 'Saved')
  const lib = page.locator('.lib')
  await page.getByRole('button', { name: 'Library', exact: true }).first().click()
  await lib.locator('.lib-side').getByRole('button', { name: book }).first().click()
  await expect(lib.locator('h2')).toContainText(book)
  await page.waitForTimeout(500) // the sheet and the cover land
  return {
    id,
    book,
    one,
    two,
    lib,
    tile: name =>
      lib.locator('.tile[data-node]', { has: page.getByRole('button', { name: `Open ${name}`, exact: true }) }),
  }
}
/** Hold one and let it go over another, at this part of its width. */
async function drag(page, from, to, across) {
  const a = await still(page, from)
  const b = await still(page, to)
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 3)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 14, a.y + a.height / 3 + 6, { steps: 3 })
  await page.mouse.move(b.x + b.width * across, b.y + b.height * 0.4, { steps: 10 })
  await page.waitForTimeout(120)
  await page.mouse.up()
}

test('a tile dragged beside another changes the order; Alt and an arrow does the same', async ({ page, request }) => {
  const { book, one, two, tile } = await shelf(page, request)
  await drag(page, tile('A'), tile('B'), 0.95)
  await expect.poll(kids(request, book, 'page')).toBe('B, A')
  await drag(page, tile(two), tile(one), 0.05)
  await expect.poll(kids(request, book, 'notebook')).toBe(`${two}, ${one}`)
  await tile('A').locator('.tile-open').focus()
  await page.keyboard.press('Alt+ArrowLeft')
  await expect.poll(kids(request, book, 'page')).toBe('A, B')
})

test('a page dropped on a chapter goes in; Undo and Open are on the message', async ({ page, request }) => {
  const { book, one, lib, tile } = await shelf(page, request)
  const toast = name => page.locator('.toast').getByRole('button', { name })
  await drag(page, tile('A'), tile(one), 0.5)
  await expect.poll(kids(request, one, 'page')).toBe('One 1, A')
  await toast('Undo').click()
  await expect.poll(kids(request, book, 'page')).toBe('A, B')
  await expect(tile('A')).toBeVisible()
  await drag(page, tile('B'), tile(one), 0.5)
  await toast('Open').click()
  await expect(lib.locator('h2')).toContainText(one)
  await expect(tile('B')).toBeVisible()
})

test('held still over a chapter, a page opens it, and lands where it is let go', async ({ page, request }) => {
  const { book, one, two, lib, tile } = await shelf(page, request)
  const hover = async (to, across, wait) => {
    const b = await to.boundingBox()
    await page.mouse.move(b.x + b.width * across, b.y + b.height * 0.4, { steps: 8 })
    await page.waitForTimeout(wait)
  }
  const lift = async from => {
    const a = await from.boundingBox()
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 3)
    await page.mouse.down()
    await page.mouse.move(a.x + a.width / 2 + 14, a.y + a.height / 3 + 6, { steps: 3 })
  }
  await lift(tile('A'))
  await hover(tile(one), 0.5, 900)
  await expect(lib.locator('h2')).toContainText(one)
  await page.waitForTimeout(400) // the shelf turns
  await hover(tile('One 1'), 0.05, 150)
  await page.mouse.up()
  await expect.poll(kids(request, one, 'page')).toBe('A, One 1')
  await page.waitForTimeout(400) // the lift of a drag is no tap
  // in the contents a folded chapter unfolds the same way
  await lib.locator('.lib-side').getByRole('button', { name: book }).first().click()
  await lib.getByRole('radio', { name: 'Contents' }).click()
  const row = name => lib.locator('.toc-row', { has: page.getByText(name, { exact: true }) })
  await row(two).locator('.toc-open').click()
  await expect(row('Two 1')).toHaveCount(0)
  await page.waitForTimeout(400)
  await lift(row('B'))
  await hover(row(two), 0.4, 900)
  await expect(row('Two 1')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await page.waitForTimeout(500)
  await expect(lib).toBeVisible()
  await expect.poll(kids(request, book, 'page')).toBe('B') // let go of with Escape, nothing moved
  await page.evaluate(() => localStorage.removeItem('devboard:shelf-view'))
})

test('the contents show chapters with their pages, fold them, and open a page', async ({ page, request }) => {
  const { one, two, lib } = await shelf(page, request)
  await lib.getByRole('radio', { name: 'Contents' }).click()
  const row = name => lib.locator('.toc-row', { has: page.getByText(name, { exact: true }) })
  await expect(row('Two 5')).toContainText('8') // its place in the whole notebook
  await row(two).locator('.toc-open').click()
  await expect(row('Two 5')).toHaveCount(0)
  await expect(row('One 1')).toBeVisible()
  await page.reload() // a fold is kept
  await page.getByRole('button', { name: 'Library', exact: true }).first().click()
  await lib
    .locator('.lib-side')
    .getByRole('button', { name: one.slice(4) })
    .first()
    .click()
  await expect(row('One 1')).toBeVisible()
  await expect(row('Two 5')).toHaveCount(0)
  await row('One 1').locator('.toc-open').click()
  await expect(lib).toHaveCount(0)
  await expect(page.locator('.pager-count')).toHaveAttribute(
    'aria-label',
    `Page 3 of 8. ${one}, page 1 of 1. All pages`,
  )
  await page.evaluate(() => localStorage.removeItem('devboard:shelf-view'))
})

test('the pager shows the chapter and how far he is, and its arrows keep their place', async ({ page, request }) => {
  const { book, one, two, tile } = await shelf(page, request)
  await tile('B').locator('.tile-open').click()
  const part = page.locator('.pager-part')
  const next = page.getByRole('button', { name: 'Page after' })
  /** How much of each chapter's piece is filled, in percent. */
  const filled = () =>
    page.locator('.pager-bar > span').evaluateAll(all =>
      all.map(el => {
        const box = el.getBoundingClientRect()
        const right = el.firstElementChild.getBoundingClientRect().right
        return Math.round((10 * (right - box.left)) / box.width) * 10 + 0 // to the ten: a browser rounds pixels
      }),
    )
  await expect(part).toHaveText(book) // before the first chapter: the notebook
  await expect.poll(filled).toEqual([100, 0, 0])
  const place = await next.boundingBox()
  await next.click()
  await expect(part).toHaveText(one)
  await expect.poll(filled).toEqual([100, 100, 0])
  await next.click()
  await expect(part).toHaveText(two)
  await expect.poll(filled).toEqual([100, 100, 20])
  expect(await next.boundingBox()).toEqual(place)
})

test('the slider runs through the notebook, and one tap goes back', async ({ page, request }) => {
  const { tile } = await shelf(page, request)
  await tile('B').locator('.tile-open').click()
  const at = page.locator('.pager-count')
  await expect(at).toHaveAttribute('aria-label', /^Page 2 of 8/)
  await at.click()
  const track = await page.locator('.fast-hold').boundingBox()
  await page.mouse.move(track.x + 12, track.y + track.height / 2)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width - 2, track.y + track.height / 2, { steps: 12 })
  await expect(page.locator('.fast-count')).toContainText('8 / 8')
  await expect(at).toHaveAttribute('aria-label', /^Page 2 of 8/) // nothing opens before the lift
  await page.mouse.up()
  await expect(at).toHaveAttribute('aria-label', /^Page 8 of 8/)
  await page.getByRole('button', { name: 'Back to page 2' }).click()
  await expect(at).toHaveAttribute('aria-label', /^Page 2 of 8/)
})

test('a new page asks for its name, with the keyboard on it', async ({ page, request }) => {
  const { book, lib } = await shelf(page, request)
  await lib.getByRole('button', { name: 'New page' }).click()
  await expect(page.getByLabel('Name of the new page')).toBeFocused()
  await page.keyboard.type('Lecture 4')
  await page.keyboard.press('Enter')
  await expect.poll(kids(request, book, 'page')).toBe('A, B, Lecture 4')
  // and Rename puts it in the title
  await page.locator('.place-name').first().click()
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  await expect(page.locator('.name input')).toBeFocused()
  await page.keyboard.type('Lecture 5')
  await page.keyboard.press('Enter')
  await expect.poll(kids(request, book, 'page')).toBe('A, B, Lecture 5')
})

const ops = (request, ...list) =>
  request.post('/api/tree/ops', { data: { ops: list.map(o => ({ op: uuid(), ...o })) } }).then(r => r.json())
const idOf = async (request, path) => (await tree(request)).find(n => n.path === path).id
const undo = page => page.locator('.toast').getByRole('button', { name: 'Undo' }).last()

test('a page held in Starred, or a press in its menu, moves nothing', async ({ page, request }) => {
  const { book, one, lib, tile } = await shelf(page, request)
  const stays = async () => {
    await page.waitForTimeout(400)
    expect(await kids(request, book, 'page')()).toBe('A, B')
    expect(await kids(request, one, 'page')()).toBe('One 1')
  }
  // from the open menu over a chapter: React tells the tile of this press too
  await tile('A').getByRole('button', { name: 'Menu for A' }).click()
  await drag(page, page.getByRole('menuitem', { name: 'Star' }), tile(one), 0.5)
  await expect(page.locator('.menu')).toHaveCount(0)
  await stays()
  const id = await idOf(request, `${book}/A`)
  await ops(request, { do: 'star', id, on: true })
  await lib.locator('.lib-side').getByRole('button', { name: 'Starred' }).click()
  await expect(lib.locator('.lib-top h2')).toHaveText('Starred') // the shelf before shows this tile too
  const a = await lib.locator(`.tile[data-node="${id}"]`).boundingBox()
  await page.mouse.move(a.x + a.width / 2, a.y + 40)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 9, a.y + 44, { steps: 3 })
  await page.mouse.up()
  await stays()
  await ops(request, { do: 'star', id, on: false })
})

test('a chapter picked with a page in it goes whole, and Undo puts both back', async ({ page, request }) => {
  const { book, one, two, lib } = await shelf(page, request)
  await lib.getByRole('radio', { name: 'Contents' }).click()
  const row = name => lib.locator('.toc-row', { has: page.getByText(name, { exact: true }) })
  const pick = async (...names) => {
    await lib.getByRole('button', { name: 'Select and arrange' }).click()
    await page.getByRole('menuitem', { name: 'Select', exact: true }).click()
    for (const n of names) await row(n).locator('.toc-open').click()
  }
  await pick(one, 'One 1')
  await expect(page.locator('.picked-bar')).toContainText('2 selected')
  await page.locator('.picked-bar').getByRole('button', { name: 'Delete' }).click()
  await expect.poll(kids(request, book, 'notebook')).toBe(two)
  await undo(page).click()
  await expect.poll(kids(request, book, 'notebook')).toBe(`${one}, ${two}`)
  await expect.poll(kids(request, one, 'page')).toBe('One 1')
  // picked in any order and dragged, they land as they are read, and are picked no more
  await pick('Two 1', 'One 1', 'B')
  await lib.locator('.lib-main').evaluate(m => m.scrollTo(0, 0)) // Playwright's click on the sticky bar scrolled it
  await drag(page, row('B'), row('A'), 0.4)
  await expect.poll(async () => (await kids(request, book, 'page')()).split(', ').sort().join()).toBe('A,B,One 1,Two 1')
  expect((await kids(request, book, 'page')()).replace(/A, |, A/, '')).toBe('B, One 1, Two 1')
  await expect(page.locator('.picked-bar')).toHaveCount(0)
  await page.evaluate(() => localStorage.removeItem('devboard:shelf-view'))
})

test('Undo gives a moved page its name back; an open field keeps a rename from elsewhere', async ({
  page,
  request,
}) => {
  const { id, book, one, tile } = await shelf(page, request)
  await ops(request, { do: 'create', id: uuid(), kind: 'page', name: 'One 1', parent: id })
  await drag(page, tile('One 1'), tile(one), 0.5)
  await expect.poll(kids(request, one, 'page')).toBe('One 1, One 1 (2)')
  await undo(page).click()
  await expect.poll(kids(request, book, 'page')).toBe('A, B, One 1')
  await tile('B').getByRole('button', { name: 'Rename B' }).click()
  await expect(page.locator('.name input')).toBeFocused()
  await ops(request, { do: 'rename', id: await idOf(request, `${book}/B`), name: 'B from the Mac' })
  await expect(page.getByLabel('Name of B from the Mac')).toBeVisible()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  expect(await kids(request, book, 'page')()).toBe('A, B from the Mac, One 1')
})

test('Find takes the words of the whole path, and Enter opens the one thing found', async ({ page, request }) => {
  const { book, one, two, lib } = await shelf(page, request)
  const find = lib.getByLabel('Find a page or notebook')
  const found = lib.locator('.tile[data-node] .tile-open')
  await find.fill(`${two} 3`.toLowerCase())
  await expect(found).toHaveCount(1)
  await expect(found).toHaveAttribute('aria-label', 'Open Two 3')
  // a chapter by its name is that chapter, not all it holds
  await find.fill(one)
  await expect(found).toHaveCount(1)
  await expect(found).toHaveAttribute('aria-label', `Open ${one}`)
  // the same name in two chapters: in the order he reads them. Enter only lets the keyboard go
  const same = async (chapter, id = uuid()) => {
    await ops(request, {
      do: 'create',
      id,
      kind: 'page',
      name: 'Same',
      parent: await idOf(request, `${book}/${chapter}`),
    })
    return id
  }
  const last = await same(two)
  const first = await same(one)
  await find.fill(`${book} same`)
  await expect(lib.locator('.tile[data-node]')).toHaveCount(2)
  expect(await lib.locator('.tile[data-node]').evaluateAll(all => all.map(t => t.dataset.node))).toEqual([first, last])
  await find.press('Enter')
  await expect(find).not.toBeFocused()
  await expect(found).toHaveCount(2)
  await find.fill(`${two} 4`)
  await find.press('Enter')
  await expect(lib).toBeHidden()
  await expect(page.locator('.place-name')).toContainText('Two 4')
})

test('a new chapter made from Find shows, and the slider follows a changed notebook', async ({ page, request }) => {
  const { book, one, lib, tile } = await shelf(page, request)
  await lib.getByLabel('Find a page or notebook').fill(one)
  await tile(one)
    .getByRole('button', { name: `Menu for ${one}` })
    .click()
  await page.getByRole('menuitem', { name: 'New chapter' }).click()
  await expect(page.locator('.name input')).toBeFocused()
  await expect(lib.locator('h2')).toContainText(one)
  await page.keyboard.press('Enter')
  await lib.locator('.lib-side').getByRole('button', { name: book }).first().click()
  await tile('B').locator('.tile-open').click()
  await page.locator('.pager-count').click()
  await expect(page.locator('.fast-count')).toContainText('2 / 8')
  await ops(request, { do: 'delete', id: await idOf(request, `${book}/A`) })
  await expect(page.locator('.fast-count')).toContainText('1 / 7')
  const thumb = page.locator('.fast-thumb input')
  await thumb.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight') // the keys stay on it from page to page
  await expect(page.locator('.pager-count')).toHaveAttribute('aria-label', /^Page 3 of 7/)
})

test('a deleted chapter has the mark of a chapter, a notebook that of a notebook', async ({ page, request }) => {
  const { id, one, book, lib } = await shelf(page, request)
  await ops(request, { do: 'delete', id: await idOf(request, `${book}/${one}`) })
  await ops(request, { do: 'delete', id })
  await lib.getByRole('button', { name: 'Deleted' }).click()
  const mark = name =>
    lib
      .locator('.gone li', { has: page.getByText(name, { exact: true }) })
      .locator('svg')
      .first()
  await expect(mark(one)).toHaveClass(/lucide-chapter/)
  await expect(mark(book)).toHaveClass(/lucide-notebook/)
})

test('several pages picked go into one new chapter, and by name stand in order', async ({ page, request }) => {
  const { book, one, two, lib } = await shelf(page, request)
  const menu = name => page.getByRole('menuitem', { name, exact: true })
  await lib.getByRole('button', { name: 'Select and arrange' }).click()
  await menu('Select').click()
  await lib.getByRole('button', { name: 'B', exact: true }).click()
  await lib.getByRole('button', { name: 'A', exact: true }).click()
  await page.getByRole('button', { name: 'Move 2 pages' }).click()
  await menu('New chapter').click()
  await expect(page.getByText('Moved 2 pages to a new chapter')).toBeVisible()
  await expect.poll(kids(request, book, 'page')).toBe('')
  await expect
    .poll(async () => (await tree(request)).filter(n => /^[AB]$/.test(n.name) && n.path.startsWith(book)).length)
    .toBe(2)
  await expect.poll(async () => (await kids(request, book, 'notebook')()).split(', ').length).toBe(3)
  await page.keyboard.press('Escape')
  await lib.getByRole('button', { name: 'Select and arrange' }).click()
  await menu('Name').click()
  await expect.poll(async () => (await kids(request, book, 'notebook')()).split(', ').slice(1)).toEqual([one, two])
})

test.describe('with a finger', () => {
  test.use({ hasTouch: true, viewport: { width: 1180, height: 820 } })
  test('a held tile moves; a quick one scrolls the shelf and moves nothing', async ({ page, request, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium plays real touches here')
    const { book, tile } = await shelf(page, request)
    const cdp = await page.context().newCDPSession(page)
    const touch = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    const go = async hold => {
      const a = await tile('A').boundingBox()
      const b = await tile('B').boundingBox()
      const [x, y] = [a.x + a.width / 2, a.y + a.height / 3]
      const to = b.x + b.width * 0.95
      await touch('touchStart', x, y)
      await page.waitForTimeout(hold)
      for (let i = 1; i <= 10; i++) await touch('touchMove', x + ((to - x) * i) / 10, y + i)
      await page.waitForTimeout(120)
      await touch('touchEnd')
    }
    await go(0)
    await page.waitForTimeout(400)
    expect(await kids(request, book, 'page')()).toBe('A, B')
    await go(450)
    await expect.poll(kids(request, book, 'page')).toBe('B, A')
    await expect(page.locator('.lib')).toBeVisible() // the lift opened nothing
  })
})
