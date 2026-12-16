/** Renders data grid filter popup in React and forwards toggle and toggle all events to the caller. */

import { useLayoutEffect, useMemo, useReducer, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useGridLocale } from '../useGridLocale.js';
import { openValueFilter, type ValueFilterOptions } from '../../dom/valueFilter.js';
import type { DataGridRequestLimiter } from './DataGridRequestLimiter.js';
import type {
  DataGridComparisonFilter,
  DataGridDataType,
  DataGridQueryState,
  DataGridRemoteFilterOption,
  DataGridRemoteFilterOptionsSource,
  DataGridValueFilter,
} from './DataGrid.types.js';
export interface DataGridFilterOption<T = unknown> extends DataGridRemoteFilterOption<T> {
  content?: ReactNode;
}

export interface DataGridFilterOptionsCacheEntry<T = unknown> {
  options: readonly DataGridFilterOption<T>[];
  nextCursor?: string;
  truncated?: boolean;
}

interface DataGridFilterPopupProps<T> {
  anchorRect: DOMRect;
  anchorRef?: RefObject<HTMLElement | null>;
  columnId: string;
  columnLabel: string;
  options: readonly DataGridFilterOption<T>[];
  presentOptions?: (options: readonly DataGridFilterOption<T>[]) => readonly DataGridFilterOption<T>[];
  showCounts?: boolean;
  valueFilter?: DataGridValueFilter;
  remoteOptions?: {
    source: DataGridRemoteFilterOptionsSource<T>;
    query: DataGridQueryState;
    cache: Map<string, DataGridFilterOptionsCacheEntry<T>>;
    requestLimiter: DataGridRequestLimiter;
  };
  dataType: DataGridDataType;
  comparison?: DataGridComparisonFilter;
  comparisonStep?: number;
  onToggle: (key: string, included: boolean) => void;
  onToggleAll: (included: boolean) => void;
  onComparisonChange: (comparison: DataGridComparisonFilter | undefined) => void;
  onClose: () => void;
}

export function DataGridFilterPopup<T>(props: DataGridFilterPopupProps<T>) {
  const { locale, t } = useGridLocale();
  const view = useRef<ReturnType<typeof openValueFilter<T>> | null>(null);
  const slots = useRef(new Map<string, { host: HTMLElement; content: ReactNode }>());
  const [, redraw] = useReducer((n) => n + 1, 0);
  const present = useMemo(() => {
    let last: readonly DataGridFilterOption<T>[] | undefined;
    let output: readonly (DataGridRemoteFilterOption<T> & { content?: Node | string })[] = [];
    let changed = false;
    function resolve(items: readonly DataGridFilterOption<T>[]) {
      if (items === last) return output;
      last = items;
      const seen = new Set<string>();
      output = (props.presentOptions?.(items) ?? items).map(({ content, ...entry }) => {
        if (content == null) return entry;
        if (typeof content === 'string' || typeof content === 'number')
          return { ...entry, content: String(content) };
        const anchor = props.anchorRef?.current ?? document.body;
        const prior = slots.current.get(entry.key),
          host = prior?.host ?? anchor.ownerDocument.createElement('span');
        host.dataset.filterContentSlot = '';
        if (!prior || prior.content !== content) {
          slots.current.set(entry.key, { host, content });
          changed = true;
        }
        seen.add(entry.key);
        return { ...entry, content: host };
      });
      for (const id of slots.current.keys())
        if (!seen.has(id)) {
          slots.current.delete(id);
          changed = true;
        }
      return output;
    }
    return {
      resolve,
      publish() {
        if (changed) {
          changed = false;
          redraw();
        }
      },
    };
  }, [props.presentOptions, props.anchorRef]);
  useLayoutEffect(
    () => () => {
      view.current?.dispose();
      view.current = null;
    },
    [props.columnId, props.columnLabel],
  );
  useLayoutEffect(() => {
    const settings: ValueFilterOptions<T> = {
      t,
      locale,
      choices: () => props.options,
      read: () => props.valueFilter,
      toggle: props.onToggle,
      toggleAll: props.onToggleAll,
      showCounts: props.showCounts,
      close: props.onClose,
      anchorRect: props.anchorRect,
      query: props.remoteOptions?.query,
      remote: props.remoteOptions?.source,
      cache: props.remoteOptions?.cache,
      limiter: props.remoteOptions?.requestLimiter,
      present: present.resolve,
      onPresented: present.publish,
      comparison: () => ({
        t,
        locale,
        dataType: props.dataType,
        value: props.comparison,
        step: props.comparisonStep,
        onChange: props.onComparisonChange,
      }),
    };
    if (view.current) view.current.update(settings);
    else
      view.current = openValueFilter(
        props.anchorRef?.current ?? document.body,
        props.columnId,
        props.columnLabel,
        settings,
      );
  }, [props, present, locale, t]);
  return <>{[...slots.current].map(([key, { host, content }]) => createPortal(content, host, key))}</>;
}
