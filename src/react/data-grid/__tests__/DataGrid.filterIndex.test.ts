/** Checks that data grid filter index resolves current representative rows after updates, removal and reversal. */

import { describe, expect, it, vi } from 'vitest';
import { DataGridFilterIndex } from '../DataGrid.filterIndex';
import { createDataGridStore } from '../DataGridStore';

interface RecordRow { id: string; value: unknown; other?: number }
const getRowId = (row: RecordRow) => row.id;

describe('incremental distinct-value indexes', () => {
  it('resolves current representative rows after updates, removal and reversal', () => {
    const store = createDataGridStore<RecordRow>({ getRowId, initialRows: [
      { id: 'a', value: 1, other: 0 }, { id: 'b', value: 1, other: 1 }, { id: 'c', value: 2 },
    ] });
    const index = new DataGridFilterIndex({ id: 'value', header: 'Value', accessor: (row: RecordRow) => row.value });
    const unsubscribe = store.subscribeMutations(mutation => index.invalidate(mutation));
    const read = (reverse = false) => index.read([], getRowId, store, store.getStructureSnapshot(), reverse);
    read();
    expect(index.representative('number:1', [], store)?.id).toBe('a');
    store.applyTransaction({ update: [{ id: 'a', changes: { other: 9 } }] });
    read();
    expect(index.representative('number:1', [], store)?.other).toBe(9);
    read(true);
    expect(index.representative('number:1', [], store)?.id).toBe('b');
    store.applyTransaction({ update: [{ id: 'b', changes: { value: 2 } }] });
    read(true);
    expect(index.representative('number:1', [], store)?.id).toBe('a');
    store.applyTransaction({ remove: ['a'] });
    read(true);
    expect(index.representative('number:1', [], store)).toBeUndefined();
    unsubscribe();
  });

  it('normalizes only affected records and keeps previous snapshots immutable', () => {
    const rows = Array.from({ length: 10_000 }, (_, i) => ({ id: String(i), value: i % 10 }));
    const accessor = vi.fn((row: RecordRow) => row.value);
    const index = new DataGridFilterIndex({ id: 'value', header: 'Value', accessor, dependencies: ['value'] });
    const store = createDataGridStore({ getRowId, initialRows: rows });
    const unsubscribe = store.subscribeMutations((mutation) => index.invalidate(mutation));
    const read = () => index.read(rows, getRowId, store, store.getStructureSnapshot());
    const before = read();
    accessor.mockClear();
    store.applyTransaction({ update: [{ id: '0', changes: { other: 42 } }] });
    expect(read()).toBe(before);
    expect(accessor).not.toHaveBeenCalled();
    store.applyTransaction({ update: [{ id: '0', changes: { value: 10 } }] });
    const after = read();
    expect(accessor).toHaveBeenCalledTimes(1);
    expect(before.find((option) => option.key === 'number:0')?.count).toBe(1000);
    expect(after.find((option) => option.key === 'number:0')?.count).toBe(999);
    expect(after.at(-1)).toEqual({ key: 'number:10', label: '10', count: 1 });
    unsubscribe();
  });

  it('matches full rebuilds after batched changes, replacement, removal, blanks and unsupported values', () => {
    const column = { id: 'value', header: 'Value', accessor: (row: RecordRow) => row.value };
    const store = createDataGridStore({ getRowId, initialRows: [{ id: 'a', value: 1 }, { id: 'b', value: null }] });
    const index = new DataGridFilterIndex(column);
    const unsubscribe = store.subscribeMutations((mutation) => index.invalidate(mutation));
    const read = () => index.read([], getRowId, store, store.getStructureSnapshot());
    const check = () => expect(read()).toEqual(new DataGridFilterIndex(column).read([], getRowId, store, store.getStructureSnapshot()));
    check();
    store.applyTransaction({ update: [{ id: 'a', changes: { value: {} } }] });
    expect(read()).toEqual([]);
    store.applyTransaction({ update: [{ id: 'a', changes: { value: 2 } }] });
    store.applyTransaction({ update: [{ id: 'a', changes: { value: 3 } }] });
    check();
    store.applyTransaction({ add: [{ id: 'c', value: '' }], remove: ['a'] });
    check();
    expect(read()).toEqual([{ key: 'blank:', label: '(Blank)', count: 2 }]);
    store.replaceRows([{ id: 'b', value: 'new' }, { id: 'c', value: true }]);
    check();
    unsubscribe();
  });

  it('invalidates every changed field when add replaces a row in a mixed transaction', () => {
    const store = createDataGridStore({ getRowId, initialRows: [{ id: 'a', value: 1 }, { id: 'b', value: 2 }] });
    const onMutation = vi.fn();
    store.subscribeMutations(onMutation);
    store.applyTransaction({ add: [{ id: 'a', value: 99 }], update: [{ id: 'b', changes: { other: 1 } }] });
    expect(onMutation.mock.calls[0][0].changedFields).toBeUndefined();
  });

  it('preserves source order for equivalent labels and the newest-first setting', () => {
    const store = createDataGridStore({ getRowId, initialRows: [{ id: 'a', value: 'a' }, { id: 'b', value: 'A' }, { id: 'c', value: 'a' }] });
    const index = new DataGridFilterIndex({ id: 'value', header: 'Value', accessor: (row: RecordRow) => row.value });
    store.subscribeMutations((mutation) => index.invalidate(mutation));
    const read = (reverse = false) => index.read([], getRowId, store, store.getStructureSnapshot(), reverse);
    expect(read().map((option) => option.label)).toEqual(['a', 'A']);
    store.applyTransaction({ update: [{ id: 'a', changes: { value: 'z' } }] });
    expect(read().map((option) => option.label)).toEqual(['A', 'a', 'z']);
    expect(read(true).map((option) => option.label)).toEqual(['a', 'A', 'z']);
  });

  it('retains the snapshot when conservatively invalidated values are unchanged', () => {
    const rows = [{ id: 'a', value: 1 }];
    const store = createDataGridStore({ getRowId, initialRows: rows });
    const index = new DataGridFilterIndex({ id: 'value', header: 'Value', accessor: (row: RecordRow) => row.value });
    store.subscribeMutations((mutation) => index.invalidate(mutation));
    const before = index.read(rows, getRowId, store, store.getStructureSnapshot());
    store.applyTransaction({ update: [{ id: 'a', changes: { other: 2 } }] });
    expect(index.read(rows, getRowId, store, store.getStructureSnapshot())).toBe(before);
  });

  it('removes large batches while preserving survivor order and remove-then-add semantics', () => {
    const store = createDataGridStore({ getRowId, initialRows: Array.from({ length: 10_000 }, (_, i) => ({ id: String(i), value: i })) });
    store.applyTransaction({ remove: Array.from({ length: 5_000 }, (_, i) => String(i * 2)), add: [{ id: '0', value: 100 }] });
    expect(store.getStructureSnapshot().rowIds).toEqual([...Array.from({ length: 5_000 }, (_, i) => String(i * 2 + 1)), '0']);
    expect(store.getRow('0')?.value).toBe(100);
  });
});
