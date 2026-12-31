#!/usr/bin/env node
// The door: nothing passes without a session; a code and a passkey make one; it can be ended from the Mac.
// Usage: node scripts/check-door.mjs <api|page|old>. `page` and `old` need a build and run Chromium with a
// virtual Face ID. One server each: `api` guesses codes until the door stops listening.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import WebSocket from 'ws'
import { startRig, takeBox, until } from './offline-rig.mjs'

const which = process.argv[2]
const rig = await startRig(which === 'old' ? ['main', 'notes/a', 'Strata'] : ['main', 'notes/a'], { door: true })
const door = rig.doorUrl
const step = async (what, run) => {
  await run()
  console.log(`ok   ${what}`)
}
// raw: fetch would tidy the path and set its own Host
const raw = (base, target, { method = 'GET', headers = {}, body } = {}) =>
  new Promise((done, fail) => {
    const u = new URL(base)
    const req = http.request(
      { host: '127.0.0.1', port: u.port, path: target, method, headers: { host: u.host, ...headers } },
      res => {
        let text = ''
        res.on('data', d => (text += d)).on('end', () => done({ status: res.statusCode, text, headers: res.headers }))
      },
    )
    req.on('error', fail).end(body)
  })
const socket = (base, headers = {}) =>
  new Promise(done => {
    const ws = new WebSocket(base.replace('http', 'ws').replace('localhost', '127.0.0.1'), {
      headers: { host: new URL(base).host, ...headers },
    })
    ws.on('open', () => {
      ws.close()
      done('open')
    }).on('error', e => done(e.message))
  })
const json = { 'content-type': 'application/json', origin: door }

async function api() {
  await step('signed out: every read, write and socket is refused', async () => {
    for (const p of [
      '/api/tree',
      '/API/tree',
      '//api/tree',
      '/%61pi/tree',
      '/api/elements',
      '/api/files/x',
      '/api/history?page=x',
      '/api/notify',
      '/media/x.mp4',
      '/health',
      '/api/local/devices',
      '/api/nothing',
      '/api/auth/../tree',
      '/%zz',
    ]) {
      const r = await raw(door, p)
      assert.ok(
        r.status === 401 || (r.status === 404 && !p.startsWith('/api')) || r.status === 400,
        `${p}: ${r.status}`,
      )
      assert.ok(!r.text.includes('nodes'), p)
    }
    for (const p of ['/api/tree/ops', '/api/elements', '/api/elements/push', '/api/local/invite'])
      assert.equal((await raw(door, p, { method: 'POST', headers: json, body: '{}' })).status, 401, p)
    assert.equal((await raw(door, '/api/elements/clear', { method: 'DELETE', headers: json })).status, 401)
    assert.match(await socket(door, { origin: door }), /401/)
  })
  await step('the app itself opens for anyone; it holds no page', async () => {
    assert.equal(
      (await raw(door, '/')).status,
      fs.existsSync(new URL('../dist/frontend/index.html', import.meta.url)) ? 200 : 404,
    )
    assert.deepEqual(JSON.parse((await raw(door, '/api/auth/me')).text), { success: true, in: false, joined: false })
  })
  await step('wrong host, wrong origin, made-up cookie', async () => {
    assert.equal((await raw(door, '/', { headers: { host: 'evil.example' } })).status, 421)
    assert.equal(
      (
        await raw(door, '/api/auth/in/options', {
          method: 'POST',
          headers: { ...json, origin: 'https://evil.example' },
          body: '{}',
        })
      ).status,
      403,
    )
    assert.equal(
      (
        await raw(door, '/api/auth/in/options', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
      ).status,
      403,
    )
    assert.equal((await raw(door, '/api/tree', { headers: { cookie: '__Host-devboard=AAAA' } })).status, 401)
  })
  await step('this Mac: local names only, no other website, no sign-in', async () => {
    assert.equal((await raw(rig.direct, '/api/tree')).status, 200)
    assert.equal((await raw(rig.direct, '/api/tree', { headers: { host: 'evil.example' } })).status, 403)
    const other = await raw(rig.direct, '/api/tree', { headers: { origin: 'https://evil.example' } })
    assert.equal(other.status, 403)
    assert.equal(other.headers['access-control-allow-origin'], undefined)
    assert.match(await socket(rig.direct, { origin: 'https://evil.example' }), /401/)
    assert.equal(await socket(rig.direct), 'open')
  })
  await step('a code: wrong, too old, or guessed fast is refused', async () => {
    const tryCode = code =>
      raw(door, '/api/auth/join/options', { method: 'POST', headers: json, body: JSON.stringify({ code }) })
    assert.equal((await tryCode('AAAABBBCCCC')).status, 401)
    const made = await rig.call('/api/local/invite', { method: 'POST', body: { minutes: 5 } })
    assert.match(made.code, /^\w{4}-\w{3}-\w{4}$/)
    assert.equal((await tryCode(made.code.toLowerCase())).status, 200, 'the right code, typed in small letters')
    const file = path.join(rig.root, 'auth.json')
    const saved = fs.readFileSync(file, 'utf8')
    assert.ok(!saved.includes(made.code.replaceAll('-', '')), 'the code is not on disk')
    assert.equal(fs.statSync(file).mode & 0o777, 0o600)
    let last = 0
    for (let i = 0; i < 24; i++) last = (await tryCode('WRONGWRONG1')).status
    assert.equal(last, 429)
  })
}

async function openTab() {
  const { chromium } = await import('@playwright/test')
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } })
  ctx.setDefaultTimeout(9000)
  const tab = await ctx.newPage()
  const cdp = await ctx.newCDPSession(tab)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  const shot = async n => {
    if (!process.env.SHOTS) return
    await tab.waitForTimeout(700) // entrances done
    await tab.screenshot({ path: `${process.env.SHOTS}/door-${n}.png` })
  }
  const saved = () =>
    until('Saved', async () => (await tab.locator('.save-state').getAttribute('aria-label')) === 'Saved')
  return { browser, ctx, tab, shot, saved }
}

async function page() {
  const { browser, ctx, tab, shot, saved } = await openTab()
  try {
    await step('a new device: the link from draw invite, one tap, and the pages are there', async () => {
      const { link } = await rig.call('/api/local/invite', { method: 'POST', body: {} })
      await tab.goto(link)
      await tab.getByRole('button', { name: 'Make a passkey' }).waitFor()
      await shot('join')
      await tab.getByRole('button', { name: 'Make a passkey' }).click()
      await tab.locator('.pager').waitFor()
      await saved()
      assert.equal(await tab.locator('.sign-in').count(), 0)
      const [cookie] = await ctx.cookies()
      assert.ok(cookie.httpOnly && cookie.secure && cookie.sameSite === 'Strict')
      assert.ok(cookie.expires - Date.now() / 1000 > 364 * 86400, 'a year')
    })
    await step('a reload asks nothing; the code is spent', async () => {
      await tab.goto('about:blank')
      await tab.goto(door)
      await saved()
      assert.equal(JSON.parse(fs.readFileSync(path.join(rig.root, 'auth.json'), 'utf8')).invites.length, 0)
    })
    await step('signed out from the Mac: the page stays, a card asks, drawing goes on', async () => {
      const { devices } = await rig.call('/api/local/devices')
      assert.equal(devices.length, 1)
      assert.equal(
        (await rig.call('/api/local/devices/rm', { method: 'POST', body: { id: devices[0].id } })).status,
        200,
      )
      await tab.getByRole('button', { name: 'Use passkey' }).waitFor()
      await shot('signed-out')
      await takeBox(tab)
      await tab.mouse.move(300, 400)
      await tab.mouse.down()
      await tab.mouse.move(420, 480, { steps: 4 })
      await tab.mouse.up()
      await tab.waitForTimeout(600)
      assert.equal((await rig.elements('main')).length, 0)
    })
    await step('Face ID: the drawing goes up', async () => {
      await tab.getByRole('button', { name: 'Use passkey' }).click()
      await until('the shape on the Mac', async () => (await rig.elements('main')).length === 1)
      await saved()
    })
    await step('a lost iPad: draw devices rm --all ends every key', async () => {
      await rig.call('/api/local/devices/rm', { method: 'POST', body: { all: true } })
      await tab.locator('.sign-in').waitFor()
      const { devices, passkeys } = await rig.call('/api/local/devices')
      assert.deepEqual([devices, passkeys], [[], []])
    })
    await step('two devices with one code at the same moment: one gets in', async () => {
      const { code } = await rig.call('/api/local/invite', { method: 'POST', body: {} })
      const answers = await tab.evaluate(async code => {
        const post = (to, body) =>
          fetch(`/api/auth/${to}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
        const key = async () => {
          const options = await (await post('join/options', { code })).json()
          const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(options)
          return (await navigator.credentials.create({ publicKey })).toJSON()
        }
        const keys = [await key(), await key()]
        return (await Promise.all(keys.map(response => post('join', { code, response })))).map(r => r.status)
      }, code)
      assert.deepEqual(answers.sort(), [200, 401])
      assert.equal((await rig.call('/api/local/devices')).passkeys.length, 1)
    })
  } catch (error) {
    await shot('fail')
    throw error
  } finally {
    await browser.close()
  }
}

// A browser on this Mac that last ran before 12-22: what waits there in the old format (a copy per path) goes up once.
async function old() {
  const { browser, tab, shot, saved } = await openTab()
  const box = id => ({ id, type: 'rectangle', x: 0, y: 0, width: 80, height: 60, version: 2, versionNonce: 7 })
  const image = { ...box('pic'), type: 'image', fileId: 'pix', status: 'saved', scale: [1, 1] }
  const pixel =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  const oldCopies = {
    'replica:main': { elements: [box('m')], acked: {} },
    'replica:Strata': { elements: [box('s')], acked: {} },
    'replica:Old sketch': { elements: [box('o'), image], acked: { o: '2:7' } },
    'replica:notes/a': { elements: [box('a')], acked: { a: '2:7' } },
    'file:pix': { id: 'pix', dataURL: pixel, mimeType: 'image/png', created: 1 },
  }
  const kv = (put = {}) =>
    tab.evaluate(
      put =>
        new Promise((done, fail) => {
          const open = indexedDB.open('excalidraw-canvas', 1)
          open.onupgradeneeded = () => open.result.createObjectStore('kv')
          open.onerror = () => fail(open.error)
          open.onsuccess = () => {
            const st = open.result.transaction('kv', 'readwrite').objectStore('kv')
            for (const [k, v] of Object.entries(put)) st.put(v, k)
            const keys = st.getAllKeys()
            keys.onsuccess = () => {
              open.result.close()
              done(keys.result)
            }
          }
        }),
      put,
    )
  try {
    const strata = (await rig.nodes()).find(n => n.path === 'Strata').id
    await step('the page "Strata" moved into a notebook "Strata"; its old name still finds the page', async () => {
      const id = randomUUID()
      const ops = [
        { do: 'create', id, kind: 'notebook', name: 'x', parent: null, order: 'z1' },
        { do: 'move', id: strata, parent: id },
        { do: 'rename', id, name: 'Strata' },
      ].map(o => ({ op: randomUUID(), ...o }))
      const { results } = await rig.call('/api/tree/ops', { method: 'POST', body: { ops } })
      assert.ok(results.every(r => r.ok))
      assert.equal((await rig.call('/api/elements', { board: 'Strata' })).status, 200)
    })
    await step('old copies with unsent edits arrive once, each on its own page', async () => {
      await tab.goto(`${rig.direct}/app.webmanifest`)
      await kv(oldCopies)
      await tab.goto(rig.direct)
      await saved()
      await until('the old copies are gone', async () => !(await kv()).some(k => String(k).startsWith('replica:')))
      const pages = (await rig.nodes()).filter(n => n.kind === 'page')
      const made = pages.filter(n => n.name === 'Old sketch')
      assert.deepEqual([pages.length, made.length], [4, 1])
      await until('the new page is on the Mac', async () => (await rig.elements(made[0].id)).length === 2)
      const ids = async p => (await rig.elements(p)).map(e => e.id)
      assert.deepEqual([await ids('main'), await ids(strata), await ids('notes/a')], [['m'], ['s'], []])
      assert.equal((await rig.call('/api/files?only=ids', { board: made[0].id })).ids.length, 1)
    })
  } catch (error) {
    await shot('fail')
    throw error
  } finally {
    await browser.close()
  }
}

try {
  await { api, page, old }[which]()
} catch (error) {
  console.error(`FAIL ${error.message}`)
  process.exitCode = 1
} finally {
  await rig.stop()
}
