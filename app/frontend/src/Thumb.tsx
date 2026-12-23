// A page's picture from this device; its bare paper until it has one.
import { useEffect, useState } from 'react'
import { onThumb, thumbOf } from './device'
import type { PageNode } from './pages'

// kept for the session, so a strip or a library that opens again has its pictures from the first frame
const urls = new Map<string, string>()
async function load(page: string): Promise<string | null> {
  const t = await thumbOf(page)
  if (!t) return null
  const old = urls.get(page)
  const next = URL.createObjectURL(t.blob)
  urls.set(page, next)
  if (old) setTimeout(() => URL.revokeObjectURL(old), 5000) // others may be about to show it
  return next
}

/** The picture of a page as a URL, kept fresh; null until there is one. */
export function useThumb(page: string): string | null {
  const [url, setUrl] = useState(() => urls.get(page) ?? null)
  useEffect(() => {
    let live = true
    const show = () => void load(page).then(next => live && next && setUrl(next))
    const known = urls.get(page)
    if (known) setUrl(known)
    else show()
    const off = onThumb(page, show)
    return () => {
      live = false
      off()
    }
  }, [page])
  return url
}

export function Thumb({ page }: { page: PageNode }) {
  const url = useThumb(page.id)
  const [late] = useState(!url) // it develops only if it was not there when its tile came
  return (
    <span className={`thumb paper ${page.paper}`}>
      {url && <img className={late ? 'late' : undefined} src={url} alt="" draggable={false} decoding="async" />}
    </span>
  )
}
