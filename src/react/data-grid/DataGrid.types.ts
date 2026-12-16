/** Defines data grid types fields for column, row, and row ID. */

import type { DataGridRowId, DataGridColumnFixedPosition, DataGridComparisonOperator, DataGridSummaryType, DataGridComparisonFilter, DataGridValueFilter, DataGridLayoutState, DataGridGroupDescriptor, DataGridQueryState, DataGridSort, DataGridColumnFilter, DataGridTransactionUpdate, DataGridTransaction, DataGridStructureSnapshot, DataGridMutation, DataGridStore } from '../../data/DataGrid.types.js';
export type * from '../../data/DataGrid.types.js';
import type { DragEvent, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import type { ContextMenuItem } from '@fae-suite/ui/overlays';
import type { DataGridPageSource } from './DataGridPageSource.js';
import type { DataGridRequestLimitOptions } from './DataGridRequestLimiter.js';

import type { DataGridSelectionMode, DataGridMultipleSelectionBehavior } from '../../data/selection.js';
export type { DataGridSelectionMode, DataGridMultipleSelectionBehavior } from '../../data/selection.js';

import type { DataGridAlignment, DataGridDataType, DataGridExportFormat, DataGridExportOptions } from '../../data/columns.js';
export type { DataGridAlignment, DataGridDataType, DataGridExportFormat, DataGridExportOptions } from '../../data/columns.js';
export type DataGridStateTone = 'info' | 'success' | 'warning' | 'error';

export type {DataGridPagingMode} from '../../data/paging.js';
export interface DataGridHeaderContext<T> {
  column: DataGridColumn<T>;
}

export interface DataGridCellContext<T> {
  row: T;
  rowId: DataGridRowId;
  column: DataGridColumn<T>;
  value: unknown;
  isExpanded: boolean;
  toggleExpanded: () => void;
}

import type { GridInlineEditor } from '../../dom/inlineEditor.js';
export type DataGridInlineEditor<T> = GridInlineEditor<DataGridCellContext<T>>;

export interface DataGridDetailContext<T> {
  row: T;
  rowId: DataGridRowId;
}

export interface DataGridGroupPathSegment {
  /** Stable id within its parent group. */
  id: string;
  label: ReactNode;
}

export interface DataGridGroupContext<T> {
  id: string;
  label: ReactNode;
  depth: number;
  rows: readonly T[];
  expanded: boolean;
  toggleExpanded: () => void;
}

import type { GridMenuContext, GridRowActions, DataGridHeaderContextMenuActions, DataGridGroupContextMenuActions } from '../../data/menu.js';
export type {DataGridHeaderContextMenuActions,DataGridGroupContextMenuActions} from '../../data/menu.js';
export type DataGridContextMenuContext<T> = GridMenuContext<T,DataGridColumn<T>>;
export type DataGridContextMenuActions<_T> = GridRowActions;

import type { DataGridSummaryContext as SummaryContext, DataGridSummaryOptions as SummaryOptions, DataGridSummaryItem as SummaryItem } from '../../data/summary.js';
export type DataGridSummaryContext<T> = SummaryContext<T, DataGridColumn<T>, ReactNode>;
export type DataGridSummaryOptions<T> = SummaryOptions<T, DataGridColumn<T>, ReactNode>;
export type DataGridSummaryItem<T> = SummaryItem<T, DataGridColumn<T>, ReactNode>;

export interface DataGridColumnFixingOptions {
  /** DevExpress-compatible default: false. */
  enabled?: boolean;
}

export interface DataGridColumnVirtualizationOptions {
  /** Defaults to true. Set false to render every visible column. */
  enabled?: boolean;
  /** Number of center columns rendered beyond each viewport edge. */
  overscan?: number;
}

export type {DataGridRemoteOperationsOptions} from '../../data/paging.js';
import type {DataGridRemoteOperationsOptions} from '../../data/paging.js';
import type { DataGridRemoteFilterOptionsSource } from '../../data/filterOptions.js';
export type { DataGridRemoteFilterOption, DataGridRemoteFilterOptionsRequest, DataGridRemoteFilterOptionsPage, DataGridRemoteFilterOptionsSource } from '../../data/filterOptions.js';

export type {DataGridPagingState,DataGridPagingOptions} from '../../data/paging.js';
import type {DataGridPagingOptions} from '../../data/paging.js';
/**
 * Optional row grouping. The grid remains flat unless this is supplied.
 * Returning multiple path segments creates nested, independently collapsible
 * dropdown groups while retaining the grid's normal filtering and sorting.
 */
export interface DataGridGrouping<T> {
  getPath: (row: T) => readonly DataGridGroupPathSegment[];
  /** Serializable descriptors emitted to remote data sources. */
  remoteDescriptors?: readonly DataGridGroupDescriptor[];
  /** Groups are expanded by default. Return false to start a group collapsed. */
  defaultExpanded?: boolean | ((context: Omit<DataGridGroupContext<T>, 'expanded' | 'toggleExpanded'>) => boolean);
  renderGroup?: (context: DataGridGroupContext<T>) => ReactNode;
}

export interface DataGridColumn<T> {
  id: string;
  header: ReactNode | ((context: DataGridHeaderContext<T>) => ReactNode);
  accessor: (row: T) => unknown;
  exportable?: boolean;
  exportHeader?: string;
  /** Export data independently of rendered controls; return typed values for spreadsheets and JSON. */
  exportValue?: (row: T) => unknown;
  /** Excel number format, e.g. '#,##0.00' or '0.0%'. Does not change the stored value. */
  exportNumberFormat?: string;
  cell?: (context: DataGridCellContext<T>) => ReactNode;
  /** Opt-in compact cell editor. Unlike normal app editors, it never changes row height. */
  editor?: DataGridInlineEditor<T>;
  searchValue?: (row: T) => unknown;
  /** Value used by the distinct-values filter; comparisons continue to use the raw accessor. */
  filterValue?: (row: T) => unknown;
  /** Searchable text for a presented filter value. The visible option still reuses the cell renderer. */
  filterLabel?: (context: DataGridCellContext<T>) => string;
  compare?: (left: T, right: T) => number;
  dependencies?: readonly (keyof T | string)[];
  size?: number;
  /** Optional minimum column width in CSS pixels. */
  minSize?: number;
  maxSize?: number;
  /** Relative share of spare viewport width; omitted is 1 and 0 opts out. */
  grow?: number;
  /** Hides this column when the grid viewport is narrower than the given CSS pixel width. */
  hideBelowWidth?: number;
  align?: DataGridAlignment;
  mono?: boolean;
  sortable?: boolean;
  filterable?: boolean;
  dataType?: DataGridDataType;
  /** Datetime cells switch to a compact localized date/time below 152px. Defaults to true. */
  adaptiveDateTime?: boolean;
  comparisonStep?: number;
  searchable?: boolean;
  resizable?: boolean;
  movable?: boolean;
  /** Initial fixed position when column fixing is enabled. */
  fixed?: boolean;
  fixedPosition?: DataGridColumnFixedPosition;
  allowFixing?: boolean;
  /** False keeps the column visible and disables it in the column chooser. */
  hideable?: boolean;
  /** False omits a utility column from the column chooser. Empty-header columns default to false. */
  showInColumnChooser?: boolean;
  hidden?: boolean;
  headerClassName?: string;
  cellClassName?: string | ((context: DataGridCellContext<T>) => string | undefined);
  wrapLines?: 1 | 2 | 3;
}

export interface DataGridSelectionChangeContext<T> {
  row: T;
  rowId: DataGridRowId;
  addedRowIds: ReadonlySet<DataGridRowId>;
  removedRowIds: ReadonlySet<DataGridRowId>;
  event: MouseEvent | KeyboardEvent;
}

export interface DataGridProps<T> {
  columns: readonly DataGridColumn<T>[];
  getRowId: (row: T) => DataGridRowId;
  rows?: readonly T[];
  store?: DataGridStore<T>;
  /** Opt-in bounded remote pages. Owns rows, paging and server queries; dispose when its owner closes. */
  dataSource?: DataGridPageSource<T>;
  globalFilter?: string;
  columnFilters?: readonly DataGridColumnFilter[];
  initialSort?: readonly DataGridSort[];
  onSortChange?: (sort: readonly DataGridSort[]) => void;
  /** Header sorting is owned by the caller's complete query; preserve supplied page order. */
  manualSorting?: boolean;
  /** Delegates selected operations to the caller. True delegates all supported operations. */
  remoteOperations?: boolean | DataGridRemoteOperationsOptions;
  /** Emits the complete query whenever an enabled remote operation changes. */
  onQueryChange?: (query: DataGridQueryState) => void;
  /** Optional server-backed distinct values for column filter menus. */
  filterOptionsSource?: DataGridRemoteFilterOptionsSource<T>;
  /** Per-grid request-start limit. Defaults to one request per second; false disables it. */
  requestLimit?: false | DataGridRequestLimitOptions;
  /** Hold visible row order while values stay live. New rows append; removed/filtered rows disappear. */
  freezeRowOrder?: boolean;
  /** Defaults to auto. Fixed height is opt-in and keeps every row at rowHeight. */
  rowHeightMode?: 'auto' | 'fixed';
  rowHeight?: number;
  overscan?: number;
  className?: string;
  ariaLabel?: string;
  /** Keeps the grid body and behavior while omitting the column-header row. */
  showHeader?: boolean;
  loading?: boolean;
  loadingContent?: ReactNode;
  emptyContent?: ReactNode;
  emptyTone?: DataGridStateTone;
  noResultsContent?: ReactNode;
  noResultsTone?: DataGridStateTone;
  errorContent?: ReactNode;
  errorTone?: DataGridStateTone;
  getRowClassName?: (row: T) => string | undefined;
  /**
   * Opt-in keyed row selection. Omit to retain the grid's non-selectable behavior.
   * Multiple mode uses plain click to replace, Ctrl/Cmd-click to toggle, and Shift-click for ranges.
   */
  selectionMode?: DataGridSelectionMode;
  /** In multiple mode, controls whether an unmodified click replaces or toggles selection. */
  multipleSelectionBehavior?: DataGridMultipleSelectionBehavior;
  /** Controlled selection. Keys remain selected while filtered out or virtualized away. */
  selectedRowIds?: ReadonlySet<DataGridRowId>;
  /** Initial keys for an uncontrolled selectable grid. */
  defaultSelectedRowIds?: readonly DataGridRowId[];
  onSelectionChange?: (
    selectedRowIds: ReadonlySet<DataGridRowId>,
    context: DataGridSelectionChangeContext<T>,
  ) => void;
  /** Additional items appended to the built-in row or cell context menu. */
  getRowContextMenuItems?: (
    row: T,
    context: DataGridContextMenuContext<T>,
    actions: DataGridContextMenuActions<T>,
  ) => ContextMenuItem[] | undefined;
  /** Additional items appended when the menu was opened over a data cell. */
  getCellContextMenuItems?: (
    context: DataGridContextMenuContext<T>,
    actions: DataGridContextMenuActions<T>,
  ) => ContextMenuItem[] | undefined;
  /** Additional items appended to the built-in column-header menu. */
  getHeaderContextMenuItems?: (
    column: DataGridColumn<T>,
    actions: DataGridHeaderContextMenuActions,
  ) => ContextMenuItem[] | undefined;
  /** Additional items appended to the built-in group-row menu. */
  getGroupContextMenuItems?: (
    context: DataGridGroupContext<T>,
    actions: DataGridGroupContextMenuActions,
  ) => ContextMenuItem[] | undefined;
  onAddRow?: (context: DataGridContextMenuContext<T>) => void;
  onEditRow?: (context: DataGridContextMenuContext<T>) => void;
  onDuplicateRow?: (context: DataGridContextMenuContext<T>) => void;
  onDeleteRows?: (rows: readonly T[], context: DataGridContextMenuContext<T>) => void;
  /** Enables application-owned grouping commands in the header context menu. */
  onGroupByColumn?: (column: DataGridColumn<T>) => void;
  onUngroupColumn?: (column: DataGridColumn<T>) => void;
  groupedColumnIds?: readonly string[];
  onRowClick?: (event: MouseEvent, row: T) => void;
  onRowDoubleClick?: (event: MouseEvent, row: T) => void;
  getRowDraggable?: (row: T) => boolean;
  onRowDragStart?: (event: DragEvent, row: T) => void;
  onRowDragOver?: (event: DragEvent, row: T) => void;
  onRowDrop?: (event: DragEvent, row: T) => void;
  onRowDragEnd?: (event: DragEvent, row: T) => void;
  getRowCanExpand?: (row: T) => boolean;
  renderDetail?: (context: DataGridDetailContext<T>) => ReactNode;
  expandedRowIds?: ReadonlySet<DataGridRowId>;
  onRowExpandedChange?: (row: T, expanded: boolean) => void;
  /** Initial virtual height until each detail row is measured from its content. */
  detailEstimatedHeight?: number;
  grouping?: DataGridGrouping<T>;
  groupRowHeight?: number;
  collapsedGroupIds?: ReadonlySet<string>;
  onGroupExpandedChange?: (groupId: string, expanded: boolean) => void;
  summaries?: DataGridSummaryOptions<T>;
  /** Optional paging. `true` uses DevExpress defaults: standard mode, page 0, 20 rows. */
  paging?: boolean | DataGridPagingOptions;
  /** Runtime freezing and persisted pin positions are enabled by default. Pass false to disable. */
  columnFixing?: boolean | DataGridColumnFixingOptions;
  /** Horizontal column virtualization is enabled by default. Pass false to render all columns. */
  columnVirtualization?: boolean | DataGridColumnVirtualizationOptions;
  /**
   * Fits columns to the viewport width instead of overflowing horizontally.
   * Overflow is removed from columns in proportion to `grow` (at least 1), first
   * only while header labels stay readable, then down to `minSize` with
   * ellipsized headers. Columns without `minSize` can shrink to zero.
   * Horizontal scrolling remains when the configured minimum widths exceed the viewport.
   */
  fitColumnsToWidth?: boolean;
  layoutState?: DataGridLayoutState;
  onLayoutStateChange?: (state: DataGridLayoutState) => void;
  newestFirst?: boolean;
  exportOptions?: DataGridExportOptions;
}
