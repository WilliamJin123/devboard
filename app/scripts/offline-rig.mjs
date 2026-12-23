// A Mac that can sleep: dist/server.js on a throwaway folder, behind a proxy that can be cut (no route) or
// stalled (connects, never answers). The browser talks to the proxy; an "agent" talks to the server.
import { spawn } from 'node:child_process'
import { randomUUID as uuid } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const wait = ms => new Promise(r => setTimeout(r, ms))
const freePort = () =>
  new Promise(done => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => done(port))
    })
  })

/** The box, from the toolbar's Shapes menu. */
export async function takeBox(page) {
  await page.getByRole('button', { name: 'Shapes' }).click()
  await page.locator('.shapes').getByLabel('Box').click()
}

/** `copyOf`: start from a copy of a boards folder (projects/) in place of new pages. */
export async function startRig(pages = ['main'], { copyOf, port: fixed, door = false } = {}) {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'devboard-offline-'))
  const projects = path.join(root, 'projects')
  if (copyOf)
    fs.cpSync(copyOf, projects, {
      recursive: true,
      preserveTimestamps: true,
      filter: f => !/^\.git$|lock/.test(path.basename(f)),
    })
  fs.mkdirSync(path.join(projects, pages[0]), { recursive: true })
  fs.writeFileSync(path.join(root, 'current'), pages[0])
  const port = fixed ?? (await freePort())
  const doorPort = door ? await freePort() : 0
  const child = spawn(process.execPath, [path.join(app, 'dist/server.js')], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      LOG_LEVEL: 'error',
      EXCALIDRAW_PROJECTS_DIR: projects,
      EXCALIDRAW_CURRENT_FILE: path.join(root, 'current'),
      ...(door
        ? {
            DEVBOARD_HOST: 'localhost',
            DEVBOARD_ORIGIN: `http://localhost:${doorPort}`,
            DEVBOARD_DOOR_PORT: String(doorPort),
            DEVBOARD_LOCAL_NAMES: 'old.localhost',
          }
        : {}),
    },
    stdio: 'inherit',
  })
  const direct = `http://127.0.0.1:${port}`
  for (
    let i = 0;
    !(await fetch(`${direct}/health`).then(
      r => r.ok,
      () => false,
    ));
    i++
  ) {
    if (i > 300 || child.exitCode !== null) throw new Error('rig: the server did not start')
    await wait(100)
  }

  let link = 'up'
  const open = new Set()
  const proxy = net.createServer(client => {
    open.add(client)
    client.on('close', () => open.delete(client)).on('error', () => {})
    if (link === 'cut') return client.destroy()
    if (link === 'stall') return
    const mac = net.connect(port, '127.0.0.1')
    open.add(mac)
    mac.on('close', () => open.delete(mac)).on('error', () => client.destroy())
    client.pipe(mac).pipe(client)
    client.on('close', () => mac.destroy())
    mac.on('close', () => client.destroy())
  })
  const proxyPort = await freePort()
  await new Promise(r => proxy.listen(proxyPort, '127.0.0.1', r))
  const setLink = to => {
    link = to
    if (to === 'cut') for (const s of open) s.destroy()
    // stalled: live sockets stay open and go quiet
    if (to === 'stall')
      for (const s of open) {
        s.unpipe()
        s.pause()
      }
    if (to === 'up') for (const s of open) s.destroy() // what a woken Mac's peers see
  }

  const call = async (url, { method = 'GET', board, body } = {}) => {
    const r = await fetch(direct + url, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(board ? { 'x-canvas-project': encodeURIComponent(board) } : {}),
      },
      body: body && JSON.stringify(body),
    })
    return { status: r.status, ...(await r.json().catch(() => ({}))) }
  }
  // the other pages, each in its notebook, as a tab would make them
  const books = new Map()
  const ops = []
  pages.slice(1).forEach((p, i) => {
    const [book, name] = p.includes('/') ? p.split('/') : [null, p]
    if (book && !books.has(book)) {
      books.set(book, uuid())
      ops.push({
        op: uuid(),
        id: books.get(book),
        do: 'create',
        kind: 'notebook',
        name: book,
        parent: null,
        order: `a${5 + books.size}`,
      })
    }
    ops.push({
      op: uuid(),
      id: uuid(),
      do: 'create',
      kind: 'page',
      name,
      parent: books.get(book) ?? null,
      order: `a${1 + i}`,
    })
  })
  if (ops.length) {
    const made = await call('/api/tree/ops', { method: 'POST', body: { ops } })
    const bad = made.results?.find(r => !r.ok)
    if (!made.results || bad) throw new Error(`rig: could not make the pages: ${JSON.stringify(bad ?? made)}`)
  }
  return {
    direct,
    doorUrl: `http://localhost:${doorPort}`,
    url: `http://localhost:${proxyPort}`,
    root,
    projects,
    call,
    nodes: async () => (await call('/api/tree')).nodes,
    elements: async board => (await call('/api/elements', { board })).elements ?? [],
    cut: () => setLink('cut'),
    stall: () => setLink('stall'),
    wake: () => setLink('up'),
    stop: async () => {
      proxy.close()
      for (const s of open) s.destroy()
      const gone = new Promise(r => child.once('exit', r))
      child.kill('SIGTERM')
      await gone
      fs.rmSync(root, { recursive: true, force: true })
    },
  }
}

/** Try until it is true; the last error or value says what was wrong. */
export async function until(what, test, ms = 15_000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    try {
      last = await test()
      if (last) return last
    } catch (error) {
      last = error
    }
    await wait(120)
  }
  throw new Error(`waited ${ms} ms for: ${what} (last: ${last instanceof Error ? last.message : JSON.stringify(last)})`)
}
