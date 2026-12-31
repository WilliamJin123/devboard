import { createServer } from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import compression from 'compression'
import dotenv from 'dotenv'
import express, { type NextFunction, type Request, type Response } from 'express'
import { type BoardStore, board, defaultStore, onBoard, setDefaultStore } from './core/board-store.js'
import {
  acquireDurableStateLock,
  durableStatePath,
  loadDurableState,
  releaseDurableStateLock,
} from './core/canvas-persistence.js'
import { isMainModule } from './core/entry.js'
import { removePidFile, writePidFile } from './core/pidfile.js'
import logger from './logger.js'
import { closeStores, currentNode, findNode, PROJECTS_DIR, setCurrent, storeOf, tree } from './server/boards.js'
import {
  admitAtDoor,
  admitLocal,
  DOOR_HOST,
  DOOR_PORT,
  makeDoor,
  makeLocalFront,
  whenSignedOut,
} from './server/door.js'
import { mountElements } from './server/elements.js'
import { mountExport } from './server/export.js'
import { mountFiles } from './server/files.js'
import { mountHandwriting } from './server/handwriting.js'
import { mountHistory, saveMissed } from './server/history.js'
import { mountMedia } from './server/media.js'
import { mountNotes } from './server/notes.js'
import { fail } from './server/reply.js'
import { mountScene } from './server/scene.js'
import { isTab } from './server/scratch.js'
import { mountSnapshots } from './server/snapshots.js'
import { finishBegun, mountTree, reviveFromTrash } from './server/tree.js'
import { mountViewport } from './server/viewport.js'
import { attachWebSockets, clients } from './server/ws.js'

// Load environment variables
dotenv.config()

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
// Two fronts of one app: this Mac's, and the tunnel's (server/door.ts)
const server = createServer(makeLocalFront(app))
const door = DOOR_HOST ? createServer(makeDoor(app)) : null

// gzip JSON replies (scene deltas); media and images are already compressed
app.use(compression())
app.use(express.json({ limit: '10mb' }))

// The page
app.use(
  express.static(path.join(__dirname, '../dist/frontend'), {
    // a file with a hash in its name never changes; the page and the worker are asked for each time
    setHeaders: (res, file) => {
      if (/[/\\]assets[/\\].*-[\w-]{8}\.\w+$/.test(file))
        res.set('Cache-Control', 'public, max-age=31536000, immutable')
      else if (/(index\.html|sw\.js)$/.test(file)) res.set('Cache-Control', 'no-store') // Cloudflare keeps the rest
    },
  }),
)
// Serve Excalidraw fonts so the font subsetting worker can fetch them for export
app.use('/assets/fonts', express.static(path.join(__dirname, '../node_modules/@excalidraw/excalidraw/dist/prod/fonts')))

const forGood = { immutable: true, maxAge: '365d', index: false }
app.use(
  '/fonts',
  express.static(path.join(__dirname, '../node_modules/@excalidraw/excalidraw/dist/prod/fonts'), forGood),
)
// The icon pack (library/), for the Icons panel and `#addLibrary=`
app.get('/lib/:pack([a-z0-9-]+).excalidrawlib', (req: Request, res: Response) => {
  res
    .set('Cache-Control', 'no-cache')
    .type('json')
    .sendFile(path.join(__dirname, '../../library', `${req.params.pack}.excalidrawlib`), err => {
      if (err && !res.headersSent) res.status(404).end()
    })
})

attachWebSockets(server, admitLocal)
if (door) {
  const endAll = attachWebSockets(door, admitAtDoor)
  whenSignedOut(endAll) // each comes back at once and shows its session again
}

// Local patch: a request runs on the board it names (x-canvas-project: a path or a page id), else on the page
// a tab showed last. Any board takes reads and writes, open in a tab or not. A name no page has is refused,
// so a typo never lands on another board. Design: designs/2026-12-22-ipad-notebooks.md (1).
const NO_BOARD = /^\/(tree|projects|history|media|auth|events|watchers|terminals|sessions|handwriting)(\/|$)/
// A push to a page deleted meanwhile brings the page back with its edits; a read does not.
const PUSH = /^POST \/(elements\/push|files)$/
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (!PROJECTS_DIR || NO_BOARD.test(req.path)) return next()
  const raw = req.header('x-canvas-project')
  let name = raw
  try {
    name = raw && decodeURIComponent(raw)
  } catch {
    /* a plain name with a % in it */
  }
  const by = isTab(req) ? 'tab' : 'agent'
  const found = name
    ? (findNode(name) ?? (by === 'tab' && PUSH.test(`${req.method} ${req.path}`) ? reviveFromTrash(name) : null))
    : currentNode()
  if (found?.kind !== 'page') {
    res.status(404).json({
      success: false,
      error: found
        ? `"${name}" is a notebook; name a page in it`
        : `no board "${name}". Make it: draw project open "${name}"`,
      code: 'no_board',
    })
    return
  }
  try {
    onBoard(storeOf(found), next, by)
  } catch (error) {
    logger.error(`Could not load "${found.path}"`, error)
    fail(res, 500, `could not load "${found.path}": ${(error as Error).message}`)
  }
})

// Routes, in the order they were registered when they all sat in this file.
mountElements(app)
mountFiles(app)
mountMedia(app)
mountExport(app)
mountViewport(app)
mountSnapshots(app)

// Serve the frontend
app.get('/', (_req: Request, res: Response) => {
  const htmlFile = path.join(__dirname, '../dist/frontend/index.html')
  res.sendFile(htmlFile, err => {
    if (err) {
      logger.error('Error serving frontend:', err)
      res.status(404).send('Frontend not found. Please run "npm run build" first.')
    }
  })
})

mountNotes(app)
mountTree(app)
mountHistory(app)
mountHandwriting(app)
mountScene(app)

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    elements_count: board().elements.size,
    websocket_clients: clients.size,
    // Image renderers available right now: headless (always, in-process) and
    // the number of browser tabs that can render on request
    renderers: { node: true, browser: clients.size },
    ...(durableStatePath() ? { durable_state_enabled: true } : {}),
    // Identity for `stop`: it must only ever signal a process that both
    // identifies as this service AND self-reports its pid — never a pid
    // from a stale pidfile or an unrelated app squatting on the port.
    service: 'mcp-excalidraw-canvas',
    pid: process.pid,
  })
})

// Sync status endpoint
app.get('/api/sync/status', (_req: Request, res: Response) => {
  res.json({
    success: true,
    elementCount: board().elements.size,
    ...(durableStatePath() ? { durableStateEnabled: true } : {}),
    timestamp: new Date().toISOString(),
    memoryUsage: {
      heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024), // MB
      heapTotal: Math.round(process.memoryUsage().heapTotal / 1024 / 1024), // MB
    },
    websocketClients: clients.size,
  })
})

// Error handling middleware
app.use((err: Error & { type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  if (err.type === 'entity.too.large') return void fail(res, 413, 'too large for one request: 10 MB at most')
  logger.error('Unhandled error:', err)
  fail(res, 500, 'Internal server error')
})

// Start server
const PORT = parseInt(process.env.PORT || '3000', 10)
const HOST = process.env.HOST || '127.0.0.1'
const LOOPBACK_GUARD_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0', '::'])
const LOOPBACK_ADDRESSES = ['127.0.0.1', '::1']

function formatHostForUrl(host: string): string {
  return host.includes(':') ? `[${host}]` : host
}

function canConnect(host: string, port: number): Promise<boolean> {
  return new Promise(resolve => {
    let settled = false
    const socket = net.createConnection({ host, port })

    const finish = (isOpen: boolean): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(isOpen)
    }

    socket.setTimeout(250)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

async function findExistingLoopbackListener(port: number): Promise<string | null> {
  for (const host of LOOPBACK_ADDRESSES) {
    if (await canConnect(host, port)) {
      return host
    }
  }
  return null
}

function releaseDurableStateLockSafely(): void {
  try {
    if (PROJECTS_DIR) closeStores()
    else onBoard(defaultStore(), releaseDurableStateLock)
  } catch (error) {
    logger.error('Failed to release canvas data-directory lock:', error)
  }
}

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    const address = (error as NodeJS.ErrnoException & { address?: string }).address || HOST
    logger.error(`Canvas server port ${PORT} is already in use on ${formatHostForUrl(address)}.`)
  } else if (error.code === 'EACCES') {
    logger.error(`Canvas server cannot bind ${formatHostForUrl(HOST)}:${PORT}: permission denied.`)
  } else {
    logger.error('Failed to start canvas server:', error)
  }
  releaseDurableStateLockSafely()
  process.exit(1)
})

/** The page shown last, or the newest that loads: a broken or locked page is alone with its error. */
function firstStore(): BoardStore | null {
  const last = currentNode()
  const others = tree().filter(n => n.kind === 'page' && n.id !== last.id)
  for (const node of [last, ...others.sort((a, b) => b.rev - a.rev)]) {
    try {
      const store = storeOf(node)
      if (node !== last) setCurrent(node)
      return store
    } catch (error) {
      logger.error(`Could not load "${node.path}"; the start goes on without it:`, error)
    }
  }
  return null
}

async function startServer(): Promise<void> {
  if (!PROJECTS_DIR) {
    acquireDurableStateLock()
    let durableState: ReturnType<typeof loadDurableState>
    try {
      durableState = loadDurableState()
    } catch (error) {
      releaseDurableStateLockSafely()
      throw error
    }
    if (durableState.loaded) {
      logger.info('Loaded durable canvas state', {
        elements: durableState.elements,
        files: durableState.files,
        snapshots: durableState.snapshots,
      })
    } else if (durableState.enabled) {
      logger.info('Durable canvas state enabled; starting without an existing checkpoint')
    }
  }

  if (LOOPBACK_GUARD_HOSTS.has(HOST)) {
    const existingHost = await findExistingLoopbackListener(PORT)
    if (existingHost) {
      logger.error(
        `Refusing to start canvas server on ${formatHostForUrl(HOST)}:${PORT}: ` +
          `${formatHostForUrl(existingHost)}:${PORT} is already listening. ` +
          'This prevents duplicate IPv4/IPv6 canvas servers from splitting state.',
      )
      releaseDurableStateLockSafely()
      process.exit(1)
    }
  }

  if (PROJECTS_DIR) {
    // before the first request, and only once no other server runs: that one holds its pages' locks
    finishBegun()
    const store = firstStore()
    if (store) setDefaultStore(store)
    void saveMissed()
  }

  // The pidfile identifies the listening process for CLI lifecycle commands.
  // The data-directory lock independently protects durable-state ownership.
  let ownsPidFile = false

  server.listen(PORT, HOST, () => {
    const hostForUrl = formatHostForUrl(HOST)
    logger.info(`POC server running on http://${hostForUrl}:${PORT}`)
    logger.info(`WebSocket server running on ws://${hostForUrl}:${PORT}`)

    // Written only after listen succeeds so stale files can't shadow a
    // server that never came up; lets `excalidraw-canvas stop` find us.
    writePidFile(PORT, process.pid)
    ownsPidFile = true
  })
  // a door that cannot open must not take this Mac's own front down
  door?.on('error', error => logger.error(`The door (127.0.0.1:${DOOR_PORT}) did not open:`, error))
  door?.listen(DOOR_PORT, '127.0.0.1', () => logger.info(`Door for ${DOOR_HOST} on http://127.0.0.1:${DOOR_PORT}`))

  const shutdown = (signal: NodeJS.Signals): void => {
    logger.info(`Received ${signal}, shutting down canvas server`)
    if (ownsPidFile) removePidFile(PORT)
    door?.close()
    server.close(() => {
      releaseDurableStateLockSafely()
      process.exit(0)
    })
    // Force-exit if open sockets keep the server from closing promptly.
    setTimeout(() => {
      releaseDurableStateLockSafely()
      process.exit(0)
    }, 2000).unref()
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('exit', () => {
    if (ownsPidFile) removePidFile(PORT)
    releaseDurableStateLockSafely()
  })
}

// Start the canvas server only when this file is the process entry point
// (`node dist/server.js`, `npm run canvas`, or spawned by the CLI/MCP
// auto-start). Importing this module must never start the server.
if (isMainModule(import.meta.url)) {
  void startServer().catch(error => {
    logger.error('Failed to start canvas server:', error)
    releaseDurableStateLockSafely()
    process.exit(1)
  })
}

export { startServer }
export default app
