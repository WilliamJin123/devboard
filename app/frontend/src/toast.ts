// One line that says what happened, with a way back and at most one way on. A new one takes the old one's place.
import { Toast } from '@base-ui/react/toast'

type More = { more?: { name: string; go: () => void } }
export const toasts = Toast.createToastManager<More>()
let last: string | null = null
export function say(title: string, way?: Record<string, () => void>, stay = false): void {
  if (last) toasts.close(last)
  const [first, second] = Object.entries(way ?? {})
  const button = (b: [string, () => void]) => ({
    name: b[0],
    go: () => {
      toasts.close(id)
      b[1]()
    },
  })
  const id: string = toasts.add({
    title,
    timeout: stay ? 0 : way ? 8000 : 5000,
    ...(first && { actionProps: { children: first[0], onClick: button(first).go } }),
    ...(second && { data: { more: button(second) } }),
  })
  last = id
}
