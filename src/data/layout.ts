/** Normalizes column layout settings and creates stable signatures for grid queries. */

import type {DataGridLayoutState,DataGridColumnFilter} from './DataGrid.types.js';

export function sortedRecord<T>(value: Readonly<Record<string, T>> | undefined): Record<string, T> | undefined {
  if (!value) return undefined;
  const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function columnFiltersForQueryKey(filters: readonly DataGridColumnFilter[]) {
  return filters.map(({ id, value }) => {
    let encoded: string;
    try {
      encoded = typeof value === 'number' && !Number.isFinite(value)
        ? String(value) : JSON.stringify(value) ?? String(value);
    } catch {
      // Caller-managed queries may contain non-JSON values. Preserve their
      // previous string fallback without flattening serializable structures.
      encoded = String(value);
    }
    return { id, type: typeof value, value: encoded };
  });
}

/** Empty optional fields and record key order do not change the effective layout.
 * Persistence adapters commonly omit those fields, so comparing raw JSON would
 * feed the grid's own update back into it as a different external state. */
export function dataGridLayoutSignature(value: DataGridLayoutState | undefined): string {
  if (!value) return '{}';
  const excludedValues = sortedRecord(Object.fromEntries(
    Object.entries(value.excludedValues ?? {})
      .filter(([, values]) => values.length)
      .map(([columnId, values]) => [columnId, [...values].sort()]),
  ));
  const comparisons = sortedRecord(Object.fromEntries(
    Object.entries(value.comparisons ?? {}).map(([columnId, comparison]) => [columnId, {
      operator: comparison.operator,
      value: comparison.value,
      ...(comparison.valueTo === undefined ? {} : { valueTo: comparison.valueTo }),
    }]),
  ));
  const valueFilters = sortedRecord(Object.fromEntries(
    Object.entries(value.valueFilters ?? {}).map(([columnId, filter]) => [columnId, {
      mode: filter.mode,
      keys: [...filter.keys].sort(),
    }]),
  ));
  return JSON.stringify({
    columnOrder: value.columnOrder?.length ? value.columnOrder : undefined,
    hiddenColumnIds: value.hiddenColumnIds?.length ? [...value.hiddenColumnIds].sort() : undefined,
    columnWidths: sortedRecord(value.columnWidths),
    fixedColumns: sortedRecord(value.fixedColumns),
    valueFilters,
    excludedValues,
    comparisons,
    sorting: value.sorting?.length
      ? value.sorting.map((sort) => ({ id: sort.id, desc: sort.desc }))
      : undefined,
  });
}

export function visibilityFromHidden(columns: readonly { id:string; hideable?:boolean }[], hiddenIds: readonly string[]): Record<string,boolean> {
  const hidden = new Set(hiddenIds);
  columns.forEach(column => { if (column.hideable === false) hidden.delete(column.id); });
  if (columns.length && columns.every((column) => hidden.has(column.id))) hidden.delete(columns[0].id);
  return Object.fromEntries([...hidden].map((columnId) => [columnId, false]));
}

export function sizingFromLayout(widths: DataGridLayoutState['columnWidths']): Record<string,number> {
  return Object.fromEntries(Object.entries(widths ?? {}).filter(([, width]) => Number.isFinite(width) && width >= 0));
}

