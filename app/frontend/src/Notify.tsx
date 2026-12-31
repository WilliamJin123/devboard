// Local patch: send a note to the Claude Code sessions that run `draw watch`.
// The note carries the text and either a marked area (a box dragged over the canvas) or the selected shapes.
// Claude then screenshots only that part, which keeps the image small. Mic = Safari speech to text.

import { Popover } from '@base-ui/react/popover'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useState } from 'react'
import { getJson, postJson } from './api'
import { BoxDraw } from './BoxDraw'
import { Check, Mic, Scan, Send, X } from './icons'
import { appendSaid, canDictate, useDictation } from './speech'
import { type Box, boxStyle, toScreen } from './view'

type Session = {
  watch: string
  name: string
  folder: string
  status: 'idle' | 'busy'
  listening: boolean
  terminal: boolean
}

const ENTER_KEY = 'canvas-note-enter'
const rememberedEnter = () => {
  try {
    return window.localStorage?.getItem(ENTER_KEY) !== '0'
  } catch {
    return true
  }
}

export function Notify({ api, flush }: { api: ExcalidrawImperativeAPI | null; flush: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [to, setTo] = useState('')
  const [sessions, setSessions] = useState<Session[]>([])
  const [mac, setMac] = useState<'asked' | 'away' | 'here'>('asked')
  const [others, setOthers] = useState<string[]>([])
  const [picked, setPicked] = useState(0)
  const [status, setStatus] = useState('')
  const [sending, setSending] = useState(false)
  const [enter, setEnter] = useState(rememberedEnter)
  const [area, setArea] = useState<Box | null>(null) // scene coords
  const [marking, setMarking] = useState(false)
  const [, setView] = useState(0)
  const mic = useDictation(said => setText(t => appendSaid(t, said)), setStatus)

  useEffect(() => {
    if (!api) return
    const read = () => {
      setPicked(Object.keys(api.getAppState().selectedElementIds).length)
      setView(v => v + 1)
    }
    read()
    return api.onChange(read)
  }, [api])

  // Live sessions and who listens, each time the panel opens.
  useEffect(() => {
    if (!open) return
    setStatus('')
    void getJson<{ sessions?: Session[]; others?: string[] }>('/api/sessions').then(d => {
      setMac(d ? 'here' : 'away')
      setSessions(d?.sessions ?? [])
      setOthers(d?.others ?? [])
    })
  }, [open])
  const listening = sessions.filter(x => x.listening).length + others.length
  // Enter on the Mac: only for one picked session that runs in a VS Code terminal.
  const canEnter = !!sessions.find(x => x.watch === to)?.terminal
  const pickEnter = (on: boolean) => {
    setEnter(on)
    try {
      window.localStorage?.setItem(ENTER_KEY, on ? '1' : '0')
    } catch {
      /* private mode */
    }
  }

  const send = async () => {
    if (!api || sending) return
    mic.stop()
    const sel = area ? {} : api.getAppState().selectedElementIds
    const els = api.getSceneElements().filter(e => sel[e.id])
    const ids = els.map(e => e.id)
    const box = area
      ? { x: area.x, y: area.y, w: area.w, h: area.h }
      : els.length
        ? (() => {
            const x = Math.min(...els.map(e => e.x)),
              y = Math.min(...els.map(e => e.y))
            return {
              x,
              y,
              w: Math.max(...els.map(e => e.x + Math.abs(e.width))) - x,
              h: Math.max(...els.map(e => e.y + Math.abs(e.height))) - y,
            }
          })()
        : undefined
    if (!text.trim() && !ids.length && !area) {
      setStatus('Write what to do, or pick a part of the page')
      return
    }
    setStatus('Sending…')
    setSending(true)
    try {
      await flush() // Claude reads the saved scene, so save first.
      const d = await postJson<{ reached: number; entered: boolean }>('/api/notify', {
        text,
        ids,
        box,
        to,
        area: !!area,
        enter: canEnter && enter,
      })
      setText('')
      setArea(null)
      setStatus(
        (d.reached
          ? `Sent to ${d.reached} session${d.reached > 1 ? 's' : ''}`
          : to
            ? 'Kept until that session listens again'
            : 'Kept. The next session to listen within a day gets it') +
          (d.entered ? '. Enter pressed on the Mac' : ''),
      )
    } catch (e) {
      // a plain Error is the Mac's own refusal; any other is no answer
      const why = (e as Error).name === 'Error' ? (e as Error).message : 'the Mac does not answer'
      setStatus(`Not sent: ${why}. Your note stays here.`)
    } finally {
      setSending(false)
    }
  }

  // The marked box follows the canvas when it pans or zooms (onChange re-renders).
  const shown = api && area && !marking ? toScreen(api, area) : null

  const looksAt = area
    ? 'The marked area'
    : picked
      ? `${picked} selected ${picked === 1 ? 'shape' : 'shapes'}`
      : 'The whole page'
  const row = (watch: string, name: string, about: string) => (
    // biome-ignore lint/a11y/useSemanticElements: a styled row; an <input type=radio> would be a restyle
    <button
      key={watch || 'all'}
      type="button"
      role="radio"
      aria-checked={to === watch}
      className="menu-row pick"
      onClick={() => setTo(watch)}
    >
      <span>
        {name}
        <small>{about}</small>
      </span>
      {to === watch && <Check size={17} />}
    </button>
  )

  return (
    <>
      {marking && api && (
        <BoxDraw
          api={api}
          hint="Drag a box over the part to check"
          onDone={b => {
            setArea(b)
            setStatus('')
            setMarking(false)
            setOpen(true)
          }}
          onCancel={() => {
            setMarking(false)
            setOpen(true)
          }}
        />
      )}
      {shown && <div className="nt-box nt-box-set" style={boxStyle(shown)} />}
      <Popover.Root
        open={open}
        onOpenChange={(o, why) => {
          // it stays while he picks shapes on the page: they are what it sends
          if (!o && why.reason === 'outside-press' && why.event.target instanceof HTMLCanvasElement) return why.cancel()
          setOpen(o)
        }}
      >
        <Popover.Trigger className="bar-btn" aria-label="Send to Claude" title="Send to Claude">
          <Send size={20} />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner className="over" align="end" sideOffset={8} collisionPadding={12}>
            <Popover.Popup className="menu pane" initialFocus={false} aria-label="Send to Claude">
              <div className="field">
                <textarea
                  value={text}
                  onChange={e => setText(e.target.value)}
                  placeholder="Ask Claude about this page"
                  rows={3}
                  aria-label="Message to Claude"
                />
                {canDictate && (
                  <button
                    type="button"
                    className="mic"
                    onClick={mic.toggle}
                    aria-pressed={mic.listening}
                    aria-label={mic.listening ? 'Stop listening' : 'Speak'}
                  >
                    <Mic size={18} />
                  </button>
                )}
              </div>
              <div className="pane-row">
                <span>{looksAt}</span>
                {area ? (
                  <button type="button" className="chip" onClick={() => setArea(null)}>
                    <X size={15} /> Clear
                  </button>
                ) : (
                  <button
                    type="button"
                    className="chip"
                    onClick={() => {
                      setOpen(false)
                      setMarking(true)
                    }}
                  >
                    <Scan size={15} /> Mark an area
                  </button>
                )}
              </div>
              <div className="picks" role="radiogroup" aria-label="Send to">
                {row(
                  '',
                  'All sessions',
                  mac === 'asked'
                    ? 'Asking the Mac…'
                    : mac === 'away'
                      ? 'The Mac does not answer'
                      : listening
                        ? `${listening} listening`
                        : 'None is listening. The next one within a day gets it.',
                )}
                {sessions
                  .filter(x => x.listening)
                  .map(x => row(x.watch, x.name, [x.folder, x.status === 'busy' && 'busy'].filter(Boolean).join(', ')))}
                {others.map(w => row(w, `@${w}`, 'watcher'))}
              </div>
              {canEnter && (
                <label className="pane-check">
                  <input type="checkbox" checked={enter} onChange={e => pickEnter(e.target.checked)} />
                  <span>Also send what I typed in this session on the Mac</span>
                </label>
              )}
              <button type="button" className="btn wide" disabled={sending} onClick={() => void send()}>
                Send
              </button>
              {status && (
                <p className="pane-note" role="status">
                  {status}
                </p>
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </>
  )
}
