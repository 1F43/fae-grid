/** Provides to comparable, matches comparison, and format comparison value for filtering. */

import type { DataGridDataType } from './columns.js';
import { parseNeutralDateTime, type TemporalInput } from '@fae-suite/ui/formatting';
import type { DataGridComparisonFilter } from './DataGrid.types.js';

export { normalizeGlobalFilter, createGlobalFilter } from '@fae-suite/ui/global-filter';

/** Missing/invalid values never participate in ordered comparisons. */
export function toComparable(value: unknown, dataType: DataGridDataType): number | null {
  if (value == null || (typeof value === 'string' && !value.trim())) return null;
  if (dataType === 'number') {
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }
  if (dataType === 'time' && typeof value === 'string') {
    const match = value.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/);
    if (match) {
      const hours = Number(match[1]), minutes = Number(match[2]), seconds = Number(match[3] ?? 0);
      if (hours > 23 || minutes > 59 || seconds > 59) return null;
      return hours * 3600 + minutes * 60 + seconds + Number(`0.${match[4] ?? 0}`);
    }
    // A wall-clock string must not fall back to implementation-specific date parsing.
    if (!/^\d{4}-\d{2}-\d{2}[T\s]/.test(value)) return null;
  }
  if (!(value instanceof Date) && typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'string') {
    const calendar = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?=$|[T\s])/);
    if (calendar) {
      const year = Number(calendar[1]), month = Number(calendar[2]), day = Number(calendar[3]);
      const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
      const days = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      if (month < 1 || month > 12 || day < 1 || day > days[month - 1]) return null;
    }
  }
  const parsed = parseNeutralDateTime(value as TemporalInput);
  if (!parsed) return null;
  if (typeof value === 'string') {
    const local = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (local && (parsed.getFullYear() !== Number(local[1]) || parsed.getMonth() + 1 !== Number(local[2])
      || parsed.getDate() !== Number(local[3]) || parsed.getHours() !== Number(local[4] ?? 0)
      || parsed.getMinutes() !== Number(local[5] ?? 0) || parsed.getSeconds() !== Number(local[6] ?? 0))) return null;
  }
  if (dataType === 'date') return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
  if (dataType === 'time') return parsed.getHours() * 3600 + parsed.getMinutes() * 60 + parsed.getSeconds() + parsed.getMilliseconds() / 1000;
  return parsed.getTime();
}

/**
 * An inclusive upper bound typed at minute (or day) precision covers that whole
 * minute (or day): "until 17:30" includes 17:30:45. Returns the exclusive end, or
 * null when the bound already carries full precision.
 */
function exclusiveUpperBound(text: string | undefined, bound: number, dataType: DataGridDataType): number | null {
  const trimmed = text?.trim() ?? '';
  if (dataType === 'time') return /^\d{1,2}:\d{2}$/.test(trimmed) ? bound + 60 : null;
  if (dataType !== 'datetime') return null;
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{1,2}:\d{2}$/.test(trimmed)) return bound + 60_000;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const start = new Date(bound);
    return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1).getTime();
  }
  return null;
}

function atOrBelow(actual: number, bound: number, text: string | undefined, dataType: DataGridDataType): boolean {
  const end = exclusiveUpperBound(text, bound, dataType);
  return end === null ? actual <= bound : actual < end;
}

export function matchesComparison(value: unknown, filter: DataGridComparisonFilter, dataType: DataGridDataType): boolean {
  const actual = toComparable(value, dataType);
  const left = toComparable(filter.value, dataType);
  const right = toComparable(filter.valueTo, dataType);
  if (actual === null) return false;
  if (filter.operator === 'between') {
    // A missing bound is open; an explicitly invalid bound must not widen the query.
    if ((filter.value?.trim() && left === null) || (filter.valueTo?.trim() && right === null)) return false;
    if (left === null && right === null) return false;
    if (left === null) return atOrBelow(actual, right!, filter.valueTo, dataType);
    if (right === null) return actual >= left;
    return left <= right
      ? actual >= left && atOrBelow(actual, right, filter.valueTo, dataType)
      : actual >= right && atOrBelow(actual, left, filter.value, dataType);
  }
  if (left === null) return false;
  switch (filter.operator) {
    case 'eq': return actual === left;
    case 'neq': return actual !== left;
    case 'gt': return actual > left;
    case 'gte': return actual >= left;
    case 'lt': return actual < left;
    case 'lte': return atOrBelow(actual, left, filter.value, dataType);
    default: return false;
  }
}

export function formatComparisonValue(value: unknown, dataType: DataGridDataType): string {
  if (value instanceof Date || (typeof value === 'number' && dataType !== 'number' && dataType !== 'text')) {
    return parseNeutralDateTime(value)?.toISOString() ?? 'Invalid Date';
  }
  return String(value ?? '');
}

/** Local values: text search, primitive equality, membership, comparisons or {min,max}. */
export function matchesExternalFilter(value: unknown, filter: unknown, dataType: DataGridDataType, locale: string): boolean {
  if (filter == null || filter === '') return true;
  const equal = (expected: unknown) => {
    if (expected == null) return value == null;
    if (dataType !== 'text') {
      const actual = toComparable(value, dataType), wanted = toComparable(expected, dataType);
      return actual !== null && wanted !== null && actual === wanted;
    }
    return Object.is(value, expected);
  };
  if (Array.isArray(filter)) return filter.some(equal);
  if (typeof filter === 'string') return String(value ?? '').toLocaleLowerCase(locale).includes(filter.toLocaleLowerCase(locale));
  if (typeof filter === 'number' || typeof filter === 'boolean' || typeof filter === 'bigint' || filter instanceof Date) return equal(filter);
  if (typeof filter !== 'object') return false;
  const comparisonValue = (bound: unknown) => formatComparisonValue(bound, dataType);
  if ('operator' in filter && 'value' in filter) {
    const comparison = filter as DataGridComparisonFilter;
    return matchesComparison(value, { ...comparison, value: comparisonValue(comparison.value),
      valueTo: comparison.valueTo == null ? undefined : comparisonValue(comparison.valueTo) }, dataType);
  }
  if ('min' in filter || 'max' in filter) {
    const range = filter as { min?: unknown; max?: unknown };
    return matchesComparison(value, { operator: 'between', value: comparisonValue(range.min),
      valueTo: range.max == null ? undefined : comparisonValue(range.max) }, dataType);
  }
  return false;
}
