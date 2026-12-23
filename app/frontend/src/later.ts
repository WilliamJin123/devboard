// A long list opens with the tiles on screen; the rest are built in the background, where a tap can interrupt.
import { startTransition, useEffect, useState } from 'react'

export const FIRST = 24 // more than an iPad screen of tiles

export function useRest(count: number): boolean {
  const [rest, setRest] = useState(count <= FIRST)
  useEffect(() => startTransition(() => setRest(true)), [])
  return rest
}
