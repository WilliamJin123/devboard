// The canvas tab's one door to its server. Every request goes through here (biome restricts fetch elsewhere),
// so a header, a timeout or the error shape changes in one place.
import type { LibraryItem } from '@excalidraw/excalidraw/types'

type Headers = Record<string, string>
export type Reply<T> = { ok: boolean; status: number; data: T }

// The page on screen: requests run on it unless they name another (`on`).
let shown: string | null = null
export const setShownPage = (id: string | null) => {
  shown = id
}
export const on = (page: string): Headers => ({ 'x-canvas-project': page })
// x-devboard-tab marks the canvas tab: the server shows it scratch areas (agents get them hidden).
const ours = (headers: Headers = {}): Headers => ({ 'x-devboard-tab': '1', ...(shown ? on(shown) : {}), ...headers })

// The session ended (the public door answers 401). App shows the sign-in card over the page.
type Gate = (signedIn: boolean) => void
let gate: Gate = () => {}
export const onGate = (g: Gate) => {
  gate = g
}

const SLOW_MS = 10_000 // a request with no answer fails; its edit waits on this device and goes again
async function send(
  url: string,
  init: RequestInit & { headers?: Headers; timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs = SLOW_MS, headers, ...rest } = init
  const r = await fetch(url, { ...rest, headers: ours(headers), signal: AbortSignal.timeout(timeoutMs) })
  if (r.status === 401) gate(false)
  // Cloudflare answers for a Mac that sleeps (502, 530): that is no answer from the Mac
  if (r.status >= 520 || r.status === 502 || r.status === 504) throw new Error('the Mac does not answer')
  return r
}

const JSON_HEADERS = { 'content-type': 'application/json' }
const parse = async <T>(r: Response): Promise<Reply<T>> => ({
  ok: r.ok,
  status: r.status,
  data: (await r.json().catch(() => ({}))) as T,
})
/** The Mac answered, and said no: this request fails again, others may not. */
export class Refused extends Error {
  constructor(
    why: string,
    readonly status: number,
  ) {
    super(why)
  }
}
export const failure = (reply: Reply<{ error?: string }>) =>
  new Refused(reply.data.error || `HTTP ${reply.status}`, reply.status)
/** The Mac has no such page: deleted, or not made yet. */
export const isGone = (error: unknown): boolean => error instanceof Refused && error.status === 404

// GET and parse; throws on a refused answer (the body's error, else the status).
export async function fetchJson<T>(url: string, init: { headers?: Headers; timeoutMs?: number } = {}): Promise<T> {
  const reply = await parse<T & { error?: string }>(await send(url, init))
  if (!reply.ok) throw failure(reply)
  return reply.data
}

// Why did the socket fail? 401 here means the session ended; no answer means the Mac or the network is away.
export const probeGate = (): Promise<void> =>
  send('/api/sync/status', { cache: 'no-store', timeoutMs: 8000 }).then(
    () => undefined,
    () => undefined,
  )

// GET and parse; null when the server is away or refuses.
export const getJson = <T>(url: string): Promise<T | null> => fetchJson<T>(url).catch(() => null)

// POST JSON; the parsed reply with its status, for callers that branch on it (a 409 on push).
export async function post<T>(url: string, body: unknown, headers: Headers = {}): Promise<Reply<T>> {
  const text = JSON.stringify(body)
  // a big push (a first upload, a picture) gets time to go up: 1 s per 100 KB
  const timeoutMs = SLOW_MS + text.length / 100
  return parse<T>(await send(url, { method: 'POST', headers: { ...JSON_HEADERS, ...headers }, body: text, timeoutMs }))
}

// POST JSON; throws on a refused answer or `success: false`.
export async function postJson<T>(url: string, body: unknown, headers: Headers = {}): Promise<T> {
  const reply = await post<T & { success?: boolean; error?: string }>(url, body, headers)
  if (!reply.ok || reply.data.success === false) throw failure(reply)
  return reply.data
}

// GET raw bytes (an image by id); null when absent or the server is away.
export const getBlob = (url: string): Promise<Blob | null> =>
  send(url, { timeoutMs: 60_000 })
    .then(r => (r.ok ? r.blob() : null))
    .catch(() => null)

// POST raw bytes (a thumbnail).
export async function postBinary(url: string, body: Blob, headers: Headers = {}): Promise<void> {
  const r = await send(url, { method: 'POST', headers: { 'content-type': body.type, ...headers }, body })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
}

// The canvas's own library pack (/lib/wren.excalidrawlib): brand logos, system design, stickies.
// Each item carries a category and search tags on top of Excalidraw's library item.
export type PackItem = LibraryItem & { name: string; category: string; tags?: string }
let packPromise: Promise<PackItem[]> | null = null
export const loadPack = (): Promise<PackItem[]> =>
  (packPromise ??= fetchJson<{ libraryItems?: PackItem[] }>('/lib/wren.excalidrawlib')
    .then(d => d.libraryItems ?? [])
    .catch(() => {
      packPromise = null
      return []
    }))
