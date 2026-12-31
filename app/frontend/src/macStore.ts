// Which store of the Mac this device is level with. A Mac brought back from its backup has a store with another id, and
// lacks what was saved after the backup: this device may hold the last copy. So nothing here counts as confirmed any
// more: all of it goes up again, and no copy is dropped until it has. The new id is kept only then, so a round cut off
// halfway starts again.
import { keep, kept } from './store'

let level: string | undefined
let round: { store: string; begun: Promise<unknown> } | null = null
/** The round of another store under way, if any. */
export const roundNow = (): object | null => round
/** What this device last knew of the Mac's store: the Mac runs page actions meant for this one only. */
export const macStore = (): string | undefined => round?.store ?? level
/** Every copy is marked: what is read after this has the marks. */
export const marked = async (): Promise<void> => void (await round?.begun)

const begin: (() => unknown)[] = []
/** Runs when another store answers, before anything of that answer is used. */
export const onOtherStore = (f: () => unknown): void => {
  begin.push(f)
}
export async function loadMacStore(): Promise<void> {
  level ??= await kept<string>('store')
}
/** Each answer of the Mac that this device takes something from goes through here first. */
export async function meet(store: string | undefined): Promise<void> {
  if (!store) return // a Mac from before this says nothing
  if (!macStore()) {
    // the first id this device sees says nothing about the Mac before it
    level = store
    await keep('store', store).catch(() => {})
    return
  }
  if (store !== macStore()) {
    const next = { store, begun: Promise.resolve() as Promise<unknown> }
    round = next
    next.begun = Promise.all(begin.map(f => f()))
  }
  try {
    await marked()
  } catch (error) {
    round = null // a copy could not be marked: nothing of this answer is used, and the next one starts again
    throw error
  }
}
/** All of it is on the Mac. */
export async function endRound(): Promise<void> {
  if (!round) return
  const { store } = round
  await keep('store', store)
  level = store
  round = null
}
