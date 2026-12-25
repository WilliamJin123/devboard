// Handwriting to text, read on this Mac by native/read-ink.m: nothing leaves it and no ink is logged.
// The reader is a process of its own. It starts when asked, answers in order, and ends after a quiet spell.
import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import type { Express, Request, Response } from 'express'
import logger from '../logger.js'
import { fail } from './reply.js'

const READER = fileURLToPath(new URL('../native/read-ink', import.meta.url))
const ANSWER_MS = 4000
const QUIET_MS = 5 * 60_000
const MAX_LINES = 60
const MAX_POINTS = 60_000

type Lines = [number, number][][][] // lines of strokes of points
type Said = { ready?: boolean; id?: number; lines?: string[] }
type Reader = { child: ChildProcess; ready: Promise<boolean>; waiting: Map<number, (words: string[] | null) => void> }

let reader: Reader | null = null
let asked = 0
let quiet: NodeJS.Timeout | undefined

function start(): Reader {
  const child = spawn(READER, [], { stdio: ['pipe', 'pipe', 'ignore'] })
  const waiting: Reader['waiting'] = new Map()
  let isReady: (yes: boolean) => void = () => {}
  const ready = new Promise<boolean>(resolve => {
    isReady = resolve
  })
  const me: Reader = { child, ready, waiting }
  const ended = () => {
    if (reader === me) reader = null
    isReady(false)
    for (const answer of waiting.values()) answer(null)
    waiting.clear()
  }
  child.on('error', ended)
  child.on('exit', ended)
  child.stdin?.on('error', () => {}) // it died while we wrote: 'exit' tells the callers
  createInterface({ input: child.stdout as NodeJS.ReadableStream }).on('line', line => {
    let said: Said
    try {
      said = JSON.parse(line) as Said
    } catch {
      return
    }
    if (said.ready !== undefined) return isReady(said.ready)
    const answer = waiting.get(said.id ?? 0)
    waiting.delete(said.id ?? 0)
    answer?.(said.lines ?? null)
  })
  return me
}

const within = <T>(ms: number, work: Promise<T>, late: () => T): Promise<T> => {
  let timer: NodeJS.Timeout
  const slow = new Promise<T>(resolve => {
    timer = setTimeout(() => resolve(late()), ms)
  })
  return Promise.race([work, slow]).finally(() => clearTimeout(timer))
}

/** A reader that runs, or null: not a Mac, not compiled, or a macOS without the engine. */
async function awake(): Promise<Reader | null> {
  if (!existsSync(READER)) return null
  try {
    reader ??= start()
  } catch (error) {
    logger.warn('The handwriting reader does not start', { error }) // compiled for another kind of Mac
    return null
  }
  const me = reader
  clearTimeout(quiet)
  quiet = setTimeout(() => me.child.kill(), QUIET_MS)
  quiet.unref()
  const stuck = () => {
    me.child.kill('SIGKILL')
    return false
  }
  return (await within(ANSWER_MS, me.ready, stuck)) ? me : null
}

async function read(lines: Lines): Promise<string[] | null> {
  const me = await awake()
  if (!me) return null
  const id = ++asked
  const words = new Promise<string[] | null>(resolve => me.waiting.set(id, resolve))
  me.child.stdin?.write(`${JSON.stringify({ id, lines })}\n`)
  return within(ANSWER_MS, words, () => {
    logger.warn('The handwriting reader hung; stopped it')
    me.child.kill('SIGKILL')
    return null
  })
}

/** The lines as sent, or what is wrong with them. */
function checked(lines: unknown): Lines | string {
  if (!Array.isArray(lines) || !lines.length) return 'send lines: lines of strokes of [x, y] points'
  if (lines.length > MAX_LINES) return `over ${MAX_LINES} lines`
  let points = 0
  for (const strokes of lines) {
    if (!Array.isArray(strokes)) return 'a line is a list of strokes'
    for (const stroke of strokes) {
      if (!Array.isArray(stroke)) return 'a stroke is a list of points'
      points += stroke.length
      if (points > MAX_POINTS) return `over ${MAX_POINTS} points`
      if (!stroke.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) return 'a point is [x, y]'
    }
  }
  return lines as Lines
}

export function mountHandwriting(app: Express): void {
  app.get('/api/handwriting', async (_req: Request, res: Response) => {
    res.json({ success: true, reads: !!(await awake()) })
  })
  app.post('/api/handwriting', async (req: Request, res: Response) => {
    const lines = checked(req.body?.lines)
    if (typeof lines === 'string') return fail(res, 400, lines)
    const words = await read(lines)
    if (words?.length !== lines.length) return fail(res, 503, 'the handwriting reader gave no answer')
    res.json({ success: true, lines: words })
  })
}
