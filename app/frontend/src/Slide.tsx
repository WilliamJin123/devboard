// A slider with its value beside it, which takes a typed one. While the slider moves the page only shows it; letting
// go is the one edit, so one Undo takes it back.
import { useEffect, useRef, useState } from 'react'

type Props = {
  label: string
  /** null: the picked things differ */
  value: number | null
  min: number
  max: number
  step: number
  /** the most one may type, when that is more than the slider's end */
  most?: number
  live: (value: number) => void
  done: (value: number) => void
  /** before the value takes the keyboard */
  onGrab?: () => void
  onFocus?: () => void
}

export function Slide({ label, value, min, max, step, most = max, live, done, onGrab, onFocus }: Props) {
  const range = useRef<HTMLInputElement>(null)
  const latest = useRef(done)
  latest.current = done
  // React's onChange is the browser's `input`; its `change` comes when the slider is let go
  useEffect(() => {
    const el = range.current
    const end = () => latest.current(Number(el?.value))
    el?.addEventListener('change', end)
    return () => el?.removeEventListener('change', end)
  }, [])
  return (
    <div className={`sw-custom${value === null ? ' differs' : ''}`}>
      <input
        ref={range}
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value ?? min))}
        onChange={e => live(Number(e.target.value))}
        aria-label={label}
      />
      <Typed {...{ label, value, min, max: most, step, done, onGrab, onFocus }} />
    </div>
  )
}

type TypedProps = Omit<Props, 'live' | 'most'> & { autoFocus?: boolean; onDone?: () => void }
/** The value itself. Enter or leaving it sets it, Escape puts the old one back. */
export function Typed(props: TypedProps) {
  const { label, value, min, max, step, done, onDone } = props
  const [draft, show] = useState<string | null>(null)
  // read once: Enter sets the value and then leaves the box, which would set it again, a second step to undo
  const typed = useRef<string | null>(null)
  const setDraft = (text: string | null) => {
    typed.current = text
    show(text)
  }
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (props.autoFocus) box.current?.focus()
  }, [props.autoFocus])
  const set = () => {
    const n = Number.parseFloat((typed.current ?? '').replace(',', '.'))
    setDraft(null)
    if (!Number.isFinite(n)) return
    const next = Math.min(max, Math.max(min, Math.round(n / step) * step))
    if (next !== value) done(next)
  }
  return (
    <input
      ref={box}
      className={`sw-val${value === null ? ' differs' : ''}`}
      type="text"
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      aria-label={`${label}, typed`}
      // empty once tapped, the old value behind: Safari drops a selection as the tap ends, so digits would join the old ones
      value={draft ?? value ?? 'Mixed'}
      placeholder={String(value ?? 'Mixed')}
      onPointerDown={props.onGrab}
      onFocus={() => {
        setDraft('')
        props.onFocus?.()
      }}
      onChange={e => setDraft(e.target.value)}
      onBlur={set}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key === 'Escape') setDraft(null)
        if (e.key === 'Enter') set()
        if (e.key === 'Escape' || e.key === 'Enter') onDone ? onDone() : e.currentTarget.blur()
      }}
    />
  )
}
