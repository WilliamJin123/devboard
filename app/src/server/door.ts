// Who may come in. One app, two fronts. The local front (127.0.0.1:3100) is this Mac's own: it answers only to
// local names, so no website can reach it through a trick with DNS. The door (127.0.0.1:3102) is what the
// tunnel reaches: every read, write and socket needs a session, and a session needs a passkey. The page's own
// code is public (so is its repo): with no session the app still opens, from the device, and asks for Face ID.
// Design: designs/2026-12-22-ipad-notebooks.md (4).
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import * as fs from 'node:fs'
import type { IncomingMessage } from 'node:http'
import path from 'node:path'
import {
  type AuthenticatorTransport,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server'
import { parse } from 'cookie'
import express, { type Express, type NextFunction, type Request, type Response } from 'express'
import qrcode from 'qrcode-generator'
import logger from '../logger.js'
import { PROJECTS_DIR } from './boards.js'
import { fail } from './reply.js'

/** The public name; with none there is no door. */
export const DOOR_HOST = process.env.DEVBOARD_HOST ?? ''
export const DOOR_PORT = Number(process.env.DEVBOARD_DOOR_PORT || 3102)
const ORIGIN = process.env.DEVBOARD_ORIGIN ?? `https://${DOOR_HOST}`
/** As the Host header says it: with the port where there is one (tests). */
const DOOR_HOST_PORT = DOOR_HOST && new URL(ORIGIN).host
const DAY = 86_400_000
const SESSION_MS = 365 * DAY
const COOKIE = '__Host-devboard'

interface Passkey {
  id: string
  publicKey: string
  counter: number
  transports?: AuthenticatorTransport[]
  added: string
}
interface Session {
  id: string
  /** Of the token; the token itself is only in the device's cookie. */
  hash: string
  device: string
  since: string
  seen: number
}
interface Book {
  user: string
  passkeys: Passkey[]
  sessions: Session[]
  invites: { hash: string; until: number }[]
}

const file = () => process.env.DEVBOARD_AUTH_FILE ?? path.join(PROJECTS_DIR ?? '.', '..', 'auth.json')
let book: Book | null = null
const read = (): Book => {
  if (book) return book
  try {
    book = JSON.parse(fs.readFileSync(file(), 'utf8')) as Book
  } catch (error) {
    // a broken file must never read as "nobody has joined"
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    book = { user: randomUUID(), passkeys: [], sessions: [], invites: [] }
  }
  return book
}
const save = () => {
  const tmp = `${file()}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify(read(), null, 2)}\n`, { mode: 0o600 })
  fs.renameSync(tmp, file())
}
const hash = (secret: string) => createHash('sha256').update(secret).digest('hex')
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

function sessionOf(req: IncomingMessage): Session | null {
  const token = parse(req.headers.cookie ?? '')[COOKIE]
  if (!token) return null
  const h = hash(token)
  const s = read().sessions.find(x => same(x.hash, h))
  return s && Date.now() - s.seen < SESSION_MS ? s : null
}
const giveCookie = (res: Response, token: string) =>
  res.append(
    'Set-Cookie',
    `${COOKIE}=${token}; Path=/; Max-Age=${SESSION_MS / 1000}; HttpOnly; Secure; SameSite=Strict`,
  )
function startSession(res: Response, device: unknown): void {
  const token = randomBytes(32).toString('base64url')
  const now = Date.now()
  const name =
    String(device ?? '')
      .replace(/[^\w ]/g, '')
      .slice(0, 24) || 'device'
  const b = read()
  b.sessions = b.sessions.filter(s => now - s.seen < SESSION_MS)
  b.sessions.push({
    id: randomUUID().slice(0, 8),
    hash: hash(token),
    device: name,
    since: new Date(now).toISOString(),
    seen: now,
  })
  save()
  giveCookie(res, token)
}

// Challenges live 5 minutes and work once.
const asked = new Map<string, number>()
const ask = (challenge: string) => {
  for (const [c, until] of asked) if (until < Date.now()) asked.delete(c)
  asked.set(challenge, Date.now() + 5 * 60_000)
}
const answered = (challenge: string) => {
  const until = asked.get(challenge) ?? 0
  asked.delete(challenge)
  return until > Date.now()
}

// 20 tries a minute from one address. A code has 50 bits and lives minutes: no rate makes a guess likely.
const tries = new Map<string, { n: number; until: number }>()
const slow = (req: Request, res: Response, next: NextFunction) => {
  const from = req.get('cf-connecting-ip') ?? req.socket.remoteAddress ?? ''
  const now = Date.now()
  for (const [ip, t] of tries) if (t.until < now) tries.delete(ip)
  const t = tries.get(from) ?? { n: 0, until: now + 60_000 }
  tries.set(from, { ...t, n: t.n + 1 })
  if (t.n >= 20) return void fail(res, 429, 'too many tries; wait a minute')
  next()
}

const LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789' // none that look alike
const newCode = () => Array.from(randomBytes(11), b => LETTERS[b % LETTERS.length]).join('')
const invited = (code: unknown) => {
  const h = hash(
    String(code ?? '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, ''),
  )
  return read().invites.find(i => i.until > Date.now() && same(i.hash, h))
}

function mountSignIn(door: Express): void {
  const auth = express.Router()
  auth.use(express.json({ limit: '64kb' }))
  auth.get('/me', (req, res) => {
    const s = sessionOf(req)
    res.json({ success: true, in: !!s, joined: read().passkeys.length > 0 })
  })
  auth.use(slow)

  auth.post('/in/options', async (_req, res) => {
    const options = await generateAuthenticationOptions({ rpID: DOOR_HOST, userVerification: 'required' })
    ask(options.challenge)
    res.json(options)
  })
  auth.post('/in', async (req, res) => {
    const key = read().passkeys.find(p => p.id === req.body?.response?.id)
    if (!key) return fail(res, 401, 'this passkey is not known here')
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response: req.body.response,
      expectedChallenge: answered,
      expectedOrigin: ORIGIN,
      expectedRPID: DOOR_HOST,
      requireUserVerification: true,
      credential: {
        id: key.id,
        publicKey: Buffer.from(key.publicKey, 'base64url'),
        counter: key.counter,
        transports: key.transports,
      },
    })
    if (!verified) return fail(res, 401, 'the passkey was not accepted')
    key.counter = authenticationInfo.newCounter
    startSession(res, req.body.device)
    logger.info('Signed in')
    res.json({ success: true })
  })

  auth.post('/join/options', async (req, res) => {
    if (!invited(req.body?.code)) return fail(res, 401, 'that code is wrong or too old')
    const { user, passkeys } = read()
    const options = await generateRegistrationOptions({
      rpName: 'Devboard',
      rpID: DOOR_HOST,
      userName: 'Devboard',
      userID: Buffer.from(user),
      attestationType: 'none',
      excludeCredentials: passkeys.map(({ id, transports }) => ({ id, transports })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    })
    ask(options.challenge)
    res.json(options)
  })
  auth.post('/join', async (req, res) => {
    const invite = invited(req.body?.code)
    if (!invite) return fail(res, 401, 'that code is wrong or too old')
    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response: req.body.response,
      expectedChallenge: answered,
      expectedOrigin: ORIGIN,
      expectedRPID: DOOR_HOST,
      requireUserVerification: true,
    })
    if (!verified) return fail(res, 401, 'the passkey was not accepted')
    const { credential } = registrationInfo
    const b = read()
    b.invites = b.invites.filter(i => i !== invite)
    b.passkeys.push({
      id: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      counter: credential.counter,
      transports: credential.transports as AuthenticatorTransport[] | undefined,
      added: new Date().toISOString(),
    })
    startSession(res, req.body.device)
    logger.info('A passkey joined')
    res.json({ success: true })
  })
  auth.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
    logger.warn('Sign-in refused:', error.message)
    fail(res, 401, 'the passkey was not accepted')
  })
  door.use('/api/auth', auth)
}

const NEEDS_SESSION = /^\/(api|media|health)(\/|$)/i
const fromHere = (req: IncomingMessage) => req.headers.origin === ORIGIN

/** May this socket open? Browsers send cookies with a socket from any site, so its origin counts too. */
export const admitAtDoor = (req: IncomingMessage): boolean =>
  req.headers.host === DOOR_HOST_PORT && fromHere(req) && !!sessionOf(req)

/** The front the tunnel reaches. */
export function makeDoor(app: Express): Express {
  const door = express()
  door.disable('x-powered-by')
  door.use((req, res, next) => {
    if (req.headers.host !== DOOR_HOST_PORT) return void res.status(421).end()
    res.set({ 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' })
    if (req.method !== 'GET' && req.method !== 'HEAD' && !fromHere(req)) return void fail(res, 403, 'wrong origin')
    next()
  })
  mountSignIn(door)
  door.use((req, res, next) => {
    // express matches paths with any case and with %-escapes: judge the path it will match
    let at = '/api'
    try {
      at = decodeURIComponent(req.path)
    } catch {
      /* unreadable: ask for a session */
    }
    if (!NEEDS_SESSION.test(at.replace(/^\/+/, '/'))) return next()
    const s = sessionOf(req)
    if (!s)
      return void res
        .set('Cache-Control', 'no-store')
        .status(401)
        .json({ success: false, error: 'signed out', code: 'signed_out' })
    if (/^\/api\/local(\/|$)/i.test(at)) return void fail(res, 404, 'only on the Mac')
    if (Date.now() - s.seen > DAY) {
      s.seen = Date.now()
      save()
      giveCookie(res, parse(req.headers.cookie ?? '')[COOKIE] ?? '')
    }
    next()
  })
  door.use(app)
  return door
}

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]']
const LOCAL = new Set([...LOOPBACK, ...(process.env.DEVBOARD_LOCAL_NAMES ?? '').split(',').filter(Boolean)])
const nameOf = (host: string | undefined) => (host ?? '').replace(/:\d+$/, '').toLowerCase()
export const admitLocal = (req: IncomingMessage): boolean => {
  if (!LOCAL.has(nameOf(req.headers.host))) return false
  const { origin } = req.headers
  return !origin || isLocalPage(origin)
}
const isLocalPage = (origin: string) => {
  try {
    const u = new URL(origin)
    return LOCAL.has(nameOf(u.host)) || u.protocol === 'vscode-webview:'
  } catch {
    return false
  }
}

/** This Mac's own front: agents, the CLI, a tab at localhost. */
export function makeLocalFront(app: Express): Express {
  const front = express()
  front.use((req, res, next) => {
    if (!admitLocal(req)) return void fail(res, 403, 'this canvas answers only to this Mac')
    next()
  })
  // the old public name still works and says where Devboard is now
  front.get('/api/auth/me', (req, res) => {
    const moved = DOOR_HOST && !LOOPBACK.includes(nameOf(req.headers.host)) ? { moved: true } : {}
    res.json({ success: true, in: true, joined: true, ...moved })
  })
  // `draw invite` and `draw devices`
  front.post('/api/local/invite', express.json(), (req, res) => {
    if (!DOOR_HOST) return fail(res, 409, 'no public address is set')
    const minutes = Math.min(60 * 24, Math.max(1, Number(req.body?.minutes) || 10))
    const code = newCode()
    const b = read()
    b.invites = [
      ...b.invites.filter(i => i.until > Date.now()),
      { hash: hash(code), until: Date.now() + minutes * 60_000 },
    ]
    save()
    const link = `${ORIGIN}/#join=${code}`
    const qr = qrcode(0, 'M')
    qr.addData(link)
    qr.make()
    res.json({
      success: true,
      code: code.replace(/(.{4})(.{3})(.{4})/, '$1-$2-$3'),
      link,
      minutes,
      qr: qr.createASCII(1, 2),
    })
  })
  front.get('/api/local/devices', (_req, res) => {
    const { sessions, passkeys } = read()
    res.json({
      success: true,
      passkeys: passkeys.map(({ id, added }) => ({ id: id.slice(0, 8), added })),
      devices: sessions.map(({ hash: _hash, ...s }) => ({ ...s, seen: new Date(s.seen).toISOString() })),
    })
  })
  // A device out: its session ends now. `keys`: every passkey and session, for a lost iPad.
  front.post('/api/local/devices/rm', express.json(), (req, res) => {
    const b = read()
    const before = b.sessions.length + b.passkeys.length
    if (req.body?.all === true) Object.assign(b, { sessions: [], passkeys: [], invites: [] })
    else {
      b.sessions = b.sessions.filter(s => s.id !== req.body?.id)
      b.passkeys = b.passkeys.filter(k => k.id.slice(0, 8) !== req.body?.id)
    }
    if (req.body?.all !== true && b.sessions.length + b.passkeys.length === before)
      return fail(res, 404, 'no such device')
    save()
    onSignedOut()
    res.json({ success: true })
  })
  front.use(app)
  return front
}
/** Sockets of a session that ended must close; server.ts sets this. */
let onSignedOut = () => {}
export const whenSignedOut = (f: () => void): void => {
  onSignedOut = f
}
