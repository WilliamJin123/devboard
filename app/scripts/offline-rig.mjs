// A Mac that can sleep: dist/server.js on a throwaway folder, behind a proxy that can be cut (no route) or
// stalled (connects, never answers). The browser talks to the proxy; an "agent" talks to the server.
import { spawn } from 'node:child_process'
import { randomUUID as uuid } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runFolder } from './test-run.mjs'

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
  await page.locator('.shape-menu').getByLabel('Draw a box').click()
}

/** `copyOf`: start from a copy of a boards folder (projects/) in place of new pages. */
export async function startRig(pages = ['main'], { copyOf, port: fixed, door = false } = {}) {
  const root = fs.mkdtempSync(path.join(runFolder(), 'rig-'))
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
  const doorFront = door ? await freePort() : 0 // where the browser finds the door: a proxy too
  const direct = `http://127.0.0.1:${port}`
  let child
  const startServer = async () => {
    child = spawn(process.execPath, [path.join(app, 'dist/server.js')], {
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
              DEVBOARD_ORIGIN: `http://localhost:${doorFront}`,
              DEVBOARD_DOOR_PORT: String(doorPort),
            }
          : {}),
      },
      stdio: 'inherit',
    })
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
  }
  await startServer()
  const stopServer = async () => {
    const gone = new Promise(r => child.once('exit', r))
    child.kill('SIGTERM')
    await gone
  }

  let link = 'up'
  let lag = 0
  const open = new Set()
  const pass = to => client => {
    open.add(client)
    client.on('close', () => open.delete(client)).on('error', () => {})
    if (link === 'cut') return client.destroy()
    if (link === 'stall') return
    const mac = net.connect(to, '127.0.0.1')
    open.add(mac)
    mac.on('close', () => open.delete(mac)).on('error', () => client.destroy())
    if (lag) {
      // a far network: each piece arrives `lag` ms later, in order
      const late = (from, to) => {
        from.on('data', d => setTimeout(() => to.destroyed || to.write(d), lag))
        from.on('end', () => setTimeout(() => to.end(), lag))
      }
      late(client, mac)
      late(mac, client)
    } else client.pipe(mac).pipe(client)
    client.on('close', () => mac.destroy())
    mac.on('close', () => setTimeout(() => client.destroy(), lag && lag + 20))
  }
  const proxyPort = await freePort()
  const proxies = [[proxyPort, port], ...(door ? [[doorFront, doorPort]] : [])].map(([at, to]) =>
    net.createServer(pass(to)).listen(at, '127.0.0.1'),
  )
  await Promise.all(proxies.map(s => new Promise(r => (s.listening ? r() : s.once('listening', r)))))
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
    doorUrl: `http://localhost:${doorFront}`,
    url: `http://localhost:${proxyPort}`,
    root,
    projects,
    call,
    nodes: async () => (await call('/api/tree')).nodes,
    elements: async board => (await call('/api/elements', { board })).elements ?? [],
    cut: () => setLink('cut'),
    stall: () => setLink('stall'),
    wake: () => setLink('up'),
    /** Each way takes this long from now on, as through the tunnel. */
    delay: ms => {
      lag = ms
    },
    /** What GitHub would have now. */
    backup: () => fs.cpSync(projects, path.join(root, 'backup'), { recursive: true, filter: f => !/lock/.test(f) }),
    /** A new Mac, with that backup. */
    restore: async () => {
      await stopServer()
      fs.rmSync(projects, { recursive: true, force: true })
      fs.cpSync(path.join(root, 'backup'), projects, { recursive: true })
      fs.rmSync(path.join(root, 'store-id'), { force: true })
      await startServer()
    },
    stop: async () => {
      for (const s of proxies) s.close()
      for (const s of open) s.destroy()
      await stopServer()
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
