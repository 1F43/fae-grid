/** Renders react data grid in React and forwards grid group label and error events to the caller. */

import React, { useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ContextMenuItem } from '@fae-suite/ui/overlays';
import { ContextMenu } from '@fae-suite/ui/context-menu/react';
import { SlimLoader } from '@fae-suite/ui/slim-loader/react';
import {
  createDataGrid,
  type DataGridOptions,
  type GridColumn,
  type GridCellState,
  type GridGroupContext,
} from '../../dom/dataGrid.js';
import type { GridMenuContext } from '../../data/menu.js';
import { getDataGridCellPresentation } from './DataGridCellPresentation.js';
import { reactMenuItems } from './menuItems.js';
import type {
  DataGridProps,
  DataGridColumn,
  DataGridCellContext,
  DataGridGroupContext,
  DataGridSummaryItem,
} from './DataGrid.types.js';
import { useGridLocale } from '../useGridLocale.js';

function reactEvent<E extends Event, R extends React.SyntheticEvent>(native: E): R {
  const currentTarget = native.currentTarget;
  return new Proxy(native, {
    get(target, key) {
      if (key === 'nativeEvent') return native;
      if (key === 'currentTarget') return currentTarget;
      if (key === 'persist') return () => {};
      if (key === 'isDefaultPrevented') return () => native.defaultPrevented;
      if (key === 'isPropagationStopped') return () => native.cancelBubble;
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as unknown as R;
}
const emptyRows = Object.freeze([]) as readonly never[];
export function ReactDataGrid<T>(props: DataGridProps<T>) {
  const { locale, t, messages } = useGridLocale(),
    host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof createDataGrid<T>> | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const slots = useRef(new Map<string, { host: HTMLElement; content: ReactNode }>()),
    named = useRef(new Map<HTMLElement, ReactNode>());
  const groupLabels = useRef(new WeakMap<HTMLElement, ReactNode>());
  const [, redraw] = useReducer((n) => n + 1, 0);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    anchor: HTMLElement;
    items: (translate: typeof t) => ContextMenuItem[];
  } | null>(null);
  const customItems = useRef<ContextMenuItem[]>([]);
  const presented = useMemo(() => {
    function node(key: string, content: ReactNode): string | HTMLElement {
      if (typeof content === 'string' || typeof content === 'number' || typeof content === 'bigint')
        return String(content);
      const prior = slots.current.get(key);
      const el = prior?.host ?? host.current!.ownerDocument.createElement('span');
      el.style.display = 'contents';
      if (key.startsWith('group/')) {
        groupLabels.current.set(el, content);
        el.dataset.gridGroupLabel = '';
      }
      slots.current.set(key, { host: el, content });
      named.current.set(el, content);
      return el;
    }
    const notify = () => redraw();
    function mount<S>(element: HTMLElement, initial: S, render: (state: S) => ReactNode) {
      const update = (state: S) => {
        named.current.set(element, render(state));
        notify();
      };
      update(initial);
      return {
        update,
        dispose() {
          named.current.delete(element);
          notify();
        },
      };
    }
    function publish() {
      for (const [key, { host: el }] of slots.current) {
        if (el.isConnected) named.current.set(el, slots.current.get(key)!.content);
        else {
          named.current.delete(el);
          if (!['loading', 'empty', 'no-results', 'error'].includes(key)) slots.current.delete(key);
        }
      }
      for (const el of named.current.keys()) if (!el.isConnected) named.current.delete(el);
      host.current?.querySelectorAll<HTMLElement>('[data-grid-group-label]').forEach((el) => {
        if (groupLabels.current.has(el)) named.current.set(el, groupLabels.current.get(el));
      });
      notify();
    }
    return { node, mount, publish };
  }, []);
  const numbers = useMemo(() => new Intl.NumberFormat(locale, { maximumSignificantDigits: 21 }), [locale]);
  const originals = useMemo(() => new Map(props.columns.map((c) => [c.id, c])), [props.columns]);
  const columns = useMemo<readonly GridColumn<T>[]>(
    () =>
      props.columns.map((col) => {
        const context = (state: GridCellState<T>): DataGridCellContext<T> => ({ ...state, column: col });
        const header = () => (typeof col.header === 'function' ? col.header({ column: col }) : col.header);
        const e = col.editor;
        return {
          ...col,
          header: typeof col.header === 'string' ? col.header : col.id,
          renderHeader: (location = 'header') => presented.node(location + ':' + col.id, header()),
          sortable: col.sortable !== false,
          filterable: col.filterable !== false,
          resizable: col.resizable !== false,
          movable: col.movable !== false,
          fixedPosition: col.fixed ? (col.fixedPosition ?? 'left') : undefined,
          renderFilterValue: (state, compact) => {
            const c = context(state),
              rendered = getDataGridCellPresentation(
                col,
                c.value,
                col.cell?.(c),
                locale,
                numbers,
                compact ? 'compact' : 'full',
              );
            const node = presented.node('filter:' + col.id + ':' + state.rowId, rendered.content || rendered.text);
            if (typeof node !== 'string') node.dataset.filterContentSlot = '';
            return node;
          },
          filterLabel: col.filterLabel && ((state) => col.filterLabel!(context(state))),
          cellClassName:
            typeof col.cellClassName === 'function'
              ? (state) =>
                  (col.cellClassName as (ctx: DataGridCellContext<T>) => string | undefined)(context(state))
              : col.cellClassName,
          editor: e && {
            ...e,
            disabled:
              typeof e.disabled === 'function'
                ? (state) => (e.disabled as (c: DataGridCellContext<T>) => boolean)(context(state))
                : e.disabled,
            ariaLabel:
              typeof e.ariaLabel === 'function'
                ? (state) => (e.ariaLabel as (c: DataGridCellContext<T>) => string)(context(state))
                : e.ariaLabel,
            format: e.format && ((value, state) => e.format!(value, context(state))),
            parse: e.parse && ((value, state) => e.parse!(value, context(state))),
            onError: e.onError && ((reason, state) => e.onError!(reason, context(state))),
          },
          mountCell:
            col.cell &&
            ((el, state) =>
              presented.mount(el, state, (next) => {
                const custom = col.cell!(context(next));
                return col.dataType === 'datetime' && col.adaptiveDateTime !== false
                  ? getDataGridCellPresentation(col, next.value, custom, locale, numbers, 'full').content
                  : custom;
              })),
        };
      }),
    [props.columns, presented, locale, numbers],
  );
  const detail = useMemo(
    () =>
      props.renderDetail
        ? (el: HTMLElement, state: { row: T; rowId: string }) =>
            presented.mount(el, state, (next) => latest.current.renderDetail?.(next))
        : undefined,
    [!!props.renderDetail, presented],
  );
  const groupContext = (group: GridGroupContext<T>): DataGridGroupContext<T> => ({
    ...group,
    label: typeof group.label === 'string' ? group.label : groupLabels.current.get(group.label as HTMLElement),
  });
  const grouping = useMemo(() => {
    const group = props.grouping;
    if (!group) return;
    return {
      ...group,
      getPath: (row: T) => {
        let key = 'group';
        return group.getPath(row).map((part) => {
          key += '/' + encodeURIComponent(part.id);
          return { id: part.id, label: presented.node(key, part.label) };
        });
      },
      defaultExpanded:
        typeof group.defaultExpanded === 'function'
          ? (ctx: Omit<GridGroupContext<T>, 'expanded' | 'toggleExpanded'>) =>
              typeof group.defaultExpanded === 'function' &&
              group.defaultExpanded({
                ...ctx,
                label:
                  typeof ctx.label === 'string' ? ctx.label : groupLabels.current.get(ctx.label as HTMLElement),
              })
          : group.defaultExpanded,
      renderGroup:
        group.renderGroup &&
        ((ctx: GridGroupContext<T>) =>
          presented.node('group-render:' + ctx.id, group.renderGroup!(groupContext(ctx)))),
    };
  }, [props.grouping, presented]);
  const ctx = (context: GridMenuContext<T, GridColumn<T>>) => ({
    ...context,
    column: context.column ? originals.get(context.column.id) : undefined,
  });
  useLayoutEffect(
    () => () => {
      view.current?.dispose();
      view.current = null;
      named.current.clear();
      slots.current.clear();
    },
    [],
  );
  useLayoutEffect(() => {
    const { dataSource, rows, store, getRowId, ...shared } = props;
    const source = dataSource
      ? { dataSource, getRowId }
      : store
        ? { store, getRowId }
        : { rows: rows ?? emptyRows, getRowId };
    if (dataSource && (store || rows?.length)) throw new Error('Use dataSource or local rows/store, not both.');
    function summary(
      item: DataGridSummaryItem<T>,
      scope: string,
    ): NonNullable<NonNullable<DataGridOptions<T>['summaries']>['totalItems']>[number] {
      const key = scope + ':' + (item.id ?? item.columnId + ':' + item.summaryType);
      return {
        ...item,
        label: undefined,
        renderLabel:
          item.label == null
            ? undefined
            : (groupId) => presented.node('summary-label:' + key + ':' + (groupId ?? ''), item.label),
        calculate: item.calculate && ((s) => item.calculate!({ ...s, column: originals.get(s.column.id)!, item })),
        format:
          item.format &&
          ((value, s) =>
            presented.node(
              'summary:' + key + ':' + (s.groupId ?? ''),
              item.format!(value, { ...s, column: originals.get(s.column.id)!, item }),
            )),
      };
    }
    const options: DataGridOptions<T> = {
      ...shared,
      ...source,
      columns,
      locale,
      messages,
      grouping,
      mountDetail: detail,
      semanticRole: props.selectionMode ? 'grid' : 'table',
      rowHeightMode: props.rowHeightMode ?? 'auto',
      rowHeight: props.rowHeight ?? 23,
      overscan: props.overscan ?? 6,
      columnVirtualization:
        typeof props.columnVirtualization === 'object' && props.columnVirtualization.enabled === false
          ? false
          : props.columnVirtualization,
      columnFixing:
        typeof props.columnFixing === 'object' ? props.columnFixing.enabled !== false : props.columnFixing,
      initialLayout: {
        ...props.layoutState,
        sorting: props.layoutState?.sorting ?? [...(props.initialSort ?? [])],
      },
      summaries: props.summaries && {
        ...props.summaries,
        totalItems: props.summaries.totalItems?.map((item) => summary(item, 'total')),
        groupItems: props.summaries.groupItems?.map((item) => summary(item, 'group')),
      },
      loadingContent: presented.node('loading', props.loadingContent ?? <SlimLoader />),
      emptyContent: presented.node('empty', props.emptyContent ?? t('No rows.')),
      noResultsContent: presented.node('no-results', props.noResultsContent ?? t('No matching rows.')),
      errorContent: props.errorContent == null ? undefined : presented.node('error', props.errorContent),
      onContentChange: presented.publish,
      onSortChange: undefined,
      onSortingChange: props.onSortChange,
      onQueryChange: props.dataSource || props.remoteOperations ? props.onQueryChange : undefined,
      onRowClick: props.onRowClick && ((event, row) => props.onRowClick!(reactEvent(event), row)),
      onRowDoubleClick:
        props.onRowDoubleClick && ((event, row) => props.onRowDoubleClick!(reactEvent(event), row)),
      onRowDragStart: props.onRowDragStart && ((event, row) => props.onRowDragStart!(reactEvent(event), row)),
      onRowDragOver: props.onRowDragOver && ((event, row) => props.onRowDragOver!(reactEvent(event), row)),
      onRowDrop: props.onRowDrop && ((event, row) => props.onRowDrop!(reactEvent(event), row)),
      onRowDragEnd: props.onRowDragEnd && ((event, row) => props.onRowDragEnd!(reactEvent(event), row)),
      onSelectionChange:
        props.onSelectionChange &&
        ((selection, changes) =>
          props.onSelectionChange!(selection, { ...changes, event: reactEvent(changes.event) })),
      onAddRow: props.onAddRow && ((c) => props.onAddRow!(ctx(c))),
      onEditRow: props.onEditRow && ((c) => props.onEditRow!(ctx(c))),
      onDuplicateRow: props.onDuplicateRow && ((c) => props.onDuplicateRow!(ctx(c))),
      onDeleteRows: props.onDeleteRows && ((rows, c) => props.onDeleteRows!(rows, ctx(c))),
      onGroupByColumn: props.onGroupByColumn && ((c) => props.onGroupByColumn!(originals.get(c.id)!)),
      onUngroupColumn: props.onUngroupColumn && ((c) => props.onUngroupColumn!(originals.get(c.id)!)),
      getRowContextMenuItems: (row, c, a) => {
        customItems.current = props.getRowContextMenuItems?.(row, ctx(c), a) ?? [];
        return [];
      },
      getCellContextMenuItems: (c, a) => {
        customItems.current.push(...(props.getCellContextMenuItems?.(ctx(c), a) ?? []));
        return [];
      },
      getHeaderContextMenuItems: (c, a) => {
        customItems.current = props.getHeaderContextMenuItems?.(originals.get(c.id)!, a) ?? [];
        return [];
      },
      getGroupContextMenuItems: (c, a) => {
        customItems.current = props.getGroupContextMenuItems?.(groupContext(c), a) ?? [];
        return [];
      },
      openMenu:
        props.getRowContextMenuItems ||
        props.getCellContextMenuItems ||
        props.getHeaderContextMenuItems ||
        props.getGroupContextMenuItems
          ? (event, label, commands) => {
              const custom = customItems.current;
              const anchor = event.currentTarget as HTMLElement,
                rect = anchor.getBoundingClientRect();
              setMenu({
                anchor,
                x: 'clientX' in event && event.clientX ? event.clientX : rect.left + 8,
                y: 'clientY' in event && event.clientY ? event.clientY : rect.top + 8,
                items: (translate) => reactMenuItems(commands(translate), custom),
              });
            }
          : undefined,
    };
    if (view.current) view.current.update(options);
    else view.current = createDataGrid(host.current!, options);
  }, [props, locale, t, messages, columns, grouping, detail, presented, originals]);
  return (
    <>
      <div ref={host} style={{ display: 'contents' }} />
      {[...named.current].map(([slot, content]) => createPortal(content, slot))}
      {menu && (
        <ContextMenu
          anchorElement={menu.anchor}
          x={menu.x}
          y={menu.y}
          items={menu.items(t)}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}
