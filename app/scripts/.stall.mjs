// The stall test of designs/2026-12-22-ipad-notebooks.md: the server is frozen, not gone, for five minutes.
import { execSync } from 'node:child_process'
import { webkit } from '@playwright/test'
import { startRig, takeBox, until } from './offline-rig.mjs'
const MIN = Number(process.argv[2] ?? 5), rig = await startRig(['main', 'n/a', 'n/b', 'n/c'])
const pid = execSync(`lsof -tiTCP:${new URL(rig.direct).port} -sTCP:LISTEN`).toString().trim()
const br = await webkit.launch(), pg = await (await br.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true })).newPage()
const errs = []; pg.on('pageerror', e => errs.push(e.message)); const wait = ms => pg.waitForTimeout(ms)
const ids = Object.fromEntries((await rig.nodes()).map(n => [n.path, n.id]))
const box = async (x, y) => { await takeBox(pg); const t = Date.now(); await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + 90, y + 60, { steps: 4 }); await pg.mouse.up(); return Date.now() - t }
const label = () => pg.locator('.save-state').getAttribute('aria-label')
const turn = async name => { const t = Date.now(); await pg.getByRole('button', { name }).click(); await pg.waitForFunction(() => !document.querySelector('.turn').dataset.on); return Date.now() - t }
const menu = async item => { await pg.getByRole('button', { name: /^Page menu/ }).click(); await pg.getByRole('menuitem', { name: item, exact: true }).click() }
try {
  await pg.goto(`${rig.url}/#page=${ids['n/a']}`); await until('Saved', async () => (await label()) === 'Saved'); await wait(2500)
  console.log('steady: page turn', await turn('Page after'), 'ms,', await turn('Page before'), 'ms; stroke', await box(300, 300), 'ms'); await until('Saved', async () => (await label()) === 'Saved')
  process.kill(+pid, 'SIGSTOP'); const t0 = Date.now(); console.log('server frozen')
  console.log('frozen: stroke', await box(500, 300), 'ms; turn', await turn('Page after'), 'ms; stroke', await box(300, 500), 'ms'); await wait(4000); console.log('after', Math.round((Date.now() - t0) / 1000), 's:', await label())
  const made = Date.now(); await pg.getByRole('button', { name: 'New page' }).first().click(); await wait(600); await menu('Rename'); await pg.locator('.name input:focus').waitFor(); await pg.keyboard.type('While frozen'); await pg.keyboard.press('Enter'); await box(400, 400); console.log('new page, named, drawn on:', Date.now() - made, 'ms')
  await wait(15000); console.log('after', Math.round((Date.now() - t0) / 1000), 's:', await label())
  const r0 = Date.now(); await pg.reload(); await pg.locator('.pager').waitFor(); console.log('reload while frozen: app and page in', Date.now() - r0, 'ms; page:', (await pg.getByRole('button', { name: /^Page menu/ }).innerText()).replace(/\s+/g, ' '))
  await wait(3000); console.log('turn', await turn('Page before'), 'ms'); await wait(Math.max(0, MIN * 60000 - (Date.now() - t0))); console.log('after', Math.round((Date.now() - t0) / 1000), 's:', await label())
  process.kill(+pid, 'SIGCONT'); const t1 = Date.now()
  await until('all on the Mac', async () => { const n = (await rig.nodes()).find(x => x.name === 'While frozen'); return n && (await rig.elements(ids['n/a'])).length === 2 && (await rig.elements(ids['n/b'])).length === 1 && (await rig.elements(n.id)).length === 1 && (await label()) === 'Saved' }, 60000)
  console.log('thawed: everything on the Mac, once, in', Date.now() - t1, 'ms; pages', (await rig.nodes()).filter(n => n.kind === 'page').length, '; errors', errs.length)
} catch (e) { console.log('FAIL', e.message.split('\n')[0], '| label', await label().catch(() => '?'), errs); try { process.kill(+pid, 'SIGCONT') } catch {} } finally { await br.close(); await rig.stop() }
process.exit(0)
