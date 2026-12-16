/** Renders data grid column chooser in React and forwards toggle and close events to the caller. */

import { isValidElement, useLayoutEffect, useReducer, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { openColumnChooser } from '../../dom/columnChooser.js';
import { useGridLocale } from '../useGridLocale.js';
import type { DataGridColumn } from './DataGrid.types.js';
interface DataGridColumnChooserProps<T> {
  anchorRect: DOMRect;
  anchorRef?: RefObject<HTMLElement | null>;
  columns: readonly DataGridColumn<T>[];
  headerContentById: ReadonlyMap<string, ReactNode>;
  visibleColumnIds: ReadonlySet<string>;
  onToggle: (columnId: string, visible: boolean) => void;
  onClose: () => void;
}

function getHeaderSearchText(content: ReactNode): string {
  if (typeof content === 'string' || typeof content === 'number' || typeof content === 'bigint') {
    return String(content);
  }
  if (Array.isArray(content)) return content.map(getHeaderSearchText).filter(Boolean).join(' ');
  if (!isValidElement(content)) return '';
  const props = content.props as {
    children?: ReactNode;
    'aria-label'?: string;
    title?: string;
  };
  return [props['aria-label'], props.title, getHeaderSearchText(props.children)].filter(Boolean).join(' ');
}

export function DataGridColumnChooser<T>(props: DataGridColumnChooserProps<T>) {
  const { locale, t } = useGridLocale();
  const view = useRef<ReturnType<typeof openColumnChooser> | null>(null),
    slots = useRef(new Map<string, HTMLElement>());
  const [, redraw] = useReducer((n) => n + 1, 0);
  useLayoutEffect(
    () => () => {
      view.current?.dispose();
      view.current = null;
      slots.current.clear();
    },
    [],
  );
  useLayoutEffect(() => {
    const anchor = props.anchorRef?.current ?? document.body;
    const active = new Set<string>();
    let changed = false;
    const columns = props.columns
      .filter((c) => c.showInColumnChooser ?? c.header !== '')
      .map((col) => {
        const header = props.headerContentById.get(col.id),
          text = getHeaderSearchText(header).trim();
        let content: HTMLElement | undefined;
        if (text && header !== text) {
          active.add(col.id);
          content = slots.current.get(col.id);
          if (!content) {
            content = anchor.ownerDocument.createElement('span');
            content.style.display = 'contents';
            slots.current.set(col.id, content);
            changed = true;
          }
        }
        return { id: col.id, label: text || col.id, hideable: col.hideable, content };
      });
    for (const id of slots.current.keys())
      if (!active.has(id)) {
        slots.current.delete(id);
        changed = true;
      }
    const settings = { ...props, columns, visible: props.visibleColumnIds, t, locale };
    if (view.current) view.current.update(settings);
    else view.current = openColumnChooser(anchor, settings);
    if (changed) redraw();
  }, [props, t, locale]);
  return <>{[...slots.current].map(([id, slot]) => createPortal(props.headerContentById.get(id), slot, id))}</>;
}
