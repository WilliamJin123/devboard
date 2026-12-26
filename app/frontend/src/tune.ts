// Values William may tune. Each is one number with its unit; the parts read them from here.
export const TURN_MS = 260 // a page turn after the finger lifts
export const PIECES = 16 // chapters: more than this and the pager's bar shows what is before, this one and what is after, not a row of crumbs
export const EDGE_PX = 24 // how far from the screen's side a swipe may start
export const FLICK = 0.11 // px per ms: a flick this fast turns the page however short it is
export const ONE_ROW = 1104 // px wide: from here the tools share the top row with the title
export const PHONE = 720 // px wide: up to here the tools sit at the thumb and panels rise from the bottom
export const PAPER_STEP = 32 // px between lines or dots at 100 %
export const LIBRARY_AFTER_MS = 3000 // from the start of the page to reading the icon library
export const AWAY_BEFORE_UPDATE_MS = 10 * 60_000 // away this long: a new build may swap in on return
// The two pens. The first color of each is what a new device starts with.
export const PEN_COLORS = ['#1e1e1e', '#e03131', '#1971c2', '#2f9e44', '#f08c00'] as const
export const MARKER_COLORS = ['#ffd43b', '#69db7c', '#4dabf7', '#f783ac', '#ffa94d'] as const
export const PEN_WIDTH = 0.5
export const MARKER_WIDTH = 6
export const MARKER_OPACITY = 45 // percent
export const WIDTHS = [0.5, 1, 2, 4] as const // the four presets in the style panel
export const MARKER_WIDTHS = [3, 6, 8, 10] as const
// Fingers on the page
export const REACH_PX = 14 // how near a finger may land to a line, a stroke or a small thing and still pick it
export const DRAG_PX = 5 // a finger that moves less than this has tapped
export const REGRET_MS = 250 // a second finger this soon after the first: the first one meant to pan, so its drag is put back
export const GLIDE = 0.99 // what is left of a pan's speed after each ms once the fingers lift; 0 = stops at once
// The writing pen
export const WRITE_REST_MS = 900 // the pen rests this long: what it wrote turns into text
export const INK_TO_SIZE = 1.15 // font size for letters this many times as tall as the ink's
export const INK_FADE_MS = 240 // the ink leaves over the text
export const SIZES = [12, 14, 16, 20, 24, 28, 36, 48, 64, 96, 128] as const // the sizes handwriting may turn into
// Words. Body is what the text tool starts with; Small is the size of Claude's labels.
export const TEXT_STYLES = [
  ['Title', 64],
  ['Heading', 48],
  ['Subheading', 36],
  ['Body', 28],
  ['Small', 20],
] as const
export const [TEXT_MIN, TEXT_SLIDE, TEXT_MAX] = [8, 96, 300] // the least, the slider's end, the most one may type
