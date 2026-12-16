/** Manages visibility and dismissal for menu commands. */

import type { MenuItem } from '@fae-suite/core/menu';
import { commandMenuEntries, openContextMenu } from '@fae-suite/ui/context-menu';
import type { ContextMenuEntry, Translator } from '@fae-suite/ui';
import type { GridCommand, GridCommandIcon } from '../data/menu.js';

export const commandPaths: Record<GridCommandIcon, string> = {
  ArrowDownAZ: 'M5 3v17m-3-4 3 4 3-4M12 10l3-7 3 7m-5-2h4m-5 6h6l-6 7h6',
  ArrowUpAZ: 'M5 21V4m-3 4 3-4 3 4M12 10l3-7 3 7m-5-2h4m-5 6h6l-6 7h6',
  CheckSquare: 'M20 12v8H4V4h12m-9 7 4 4 10-11',
  MinusSquare: 'M4 4h16v16H4zM8 12h8',
  ColumnsIcon: 'M3 4h18v16H3zM9 4v16m6-16v16',
  CopyIcon: 'M9 8h11v13H9zM6 16H3V3h12v2',
  CopyPlus: 'M8 8h13v13H8zM5 15H3V3h12v2m-4 9h7m-3.5-3.5v7',
  DocumentIcon: 'M5 2h9l5 5v15H5zM14 2v6h5M8 12h8m-8 4h8',
  Edit3: 'm4 16-1 5 5-1L21 7l-4-4zM14 6l4 4',
  ExportIcon: 'M4 14v6h16v-6M12 16V3m-5 5 5-5 5 5',
  EyeOff: 'M3 3l18 18M9 5c5-2 10 2 13 7l-3 4M5 7l-3 5c3 5 8 9 14 6m-7-8a4 4 0 0 0 5 5',
  Filter: 'M3 4h18l-7 8v7l-4 2v-9z',
  FilterX: 'M3 4h18l-7 8v3m-4 6v-9zM16 17l6 6m0-6-6 6',
  Group: 'M3 4h6v5H3zM14 4h7v5h-7zM7 15h10v6H7zM6 10v2h12v-2m-6 2v3',
  Ungroup: 'M3 4h6v5H3zM15 4h6v5h-6zM7 16h10v5H7zM6 13v-2m12 2v-2',
  Maximize2: 'M4 10V4h6m4 16h6v-6M4 4l6 6m10 10-6-6',
  PanelLeft: 'M3 4h18v16H3zM9 4v16',
  PanelRight: 'M3 4h18v16H3zM15 4v16',
  Pin: 'm9 3 11 6-4 2-3 6-4-3-5 7 3-8-3-2 5-4z',
  PinOff: 'M3 3l18 18M12 4l8 5-4 2-1 3m-3 3-3-3-5 7 3-8-3-2 3-2',
  Plus: 'M12 4v16M4 12h16',
  ResetIcon: 'M4 11a8 8 0 1 1 1 6M4 4v7h7',
  Rows3: 'M3 4h18v16H3zM3 9h18M3 15h18',
  Trash2: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
};
export function menuEntries<Icon>(
  commands: readonly GridCommand[],
  icon: (name: GridCommandIcon) => Icon,
): ContextMenuEntry<Icon>[] {
  return commands.map(({ icon: name, submenu, ...item }) => ({
    ...item,
    icon: name && icon(name),
    submenu: submenu && menuEntries(submenu, icon),
  }));
}
export function commandIcon(doc: Document, name: GridCommandIcon): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg',
    svg = doc.createElementNS(ns, 'svg'),
    path = doc.createElementNS(ns, 'path');
  for (const [key, value] of Object.entries({
    viewBox: '0 0 24 24',
    width: '16',
    height: '16',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  }))
    svg.setAttribute(key, value);
  path.setAttribute('d', commandPaths[name]);
  svg.append(path);
  return svg;
}

export function createGridCommandMenu() {
  let menu: ReturnType<typeof openContextMenu> | undefined;
  let refresh: (() => void) | undefined;

  function close() {
    menu?.dispose();
    menu = undefined;
    refresh = undefined;
  }

  function open(
    event: MouseEvent | KeyboardEvent,
    content: () => { label: string; t: Translator; commands: GridCommand[] },
    custom: readonly MenuItem[] = [],
  ) {
    event.preventDefault();
    close();
    const anchor = event.currentTarget as HTMLElement;
    const doc = anchor.ownerDocument;
    const rect = anchor.getBoundingClientRect();
    const mouse = 'clientX' in event && (event.clientX || event.clientY);
    const x = mouse ? event.clientX : rect.left + Math.min(16, rect.width / 2);
    const y = mouse ? event.clientY : rect.top + Math.min(16, rect.height / 2);
    const settings = () => {
      const { label, t, commands } = content();
      const built = menuEntries(commands, (name) => commandIcon(doc, name));
      const items = custom.length ? [...built, { separator: true }, ...commandMenuEntries(custom, doc)] : built;
      return { items, label, x, y, t, onClose: close };
    };
    const view = openContextMenu(anchor, settings());
    menu = view;
    refresh = () => view.update(settings());
  }

  return { open, close, update: () => refresh?.() };
}
