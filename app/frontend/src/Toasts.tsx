import { Toast } from '@base-ui/react/toast'
import { toasts } from './toast'

function List() {
  return Toast.useToastManager<{ more?: { name: string; go: () => void } }>().toasts.map(t => (
    <Toast.Root key={t.id} toast={t} className="toast" swipeDirection={['down', 'left', 'right']}>
      <Toast.Title className="toast-words" />
      {t.data?.more && (
        <button type="button" className="toast-act" onClick={t.data.more.go}>
          {t.data.more.name}
        </button>
      )}
      {t.actionProps && <Toast.Action className="toast-act" />}
    </Toast.Root>
  ))
}

export const Toasts = () => (
  <Toast.Provider toastManager={toasts} limit={1}>
    <Toast.Portal>
      <Toast.Viewport className="toasts">
        <List />
      </Toast.Viewport>
    </Toast.Portal>
  </Toast.Provider>
)
