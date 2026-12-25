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
