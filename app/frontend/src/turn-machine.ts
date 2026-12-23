// A page turn, as states. Each move names its motion here; Turn.tsx plays it. A tap or a new swipe never waits:
// from any state it starts at once, since the page itself turned on the tap (the motion only shows it).
import { assign, setup } from 'xstate'

export type Dir = 1 | -1
/** What comes in: a page, a new page after the last, or nothing (the first page, pulled back). */
export type Coming = { kind: 'page'; id: string } | { kind: 'new' } | { kind: 'end' }
type Event =
  | { type: 'PULL'; dir: Dir; coming: Coming }
  | { type: 'TURN'; dir: Dir; coming: Coming }
  | { type: 'LET_GO'; commit: boolean }
  | { type: 'SETTLED' }
  | { type: 'SHOWN' }
  | { type: 'TOUCHED' }

export const turnMachine = setup({
  types: { context: {} as { dir: Dir; coming: Coming; settled: boolean; shown: boolean }, events: {} as Event },
  actions: {
    take: assign(({ context, event }) =>
      event.type === 'PULL' || event.type === 'TURN'
        ? { dir: event.dir, coming: event.coming, settled: false, shown: false }
        : context,
    ),
    settled: assign({ settled: true }),
    shown: assign({ shown: true }),
    /** Both sheets in place: the page on screen, the one that comes in. */
    lay: () => {},
    /** Open the page that comes in. */
    open: () => {},
    slide: () => {},
    back: () => {},
    fade: () => {},
    clear: () => {},
  },
  guards: {
    lands: ({ context, event }) => event.type === 'LET_GO' && event.commit && context.coming.kind !== 'end',
    bothDone: ({ context }) => context.settled && context.shown,
  },
}).createMachine({
  id: 'turn',
  context: { dir: 1, coming: { kind: 'end' }, settled: false, shown: false },
  initial: 'rest',
  on: {
    PULL: { target: '.pulled', actions: ['take', 'lay'] },
    TURN: { target: '.landing', actions: ['take', 'lay'] },
  },
  states: {
    rest: { entry: 'clear', meta: { motion: 'instant: the page under the sheets is the same picture' } },
    pulled: {
      meta: { motion: 'follows the finger 1:1; past the first page it resists' },
      on: { LET_GO: [{ guard: 'lands', target: 'landing' }, { target: 'returning' }] },
    },
    landing: {
      meta: { motion: 'spring to the next page, TURN_MS, from the speed of the finger' },
      entry: ['open', 'slide'],
      on: { SETTLED: { actions: 'settled' }, SHOWN: { actions: 'shown' }, TOUCHED: 'rest' },
      always: { guard: 'bothDone', target: 'clearing' },
    },
    returning: { meta: { motion: 'spring back' }, entry: 'back', on: { SETTLED: 'rest', TOUCHED: 'rest' } },
    clearing: {
      meta: { motion: 'fade 110 ms: the sheets sharpen into the page' },
      entry: 'fade',
      on: { SETTLED: 'rest', TOUCHED: 'rest' },
    },
  },
})
