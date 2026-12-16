/** Provides data grid remote operations options, remote operations, and remaining for paging. */

import type { DataGridQueryState, DataGridGroupDescriptor, DataGridSummaryType } from './DataGrid.types.js';
import { getDataGridSummaryId } from './summary.js';
import { columnFiltersForQueryKey, sortedRecord } from './layout.js';
export type DataGridPagingMode = 'standard' | 'infinite';
export interface DataGridRemoteOperationsOptions {
  sorting?: boolean;
  filtering?: boolean;
  paging?: boolean;
  grouping?: boolean;
  summaries?: boolean;
}

export interface DataGridPagingState {
  pageIndex: number;
  pageSize: number;
}

export interface DataGridPagingOptions {
  mode?: DataGridPagingMode;
  pageIndex?: number;
  defaultPageIndex?: number;
  pageSize?: number;
  defaultPageSize?: number;
  pageSizes?: readonly number[];
  totalRowCount?: number;
  hasNextPage?: boolean;
  loadingNextPage?: boolean;
  /** Stable identity of the next authoritative page, usually its cursor. */
  loadKey?: string | number | null;
  loadMoreThreshold?: number;
  onChange?: (state: DataGridPagingState) => void;
  onLoadMore?: () => void;
}

export function resolveRemoteOperations(
  value: boolean | DataGridRemoteOperationsOptions | undefined,
): DataGridRemoteOperationsOptions {
  if (value === true) return { sorting: true, filtering: true, paging: true, grouping: true, summaries: true };
  return value || {};
}

export function resolvePagingOptions(
  value: boolean | DataGridPagingOptions | undefined,
): DataGridPagingOptions | undefined {
  if (!value) return undefined;
  return value === true ? {} : value;
}

export function retainRowOrder<T>(
  records: readonly T[],
  previous: readonly string[],
  key: (row: T) => string,
): T[] {
  const remaining = new Map(records.map((row) => [key(row), row]));
  const ordered: T[] = [];
  for (const id of previous) {
    if (remaining.has(id)) {
      ordered.push(remaining.get(id)!);
      remaining.delete(id);
    }
  }
  ordered.push(...remaining.values());
  return ordered;
}
export function gridQuerySignature(query: DataGridQueryState, remote: DataGridRemoteOperationsOptions) {
  return JSON.stringify({
    globalFilter: query.globalFilter,
    columnFilters: columnFiltersForQueryKey(query.columnFilters),
    valueFilters: sortedRecord(query.valueFilters),
    excludedValues: sortedRecord(query.excludedValues),
    comparisons: sortedRecord(query.comparisons),
    sorting: query.sorting,
    pageIndex: query.pageIndex,
    pageSize: query.pageSize,
    grouped: query.grouped,
    grouping: query.grouping,
    summaries: query.summaries,
    remote: {
      sorting: Boolean(remote.sorting),
      filtering: Boolean(remote.filtering),
      paging: Boolean(remote.paging),
      grouping: Boolean(remote.grouping),
      summaries: Boolean(remote.summaries),
    },
  });
}
type SummaryDescriptor = {
  id?: string;
  columnId: string;
  valueColumnId?: string;
  summaryType: DataGridSummaryType;
};
export function gridQueryMetadata(
  grouping: { remoteDescriptors?: readonly DataGridGroupDescriptor[] } | undefined,
  summaries: { totalItems?: readonly SummaryDescriptor[]; groupItems?: readonly SummaryDescriptor[] } | undefined,
) {
  return {
    grouped: Boolean(grouping),
    grouping: grouping?.remoteDescriptors?.map((descriptor) => ({ ...descriptor })) ?? [],
    summaries: (['total', 'group'] as const).flatMap((scope) =>
      (scope === 'total' ? (summaries?.totalItems ?? []) : (summaries?.groupItems ?? [])).map((item) => ({
        id: getDataGridSummaryId(item),
        columnId: item.columnId,
        valueColumnId: item.valueColumnId ?? item.columnId,
        summaryType: item.summaryType,
        scope,
      })),
    ),
  };
}
