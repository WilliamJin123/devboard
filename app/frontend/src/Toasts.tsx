import { Toast } from '@base-ui/react/toast'
import { toasts } from './toast'

function List() {
  return Toast.useToastManager().toasts.map(t => (
    <Toast.Root key={t.id} toast={t} className="toast" swipeDirection={['down', 'left', 'right']}>
      <Toast.Title className="toast-words" />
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
