// The tab: header, canvas, and what lies over it. The page on screen and its sync: useScene.ts. Pages: pages.ts.
import { Excalidraw, useHandleLibrary } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowEnds } from './ArrowEnds'
import { Bar } from './Bar'
import { type Board, BoardContext } from './board'
import { Colors } from './Colors'
import { Cover } from './Cover'
import { rest } from './device'
import { useVisit } from './folds'
import { inkState } from './ink'
import { keysToCanvas } from './keys'
import { Library } from './Library'
import { LinkBox } from './LinkBox'
import { Listing } from './listing'
import { openMedia, renderEmbeddable, validateEmbeddable } from './Media'
import { NewName } from './NewName'
import { Notify } from './Notify'
import { openKeyboard } from './naming'
import { PageHistory } from './PageHistory'
import { Pager } from './Pager'
import { PaperSheet } from './Paper'
import { type PageNode, usePages } from './pages'
import { SaveState } from './SaveState'
import { Scratch } from './Scratch'
import { SelectionBar } from './SelectionBar'
import { ShapeLabel } from './ShapeLabel'
import { ShapePanel } from './ShapePanel'
import { SignIn } from './SignIn'
import { Snap } from './Snap'
import { StrokeWidth } from './StrokeWidth'
import { libraryAdapter } from './store'
import { TextSize } from './TextSize'
import { Toasts } from './Toasts'
import { type Panel, Tools } from './Tools'
import { Touch } from './Touch'
import { Turn, type TurnHandle } from './Turn'
import { useTheme } from './theme'
import { say } from './toast'
import { LIBRARY_AFTER_MS } from './tune'
import { press } from './useCanvas'
import { useScene } from './useScene'
import { Voice } from './Voice'
import { Write } from './Write'
import { Zoom } from './Zoom'

// Unpacking the icon library holds the page for a moment: that comes once the page is up and the pen is not down.
let settled: Promise<void> | null = null
const lateLibrary: typeof libraryAdapter = {
  ...libraryAdapter,
  load: async from => {
    settled ??= new Promise(r => setTimeout(r, LIBRARY_AFTER_MS)).then(rest)
    await settled
    return libraryAdapter.load(from)
  },
}

export default function App(): JSX.Element {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null)
  const { theme, choose } = useTheme()
  const [panel, setPanel] = useState<Panel>(null)
  const [styling, setStyling] = useState(false)
  const plus = useRef<HTMLButtonElement>(null)
  const [library, setLibrary] = useState(false)
  const visit = useVisit()
  useEffect(() => {
    if (visit) setLibrary(true)
  }, [visit])
  const [past, setPast] = useState<PageNode | null>(null)
  const turner = useRef<TurnHandle | null>(null)
  const scene = useScene(api)
  const tree = usePages()
  const page = scene.page ? tree.byId.get(scene.page) : undefined
  const book = page?.parent ? tree.byId.get(page.parent) : undefined
  const paper = (scene.shown ? tree.byId.get(scene.shown)?.paper : undefined) ?? page?.paper ?? 'plain'
  // the loaders are new on each render but read the latest state through refs: the first ones serve for good
  const { openPage, addPage } = scene
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  const signedInNow = useMemo(() => scene.signedInNow, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  const board = useMemo<Board>(() => ({ page: scene.page, openPage, addPage }), [scene.page])

  const shownTheme = useRef(theme)
  shownTheme.current = theme
  const canvasTheme = useRef(theme) // what the canvas last said: it repeats the old one while a switch is under way
  const closeStyle = useCallback(() => setStyling(false), [])
  useEffect(() => {
    api?.updateScene({ appState: { theme } as never })
  }, [api, theme])
  // biome-ignore lint/correctness/useExhaustiveDependencies: said once per failure
  useEffect(() => {
    if (scene.sceneStatus === 'failed') say('This page did not load from the Mac', { 'Try again': scene.retry })
  }, [scene.sceneStatus])
  const { notice, clearNotice } = scene
  // biome-ignore lint/correctness/useExhaustiveDependencies: a notice shows once
  useEffect(() => {
    if (!notice) return
    say(notice)
    clearNotice()
  }, [notice])

  // Takes the `#addLibrary=...` that libraries.excalidraw.com sends back, and loads and saves the library.
  useEffect(keysToCanvas, [])

  // Local patch: also accept libraries served by this canvas (/lib/), next to the public repository.
  useHandleLibrary({
    excalidrawAPI: api,
    adapter: lateLibrary,
    validateLibraryUrl: url => {
      const u = new URL(url, window.location.href)
      return (
        u.origin === window.location.origin ||
        ['libraries.excalidraw.com', 'raw.githubusercontent.com'].includes(u.hostname)
      )
    },
  })

  const clear = () => {
    scene.clear()
    say('Page cleared', { Undo: () => press('Undo') })
  }

  const fresh = () => {
    if (api && page && !api.getSceneElements().length) return say('This page is still empty')
    turner.current?.fresh()
    openKeyboard() // after the turn began: it ends any typing on the page first
  }

  return (
    <BoardContext.Provider value={board}>
      <div className="app">
        <div className="canvas-container">
          <PaperSheet api={api} paper={paper} />
          {api && (
            <Turn
              api={api}
              handle={turner}
              shown={scene.showing === 'page' ? scene.shown : scene.showing === 'absent' ? scene.page : null}
            />
          )}
          {api && <StrokeWidth api={api} open={styling} close={closeStyle} />}
          {api && <TextSize api={api} flush={scene.flush} />}
          {api && <ArrowEnds api={api} />}
          {api && <Listing api={api} />}
          {api && <LinkBox api={api} flush={scene.flush} />}
          {api && <Write api={api} flush={scene.flush} connected={scene.connected} />}
          <Touch api={api} />
          <Snap api={api} />
          <ShapeLabel api={api} />
          <Colors api={api} />
          <div
            className="canvas-hold"
            onPointerDownCapture={() => scene.touch(true)}
            onKeyDownCapture={() => scene.touch(false)}
            onDropCapture={() => scene.touch(false)} // a dropped file is an edit with no press before it
          >
            <Excalidraw
              viewModeEnabled={scene.showing !== 'page'}
              validateEmbeddable={validateEmbeddable}
              renderEmbeddable={renderEmbeddable}
              onLinkOpen={openMedia}
              excalidrawAPI={setApi}
              // the page menu has the paper and Clear page
              UIOptions={{ canvasActions: { changeViewBackgroundColor: false, clearCanvas: false } }}
              onChange={(elements, appState) => {
                if (appState?.theme && appState.theme !== canvasTheme.current) {
                  canvasTheme.current = appState.theme
                  if (appState.theme !== shownTheme.current) choose(appState.theme) // Excalidraw's own key
                }
                scene.changed(elements)
              }}
              initialData={{
                elements: [],
                appState: {
                  theme,
                  viewBackgroundColor: 'transparent', // the paper is under the canvas (Paper.tsx)
                  ...inkState(),
                  // big hand-lettered text
                  currentItemFontSize: 28,
                  currentItemFontFamily: 5,
                },
              }}
            />
            <SelectionBar api={api} flush={scene.flush} />
            {api && (panel === 'shapes' || panel === 'icons') && (
              <ShapePanel api={api} kind={panel} setKind={setPanel} onClose={() => setPanel(null)} />
            )}
          </div>
          {/* a color or an undo from the bar is an edit too: autosave must hear of it */}
          <div className="bars" onPointerDownCapture={() => scene.touch(false)}>
            <Bar
              api={api}
              page={page}
              book={book}
              openLibrary={() => setLibrary(true)}
              history={setPast}
              clear={clear}
              fresh={fresh}
              state={
                <SaveState
                  connected={scene.connected}
                  signedIn={scene.signedIn}
                  unsent={scene.unsent}
                  opening={scene.showing !== 'page'}
                  failed={scene.sceneStatus === 'failed' || (scene.refused && scene.unsent > 0)}
                />
              }
              claude={<Notify api={api} flush={scene.flush} />}
            >
              {api ? (
                <Tools api={api} open={setPanel} styleOpen={styling} setStyleOpen={setStyling} plus={plus} />
              ) : (
                <span />
              )}
            </Bar>
          </div>
          {api && <Zoom api={api} />}
          <Voice api={api} flush={scene.flush} open={panel === 'voice'} close={() => setPanel(null)} anchor={plus} />
          <Scratch api={api} flush={scene.flush} drawing={panel === 'scratch'} done={() => setPanel(null)} />
          <Pager turner={turner} history={setPast} />
          <NewName page={page} />
          <Cover page={scene.page} showing={scene.signedIn ? scene.showing : 'page'} />
          {!scene.signedIn && <SignIn done={signedInNow} first={!tree.known} />}
        </div>
        <Library
          open={library}
          setOpen={setLibrary}
          history={setPast}
          shortcuts={() => api?.updateScene({ appState: { openDialog: { name: 'help' } } as never })}
        />
        <PageHistory page={past} close={() => setPast(null)} />
        <Toasts />
      </div>
    </BoardContext.Provider>
  )
}
