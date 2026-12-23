// What a page or notebook may be called: the server's rule (server/boards.ts), as the person types.
const NAME =
  /^[\p{L}\p{N}\p{Extended_Pictographic}][\u200d\ufe0f\p{L}\p{M}\p{N}\p{Extended_Pictographic} _\-'’&(),.+!?#@=]{0,47}$/u
const FITS = /^[\u200d\ufe0f\p{L}\p{M}\p{N}\p{Extended_Pictographic} _\-'’&(),.+!?#@=]$/u

export const MAX_NAME = 48
/** The first character a name cannot hold, or null. */
export const oddCharacter = (typed: string): string | null => [...typed].find(c => !FITS.test(c)) ?? null
/** The name as it is saved; null when nothing of it can be. */
export const cleanName = (typed: string): string | null => {
  const name = typed
    .normalize('NFC')
    .trim()
    .replace(/[. ]+$/, '')
  return NAME.test(name) ? name : null
}
/** The next free name beside these: "Notebook", then "Notebook 2"; "Dec 22", then "Dec 22 (2)". */
export const freeName = (name: string, taken: readonly string[]): string => {
  const used = new Set(taken.map(t => t.toLowerCase()))
  if (!used.has(name.toLowerCase())) return name
  for (let i = 2; ; i++) {
    const tail = /\d$/.test(name) ? `(${i})` : String(i)
    const next = `${name.slice(0, MAX_NAME - tail.length - 1).trimEnd()} ${tail}`
    if (!used.has(next.toLowerCase())) return next
  }
}
/** What to call the thing in his hands. An iPad says it is a Mac, but a Mac has no touch. */
export const DEVICE = /iPhone/.test(navigator.userAgent)
  ? 'iPhone'
  : navigator.maxTouchPoints > 1 && /iPad|Macintosh/.test(navigator.userAgent)
    ? 'iPad'
    : 'computer'
/** A new page is named for its day: it is what a person remembers of a rough note, and Find takes it. */
export const dayName = (): string =>
  new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date())
