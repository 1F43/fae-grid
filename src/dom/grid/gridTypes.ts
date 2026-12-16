/** Declares toggle expanded operations for grid types. */

import type { MenuItem } from '@fae-suite/core/menu';
import type { Messages, Translator } from '@fae-suite/ui';
import type { DataGridExportOptions, GridExportColumn } from '../../data/columns.js';
import type {
  DataGridColumnFilter,
  DataGridComparisonFilter,
  DataGridGroupDescriptor,
  DataGridLayoutState,
  DataGridQueryState,
  DataGridSort,
  DataGridStore,
  DataGridValueFilter,
} from '../../data/DataGrid.types.js';
import type { DataGridPageSource } from '../../data/DataGridPageSource.js';
import type { DataGridRemoteFilterOptionsSource } from '../../data/filterOptions.js';
import type {
  DataGridGroupContextMenuActions,
  DataGridHeaderContextMenuActions,
  GridCommand,
  GridMenuContext,
  GridRowActions,
} from '../../data/menu.js';
import type { DataGridPagingOptions, DataGridRemoteOperationsOptions } from '../../data/paging.js';
import type { DataGridMultipleSelectionBehavior, DataGridSelectionMode } from '../../data/selection.js';
import type { DataGridSummaryOptions } from '../../data/summary.js';
import type { GridInlineEditor } from '../inlineEditor.js';

export interface GridCellState<T> {
  rowId: string;
  row: T;
  value: unknown;
  column: GridColumn<T>;
  isExpanded: boolean;
  toggleExpanded(): void;
}

export interface MountedCell<T> {
  update(state: GridCellState<T>): void;
  dispose(): void;
}

export interface GridColumn<T> extends GridExportColumn<T> {
  allowFixing?: boolean;
  maxSize?: number;
  adaptiveDateTime?: boolean;
  mono?: boolean;
  wrapLines?: 1 | 2 | 3;
  headerClassName?: string;
  renderHeader?(location?: 'header' | 'chooser'): Node | string;
  cellClassName?: string | ((state: GridCellState<T>) => string | undefined);
  filterLabel?(state: GridCellState<T>): string;
  renderFilterValue?(state: GridCellState<T>, compact: boolean): string | Node;
  showInColumnChooser?: boolean;
  grow?: number;
  hideBelowWidth?: number;
  hidden?: boolean;
  hideable?: boolean;
  resizable?: boolean;
  movable?: boolean;
  fixedPosition?: 'left' | 'right';
  minSize?: number;
  sortable?: boolean;
  /** Filters are available unless explicitly disabled for this column. */
  filterable?: boolean;
  comparisonStep?: number;
  compare?(left: T, right: T): number;
  editor?: GridInlineEditor<GridCellState<T>>;
  mountCell?(host: HTMLElement, initial: GridCellState<T>): MountedCell<T>;
}

export interface GridGroupContext<T> {
  id: string;
  label: string | Node;
  depth: number;
  rows: readonly T[];
  expanded: boolean;
  toggleExpanded(): void;
}

export type DataGridOptions<T> = {
  onReady?(api: import('../dataGrid.js').DataGridApi<T>): void;
  openMenu?(
    event: MouseEvent | KeyboardEvent,
    label: string,
    items: (t: Translator) => readonly GridCommand[],
    custom: readonly MenuItem[],
  ): void;
  semanticRole?: 'grid' | 'table';
  onContentChange?(): void;
  columns: readonly GridColumn<T>[];
  getRowContextMenuItems?(
    row: T,
    context: GridMenuContext<T, GridColumn<T>>,
    actions: GridRowActions,
  ): readonly MenuItem[] | undefined;
  getCellContextMenuItems?(
    context: GridMenuContext<T, GridColumn<T>>,
    actions: GridRowActions,
  ): readonly MenuItem[] | undefined;
  getHeaderContextMenuItems?(
    column: GridColumn<T>,
    actions: DataGridHeaderContextMenuActions,
  ): readonly MenuItem[] | undefined;
  getGroupContextMenuItems?(
    group: GridGroupContext<T>,
    actions: DataGridGroupContextMenuActions,
  ): readonly MenuItem[] | undefined;
  onAddRow?(context: GridMenuContext<T, GridColumn<T>>): void;
  onEditRow?(context: GridMenuContext<T, GridColumn<T>>): void;
  onDuplicateRow?(context: GridMenuContext<T, GridColumn<T>>): void;
  onDeleteRows?(rows: readonly T[], context: GridMenuContext<T, GridColumn<T>>): void;
  groupedColumnIds?: readonly string[];
  onGroupByColumn?(column: GridColumn<T>): void;
  onUngroupColumn?(column: GridColumn<T>): void;
  getRowDraggable?(row: T): boolean;
  onRowDragStart?(event: DragEvent, row: T): void;
  onRowDragOver?(event: DragEvent, row: T): void;
  onRowDrop?(event: DragEvent, row: T): void;
  onRowDragEnd?(event: DragEvent, row: T): void;
  ariaLabel?: string;
  locale?: string;
  messages?: Messages;
  newestFirst?: boolean;
  freezeRowOrder?: boolean;
  remoteOperations?: boolean | DataGridRemoteOperationsOptions;
  globalFilter?: string;
  columnFilters?: readonly DataGridColumnFilter[];
  onComparisonsChange?(next: Readonly<Record<string, DataGridComparisonFilter>>): void;
  comparisons?: Readonly<Record<string, DataGridComparisonFilter>>;
  columnVirtualization?: boolean | { overscan?: number };
  fitColumnsToWidth?: boolean;
  columnFixing?: boolean;
  className?: string;
  initialLayout?: DataGridLayoutState;
  layoutState?: DataGridLayoutState;
  defaultSelectedRowIds?: readonly string[];
  expandedRowIds?: ReadonlySet<string>;
  onRowExpandedChange?(row: T, expanded: boolean): void;
  getRowCanExpand?(row: T): boolean;
  mountDetail?(
    host: HTMLElement,
    state: { row: T; rowId: string },
  ): { update(state: { row: T; rowId: string }): void; dispose(): void };
  onLayoutStateChange?(state: DataGridLayoutState): void;
  exportOptions?: DataGridExportOptions;
  requestLimit?: false | { minimumIntervalMs?: number };
  emptyContent?: string | Node;
  noResultsContent?: string | Node;
  loadingContent?: string | Node;
  errorContent?: string | Node;
  emptyTone?: string;
  noResultsTone?: string;
  errorTone?: string;
  loading?: boolean;
  onRowClick?(event: MouseEvent, row: T): void;
  onRowDoubleClick?(event: MouseEvent, row: T): void;
  getRowClassName?(row: T): string | undefined;
  filterOptionsSource?: DataGridRemoteFilterOptionsSource<T>;
  onValueFiltersChange?(filters: Readonly<Record<string, DataGridValueFilter>>): void;
  onQueryChange?(query: DataGridQueryState): void;
  manualFiltering?: boolean;
  valueFilters?: Readonly<Record<string, DataGridValueFilter>>;
  grouping?: {
    remoteDescriptors?: readonly DataGridGroupDescriptor[];
    getPath(row: T): readonly { id: string; label: string | Node }[];
    renderGroup?(group: GridGroupContext<T>): Node | string;
    defaultExpanded?: boolean | ((group: Omit<GridGroupContext<T>, 'expanded' | 'toggleExpanded'>) => boolean);
  };
  collapsedGroupIds?: ReadonlySet<string>;
  onGroupExpandedChange?(id: string, expanded: boolean): void;
  summaries?: DataGridSummaryOptions<T, GridColumn<T>, string | Node>;
  paging?: boolean | DataGridPagingOptions;
  manualSorting?: boolean;
  showHeader?: boolean;
  rowHeight?: number;
  detailEstimatedHeight?: number;
  groupRowHeight?: number;
  rowHeightMode?: 'auto' | 'fixed';
  overscan?: number;
  sort?: DataGridSort;
  sorting?: readonly DataGridSort[];
  onSortingChange?(next: readonly DataGridSort[]): void;
  onSortChange?(sort: DataGridSort | undefined): void;
  selectionMode?: DataGridSelectionMode;
  multipleSelectionBehavior?: DataGridMultipleSelectionBehavior;
  selectedRowIds?: ReadonlySet<string>;
  onSelectionChange?(
    selection: ReadonlySet<string>,
    changes: {
      row: T;
      rowId: string;
      addedRowIds: Set<string>;
      removedRowIds: Set<string>;
      event: MouseEvent | KeyboardEvent;
    },
  ): void;
} & (
  | { store: DataGridStore<T>; dataSource?: never; rows?: never; getRowId?(row: T): string }
  | { store?: never; dataSource?: never; rows: readonly T[]; getRowId(row: T): string }
  | { store?: never; dataSource: DataGridPageSource<T>; rows?: never; getRowId(row: T): string }
);
