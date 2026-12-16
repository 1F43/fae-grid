/** Declares get row, get structure snapshot, and subscribe structure operations for data grid types. */

export type DataGridRowId = string;

export type DataGridColumnFixedPosition = 'left' | 'right';

export type DataGridComparisonOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'between';

export type DataGridSummaryType = 'sum' | 'min' | 'max' | 'avg' | 'count' | 'custom';

export interface DataGridComparisonFilter {
  operator: DataGridComparisonOperator;
  value: string;
  valueTo?: string;
}

export interface DataGridValueFilter {
  mode: 'include' | 'exclude';
  keys: readonly string[];
}

export interface DataGridLayoutState {
  columnOrder?: string[];
  hiddenColumnIds?: string[];
  columnWidths?: Record<string, number>;
  fixedColumns?: Record<string, DataGridColumnFixedPosition>;
  valueFilters?: Record<string, DataGridValueFilter>;
  /** @deprecated Read for compatibility. New persistence should use valueFilters. */
  excludedValues?: Record<string, string[]>;
  comparisons?: Record<string, DataGridComparisonFilter>;
  sorting?: DataGridSort[];
}

export interface DataGridGroupDescriptor {
  columnId: string;
  desc?: boolean;
  /** Optional server-defined grouping bucket, such as `month` or a numeric interval. */
  interval?: string | number;
}

export interface DataGridQueryState {
  globalFilter: string;
  columnFilters: readonly DataGridColumnFilter[];
  valueFilters: Readonly<Record<string, DataGridValueFilter>>;
  /** Compatibility projection containing only exclude-mode value filters. */
  excludedValues: Readonly<Record<string, readonly string[]>>;
  comparisons: Readonly<Record<string, DataGridComparisonFilter>>;
  sorting: readonly DataGridSort[];
  pageIndex?: number;
  pageSize?: number;
  grouped?: boolean;
  grouping?: readonly DataGridGroupDescriptor[];
  summaries?: readonly {
    id: string;
    /** Display column; valueColumnId supplies the calculation input. */
    columnId: string;
    /** Always emitted by DataGrid; omitted legacy requests calculate from columnId. */
    valueColumnId?: string;
    summaryType: DataGridSummaryType;
    /** Always emitted by DataGrid; omitted legacy requests have unspecified scope. */
    scope?: 'total' | 'group';
  }[];
}

export interface DataGridSort {
  id: string;
  desc: boolean;
}

export interface DataGridColumnFilter {
  id: string;
  /** Local: text contains, primitive equality, array membership, comparison, or {min,max}.
   * Null/undefined/empty text disable the external condition. Remote values pass through unchanged. */
  value: unknown;
}

export interface DataGridTransactionUpdate<T> {
  id: DataGridRowId;
  changes: Partial<T>;
  changedFields?: readonly (keyof T | string)[];
}

export interface DataGridTransaction<T> {
  /** Upserts by ID. Duplicate IDs within this array are rejected. */
  add?: readonly T[];
  /** Row IDs are immutable; remove and add to replace an identity. */
  update?: readonly DataGridTransactionUpdate<T>[];
  remove?: readonly DataGridRowId[];
}

export interface DataGridStructureSnapshot {
  readonly version: number;
  readonly rowIds: readonly DataGridRowId[];
}

export interface DataGridMutation {
  readonly rowIds: readonly DataGridRowId[];
  readonly changedFields?: ReadonlySet<string>;
}

export interface DataGridStore<T> {
  getRow(rowId: DataGridRowId): T | undefined;
  getStructureSnapshot(): DataGridStructureSnapshot;
  subscribeStructure(listener: () => void): () => void;
  subscribeRow(rowId: DataGridRowId, listener: () => void): () => void;
  subscribeMutations(listener: (mutation: DataGridMutation) => void): () => void;
  /** Duplicate IDs throw before any records or subscriptions are changed. */
  replaceRows(rows: readonly T[]): void;
  /** Invalid identities reject the entire transaction without publishing changes. */
  applyTransaction(transaction: DataGridTransaction<T>): void;
}
