// Local patch: Excalidraw asks app/src/core/text-look.ts where it breaks, measures and draws the lines of a text: bold
// words, links, and list items that hang. Used by vite.config.js (the canvas) and build-excalidraw-node.mjs (the Mac's
// pictures).
const V = '[\\w$]+'
const re = s => new RegExp(s.replaceAll('#', V))
const BREAK = re(
  'for\\(let (?<line>#) of #\\)\\{if\\((?<wide>#)\\(\\k<line>,(?<font>#)\\)<=(?<room>#)\\)\\{(?<out>#)\\.push\\(\\k<line>\\);continue\\}let #=(?<wrap>#)\\(\\k<line>,\\k<font>,\\k<room>\\);',
)
const WIDTH = re(
  '(?<lines>#)\\.forEach\\((?<line>#)=>\\{(?<most>#)=Math\\.max\\(\\k<most>,(?<wide>#)\\(\\k<line>,(?<font>#)\\)\\)\\}\\)',
)
const DRAW = re(
  'for\\(let (?<i>#)=0;\\k<i><(?<lines>#)\\.length;\\k<i>\\+\\+\\)(?<pen>#)\\.fillText\\(\\k<lines>\\[\\k<i>\\],#,\\k<i>\\*(?<tall>#)\\+(?<base>#)\\);',
)
const SVG = re(
  'for\\(let (?<i>#)=0;\\k<i><(?<lines>#)\\.length;\\k<i>\\+\\+\\)\\{let (?<node>#)=#\\.ownerDocument\\.createElementNS\\(#,"text"\\);[\\s\\S]{0,300}?`\\$\\{\\k<i>\\*(?<tall>#)\\+(?<base>#)\\}`\\)[\\s\\S]{0,300}?"font-family",(?<family>#)\\((?<el>#)\\)\\)[\\s\\S]{0,400}?(?<into>#)\\.appendChild\\(\\k<node>\\)\\}',
)

/** Excalidraw's code with the calls in it; null when this file has no text in it. */
export function askTextLook(code) {
  if (![BREAK, WIDTH, DRAW, SVG].every(r => r.test(code))) return null
  const { wide } = BREAK.exec(code).groups
  // the element that is drawn: the pen takes its font from it, just before
  const change = (from, to) => {
    code = code.replace(from, (...m) => to(m[0], m.at(-1), m.at(-2).slice(0, m.at(-3))))
  }
  change(BREAK, (all, { line, font, room, out, wrap }) =>
    all.replace(
      '{',
      `{let hung=globalThis.textLook?.hang(${line},${font},${room},${wide},${wrap});if(hung){${out}.push(...hung);continue}`,
    ),
  )
  change(
    WIDTH,
    (_, { lines, line, most, font }) =>
      `${lines}.forEach((${line},i)=>{${most}=Math.max(${most},globalThis.textLook?globalThis.textLook.wide(${lines},i,${font},${wide}):${wide}(${line},${font}))})`,
  )
  change(DRAW, (all, { lines, pen, tall, base }, before) => {
    const el = /\.fillStyle=([\w$]+)\.strokeColor,[\w$]+\.textAlign=\1\.textAlign;[\s\S]*$/.exec(
      before.slice(-900),
    )?.[1]
    if (!el) throw new Error('text-look: the text that is drawn was not found')
    return `if(!globalThis.textLook?.draw(${pen},${el},${lines},${tall},${base}))${all}`
  })
  change(
    SVG,
    (all, { lines, tall, base, family, el, into }) =>
      `if(!globalThis.textLook?.svg(${into},${el},${lines},${tall},${base},${family}(${el}),${wide}))${all}`,
  )
  return code
}
