// The old address. What a device keeps, it keeps per address: once nothing here waits for the Mac, offer the new one.
import { useEffect, useRef } from 'react'
import { goToNewAddress, whoAmI } from './auth'
import { say } from './toast'

export function useNewAddress(allSent: boolean): void {
  const asked = useRef(false)
  useEffect(() => {
    if (!allSent || asked.current) return
    asked.current = true
    const go = () => void goToNewAddress().catch(() => say('The Mac does not answer. Try again when it is awake.'))
    void whoAmI().then(me => me?.moved && say('Devboard has a new address', { Open: go }, true))
  }, [allSent])
}
