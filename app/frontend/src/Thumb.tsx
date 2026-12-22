// A page's picture from this device; its bare paper until it has one.
import { useEffect, useState } from 'react'
import { onThumb, thumbOf } from './device'
import type { PageNode } from './pages'

/** The picture of a page as a URL, kept fresh; null until there is one. */
export function useThumb(page: string): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    let made: string | null = null
    const load = async () => {
      const t = await thumbOf(page)
      if (!live || !t) return
      const next = URL.createObjectURL(t.blob)
      if (made) URL.revokeObjectURL(made)
      made = next
      setUrl(next)
    }
    void load()
    const off = onThumb(page, () => void load())
    return () => {
      live = false
      off()
      if (made) URL.revokeObjectURL(made)
    }
  }, [page])
  return url
}

export function Thumb({ page }: { page: PageNode }) {
  const url = useThumb(page.id)
  return (
    <span className={`thumb paper ${page.paper}`}>
      {url && <img src={url} alt="" draggable={false} decoding="async" />}
    </span>
  )
}
