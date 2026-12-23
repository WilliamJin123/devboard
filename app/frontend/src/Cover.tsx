// Over the canvas while the page asked for is not on it: it is on its way, or still on the Mac.
import { usePages } from './pages'
import { Thumb } from './Thumb'
import type { Showing } from './useScene'

export function Cover({ page, showing }: { page: string | null; showing: Showing }) {
  const node = usePages().byId.get(page ?? '')
  const away = showing === 'absent'
  return (
    <div className={`cover ${showing === 'page' ? '' : 'on'}`} role="status" aria-hidden={showing === 'page'}>
      <div className="cover-card">
        {away && node ? (
          <Thumb page={node} />
        ) : (
          <svg className="cover-pen" viewBox="0 0 72 32" aria-hidden="true">
            <path d="M4 24c8-14 16-18 22-10s10 12 18 2 14-10 24-6" pathLength={100} />
          </svg>
        )}
        <span>
          {away ? (
            <>
              <b>{node?.name ?? 'This page'}</b> is still on the Mac. It opens when the Mac answers.
            </>
          ) : (
            <>
              Opening <b>{node?.name ?? 'your page'}</b>
            </>
          )}
        </span>
      </div>
    </div>
  )
}
