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
/** A T, and the pen that wrote it. */
export const WriteText = createLucideIcon('WriteText', [
  ['path', { d: 'M3 7V4h12v3M9 4v13M6.500 17H11', key: 'letter' }],
  [
    'path',
    {
      d: 'M20.700 10.300a1.500 1.500 0 0 0-2.100 0L14 14.900l-.7 2.800 2.800-.7 4.600-4.600a1.500 1.500 0 0 0 0-2.100z',
      key: 'pen',
    },
  ],
  ['path', { d: 'M3 21h18', key: 'line' }],
])
export {
  AppWindow,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CloudAlert,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Copy,
  CopyPlus,
  Diamond,
  Eraser,
  EyeOff,
  File,
  Frame,
  Hand,
  Highlighter,
  History,
  Image,
  ImageDown,
  Keyboard,
  LayoutGrid,
  LibraryBig as Library,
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
  X,
} from 'lucide-react'
