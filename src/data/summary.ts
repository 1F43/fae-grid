/** Provides resolved, display column, and value column for summary. */

import { formatUserDate, formatUserDateTime, formatUserTime, parseNeutralDateTime } from '@fae-suite/ui/formatting';
import { toComparable } from './filtering.js';
import type { GridValueColumn } from './columns.js';
import type { DataGridSummaryType } from './DataGrid.types.js';

export interface DataGridSummaryContext<T, C extends GridValueColumn<T>, Content> {
  rows: readonly T[];
  column: C;
  item: DataGridSummaryItem<T, C, Content>;
  groupId?: string;
}

export interface DataGridSummaryItem<T, C extends GridValueColumn<T>, Content> {
  /** Stable id used for remote summary values. Defaults to `${columnId}:${summaryType}`. */
  id?: string;
  /** Column in which the summary is displayed. */
  columnId: string;
  /** Column that supplies values. Defaults to columnId. */
  valueColumnId?: string;
  summaryType: DataGridSummaryType;
  label?: Content;
  renderLabel?(groupId?: string): Content;
  calculate?: (context: DataGridSummaryContext<T, C, Content>) => unknown;
  format?: (value: unknown, context: DataGridSummaryContext<T, C, Content>) => Content;
}

export interface DataGridSummaryOptions<T, C extends GridValueColumn<T>, Content> {
  totalItems?: readonly DataGridSummaryItem<T, C, Content>[];
  groupItems?: readonly DataGridSummaryItem<T, C, Content>[];
  /** Server-calculated totals, keyed by summary item id. */
  remoteValues?: Readonly<Record<string, unknown>>;
  /** Server-calculated group summaries, keyed by group id then summary item id. */
  remoteGroupValues?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

export interface ResolvedDataGridSummary<T, C extends GridValueColumn<T>, Content> {
  id: string;
  item: DataGridSummaryItem<T, C, Content>;
  column: C;
  valueColumn: C;
  value: unknown;
}

export function getDataGridSummaryId(item: {
  id?: string;
  columnId: string;
  summaryType: DataGridSummaryType;
}): string {
  return item.id ?? `${item.columnId}:${item.summaryType}`;
}

function compareSummaryValues(left: unknown, right: unknown, locale: string): number {
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  if (left instanceof Date && right instanceof Date) return left.getTime() - right.getTime();
  return String(left).localeCompare(String(right), locale, { numeric: true, sensitivity: 'base' });
}

export function resolveDataGridSummaries<T, C extends GridValueColumn<T>, Content>(
  items: readonly DataGridSummaryItem<T, C, Content>[] | undefined,
  rows: readonly T[],
  columnsById: ReadonlyMap<string, C>,
  remoteValues?: Readonly<Record<string, unknown>>,
  groupId?: string,
  locale = 'en',
): readonly ResolvedDataGridSummary<T, C, Content>[] {
  if (!items?.length) return [];
  const resolved: ResolvedDataGridSummary<T, C, Content>[] = [];
  for (const item of items) {
    const displayColumn = columnsById.get(item.columnId);
    const valueColumn = columnsById.get(item.valueColumnId ?? item.columnId);
    if (!displayColumn || !valueColumn) continue;
    const id = getDataGridSummaryId(item);
    const context: DataGridSummaryContext<T, C, Content> = { rows, column: valueColumn, item, groupId };
    let value: unknown;
    if (remoteValues) {
      value = Object.prototype.hasOwnProperty.call(remoteValues, id) ? remoteValues[id] : undefined;
    } else if (item.summaryType === 'custom') {
      value = item.calculate?.(context);
    } else if (item.summaryType === 'count') {
      value = rows.length;
    } else {
      if (item.summaryType === 'sum' || item.summaryType === 'avg') {
        let sum = 0;
        let count = 0;
        for (const row of rows) {
          const candidate = valueColumn.accessor(row);
          const numeric = toComparable(candidate, 'number');
          if (numeric === null) continue;
          sum += numeric;
          count += 1;
        }
        value = item.summaryType === 'sum' ? sum : count ? sum / count : undefined;
      } else {
        let hasValue = false;
        const dataType = valueColumn.dataType;
        const ordered = dataType !== undefined && dataType !== 'text';
        for (const row of rows) {
          const candidate = valueColumn.accessor(row);
          if (candidate == null || (typeof candidate === 'string' && !candidate.trim())) continue;
          if (ordered && toComparable(candidate, dataType) === null) continue;
          if (typeof candidate === 'number' && !Number.isFinite(candidate)) continue;
          if (candidate instanceof Date && !Number.isFinite(candidate.getTime())) continue;
          if (!hasValue) {
            value = candidate;
            hasValue = true;
            continue;
          }
          const comparison = ordered
            ? toComparable(candidate, dataType)! - toComparable(value, dataType)!
            : compareSummaryValues(candidate, value, locale);
          if ((item.summaryType === 'min' && comparison < 0) || (item.summaryType === 'max' && comparison > 0))
            value = candidate;
        }
      }
    }
    resolved.push({ id, item, column: displayColumn, valueColumn, value });
  }
  return resolved;
}

export function formatDataGridSummary<T, C extends GridValueColumn<T>, Content>(
  summary: ResolvedDataGridSummary<T, C, Content>,
  rows: readonly T[],
  groupId?: string,
  locale = 'en',
) {
  const valueColumn = summary.valueColumn;
  const context: DataGridSummaryContext<T, C, Content> = {
    rows,
    column: valueColumn,
    item: summary.item,
    groupId,
  };
  const formatted = summary.item.format?.(summary.value, context);
  if (formatted !== undefined && formatted !== null) return formatted;
  if (typeof summary.value === 'number') {
    // Accumulated sums and averages carry binary rounding noise (0.1 + 0.2);
    // 15 significant digits is the precision a double represents exactly.
    const computed = summary.item.summaryType === 'sum' || summary.item.summaryType === 'avg';
    return summary.value.toLocaleString(locale, { maximumSignificantDigits: computed ? 15 : 21 });
  }
  // Datetime cells present parsable strings as local date-times; the footer matches them.
  const temporal =
    summary.value instanceof Date
      ? summary.value
      : valueColumn.dataType === 'datetime' && typeof summary.value === 'string'
        ? parseNeutralDateTime(summary.value)
        : null;
  if (temporal) {
    return valueColumn.dataType === 'date'
      ? formatUserDate(temporal, false, locale)
      : valueColumn.dataType === 'time'
        ? formatUserTime(temporal, true, locale)
        : formatUserDateTime(temporal, false, false, locale);
  }
  return String(summary.value ?? '');
}
