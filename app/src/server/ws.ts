import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import WebSocket, { WebSocketServer } from 'ws'
import { actor, type BoardStore, board, onBoard, onSaved } from '../core/board-store.js'
import { compact } from '../core/compact.js'
import logger from '../logger.js'
import type { InitialElementsMessage, SyncStatusMessage, WebSocketMessage } from '../types.js'
import { boardName, currentNode, findNode, PROJECTS_DIR, setCurrent, setInUse, storeOf } from './boards.js'

// Each socket is on one page. An edit goes to the sockets on its page; page_changed goes to all of them,
// so a device knows which of its copies are old.
interface Client {
  /** The page id on screen; null in single-canvas mode. */
  page: string | null
  /** The tab pulls its scene by delta (/api/projects/scene): no full scene on connect. */
  pull: boolean
}
export const clients = new Map<WebSocket, Client>()
setInUse(id => [...clients.values()].some(c => c.page === id))

/** The tabs that show this request's board. */
export const viewers = (store: BoardStore = board()): WebSocket[] =>
  [...clients].filter(([ws, c]) => c.page === store.id && ws.readyState === WebSocket.OPEN).map(([ws]) => ws)

export function sceneMessage(): InitialElementsMessage {
  return {
    type: 'initial_elements',
    elements: Array.from(board().elements.values(), compact),
    project: boardName(),
    // ids only: a tab keeps each image (IndexedDB) and gets a missing one from /api/files/:id
    fileIds: [...board().files.keys()],
  }
}

function send(to: Iterable<WebSocket>, message: WebSocketMessage): void {
  const data = JSON.stringify(message)
  for (const ws of to) {
    try {
      if (ws.readyState === WebSocket.OPEN) ws.send(data)
    } catch {
      logger.warn('Failed to send to client, removing')
      clients.delete(ws)
    }
  }
}
/** To the tabs on this request's board. */
export const broadcast = (message: WebSocketMessage): void =>
  send(viewers(), board().id ? { ...message, page: board().id } : message)
/** To every tab. */
export const broadcastAll = (message: WebSocketMessage): void => send(clients.keys(), message)

// After the edit itself went out: a tab that has this number has the edit.
onSaved(store => {
  const { id, rev } = store,
    by = actor()
  if (id) setImmediate(() => broadcastAll({ type: 'page_changed', page: id, rev, by }))
})

/** Decides whether a socket may open; the public door asks for a session (door.ts). */
export type Admit = (req: IncomingMessage) => boolean

/** Returns: close every socket that came in here. */
export function attachWebSockets(server: Server, admit: Admit = () => true): () => void {
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: { threshold: 1024 } })
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (!admit(req)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      return
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req))
  })
  // Ping every 25s. A link with no traffic through the tunnel stays open, and a client with no pong is dropped.
  const ponged = new WeakMap<WebSocket, boolean>()
  setInterval(() => {
    for (const ws of wss.clients) {
      if (ponged.get(ws) === false) {
        ws.terminate()
        continue
      }
      ponged.set(ws, false)
      ws.ping()
    }
  }, 25_000).unref()

  wss.on('connection', (ws: WebSocket, req) => {
    const query = new URL(req.url ?? '/', 'http://x').searchParams
    const node = PROJECTS_DIR ? (findNode(query.get('page')) ?? currentNode()) : null
    const client: Client = { page: node?.id ?? null, pull: query.get('scene') === 'pull' }
    clients.set(ws, client)
    ponged.set(ws, true)
    ws.on('pong', () => ponged.set(ws, true))
    logger.info('New WebSocket connection established')

    const greet = () => {
      if (!client.pull) ws.send(JSON.stringify(sceneMessage()))
      const status: SyncStatusMessage = {
        type: 'sync_status',
        elementCount: board().elements.size,
        timestamp: new Date().toISOString(),
      }
      ws.send(JSON.stringify(status))
    }
    try {
      if (node?.kind === 'page') onBoard(storeOf(node), greet)
      else if (!node) greet()
    } catch (error) {
      logger.error('Could not load the page of a new tab:', error)
    }

    // {type: 'show', page}: the tab turned to another page
    ws.on('message', raw => {
      try {
        const m = JSON.parse(String(raw)) as { type?: string; page?: string }
        const page = m.type === 'show' && PROJECTS_DIR ? findNode(m.page) : null
        if (page?.kind !== 'page') return
        client.page = page.id
        setCurrent(page)
      } catch {
        logger.warn('Unreadable message from a tab')
      }
    })
    ws.on('close', () => {
      clients.delete(ws)
      logger.info('WebSocket connection closed')
    })
    ws.on('error', error => {
      logger.error('WebSocket error:', error)
      clients.delete(ws)
    })
  })
  return () => {
    for (const ws of wss.clients) ws.close(1012, 'sign in again')
  }
}
