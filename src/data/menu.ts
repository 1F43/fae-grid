/** Provides grid row actions, grid command, and formats for menu. */

import type { Translator } from '@fae-suite/core/locale';
import type { DataGridRowId } from './DataGrid.types.js';
import type { DataGridExportFormat, DataGridExportOptions } from './columns.js';
import type { DataGridSelectionMode } from './selection.js';
export interface GridMenuContext<T, C> {
  row: T;
  rowId: DataGridRowId;
  column?: C;
  columnId?: string;
  value?: unknown;
  selectedRowIds: ReadonlySet<DataGridRowId>;
  isExpanded: boolean;
  canExpand: boolean;
}

export interface GridRowActions {
  copyCell: () => Promise<void>;
  copyRow: () => Promise<void>;
  copySelectedRows: () => Promise<void>;
  filterToValue: () => void;
  excludeValue: () => void;
  selectRow: () => void;
  deselectRow: () => void;
  selectOnlyRow: () => void;
  toggleExpanded: () => void;
  addRow: () => void;
  editRow: () => void;
  duplicateRow: () => void;
  deleteRows: () => void;
}

export interface DataGridHeaderContextMenuActions {
  sortAscending: () => void;
  sortDescending: () => void;
  clearSorting: () => void;
  openFilter: () => void;
  clearColumnFilters: () => void;
  clearAllFilters: () => void;
  fixLeft: () => void;
  fixRight: () => void;
  unfix: () => void;
  hideColumn: () => void;
  moveLeft: () => void;
  moveRight: () => void;
  autoSizeColumn: () => void;
  autoSizeAllColumns: () => void;
  resetColumnLayout: () => void;
  openColumnChooser: () => void;
  export: (format: DataGridExportFormat) => Promise<void>;
  groupByColumn: () => void;
  ungroupColumn: () => void;
}

export interface DataGridGroupContextMenuActions {
  expand: () => void;
  collapse: () => void;
  expandAll: () => void;
  collapseAll: () => void;
}

export interface GridCommand {
  label?: string;
  icon?: GridCommandIcon;
  disabled?: boolean;
  checked?: boolean;
  danger?: boolean;
  action?: () => void;
  separator?: boolean;
  submenu?: GridCommand[];
}

export function rowCommands({
  t,
  locale,
  actions,
  selectedCount,
  hasColumn,
  canFilter,
  canFilterValue,
  selectionMode,
  selected,
  selectionSize,
  canExpand,
  isExpanded,
  canAdd,
  canEdit,
  canDuplicate,
  canDelete,
}: {
  t: Translator;
  locale: string;
  actions: GridRowActions;
  selectedCount: number;
  hasColumn: boolean;
  canFilter: boolean;
  canFilterValue: boolean;
  selectionMode?: DataGridSelectionMode;
  selected: boolean;
  selectionSize: number;
  canExpand: boolean;
  isExpanded: boolean;
  canAdd: boolean;
  canEdit: boolean;
  canDuplicate: boolean;
  canDelete: boolean;
}): GridCommand[] {
  const items: GridCommand[] = [];
  if (hasColumn)
    items.push({
      label: t('Copy cell'),
      icon: 'CopyIcon',
      action: () => {
        void actions.copyCell();
      },
    });
  items.push({
    label: t('Copy row'),
    icon: 'Rows3',
    action: () => {
      void actions.copyRow();
    },
  });
  if (selectedCount > 1)
    items.push({
      label: t('Copy {count} selected rows', { count: selectedCount.toLocaleString(locale) }),
      icon: 'CopyIcon',
      action: () => {
        void actions.copySelectedRows();
      },
    });
  if (canFilter)
    items.push(
      { separator: true },
      {
        label: t('Filter to this value'),
        icon: 'Filter',
        disabled: !canFilterValue,
        action: actions.filterToValue,
      },
      { label: t('Exclude this value'), icon: 'FilterX', disabled: !canFilterValue, action: actions.excludeValue },
    );
  if (selectionMode)
    items.push(
      { separator: true },
      selected
        ? { label: t('Deselect row'), icon: 'MinusSquare', action: actions.deselectRow }
        : { label: t('Select row'), icon: 'CheckSquare', action: actions.selectRow },
      ...(selectionMode === 'multiple' && (selectionSize !== 1 || !selected)
        ? [{ label: t('Select only this row'), icon: 'CheckSquare' as const, action: actions.selectOnlyRow }]
        : []),
    );
  if (canExpand)
    items.push(
      { separator: true },
      {
        label: t(isExpanded ? 'Collapse details' : 'Expand details'),
        icon: 'Maximize2',
        action: actions.toggleExpanded,
      },
    );
  if (canAdd || canEdit || canDuplicate || canDelete) {
    items.push({ separator: true });
    if (canAdd) items.push({ label: t('Add row'), icon: 'Plus', action: actions.addRow });
    if (canEdit) items.push({ label: t('Edit row'), icon: 'Edit3', action: actions.editRow });
    if (canDuplicate) items.push({ label: t('Duplicate row'), icon: 'CopyPlus', action: actions.duplicateRow });
    if (canDelete)
      items.push({
        label:
          selectedCount > 1
            ? t('Delete {count} rows', { count: selectedCount.toLocaleString(locale) })
            : t('Delete row'),
        icon: 'Trash2',
        danger: true,
        action: actions.deleteRows,
      });
  }
  return items;
}

interface HeaderQueryOptions {
  t: Translator;
  actions: Pick<DataGridHeaderContextMenuActions,
    'sortAscending' | 'sortDescending' | 'clearSorting' | 'openFilter' | 'clearColumnFilters' | 'clearAllFilters'>;
  sorted: false | 'asc' | 'desc';
  canSort: boolean;
  canFilter: boolean;
  filterActive: boolean;
  hasAnyFilters: boolean;
}

export function headerQueryCommands({
  t,
  actions,
  sorted,
  canSort,
  canFilter,
  filterActive,
  hasAnyFilters,
}: HeaderQueryOptions): GridCommand[] {
  return [
    {
      label: t('Sort ascending'),
      icon: 'ArrowDownAZ',
      checked: sorted === 'asc',
      disabled: !canSort,
      action: actions.sortAscending,
    },
    {
      label: t('Sort descending'),
      icon: 'ArrowUpAZ',
      checked: sorted === 'desc',
      disabled: !canSort,
      action: actions.sortDescending,
    },
    { label: t('Clear sorting'), icon: 'ResetIcon', disabled: !sorted, action: actions.clearSorting },
    { separator: true },
    { label: t('Filter…'), icon: 'Filter', disabled: !canFilter, action: actions.openFilter },
    {
      label: t('Clear this column filter'),
      icon: 'FilterX',
      disabled: !filterActive,
      action: actions.clearColumnFilters,
    },
    {
      label: t('Clear all filters'),
      icon: 'ResetIcon',
      disabled: !hasAnyFilters,
      action: actions.clearAllFilters,
    },
  ];
}

export function headerCommands({
  t,
  actions,
  canFix,
  fixed,
  canHide,
  canResize,
  canGroup,
  canUngroup,
  grouped,
  exportOptions,
  exporting,
  ...query
}: HeaderQueryOptions & {
  actions: DataGridHeaderContextMenuActions;
  canFix: boolean;
  fixed?: 'left' | 'right';
  canHide: boolean;
  canResize: boolean;
  canGroup: boolean;
  canUngroup: boolean;
  grouped: boolean;
  exportOptions?: DataGridExportOptions;
  exporting: boolean;
}): GridCommand[] {
  const items = headerQueryCommands({ t, actions, ...query });
  items.push({ separator: true });
  if (canFix)
    items.push({
      label: t('Freeze column'),
      icon: 'Pin',
      submenu: [
        { label: t('Freeze to left'), icon: 'PanelLeft', checked: fixed === 'left', action: actions.fixLeft },
        { label: t('Freeze to right'), icon: 'PanelRight', checked: fixed === 'right', action: actions.fixRight },
        { label: t('Unfreeze column'), icon: 'PinOff', checked: !fixed, action: actions.unfix },
      ],
    });
  items.push(
    { label: t('Hide column'), icon: 'EyeOff', disabled: !canHide, action: actions.hideColumn },
    { separator: true },
    { label: t('Auto-size column'), icon: 'Maximize2', disabled: !canResize, action: actions.autoSizeColumn },
    { label: t('Auto-size all columns'), icon: 'ColumnsIcon', action: actions.autoSizeAllColumns },
    { label: t('Reset column layout'), icon: 'ResetIcon', action: actions.resetColumnLayout },
    { label: t('Change columns…'), icon: 'ColumnsIcon', action: actions.openColumnChooser },
  );
  if (canGroup || canUngroup)
    items.push(
      { separator: true },
      grouped
        ? { label: t('Ungroup column'), icon: 'Ungroup', disabled: !canUngroup, action: actions.ungroupColumn }
        : { label: t('Group by this column'), icon: 'Group', disabled: !canGroup, action: actions.groupByColumn },
    );
  const defaultFormats: readonly DataGridExportFormat[] = ['xlsx', 'csv', 'json', 'pdf', 'clipboard'];
  const formats = exportOptions && (exportOptions.formats ?? defaultFormats).filter(
    (format) => Boolean(exportOptions.exporters?.[format]),
  );
  if (formats && formats.length) {
    const exportLabels: Record<DataGridExportFormat, string> = {
      csv: 'CSV file',
      json: 'JSON file',
      clipboard: 'Copy CSV',
      xlsx: 'Excel workbook',
      pdf: 'PDF document',
    };
    items.push(
      { separator: true },
      {
        label: t('Export'),
        icon: 'ExportIcon',
        submenu: formats.map((format) => ({
          label: t(exportLabels[format]),
          icon: format === 'clipboard' ? 'CopyIcon' : 'DocumentIcon',
          disabled: exporting,
          action: () => {
            void actions.export(format);
          },
        })),
      },
    );
  }
  return items;
}

export function groupCommands({
  t,
  expanded,
  actions,
}: {
  t: Translator;
  expanded: boolean;
  actions: DataGridGroupContextMenuActions;
}): GridCommand[] {
  const items: GridCommand[] = [
    { label: t('Expand group'), icon: 'Maximize2', disabled: expanded, action: actions.expand },
    { label: t('Collapse group'), icon: 'MinusSquare', disabled: !expanded, action: actions.collapse },
    { separator: true },
    { label: t('Expand all groups'), icon: 'Rows3', action: actions.expandAll },
    { label: t('Collapse all groups'), icon: 'Rows3', action: actions.collapseAll },
  ];
  return items;
}

export type GridCommandIcon =
  | 'ArrowDownAZ'
  | 'ArrowUpAZ'
  | 'CheckSquare'
  | 'ColumnsIcon'
  | 'CopyIcon'
  | 'CopyPlus'
  | 'DocumentIcon'
  | 'Edit3'
  | 'ExportIcon'
  | 'EyeOff'
  | 'Filter'
  | 'FilterX'
  | 'Group'
  | 'Maximize2'
  | 'MinusSquare'
  | 'PanelLeft'
  | 'PanelRight'
  | 'Pin'
  | 'PinOff'
  | 'Plus'
  | 'ResetIcon'
  | 'Rows3'
  | 'Trash2'
  | 'Ungroup';
