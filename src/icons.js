import {
  createElement,
  House,
  Compass,
  LibraryBig,
  ArrowDownToLine,
  Bookmark,
  History,
  Settings,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Search,
  SlidersHorizontal,
  Minus,
  Square,
  Copy,
  X,
  CloudCheck,
  CloudOff,
  Headphones,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Moon,
  ListMusic,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  BookOpen,
  Clock3,
  Check,
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
  Info,
  AudioLines,
  CircleCheck,
  LayoutGrid,
  List,
  ListOrdered,
  CirclePlus,
  CircleCheckBig,
  BookMarked,
} from 'lucide';
const shapes = {
  home: House,
  compass: Compass,
  library: LibraryBig,
  download: ArrowDownToLine,
  bookmark: Bookmark,
  history: History,
  settings: Settings,
  left: ChevronLeft,
  right: ChevronRight,
  arrow: ArrowRight,
  search: Search,
  filter: SlidersHorizontal,
  minimize: Minus,
  maximize: Square,
  restore: Copy,
  close: X,
  cloud: CloudCheck,
  offline: CloudOff,
  headphones: Headphones,
  previous: SkipBack,
  next: SkipForward,
  play: Play,
  pause: Pause,
  moon: Moon,
  list: ListMusic,
  volume: Volume2,
  mute: VolumeX,
  expand: Maximize2,
  collapse: Minimize2,
  book: BookOpen,
  clock: Clock3,
  check: Check,
  plus: Plus,
  refresh: RefreshCw,
  edit: Pencil,
  trash: Trash2,
  info: Info,
  wave: AudioLines,
  downloaded: CircleCheck,
  grid: LayoutGrid,
  rows: List,
  chapters: ListOrdered,
  add: CirclePlus,
  saved: CircleCheckBig,
  books: BookMarked,
};
export function icon(name) {
  const jump = name === 'rewind' || name === 'forward';
  const node = createElement(
    jump
      ? [
          [
            'path',
            {
              d: 'M5 6.3A9 9 0 1 1 3.2 13M5 1.8v5h5',
              transform: name === 'forward' ? 'translate(24 0) scale(-1 1)' : '',
            },
          ],
        ]
      : shapes[name] || Info,
    { 'aria-hidden': 'true', class: 'icon ' + name, 'stroke-width': 1.8 },
  );
  if (jump) {
    const label = document.createElementNS(node.namespaceURI, 'text');
    label.setAttribute('x', '12.3');
    label.setAttribute('y', '16.2');
    label.textContent = name === 'forward' ? '30' : '15';
    node.append(label);
  }
  return node;
}
export function hydrateIcons() {
  document.querySelectorAll('[data-icon]').forEach((n) => n.replaceWith(icon(n.dataset.icon)));
}
