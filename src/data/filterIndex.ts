/** Defines filter index fields for count, row, and column. */

import type { Translator } from '@fae-suite/core/locale';
import type {
  DataGridMutation,
  DataGridRowId,
  DataGridStore,
  DataGridStructureSnapshot,
  DataGridValueFilter,
} from './DataGrid.types.js';
import type { GridValueColumn } from './columns.js';

export interface DataGridFilterOption<T> {
  key: string;
  label: string;
  count?: number;
  value?: unknown;
  row?: T;
}

export function getFilterValue(value: unknown, t?: Translator): { key: string; label: string } | null {
  if (value === null || value === undefined || value === '')
    return { key: 'blank:', label: t?.('(Blank)') ?? '(Blank)' };
  if (value instanceof Date && Number.isFinite(value.getTime()))
    return { key: `date:${value.toISOString()}`, label: value.toISOString() };
  if (!['string', 'number', 'boolean', 'bigint'].includes(typeof value)) return null;
  return { key: `${typeof value}:${String(value)}`, label: String(value) };
}

export function matchesValueFilter(value: unknown, mode: DataGridValueFilter['mode'], keys: ReadonlySet<string>) {
  const entry = getFilterValue(value);
  return (entry !== null && keys.has(entry.key)) === (mode === 'include');
}

export function isValueFilterActive(filter: DataGridValueFilter | undefined) {
  return !!filter && (filter.mode === 'include' || filter.keys.length > 0);
}

export function affectsColumn<T>(mutation: DataGridMutation, column: GridValueColumn<T>): boolean {
  return (
    !mutation.changedFields ||
    !column.dependencies?.length ||
    column.dependencies.some((field) => mutation.changedFields!.has(String(field)))
  );
}

/** One index per requested column; transactions only normalize affected records. */
export class DataGridFilterIndex<T> {
  private values = new Map<DataGridRowId, ReturnType<typeof getFilterValue>>();
  private counts = new Map<string, DataGridFilterOption<T>>();
  private positions = new Map<DataGridRowId, number>();
  private keyPositions = new Map<string, Set<number>>();
  private firstPositions = new Map<string, number>();
  private dirty = new Set<DataGridRowId>();
  private unsupported = 0;
  private source: unknown;
  private reversed = false;
  private options: readonly DataGridFilterOption<T>[] = [];
  private collator: Intl.Collator;

  constructor(
    readonly column: GridValueColumn<T>,
    locale = 'en',
    private readonly t?: Translator,
  ) {
    this.collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  }

  invalidate(mutation: DataGridMutation): boolean {
    if (!affectsColumn(mutation, this.column)) return false;
    mutation.rowIds.forEach((id) => this.dirty.add(id));
    return true;
  }

  representativeId(key: string): string | undefined {
    const position = this.firstPositions.get(key);
    if (position === undefined || !this.source || !('rowIds' in Object(this.source))) return;
    const ids = (this.source as DataGridStructureSnapshot).rowIds;
    return ids[this.reversed ? ids.length - 1 - position : position];
  }
  representative(key: string, rows: readonly T[], store?: DataGridStore<T>): T | undefined {
    const position = this.firstPositions.get(key);
    if (position === undefined) return undefined;
    if (!store) return rows[position];
    const ids = (this.source as DataGridStructureSnapshot).rowIds;
    const id = ids[this.reversed ? ids.length - 1 - position : position];
    return store.getRow(id);
  }

  read(
    rows: readonly T[],
    getRowId: (row: T) => DataGridRowId,
    store?: DataGridStore<T>,
    structure?: DataGridStructureSnapshot,
    reversed = false,
  ) {
    const source = store ? structure : rows;
    const rebuild = this.source !== source || this.reversed !== reversed;
    if (!rebuild && !this.dirty.size) return this.options;
    let changed = rebuild;
    const changedKeys = new Set<string>();
    const wasUnsupported = this.unsupported > 0;
    const replace = (id: DataGridRowId, row: T | undefined, position = this.positions.get(id)!) => {
      const value =
        row === undefined
          ? undefined
          : getFilterValue(
              this.column.filterValue ? this.column.filterValue(row) : this.column.accessor(row),
              this.t,
            );
      const previous = this.values.get(id);
      if (
        !rebuild &&
        previous?.key === value?.key &&
        previous?.label === value?.label &&
        (previous === null) === (value === null) &&
        this.values.has(id) === (row !== undefined)
      )
        return;
      changed = true;
      if (this.values.has(id)) {
        const old = this.values.get(id);
        if (old === null) this.unsupported--;
        else if (old) {
          changedKeys.add(old.key);
          const count = this.counts.get(old.key)!;
          const positions = this.keyPositions.get(old.key)!;
          positions.delete(position);
          const previousCount = count.count ?? positions.size + 1;
          if (previousCount === 1) {
            this.counts.delete(old.key);
            this.keyPositions.delete(old.key);
            this.firstPositions.delete(old.key);
          } else {
            this.counts.set(old.key, { ...count, count: previousCount - 1 });
            if (this.firstPositions.get(old.key) === position) {
              let first = Infinity;
              positions.forEach((candidate) => {
                first = Math.min(first, candidate);
              });
              this.firstPositions.set(old.key, first);
            }
          }
        }
        this.values.delete(id);
      }
      if (row === undefined) {
        this.positions.delete(id);
        return;
      }
      this.positions.set(id, position);
      this.values.set(id, value ?? null);
      if (!value) this.unsupported++;
      else {
        changedKeys.add(value.key);
        this.counts.set(value.key, { ...value, count: (this.counts.get(value.key)?.count ?? 0) + 1 });
        if (!this.keyPositions.has(value.key)) this.keyPositions.set(value.key, new Set());
        this.keyPositions.get(value.key)!.add(position);
        this.firstPositions.set(value.key, Math.min(this.firstPositions.get(value.key) ?? Infinity, position));
      }
    };
    if (rebuild) {
      this.source = source;
      this.reversed = reversed;
      this.values.clear();
      this.counts.clear();
      this.positions.clear();
      this.keyPositions.clear();
      this.firstPositions.clear();
      this.unsupported = 0;
      if (store) {
        const ids = reversed ? [...structure!.rowIds].reverse() : structure!.rowIds;
        ids.forEach((id, position) => replace(id, store.getRow(id), position));
      } else rows.forEach((row, position) => replace(getRowId(row), row, position));
    } else if (store) this.dirty.forEach((id) => replace(id, store.getRow(id)));
    this.dirty.clear();
    if (!changed) return this.options;
    // Preserve the original stable ordering when labels collate equally.
    const compare = (a: DataGridFilterOption<T>, b: DataGridFilterOption<T>) =>
      this.collator.compare(a.label, b.label) || this.firstPositions.get(a.key)! - this.firstPositions.get(b.key)!;
    if (this.unsupported) this.options = [];
    else if (rebuild || wasUnsupported || changedKeys.size > Math.max(16, this.counts.size / 16)) {
      this.options = [...this.counts.values()].sort(compare);
    } else {
      // Small transactions reuse the existing order rather than sorting every distinct value.
      const next = this.options.filter((option) => !changedKeys.has(option.key));
      changedKeys.forEach((key) => {
        const option = this.counts.get(key);
        if (!option) return;
        let low = 0,
          high = next.length;
        while (low < high) {
          const mid = (low + high) >>> 1;
          if (compare(next[mid], option) < 0) low = mid + 1;
          else high = mid;
        }
        next.splice(low, 0, option);
      });
      this.options = next;
    }
    return this.options;
  }
}
