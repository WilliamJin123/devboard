// Face ID in and out. The keys stay in the person's iCloud Keychain; the Mac knows only the public half.
import { startAuthentication, startRegistration, WebAuthnError } from '@simplewebauthn/browser'
import { fetchJson, postJson } from './api'
import { DEVICE } from './names'

type SignInOptions = Parameters<typeof startAuthentication>[0]['optionsJSON']
type JoinOptions = Parameters<typeof startRegistration>[0]['optionsJSON']

/** Is this device let in? `moved`: this is the old address. null: the Mac does not answer. */
type Me = { in: boolean; joined: boolean; moved?: true }
export const whoAmI = (): Promise<Me | null> => fetchJson<Me>('/api/auth/me').catch(() => null)

/** From the old address, already behind its own login: open the new one with an invite, so only Face ID is left. */
export const goToNewAddress = (): Promise<void> =>
  postJson<{ link: string }>('/api/local/invite', {}).then(({ link }) => window.location.assign(link))

// Safari opens Face ID only right after a tap, so what it needs is fetched before the tap.
let ready: { options: Promise<SignInOptions>; at: number } | null = null
export const prepareSignIn = (): void => {
  if (ready && Date.now() - ready.at < 4 * 60_000) return
  ready = { options: postJson<SignInOptions>('/api/auth/in/options', {}), at: Date.now() }
  ready.options.catch(() => {
    ready = null
  })
}

/** A sentence for the person; null: they closed the Face ID sheet, which needs no words. */
const words = (error: unknown): string | null => {
  if (error instanceof WebAuthnError && error.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED')
    return `This ${DEVICE} already has a passkey. Sign in with it.`
  const { name, message } = error as Error
  if (name === 'NotAllowedError' || name === 'AbortError') return null
  if (name === 'TimeoutError' || name === 'TypeError') return 'The Mac does not answer. Try again when it is awake.'
  return message
}
export type Outcome = { ok: true } | { ok: false; why: string | null }
const attempt = async (run: () => Promise<unknown>): Promise<Outcome> => {
  try {
    await run()
    return { ok: true }
  } catch (error) {
    ready = null
    return { ok: false, why: words(error) }
  }
}

export const signIn = (): Promise<Outcome> =>
  attempt(async () => {
    prepareSignIn()
    const optionsJSON = await (ready as NonNullable<typeof ready>).options
    ready = null
    const response = await startAuthentication({ optionsJSON })
    await postJson('/api/auth/in', { response, device: DEVICE })
  })
export const join = (code: string): Promise<Outcome> =>
  attempt(async () => {
    const optionsJSON = await postJson<JoinOptions>('/api/auth/join/options', { code })
    const response = await startRegistration({ optionsJSON })
    await postJson('/api/auth/join', { code, response, device: DEVICE })
  })
