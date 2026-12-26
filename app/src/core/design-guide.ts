import { shapeList } from './shapes.js'

// Diagram design guide — injected into LLM context via the read_diagram_guide
// MCP tool. The agent skill (SKILL.md) says the same; change both.
export const DIAGRAM_DESIGN_GUIDE = `# How to draw a diagram here

The look is Hello Interview's: black ink on white, thin lines, no fills, wide gaps. The shape says what a part is, so colour does not have to.

## Leave the style out

Send no strokeColor, strokeWidth, backgroundColor, fontFamily or fontSize. What you leave out becomes the house style: ink #212B36, 1 px lines, no fill, Comic Shanns at 20 px (16 px on arrows).
Use one colour only to mark the one thing the diagram is about, on its strokeColor. Never fill boxes, never give each layer a colour.

## Say what each part is

Give \`shape\` in place of \`type\`, with \`text\` for the label:
{"shape": "bucket", "id": "s3", "x": 700, "y": 100, "text": "Photos"}

${shapeList()}

- Sizes are the least a shape takes; it grows for a longer label. Leave width and height out, except on a \`zone\`.
- One id is the whole shape. Arrows bind to it; move, relabel or delete it by that id.
- To change a shape's kind, add it again with the same id.
- Plain \`rectangle\`, \`ellipse\`, \`diamond\`, \`text\`, \`line\` and \`arrow\` work as before. Use a diamond for a decision.

## Arrows

- Always bind them: \`startElementId\` and \`endElementId\`. Put x and y at 0.
- Label an arrow with what goes over it, in one to four words: "PUT /photos", "new upload". Skip the label when it is obvious.
- Solid is a call that waits for its answer. \`"strokeStyle": "dashed"\` is an event or background work.
- \`"startArrowhead": "arrow"\` as well, for data that goes both ways.
- Between tables, say how many: \`"startArrowhead": "cardinality_one", "endArrowhead": "cardinality_many"\`. The \`_exactly_one\`, \`_zero_or_one\`, \`_one_or_many\` and \`_zero_or_many\` ends say it to the letter.
- To go round a shape, give middle points: \`"x": 0, "y": 0, "points": [[0,0],[600,-80],[0,0]]\`. The middle ones are places on the canvas; the ends snap to the shapes, and the arrow bends.

## Place things

- Left to right: who asks, the way in, the services, the stores. One main path in a straight row.
- 120 px or more between shapes, 200 px where the arrow has a label. 80 px between rows.
- Line up the centres of a row. Shapes have different heights, so work out y from the centre.
- Beside a store, write its fields as plain text: a name, then \`- userId (PK)\` lines.
- Notes are plain text next to what they explain, not boxes.
- A \`zone\` holds what runs in one place. Draw it first, 40 px larger than its contents on each side and 60 px at the top.

## Check it

Take a screenshot after each batch. Look for: a label cut or touching a line, an arrow through a shape, two labels on top of each other, uneven gaps. Fix, then look again.
`
