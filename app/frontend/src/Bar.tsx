// The row over the page: where you are on the left, the tools in the middle, undo, Claude and a new page on the right.
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { ReactNode } from 'react'
import { ChevronDown, Library, NewPage, Redo, Undo } from './icons'
import { NodeMenu } from './NodeMenu'
import { Name, useIsNaming } from './naming'
import type { PageNode } from './pages'
import { press, useUndo } from './useCanvas'

export function Bar(props: {
  api: ExcalidrawImperativeAPI | null
  page: PageNode | undefined
  book: PageNode | undefined
  openLibrary: () => void
  history: (p: PageNode) => void
  clear: () => void
  fresh: () => void
  state: ReactNode
  claude: ReactNode
  children: ReactNode
}) {
  const { page, book, api } = props
  const can = useUndo()
  const naming = useIsNaming('header', page?.id)
  const namingBook = useIsNaming('book', book?.id)
  const path = book?.path.split('/') ?? ['Library']
  const where = (
    <span className="place-book">
      {path.length > 1 && <span className="place-above">{path.slice(0, -1).join(' › ')}</span>}
      <span>{`${path.length > 1 ? '› ' : ''}${path.at(-1)}`}</span>
      {props.state}
    </span>
  )
  return (
    <header className="bar">
      <div className="bar-group place">
        <button
          type="button"
          className="bar-btn"
          onClick={props.openLibrary}
          aria-haspopup="dialog"
          aria-label="Library"
          title="Library"
        >
          <Library size={20} />
        </button>
        {page && (naming || namingBook) && (
          <div className="place-name">
            {book && namingBook ? <Name node={book} place="book" /> : <Name node={page} place="header" />}
          </div>
        )}
        {page && !naming && !namingBook && (
          <NodeMenu
            node={page}
            place="header"
            align="start"
            history={props.history}
            clear={props.clear}
            find={() => api?.updateScene({ appState: { openSidebar: { name: 'default', tab: 'search' } } as never })}
            image={() => api?.updateScene({ appState: { openDialog: { name: 'imageExport' } } as never })}
            trigger={
              <button type="button" className="place-name" aria-label={`Page menu for ${page.name}`}>
                {where}
                <b>
                  <span className="name">{page.name}</span>
                  <ChevronDown size={15} />
                </b>
              </button>
            }
          />
        )}
      </div>
      {props.children}
      <div className="bar-group acts">
        <button
          type="button"
          className="bar-btn"
          aria-label="Undo"
          title="Undo"
          disabled={!can.undo}
          onClick={() => press('Undo')}
        >
          <Undo size={20} />
        </button>
        <button
          type="button"
          className="bar-btn redo"
          aria-label="Redo"
          title="Redo"
          disabled={!can.redo}
          onClick={() => press('Redo')}
        >
          <Redo size={20} />
        </button>
        <hr />
        {props.claude}
        <button type="button" className="bar-btn" aria-label="New page" title="New page" onClick={props.fresh}>
          <NewPage size={20} />
        </button>
      </div>
    </header>
  )
}
