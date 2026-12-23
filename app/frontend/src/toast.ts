// One line that says what happened, with at most one way back. A new one takes the old one's place.
import { Toast } from '@base-ui/react/toast'

export const toasts = Toast.createToastManager()
let last: string | null = null
export function say(title: string, way?: Record<string, () => void>, stay = false): void {
  if (last) toasts.close(last)
  const [name, go] = Object.entries(way ?? {})[0] ?? []
  const id = toasts.add({
    title,
    timeout: stay ? 0 : way ? 8000 : 5000,
    ...(name && go
      ? {
          actionProps: {
            children: name,
            onClick: () => {
              toasts.close(id)
              go()
            },
          },
        }
      : {}),
  })
  last = id
}
