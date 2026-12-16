/** Builds column menu actions for moving and pinning columns. */

import { holdHighlight } from '@fae-suite/core/motion';
import { cellText } from '../../data/cellText.js';
import type { DataGridColumnFixedPosition } from '../../data/DataGrid.types.js';
import { headerCommands, type DataGridHeaderContextMenuActions } from '../../data/menu.js';
import { openColumnChooser } from '../columnChooser.js';
import type { GridColumn } from './gridTypes.js';
import type { GridWorkspace } from './workspace.js';

export class GridHeaderMenu<T> {
  constructor(private readonly workspace: GridWorkspace<T>) {}

  chooser: ReturnType<typeof openColumnChooser> | undefined;
  chooserRect: DOMRect | undefined;
  revealedColumn: string | undefined;
  clearColumnHighlight: (() => void) | undefined;

  toggleChooserColumn = (id: string, visible: boolean) => {
    const { surface, columns } = this.workspace;
    this.clearColumnHighlight?.();
    this.revealedColumn = visible ? id : undefined;
    if (visible) this.clearColumnHighlight = holdHighlight(surface.header, 1200);
    columns.changeColumns({
      hiddenColumnIds: visible ? columns.hiddenIds().filter((key) => key !== id) : [...columns.hiddenIds(), id],
    });
    if (!visible || !columns.geometry) return;
    const index = columns.geometry.centerColumns.findIndex((column) => column.id === id);
    const available = surface.viewport.clientWidth - columns.geometry.leftWidth - columns.geometry.rightWidth;
    if (index < 0 || available <= 0) return;
    const start = columns.geometry.centerEnds[index - 1] ?? 0;
    const end = columns.geometry.centerEnds[index]!;
    if (start < surface.viewport.scrollLeft) surface.viewport.scrollLeft = start;
    else if (end > surface.viewport.scrollLeft + available)
      surface.viewport.scrollLeft = Math.min(start, end - available);
  };

  closeChooser = () => {
    this.chooser?.dispose();
    this.chooser = undefined;
    this.chooserRect = undefined;
  };

  chooserSettings = () => {
    const { model, columns } = this.workspace;
    return {
      columns: model.options.columns
        .filter((c) => c.showInColumnChooser ?? c.header !== '')
        .map((c) => {
          const value = c.renderHeader?.('chooser');
          return {
            id: c.id,
            label: typeof value === 'string' ? value : c.header || c.id,
            content: typeof value === 'object' ? value : undefined,
            hideable: c.hideable,
          };
        }),
      locale: model.options.locale,
      t: model.translate,
      visible: new Set(columns.displayColumns.map((c) => c.id)),
      anchorRect: this.chooserRect!,
      onToggle: this.toggleChooserColumn,
      onClose: this.closeChooser,
    };
  };

  updateChooser = () => {
    if (this.chooser) this.chooser.update(this.chooserSettings());
  };

  openHeaderMenu = (event: MouseEvent | KeyboardEvent, column: GridColumn<T>, cell: HTMLElement) => {
    const { columns, model, rows, filters, query, surface, exports, menus } = this.workspace;
    const id = column.id;
    function pin(position?: DataGridColumnFixedPosition) {
      const fixed = {
        ...(columns.layout.fixedColumns ??
          Object.fromEntries(
            model.options.columns.filter((c) => c.fixedPosition).map((c) => [c.id, c.fixedPosition!]),
          )),
      };
      if (position) fixed[id] = position;
      else delete fixed[id];
      columns.changeColumns({ fixedColumns: fixed });
    }
    function move(offset: number) {
      const from = columns.displayColumns.findIndex((c) => c.id === id),
        other = columns.displayColumns[from + offset]?.id;
      if (!other) return;
      const order = [
        ...new Set([...(columns.layout.columnOrder ?? []), ...model.options.columns.map((c) => c.id)]),
      ];
      const a = order.indexOf(id),
        b = order.indexOf(other);
      [order[a], order[b]] = [order[b], order[a]];
      columns.changeColumns({ columnOrder: order });
    }
    function naturalWidth(col: GridColumn<T>) {
      let length = col.header.length;
      for (const key of model.store.getStructureSnapshot().rowIds.slice(0, 200)) {
        const row = model.store.getRow(key)!,
          value = col.accessor(row),
          context = {
            row,
            rowId: key,
            column: col,
            value,
            isExpanded: rows.expandedRows().has(key),
            toggleExpanded: () => rows.toggleRow(row, key),
          };
        const label =
          col.editor?.format?.(value, context) ??
          col.filterLabel?.(context) ??
          cellText(col.dataType, value, model.options.locale ?? 'en', model.numbers, col.adaptiveDateTime).full;
        length = Math.max(length, label.length);
      }
      return Math.min(col.maxSize ?? 1200, Math.max(col.minSize ?? 0, length * 7 + 24));
    }
    const actions: DataGridHeaderContextMenuActions = {
      sortAscending: () => columns.setSort({ id, desc: false }),
      sortDescending: () => columns.setSort({ id, desc: true }),
      clearSorting: () => columns.setSort(undefined),
      openFilter: () => cell.querySelector<HTMLButtonElement>('.data-grid-filter-button')?.click(),
      clearColumnFilters: () => {
        filters.changeFilter(id, undefined);
        filters.changeComparison(id, undefined);
      },
      clearAllFilters: () => {
        if (!model.options.valueFilters) filters.localFilters = {};
        columns.layout = { ...columns.layout, valueFilters: {}, comparisons: {}, excludedValues: {} };
        query.refresh();
        model.options.onValueFiltersChange?.({});
        model.options.onComparisonsChange?.({});
        model.options.onLayoutStateChange?.(columns.layout);
      },
      fixLeft: () => pin('left'),
      fixRight: () => pin('right'),
      unfix: () => pin(),
      hideColumn: () => columns.changeColumns({ hiddenColumnIds: [...columns.hiddenIds(), id] }),
      moveLeft: () => move(-1),
      moveRight: () => move(1),
      autoSizeColumn: () =>
        columns.changeColumns({ columnWidths: { ...columns.layout.columnWidths, [id]: naturalWidth(column) } }),
      autoSizeAllColumns: () =>
        columns.changeColumns({
          columnWidths: {
            ...columns.layout.columnWidths,
            ...Object.fromEntries(
              columns.displayColumns.filter((c) => c.resizable !== false).map((c) => [c.id, naturalWidth(c)]),
            ),
          },
        }),
      resetColumnLayout: () =>
        columns.changeColumns({
          columnOrder: undefined,
          columnWidths: undefined,
          fixedColumns: undefined,
          hiddenColumnIds: undefined,
        }),
      openColumnChooser: () => {
        this.closeChooser();
        this.chooserRect = cell.getBoundingClientRect();
        this.chooser = openColumnChooser(surface.grid, this.chooserSettings());
        model.options.onContentChange?.();
      },
      export: async (format) => {
        try {
          await exports.exportFile(format);
        } catch (error) {
          model.options.exportOptions?.onError?.(error, format);
        }
      },
      groupByColumn: () => model.options.onGroupByColumn?.(column),
      ungroupColumn: () => model.options.onUngroupColumn?.(column),
    };
    const currentSort = columns.sort();
    menus.showCommands(
      event,
      column.header,
      (t) =>
        headerCommands({
          t,
          actions,
          sorted: currentSort?.id === id ? (currentSort.desc ? 'desc' : 'asc') : false,
          canSort: !!column.sortable,
          canFilter: column.filterable !== false,
          filterActive: !!filters.valueFilters()[id] || !!filters.comparisons()[id],
          hasAnyFilters: !!Object.keys(filters.valueFilters()).length || !!Object.keys(filters.comparisons()).length,
          canFix: model.options.columnFixing !== false && column.allowFixing !== false,
          fixed: column.fixedPosition,
          canHide: column.hideable !== false && columns.displayColumns.length > 1,
          canResize: column.resizable !== false,
          canGroup: !!model.options.onGroupByColumn,
          canUngroup: !!model.options.onUngroupColumn,
          grouped: model.options.groupedColumnIds?.includes(id) ?? false,
          exportOptions: model.options.exportOptions,
          exporting: false,
        }),
      model.options.getHeaderContextMenuItems?.(column, actions),
    );
  };
}
