// What a drawn shape is, and the makers of the common kinds. The shapes: shapes-systems.ts, shapes-general.ts.

import { line, MARKS, type Part, type Pt, sheet } from './shape-pieces.js'

export const GROUPS = ['Clients', 'Compute', 'Network', 'Storage', 'Messaging', 'Files', 'Flow', 'Security', 'Things', 'Notes and groups'] as const
export type Group = (typeof GROUPS)[number]

export interface Shape {
  group: Group
  title?: string // its name in the picker, if not the key with a capital
  words?: string // the label it comes with from the picker, if not its title
  is: string // when to use it: the guide prints this
  also?: string // other words a person looks for
  w: number
  h: number
  room: Pt // the least space around the label, both sides together
  font?: number // its label's size, if not the usual one
  text: 'middle' | 'below' | 'corner' | 'top'
  drawn?: 'solid' | 'dashed' // the body is the outline itself
  body?: 'ellipse' | 'diamond' // a rectangle if left out
  fill?: string // the body's own fill; 'ink' is a solid mark with a white label
  radius?: number // its corners; Excalidraw's own radius if left out
  picture?: Pt // a picture with its label below: the picture's size at the default height
  parts?: (w: number, h: number) => Part[]
  mark?: keyof typeof MARKS // the mark in its corner: the picker shows it large
}

/** A plain box with a mark in its corner: a service of one kind. */
export const marked = (mark: keyof typeof MARKS, group: Group, title: string, is: string, also?: string): Shape => ({
  group,
  title,
  is,
  also,
  w: 180,
  h: 90,
  room: [84, 40],
  text: 'middle',
  drawn: 'solid',
  mark,
  parts: w => MARKS[mark](w - 34, 10, 24),
})

// A picture with its label below it.
export const picture = (group: Group, title: string, is: string, size: Pt, parts: (w: number, h: number) => Part[], also?: string): Shape => ({
  group,
  title,
  is,
  also,
  w: Math.max(110, size[0]),
  h: Math.ceil((size[1] + 37) / 10) * 10,
  room: [10, size[1] + 12],
  text: 'below',
  picture: size,
  parts,
})
export const filePicture = (title: string, is: string, inside: (w: number, h: number) => Part[], also?: string): Shape =>
  picture('Files', title, is, [74, 94], (w, h) => [...sheet(0, 0, w, h, w * 0.3), ...inside(w, h)], also)
export const textLines = (w: number, h: number, from: number[]): Part[] => from.map(f => line([w * 0.2, h * f], [w * 0.8, h * f]))
