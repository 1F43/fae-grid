/** Connects filter index, filtering, and menu commands for menus. */

import type { MenuItem } from '@fae-suite/core/menu';
import type { Translator } from '@fae-suite/ui';
import { getFilterValue } from '../../data/filterIndex.js';
import { formatComparisonValue } from '../../data/filtering.js';
import { rowCommands, type GridCommand, type GridRowActions } from '../../data/menu.js';
import { createGridCommandMenu } from '../menuCommands.js';
import type { GridColumn } from './gridTypes.js';
import type { GridWorkspace } from './workspace.js';

export class GridRowMenu<T> {
  constructor(private readonly workspace: GridWorkspace<T>) {}

  private readonly commands = createGridCommandMenu();
  closeMenu = this.commands.close;
  updateMenu = this.commands.update;

  showCommands = (
    event: MouseEvent | KeyboardEvent,
    label: string,
    build: (t: Translator) => GridCommand[],
    custom: readonly MenuItem[] = [],
  ) => {
    const { model } = this.workspace;
    if (model.options.openMenu) {
      event.preventDefault();
      model.options.openMenu(event, label, build, custom);
      return;
    }
    this.commands.open(event, () => ({
      label,
      t: model.translate,
      commands: build(model.translate),
    }), custom);
  };

  openRowMenu = (event: MouseEvent | KeyboardEvent, id: string, column?: GridColumn<T>) => {
    const { model, rows, exports, columns, surface, filters } = this.workspace;
    const row = model.store.getRow(id);
    if (row === undefined) return;
    const selected = rows.selection(),
      value = column?.accessor(row),
      canExpand = !!model.options.mountDetail && (model.options.getRowCanExpand?.(row) ?? true);
    const context = {
      row,
      rowId: id,
      column,
      columnId: column?.id,
      value,
      selectedRowIds: selected,
      isExpanded: rows.expandedRows().has(id),
      canExpand,
    };
    const selectedRows = selected.has(id) && selected.size > 1 ? exports.exportRows('selected') : [row];
    const commit = (next: Set<string>) => rows.commitSelection(id, event, next);
    async function copy(records: readonly T[], header: boolean) {
      const quote = (v: unknown) => {
        const text = String(v ?? '');
        return /[\t\r\n"]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
      };
      const lines = records.map((record) =>
        columns.displayColumns.map((col) => quote(col.accessor(record))).join('	'),
      );
      if (header) lines.unshift(columns.displayColumns.map((col) => quote(col.header)).join('	'));
      await surface.win.navigator.clipboard?.writeText(lines.join('\r\n'));
    }
    function filter(exclude: boolean) {
      if (!column || column.filterable === false) return;
      const current = model.store.getRow(id);
      if (current === undefined) return;
      const value = column.accessor(current),
        type = column.dataType ?? 'text';
      if (type !== 'text' && value != null && value !== '') {
        filters.changeComparison(column.id, {
          operator: exclude ? 'neq' : 'eq',
          value: formatComparisonValue(value, type),
        });
        return;
      }
      const key = getFilterValue((column.filterValue ?? column.accessor)(current))?.key;
      if (key === undefined) return;
      if (!exclude) {
        filters.changeFilter(column.id, { mode: 'include', keys: [key] });
        return;
      }
      const old = filters.valueFilters()[column.id],
        keys = new Set(old?.keys);
      if (old?.mode === 'include') keys.delete(key);
      else keys.add(key);
      filters.changeFilter(column.id, { mode: old?.mode ?? 'exclude', keys: [...keys] });
    }
    const actions: GridRowActions = {
      copyCell: async () => {
        const current = model.store.getRow(id);
        if (column && current !== undefined)
          await surface.win.navigator.clipboard?.writeText(String(column.accessor(current) ?? ''));
      },
      copyRow: () => copy([model.store.getRow(id) ?? row], false),
      copySelectedRows: () => copy(selectedRows, true),
      filterToValue: () => filter(false),
      excludeValue: () => filter(true),
      selectRow: () =>
        commit(new Set(model.options.selectionMode === 'single' ? [id] : [...rows.selection(), id])),
      selectOnlyRow: () => commit(new Set([id])),
      deselectRow: () => {
        const next = new Set(rows.selection());
        next.delete(id);
        commit(next);
      },
      toggleExpanded: () => rows.toggleRow(row, id),
      addRow: () => model.options.onAddRow?.(context),
      editRow: () => model.options.onEditRow?.(context),
      duplicateRow: () => model.options.onDuplicateRow?.(context),
      deleteRows: () => model.options.onDeleteRows?.(selectedRows, context),
    };
    this.showCommands(
      event,
      model.translate('Row actions'),
      (t) =>
        rowCommands({
          t,
          locale: model.options.locale ?? 'en',
          actions,
          selectedCount: selectedRows.length,
          hasColumn: !!column,
          canFilter: !!column && column.filterable !== false,
          canFilterValue:
            !!column &&
            ((column.dataType !== undefined && column.dataType !== 'text') ||
              !!getFilterValue((column.filterValue ?? column.accessor)(row))),
          selectionMode: model.options.selectionMode,
          selected: selected.has(id),
          selectionSize: selected.size,
          canExpand,
          isExpanded: context.isExpanded,
          canAdd: !!model.options.onAddRow,
          canEdit: !!model.options.onEditRow,
          canDuplicate: !!model.options.onDuplicateRow,
          canDelete: !!model.options.onDeleteRows,
        }),
      [
        ...(model.options.getRowContextMenuItems?.(row, context, actions) ?? []),
        ...(column ? (model.options.getCellContextMenuItems?.(context, actions) ?? []) : []),
      ],
    );
  };
}
