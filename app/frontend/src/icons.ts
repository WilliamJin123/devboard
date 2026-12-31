// Every icon the canvas draws, by name. This is the one import of lucide-react (biome keeps it so): change
// an icon or the icon library here and every button follows.
import { createLucideIcon } from 'lucide-react'

// Notebooks: Lucide has the book but not "new" or "move to", so the three share one drawing here.
const bound: Parameters<typeof createLucideIcon>[1] = [
  ['rect', { x: '5', y: '2', width: '15', height: '20', rx: '2.5', key: 'cover' }],
  ['path', { d: 'M2.5 7h4M2.5 12h4M2.5 17h4', key: 'rings' }],
]
export const Notebook = createLucideIcon('Notebook', [...bound, ['path', { d: 'M11 7h5', key: 'name' }]])
export const NotebookPlus = createLucideIcon('NotebookPlus', [
  ...bound,
  ['path', { d: 'M10 12h6M13 9v6', key: 'plus' }],
])
export const NotebookMove = createLucideIcon('NotebookMove', [
  ...bound,
  ['path', { d: 'M9.5 12h7M14 9.5l2.5 2.5-2.5 2.5', key: 'in' }],
])
// A chapter: a divider with its tab, among the pages. A subchapter's tab sits lower, as in a binder.
const divider = (tab: number): Parameters<typeof createLucideIcon>[1] => [
  ['rect', { x: '3.5', y: '2.5', width: '13.5', height: '19', rx: '2', key: 'sheet' }],
  ['path', { d: `M17 ${tab}h2.2a1.8 1.8 0 0 1 1.8 1.8v2.9a1.8 1.8 0 0 1-1.8 1.8H17`, key: 'tab' }],
]
export const Chapter = createLucideIcon('Chapter', divider(5))
export const Subchapter = createLucideIcon('Subchapter', divider(12))
export const ChapterPlus = createLucideIcon('ChapterPlus', [
  ...divider(5),
  ['path', { d: 'M7.2 12h6M10.2 9v6', key: 'plus' }],
])
export {
  AlignCenter as AlignCentre,
  AlignLeft,
  AlignRight,
  AppWindow,
  ArrowDownWideNarrow as Arranged,
  ArrowLeftRight as Swap,
  ArrowUpRight as OpenLink,
  Bold,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp as FoldAll,
  ChevronsUpDown as UnfoldAll,
  Circle,
  CircleCheckBig as Select,
  Clipboard,
  CloudAlert,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Copy,
  CopyPlus,
  Diamond,
  Ellipsis as More,
  Eraser,
  EyeOff,
  File,
  Frame,
  Grid2x2 as Grid,
  Group,
  Hand,
  Highlighter,
  History,
  Image,
  ImageDown,
  IndentDecrease as IndentLess,
  IndentIncrease as IndentMore,
  Keyboard,
  Layers,
  LayoutGrid,
  LibraryBig as Library,
  Link,
  List as Bullets,
  ListOrdered as Numbers,
  ListPlus,
  ListTodo as Checks,
  ListTree as Contents,
  Lock,
  LockOpen,
  Magnet,
  Mic,
  Minus,
  MousePointer2 as Pointer,
  MoveUpRight as Arrow,
  Pencil,
  PenLine as Pen,
  Plus,
  Redo2 as Redo,
  RotateCcw,
  Scan,
  ScanFace,
  Search,
  Send,
  Shapes,
  Slash,
  Square,
  SquarePen as NewPage,
  Star,
  Trash2 as Trash,
  Type,
  Undo2 as Undo,
  Ungroup,
  X,
} from 'lucide-react'
