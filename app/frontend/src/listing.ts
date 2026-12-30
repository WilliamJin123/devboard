// Lists on the canvas (lists.ts has the rules): the keys in open words, the list menu on what is picked, and a tap on a
// checkbox. Changes in open words go in as if typed, so Undo in the field takes them back.
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawTextElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect } from 'react'
import { edited } from './edits'
import { wordsOpen } from './hand'
import { reworded, setLetters, wordsPicked } from './letters'
import * as lists from './lists'
import { hitAt, turned } from './reach'
import { measure } from './shapes'
import { type Point, scenePoint } from './view'

type El = ExcalidrawElement
const BOX_PX = 12 // on screen, how far beside a checkbox a tap still ticks it

const isText = (e: El): e is ExcalidrawTextElement => e.type === 'text'
const marked = (f: HTMLTextAreaElement): lists.Marked => ({
  value: f.value,
  start: f.selectionStart,
  end: f.selectionEnd,
})
const whole = (t: ExcalidrawTextElement): lists.Marked => ({
  value: t.originalText,
  start: 0,
  end: t.originalText.length,
})

let ours = false // a change of our own is going in: it is not typing
/** Only what differs is typed over. */
export function retype(field: HTMLTextAreaElement, to: lists.Marked): void {
  const was = field.value
  if (to.value !== was) {
    let [a, z] = [0, 0]
    const short = Math.min(was.length, to.value.length)
    while (a < short && was[a] === to.value[a]) a++
    while (z < short - a && was[was.length - 1 - z] === to.value[to.value.length - 1 - z]) z++
    const put = to.value.slice(a, to.value.length - z)
    ours = true
    field.focus({ preventScroll: true })
    field.setSelectionRange(a, was.length - z)
    if (!document.execCommand(put ? 'insertText' : 'delete', false, put)) {
      field.setRangeText(put)
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
    ours = false
  }
  field.setSelectionRange(to.start, to.end)
}

/** Words that became a list: in a shape their lines start at one edge, as in `reworded`. */
function lineUp(api: ExcalidrawImperativeAPI, was: string): void {
  if (lists.listed(was) || !lists.listed(wordsOpen()?.value ?? '')) return
  const [text] = wordsPicked(api)
  if (text?.containerId && text.textAlign === 'center') void setLetters(api, { textAlign: 'left' })
}

/** The kind of the lines picked, or where the caret is. */
export function kindNow(api: ExcalidrawImperativeAPI): lists.Kind | null {
  const field = wordsOpen()
  if (field) return lists.kindOf(marked(field))
  const kinds = wordsPicked(api).map(t => lists.kindOf(whole(t)))
  return kinds.every(k => k === kinds[0]) ? (kinds[0] ?? null) : null
}

function change(api: ExcalidrawImperativeAPI, to: (it: lists.Marked) => lists.Marked): void {
  const field = wordsOpen()
  if (field) {
    const was = field.value
    retype(field, to(marked(field)))
    lineUp(api, was)
    return
  }
  let all: readonly El[] = api.getSceneElements()
  const next = new Map<string, El>()
  for (const { id } of wordsPicked(api)) {
    const text = all.find((e): e is ExcalidrawTextElement => isText(e) && e.id === id)
    if (!text) continue
    const { value } = to(whole(text))
    if (value === text.originalText) continue
    for (const e of reworded(all, text, value)) next.set(e.id, e)
    all = all.map(e => next.get(e.id) ?? e)
  }
  if (!next.size) return
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map(e => next.get(e.id) ?? e),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  })
}
export function setList(api: ExcalidrawImperativeAPI, kind: lists.Kind): void {
  const off = kindNow(api) === kind
  // of several texts, those that have it already keep it
  change(api, it => (!off && lists.kindOf(it) === kind ? it : lists.toggled(it, kind)))
}
export const shift = (api: ExcalidrawImperativeAPI, by: 1 | -1): void => change(api, it => lists.shifted(it, by))

/** The line of this text whose checkbox is here, among the lines as he wrote them. */
function boxUnder(text: ExcalidrawTextElement, at: Point, pad: number): number | null {
  if (!/[☐☑]/.test(text.text)) return null
  const p = turned(text, at, -1)
  const lines = text.text.split('\n')
  const row = Math.floor((p.y - text.y) / (text.fontSize * text.lineHeight))
  const isBox = (l: string) => /^( *)([☐☑]) /.exec(l)
  const box = isBox(lines[row] ?? '')
  if (!box) return null
  const wide = (s: string) => (s ? measure(s, text)[0] : 0)
  const spare = text.width - wide(lines[row] ?? '')
  const from =
    text.x + (text.textAlign === 'center' ? spare / 2 : text.textAlign === 'right' ? spare : 0) + wide(box[1] ?? '')
  if (p.x < from - pad || p.x > from + wide(box[2] ?? '') + pad / 2) return null
  // the lines on the page are broken to fit: the same box, counted
  const nth = lines.slice(0, row).filter(isBox).length
  return text.originalText.split('\n').flatMap((l, i) => (isBox(l) ? [i] : []))[nth] ?? null
}

/** What a tap here does when it is on a checkbox: ticks it, or clears it. */
export function boxHere(api: ExcalidrawImperativeAPI, client: Point): (() => void) | null {
  if (api.getAppState().viewModeEnabled) return null
  const at = scenePoint(api, client)
  const hit = hitAt(api, at)?.el
  if (!hit) return null
  const mine = (t: ExcalidrawTextElement) =>
    t.id === hit.id || t.containerId === hit.id || t.groupIds.some(g => hit.groupIds.includes(g))
  const pad = BOX_PX / api.getAppState().zoom.value
  const all: readonly El[] = api.getSceneElements()
  for (const text of all.filter(isText)) {
    if (text.locked || !mine(text)) continue
    const row = boxUnder(text, at, pad)
    const originalText = row === null ? null : lists.ticked(text.originalText, row)
    if (row === null || originalText === null) continue
    // both boxes have one width, so nothing moves
    const nth = (
      originalText
        .split('\n')
        .slice(0, row)
        .join('\n')
        .match(/^ *[☐☑] /gm) ?? []
    ).length
    let n = 0
    const now = originalText.split('\n')[row]?.trimStart()[0] ?? ''
    const shown = text.text.replace(/^( *)([☐☑])(?= )/gm, (all, indent) => (n++ === nth ? indent + now : all))
    const next = edited(text, { originalText, text: shown })
    return () =>
      api.updateScene({
        elements: api.getSceneElementsIncludingDeleted().map(e => (e.id === text.id ? next : e)),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      })
  }
  return null
}
/** The same in open words, at this letter. */
export function tickIn(field: HTMLTextAreaElement, at: number): boolean {
  const row = lists.boxAt(field.value, at)
  const value = row === null ? null : lists.ticked(field.value, row)
  if (value === null) return false
  retype(field, { value, start: field.selectionStart, end: field.selectionEnd })
  return true
}

const KEYS: Record<string, lists.Kind> = { Digit7: 'number', Digit8: 'bullet', Digit9: 'check' } // as in Google Docs

export function Listing({ api }: { api: ExcalidrawImperativeAPI }) {
  useEffect(() => {
    let was = '' // the words before the change under way
    const mine = (e: Event): HTMLTextAreaElement | null => {
      const field = wordsOpen()
      return !ours && field && e.target === field ? field : null
    }
    const put = (e: Event, field: HTMLTextAreaElement, to: lists.Marked | null) => {
      if (!to) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const from = field.value
      retype(field, to)
      lineUp(api, from)
    }
    const key = (e: KeyboardEvent) => {
      const field = mine(e)
      if (!field || e.isComposing) return
      const cmd = e.metaKey || e.ctrlKey
      const kind = cmd && e.shiftKey && KEYS[e.code]
      if (kind) return put(e, field, lists.toggled(marked(field), kind))
      const out = e.code === 'BracketLeft'
      if (e.key === 'Tab' || (cmd && !e.shiftKey && (out || e.code === 'BracketRight')))
        put(e, field, lists.shifted(marked(field), out || e.shiftKey ? -1 : 1))
    }
    // not the keys: the iPad's keyboard on the glass fixes a word as Enter lands, and says so only here
    const before = (e: InputEvent) => {
      const field = mine(e)
      if (!field) return
      was = field.value
      if (e.isComposing) return
      if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph')
        put(e, field, lists.entered(marked(field)))
      if (e.inputType === 'deleteContentBackward') put(e, field, lists.erased(marked(field)))
    }
    const after = (e: Event) => {
      const field = mine(e)
      const { inputType, data, isComposing } = e as InputEvent
      if (!field || isComposing || !inputType || inputType.startsWith('history')) return
      const typed = inputType === 'insertText' && data?.endsWith(' ') && lists.begun(marked(field))
      const to = typed || (inputType.startsWith('delete') && lists.closedUp(marked(field), was))
      const from = was
      // once Excalidraw has read this one
      queueMicrotask(() => {
        if (wordsOpen() !== field) return
        if (to) retype(field, to)
        lineUp(api, from)
      })
    }
    // the mouse or a finger on a checkbox; the Pencil's tap: inBox.ts
    const click = (e: MouseEvent) => {
      const field = mine(e)
      if (field && e.detail === 1 && field.selectionStart === field.selectionEnd) tickIn(field, field.selectionStart)
    }
    window.addEventListener('click', click, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('beforeinput', before, true)
    window.addEventListener('input', after, true)
    return () => {
      window.removeEventListener('click', click, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('beforeinput', before, true)
      window.removeEventListener('input', after, true)
    }
  }, [api])
  return null
}
