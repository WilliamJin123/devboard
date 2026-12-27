// The app opens from this device, so a new build waits until it can swap in unseen: at launch, or when the
// person comes back after a while. Every edit is in IndexedDB, so the reload loses nothing.
import { registerSW } from 'virtual:pwa-register'
import { wordsOpen } from './hand'
import { AWAY_BEFORE_UPDATE_MS } from './tune'

export function keepAppFresh(): void {
  const launched = Date.now()
  let ready = false
  let hiddenAt = 0
  const swap = registerSW({
    immediate: true,
    onNeedRefresh: () => {
      ready = true
      // found while the app was opening: nobody has started to draw yet
      if (Date.now() - launched < 1500) void swap(true)
    },
    onRegisteredSW: (_url, registration) => {
      setInterval(() => void registration?.update().catch(() => {}), 60 * 60_000)
    },
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now()
    // words left open are open on return: the build waits for the next time
    else if (ready && !wordsOpen() && Date.now() - hiddenAt > AWAY_BEFORE_UPDATE_MS) void swap(true)
  })
}
