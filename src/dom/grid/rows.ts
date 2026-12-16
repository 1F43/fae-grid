/** Connects cell text, data grid, and selection for rows. */

import { ControllableValue } from '@fae-suite/core/state';
import { cellText } from '../../data/cellText.js';
import type { DataGridStore } from '../../data/DataGrid.types.js';
import { gridSelectionChanges, selectGridRow } from '../../data/selection.js';
import { createRowSurface } from '../rowSurface.js';
import { createVirtualRows, type VirtualRow } from '../virtualRows.js';
import type { DataGridOptions, GridCellState } from './gridTypes.js';
import type { GridWorkspace } from './workspace.js';

export class GridRows<T> {
  constructor(
    private readonly workspace: GridWorkspace<T>,
    initial: DataGridOptions<T>,
  ) {
    this.selected = new ControllableValue<ReadonlySet<string>>(new Set(initial.defaultSelectedRowIds));

    this.virtualRows = createVirtualRows(
      workspace.surface.viewport,
      workspace.surface.body,
      (key) => {
        const row = key.startsWith('g:')
          ? workspace.groups.mountGroup(key.slice(2))
          : key.startsWith('d:')
            ? workspace.groups.mountDetail(key.slice(2))
            : this.mountRow(key.slice(2));
        if (this.enteringGroupRows.has(key)) row.element.classList.add('ui-disclosure-enter');
        return row;
      },
      600,
      (key) => key.startsWith('d:') || (workspace.model.options.rowHeightMode === 'auto' && !key.startsWith('g:')),
      (key) => !key.startsWith('d:'),
      () => workspace.model.options.onContentChange?.(),
    );
  }

  private readonly expanded = new ControllableValue<ReadonlySet<string>>(new Set());
  private readonly selected: ControllableValue<ReadonlySet<string>>;

  sync(options: DataGridOptions<T>) {
    this.selected.sync(options.selectedRowIds);
    this.expanded.sync(options.expandedRowIds);
  }

  readonly expandedRows = () => this.expanded.value;
  private previousDetails = new Set<string>();
  readonly enteringDetails = new Set<string>();
  readonly enteringGroupRows = new Set<string>();
  private anchor: string | null = null;
  visibleKeys: readonly string[] = [];

  readonly selection = () => this.selected.value;

  commitSelection(id: string, event: MouseEvent | KeyboardEvent, next: Set<string>, anchor = id,
    changes = gridSelectionChanges(this.selection(), next)) {
    const { model } = this.workspace;
    const row = model.store.getRow(id);
    if (row === undefined || !model.options.selectionMode) return;
    this.anchor = anchor;
    const { addedRowIds, removedRowIds } = changes;
    if (!addedRowIds.size && !removedRowIds.size) return;
    if (this.selected.set(next)) this.paintRows();
    model.options.onSelectionChange?.(next, { row, rowId: id, addedRowIds, removedRowIds, event });
  }

  pick = (id: string, event: MouseEvent | KeyboardEvent) => {
    const { model, query } = this.workspace;
    if (!model.options.selectionMode) return;
    const result = selectGridRow({
      current: this.selection(),
      rowId: id,
      selectableRowIds: query.order,
      anchor: this.anchor,
      mode: model.options.selectionMode,
      behavior: model.options.multipleSelectionBehavior,
      extend: event.shiftKey,
      toggle: event.ctrlKey || event.metaKey,
    });
    this.commitSelection(id, event, result.next, result.anchor, result);
  };

  toggleRow = (row: T, id: string) => {
    const { model, query } = this.workspace;
    const next = !this.expandedRows().has(id);
    if (model.options.expandedRowIds === undefined) {
      const ids = new Set(this.expandedRows());
      if (next) ids.add(id);
      else ids.delete(id);
      this.expanded.set(ids);
      query.refresh();
    }
    model.options.onRowExpandedChange?.(row, next);
  };

  mountRow = (id: string): VirtualRow => {
    const owner = this;
    const { surface, columns, menus, model, cells, pages } = this.workspace;
    const el = surface.element('data-grid-row-block', 'row'),
      inner = surface.doc.createElement('div');
    el.dataset.gridNavigationKey = 'row:' + id;
    el.tabIndex = 0;
    el.style.overflow = 'clip';
    el.append(inner);
    const rowSurface = createRowSurface<GridCellState<T>>(inner);
    let source: DataGridStore<T> | undefined, unsubscribe: (() => void) | undefined;
    const menuColumn = (event: Event) =>
      columns.columnById.get(
        (event.target as Element).closest<HTMLElement>('[data-column-id]')?.dataset.columnId ?? '',
      );
    el.oncontextmenu = (event) => menus.openRowMenu(event, id, menuColumn(event));
    function drag(event: DragEvent, callback: typeof model.options.onRowDrop) {
      const row = model.store.getRow(id);
      if (row !== undefined) callback?.(event, row);
    }
    el.ondragstart = (event) => drag(event, model.options.onRowDragStart);
    el.ondragover = (event) => drag(event, model.options.onRowDragOver);
    el.ondrop = (event) => drag(event, model.options.onRowDrop);
    el.ondragend = (event) => drag(event, model.options.onRowDragEnd);
    el.ondblclick = (event) => {
      const row = model.store.getRow(id);
      if (row !== undefined) model.options.onRowDoubleClick?.(event, row);
    };
    el.onclick = (event) => {
      const record = model.store.getRow(id);
      if (record !== undefined) model.options.onRowClick?.(event, record);
      if (!(event.target as Element).closest('input, button, select, textarea, a, [contenteditable=true]'))
        this.pick(id, event);
    };
    el.onkeydown = (event) => {
      if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
        menus.openRowMenu(event, id, menuColumn(event));
        return;
      }
      if (event.target === el && (event.key === ' ' || event.key === 'Enter')) {
        event.preventDefault();
        this.pick(id, event);
      }
    };
    function paint() {
      const row = model.store.getRow(id);
      if (row === undefined) return;
      el.draggable = model.options.getRowDraggable?.(row) ?? false;
      const open = owner.expandedRows().has(id),
        toggle = () => owner.toggleRow(row, id);
      rowSurface.update({
        selected: owner.selection().has(id),
        clickable: !!model.options.selectionMode || !!model.options.onRowClick,
        className: model.options.getRowClassName?.(row),
        role: model.options.semanticRole === 'table' ? 'cell' : 'gridcell',
        t: model.translate,
        expanded: open,
        toggle,
        canExpand: !!model.options.mountDetail && (model.options.getRowCanExpand?.(row) ?? true),
        nativeTooltips: true,
        fixedHeight: model.options.rowHeightMode === 'auto' ? undefined : (model.options.rowHeight ?? 32),
        minimum: model.options.rowHeightMode === 'auto' ? (model.options.rowHeight ?? 32) : undefined,
        cells: columns.tracks.map((track) => {
          const column = track.column;
          if (!column) return { key: track.key };
          const value = column.accessor(row),
            state = { rowId: id, row, column, value, isExpanded: open, toggleExpanded: toggle };
          const presentation = cellText(
            column.dataType,
            value,
            model.options.locale ?? 'en',
            model.numbers,
            column.adaptiveDateTime,
          );
          return {
            key: column.id,
            id: column.id,
            ariaIndex: columns.positions.get(column.id),
            first: columns.positions.get(column.id) === 1,
            fixed: column.fixedPosition,
            offset: column.fixedPosition ? columns.fixedOffset(column.id) : undefined,
            wrap: column.wrapLines,
            context: state,
            overflowTooltip: !column.editor,
            className: [
              'is-' + (column.align ?? 'left'),
              column.mono && 'is-mono',
              typeof column.cellClassName === 'function' ? column.cellClassName(state) : column.cellClassName,
            ]
              .filter(Boolean)
              .join(' '),
            text:
              (columns.geometry?.widthsById.get(column.id) ?? Infinity) < 152
                ? (presentation.compact ?? presentation.full)
                : presentation.full,
            mount: column.editor
              ? cells.mountEditor
              : presentation.compact !== undefined
                ? cells.mountAdaptive
                : column.mountCell,
          };
        }),
      });
    }
    return {
      element: el,
      update(index) {
        if (source !== model.store) {
          unsubscribe?.();
          source = model.store;
          unsubscribe = model.store.subscribeRow(id, paint);
        }
        el.setAttribute(
          'aria-rowindex',
          String(
            index +
              (model.options.showHeader === false ? 1 : 2) +
              (pages.paging && pages.paging.mode !== 'infinite' && !model.options.grouping
                ? pages.effectiveIndex * pages.effectiveSize
                : 0),
          ),
        );
        el.classList.toggle('is-clickable', !!model.options.selectionMode || !!model.options.onRowClick);
        el.setAttribute('aria-haspopup', 'menu');
        el.dataset.contextMenuTrigger = 'true';
        el.dataset.index = String(index);
        if (model.options.selectionMode) el.setAttribute('aria-selected', String(owner.selection().has(id)));
        else el.removeAttribute('aria-selected');
        el.classList.toggle('is-selected', owner.selection().has(id));
        paint();
      },
      dispose() {
        unsubscribe?.();
        rowSurface.dispose();
      },
    };
  };

  readonly virtualRows;

  readonly estimateRow = (key: string) =>
    key.startsWith('d:')
      ? (this.workspace.model.options.detailEstimatedHeight ?? 96)
      : key.startsWith('g:')
        ? (this.workspace.model.options.groupRowHeight ?? this.workspace.model.options.rowHeight ?? 32)
        : (this.workspace.model.options.rowHeight ?? 32);

  paintRows = () => {
    const { model, pages, surface } = this.workspace;
    if (model.options.mountDetail) {
      const expanded = new Set(this.expandedRows());
      for (const id of expanded) {
        if (!this.previousDetails.has(id)) this.enteringDetails.add(id);
      }
      this.previousDetails = expanded;
    } else this.previousDetails.clear();
    try {
      this.virtualRows.set(
        this.visibleKeys,
        model.options.rowHeight ?? 32,
        model.options.overscan ?? 8,
        model.options.rowHeightMode === 'auto' || !!model.options.mountDetail || !!model.options.groupRowHeight,
        !!pages.pageSource,
        this.estimateRow,
      );
    } finally {
      this.enteringDetails.clear();
      this.enteringGroupRows.clear();
    }
    pages.previousTop = surface.viewport.scrollTop;
  };
}
