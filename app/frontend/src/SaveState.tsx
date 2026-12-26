// Where the edits are: on the Mac, on their way, or only on this device. Saving is automatic; this reports it.
import { useDevice } from './device'
import { Check, CloudAlert, CloudDownload, CloudOff, CloudUpload } from './icons'
import { usePages } from './pages'

export function SaveState(props: {
  connected: boolean
  signedIn: boolean
  /** The page asked for is not on the canvas yet. */
  opening: boolean
  unsent: number
  failed: boolean
}) {
  const device = useDevice()
  const actions = usePages().waiting
  const pages = device.waiting.size
  const waits = pages ? `${pages} ${pages === 1 ? 'page' : 'pages'} to send` : actions ? 'Changes to send' : ''
  // an icon says "saved"; words come only when there is something to know
  const [state, Icon, words] = !props.connected
    ? (['away', CloudOff, waits || (props.signedIn ? 'Offline' : 'Signed out')] as const)
    : props.failed
      ? (['failed', CloudAlert, 'Not saved to the Mac'] as const)
      : props.unsent || pages || actions
        ? (['saving', CloudUpload, 'Saving'] as const)
        : props.opening || device.total > device.kept
          ? (['getting', CloudDownload, ''] as const) // first copies come in; the library counts them
          : (['saved', Check, ''] as const)
  return (
    <span
      className={`save-state ${state}`}
      role="status"
      aria-label={words || (state === 'saved' ? 'Saved' : 'Syncing')}
    >
      <Icon size={13} strokeWidth={2.4} key={state} />
      {words && <span key={words}>{words}</span>}
    </span>
  )
}
