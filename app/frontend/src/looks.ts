// Bold words and links on the canvas (src/core/text-look.ts has the rules): what is picked in open words or on the page,
// the keys, and the words shown with their look while he types. A field has one look for all its letters, so while there
// is any the field's own letters are clear, and the same words lie over it: bold is as wide as plain, so they line up.
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawTextElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import {
  BOLD,
  isBold,
  LINK_COLOR,
  type Look,
  linksIn,
  lookOf,
  moved,
  plain,
  runsOf,
  type Span,
  setBold,
  setLink,
  withLook,
} from '../../src/core/text-look'
import { edited } from './edits'
import { wordsOpen } from './hand'
import { wordsPicked } from './letters'
import { retype } from './listing'
import { bounds, turned } from './reach'
import { fontName } from './utils/fonts'
import { type Point, scenePoint } from './view'

type Api = ExcalidrawImperativeAPI
type El = ExcalidrawElement
type Text = ExcalidrawTextElement
/** These letters of this text. */
export type Part = { id: string; span: Span }

const isText = (e: El): e is Text => e.type === 'text'
const textById = (api: Api, id: string): Text | undefined => {
  const all: readonly El[] = api.getSceneElements()
  return all.find((e): e is Text => isText(e) && e.id === id)
}
/** Bold was turned on or off with nothing marked: it is for what he types next, here. */
let next: { at: number; bold: boolean } | null = null
let last: { field: HTMLTextAreaElement; value: string } | null = null

function put(api: Api, looks: ReadonlyMap<string, Look>, typing = false): void {
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map(e => {
      const look = looks.get(e.id)
      return look ? edited(e, { customData: withLook(e.customData, look) }) : e
    }),
    captureUpdate: typing ? CaptureUpdateAction.EVENTUALLY : CaptureUpdateAction.IMMEDIATELY,
  })
}

/** What a button here is for: the letters marked in open words, or all of the texts picked. */
export function parts(api: Api): Part[] {
  const field = wordsOpen()
  return wordsPicked(api).map(t => ({
    id: t.id,
    span: field ? [field.selectionStart, field.selectionEnd] : [0, t.originalText.length],
  }))
}
export function boldNow(api: Api): boolean {
  const field = wordsOpen()
  const all = wordsPicked(api)
  if (!all.length) return false
  if (field && field.selectionStart === field.selectionEnd) {
    const at = field.selectionStart
    if (next?.at === at) return next.bold
    const look = lookOf(all[0] as Text)
    return !!look.bold?.some(([a, b]) => at > a && at <= b)
  }
  return parts(api).every(({ span }, i) => {
    const t = all[i] as Text
    return isBold(lookOf(t), field?.value ?? t.originalText, span)
  })
}
export function toggleBold(api: Api): void {
  const on = !boldNow(api)
  const field = wordsOpen()
  if (field && field.selectionStart === field.selectionEnd) {
    next = { at: field.selectionStart, bold: on }
    api.updateScene({ appState: {} as never }) // the bar shows it
    return
  }
  const looks = new Map<string, Look>()
  for (const { id, span } of parts(api)) {
    const t = textById(api, id)
    if (t) looks.set(id, setBold(lookOf(t), span, on))
  }
  put(api, looks, !!field)
  if (field) dress(api)
}

const WORD = /[^\s.,;:!?()"“”]/
/** What a link would go on: what is marked, the link the caret is in, or its word. */
export function linkParts(api: Api): { parts: Part[]; href: string } {
  const field = wordsOpen()
  const found = parts(api)
  const [first] = found
  const t = first && textById(api, first.id)
  if (!first || !t) return { parts: [], href: '' }
  const text = field?.value ?? t.originalText
  const own = lookOf(t).links ?? []
  let [from, to] = first.span
  // of a whole text, the link he tapped or its only one: the words around it stay as they are
  const over = field
    ? own.find(([a, b]) => (from === to ? from >= a && from <= b : a < to && b > from))
    : found.length === 1
      ? (own.find(l => tapped?.id === t.id && l[2] === tapped.href) ?? (own.length === 1 ? own[0] : undefined))
      : undefined
  if (over && (!field || from === to)) [from, to] = over
  else if (from === to) {
    while (from > 0 && WORD.test(text[from - 1] ?? '')) from--
    while (to < text.length && WORD.test(text[to] ?? '')) to++
  }
  first.span = [from, to]
  return { parts: found.filter(p => p.span[0] < p.span[1]), href: over?.[2] ?? '' }
}
export function putLink(api: Api, to: readonly Part[], href: string | null): void {
  const looks = new Map<string, Look>()
  for (const { id, span } of to) {
    const t = textById(api, id)
    // the words may have closed meanwhile, or changed on another device
    if (t) looks.set(id, setLink(lookOf(t), [span[0], Math.min(span[1], t.originalText.length)], href))
  }
  const typing = !!wordsOpen()
  if (looks.size) put(api, looks, typing)
  if (typing) dress(api)
}

/** The address he typed as a whole one; null when it is none. Nothing that would run code. */
export function asLink(typed: string): string | null {
  const said = typed.trim()
  if (!said || /\s/.test(said)) return null
  if (/^#page=[0-9a-f-]{36}$/.test(said)) return said
  if (/^(mailto|tel):\S+$/i.test(said)) return said
  if (/^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/i.test(said)) return `mailto:${said}`
  const whole = /^https?:\/\//i.test(said)
    ? said
    : /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}([/:?#]|$)/i.test(said)
      ? `https://${said}`
      : ''
  if (!URL.canParse(whole)) return null
  const url = new URL(whole)
  return url.origin === location.origin && /^#page=[0-9a-f-]{36}$/.test(url.hash) ? url.hash : url.href
}
export const pageIn = (href: string): string | null => /^#page=([0-9a-f-]{36})$/.exec(asLink(href) ?? '')?.[1] ?? null
/** How a link is named on a button. */
export const shortly = (href: string): string =>
  URL.canParse(href) ? new URL(href).hostname.replace(/^www\./, '') || href.replace(/^\w+:/, '') : href

let pen: CanvasRenderingContext2D | null = null
/** The link at this place of the page, in the topmost text there. */
export function linkAt(api: Api, client: Point): { id: string; href: string } | null {
  const at = scenePoint(api, client)
  const all: readonly El[] = api.getSceneElements()
  const t = all.findLast((e): e is Text => {
    if (!isText(e)) return false
    const b = bounds(e)
    return at.x >= b.x1 && at.x <= b.x2 && at.y >= b.y1 && at.y <= b.y2
  })
  if (!t || !linksIn(t.originalText, lookOf(t)).length) return null
  pen ??= document.createElement('canvas').getContext('2d')
  if (!pen) return null
  pen.font = `${t.fontSize}px "${fontName(t.fontFamily)}"`
  const p = turned(t, at, -1)
  const lines = t.text.split('\n')
  const runs = runsOf(t, lines, w => pen?.measureText(w).width ?? 0)
  const row = runs?.[Math.floor((p.y - t.y) / (t.fontSize * t.lineHeight))]
  const href = row?.find(r => r.href && p.x >= t.x + r.x && p.x <= t.x + r.x + r.width)?.href
  return href ? { id: t.id, href } : null
}
let tapped: { id: string; href: string } | null = null
/** The link of the one text picked: the one he tapped, or its only one. */
export function linkPicked(api: Api): string | null {
  const [t, more] = wordsPicked(api)
  if (!t || more) return null
  const links = linksIn(t.originalText, lookOf(t))
  if (tapped?.id === t.id && links.some(l => l[2] === tapped?.href)) return tapped.href
  return new Set(links.map(l => l[2])).size === 1 ? (links[0]?.[2] ?? null) : null
}

let coat: HTMLDivElement | null = null
let watch: MutationObserver | null = null
function undress(): void {
  watch?.disconnect()
  coat?.remove()
  coat = watch = null
}
const STYLE_ONLY: MutationObserverInit = { attributes: true, attributeFilter: ['style'] }
/** The open words with their look over them. */
function dress(api: Api): void {
  const field = wordsOpen()
  const t = wordsPicked(api)[0]
  if (!field || !t) {
    undress()
    return
  }
  const text = field.value
  const look = lookOf(t)
  const links = linksIn(text, look)
  if (plain(look) && !links.length) {
    field.classList.remove('dressed')
    undress()
    return
  }
  if (!coat || coat.previousSibling !== field) {
    undress()
    coat = document.createElement('div')
    coat.className = 'word-look'
    coat.ariaHidden = 'true'
    field.after(coat)
    // Excalidraw moves and sizes the field by its style
    const follow = () => {
      if (coat) coat.style.cssText = field.style.cssText
    }
    follow()
    watch = new MutationObserver(() => (field.isConnected ? follow() : undress()))
    watch.observe(field, STYLE_ONLY)
    if (field.parentNode) watch.observe(field.parentNode, { childList: true })
  }
  field.classList.add('dressed')
  const cuts = [...(look.bold ?? []), ...links].flatMap(s => [s[0], s[1]])
  const at = [...new Set([0, ...cuts, text.length])].filter(n => n <= text.length).sort((a, b) => a - b)
  coat.replaceChildren(
    ...at.slice(1).map((to, i) => {
      const from = at[i] ?? 0
      const piece = document.createElement('span')
      piece.textContent = text.slice(from, to)
      if (look.bold?.some(([a, b]) => from >= a && to <= b)) piece.style.webkitTextStroke = `${BOLD}em`
      if (links.some(([a, b]) => from >= a && to <= b))
        piece.style.cssText += `;color:${LINK_COLOR};text-decoration:underline`
      return piece
    }),
    '\n', // as a field, it has a last line when the words end in a new one
  )
}

/** After Excalidraw has read what he typed. */
function typed(api: Api, field: HTMLTextAreaElement): void {
  const was = last?.field === field ? last.value : field.value
  const now = field.value
  last = { field, value: now }
  const t = wordsPicked(api)[0]
  if (!t || was === now) return
  const old = lookOf(t)
  let look = moved(old, was, now)
  const added = now.length - was.length
  if (next && added > 0 && now.slice(0, next.at) === was.slice(0, next.at)) {
    look = setBold(look, [next.at, next.at + added], next.bold)
  }
  next = null
  // **word** as in Markdown: the marks go, the word is bold
  const stars = /\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*$/.exec(now.slice(0, field.selectionStart))
  if (added === 1 && stars?.[1] && field.selectionStart === field.selectionEnd) {
    const [from, word] = [stars.index, stars[1]]
    const end = from + word.length
    if (!plain(old)) put(api, new Map([[t.id, look]]), true)
    // comes back here, with the marks gone
    retype(field, { value: now.slice(0, from) + word + now.slice(from + word.length + 4), start: end, end })
    const after = textById(api, t.id)
    if (after) put(api, new Map([[t.id, setBold(lookOf(after), [from, end], true)]]), true)
    next = { at: end, bold: false }
    dress(api)
    return
  }
  if (JSON.stringify(look) !== JSON.stringify(old)) put(api, new Map([[t.id, look]]), true)
  dress(api)
}

type Ways = { ask: () => void; go: (href: string) => void }
/** The keys, a pasted address, and the look of open words. */
export function followLooks(api: Api, { ask, go }: Ways): () => void {
  const mine = (e: Event) => {
    const field = wordsOpen()
    return field && e.target === field ? field : null
  }
  const stop = (e: Event) => {
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const key = (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || !['b', 'k'].includes(e.key.toLowerCase())) return
    const typing = e.target instanceof HTMLInputElement || (e.target instanceof HTMLTextAreaElement && !mine(e))
    if (typing || !wordsPicked(api).length) return
    stop(e)
    if (e.key.toLowerCase() === 'b') toggleBold(api)
    else ask()
  }
  // an address pasted on marked words is their link
  const paste = (e: ClipboardEvent) => {
    const field = mine(e)
    const said = e.clipboardData?.getData('text/plain').trim() ?? ''
    if (!field || field.selectionStart === field.selectionEnd || !/^https?:\/\/\S+$/.test(said)) return
    const over = field.value.slice(field.selectionStart, field.selectionEnd)
    const href = asLink(said)
    if (!href || !over.trim() || /^https?:\/\/\S+$/.test(over.trim())) return
    stop(e)
    putLink(api, parts(api), href)
  }
  const input = (e: Event) => {
    const field = mine(e)
    if (field && !(e as InputEvent).isComposing) typed(api, field)
  }
  const composed = (e: Event) => {
    const field = mine(e)
    if (field) typed(api, field)
  }
  const down = (e: PointerEvent) => {
    if (
      !(e.target instanceof HTMLCanvasElement) ||
      (e.pointerType === 'pen' && api.getAppState().activeTool.type === 'freedraw')
    )
      return
    tapped = linkAt(api, { x: e.clientX, y: e.clientY })
    if (!tapped || e.pointerType !== 'mouse' || e.button || !(e.metaKey || e.ctrlKey)) return
    stop(e)
    go(tapped.href)
  }
  const off = api.onChange(() => {
    const field = wordsOpen()
    if (field === (last?.field ?? null)) return
    next = null
    last = field && { field, value: field.value }
    if (field) dress(api)
    else undress()
  })
  const caret = () => {
    const field = wordsOpen()
    if (next && field && field.selectionStart !== next.at) next = null
  }
  window.addEventListener('keydown', key, true)
  window.addEventListener('paste', paste, true)
  window.addEventListener('input', input)
  window.addEventListener('compositionend', composed)
  window.addEventListener('pointerdown', down, true)
  document.addEventListener('selectionchange', caret)
  return () => {
    off()
    undress()
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('paste', paste, true)
    window.removeEventListener('input', input)
    window.removeEventListener('compositionend', composed)
    window.removeEventListener('pointerdown', down, true)
    document.removeEventListener('selectionchange', caret)
  }
}
