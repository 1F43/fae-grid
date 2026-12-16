/** Checks that data grid store publishes the final record once when a transaction removes and re-adds its identity. */

import { describe, expect, it, vi } from 'vitest';
import { createDataGridStore } from '../DataGridStore';

type Row = { id: string; value: number; label?: string };
const initialRows: Row[] = [{ id: 'a', value: 1 }, { id: 'b', value: 2 }];
const makeStore = () => createDataGridStore({ getRowId: (row: Row) => row.id, initialRows });

describe('DataGrid store identity', () => {
  it.each(['remove', 'replace'] as const)('invalidates deleted row subscribers after %s', (operation) => {
    const store = makeStore();
    const observed: Array<Row | undefined> = [];
    const mutations = vi.fn();
    const unsubscribe = store.subscribeRow('a', () => observed.push(store.getRow('a')));
    store.subscribeMutations(mutations);
    if (operation === 'remove') store.applyTransaction({ remove: ['a'] });
    else store.replaceRows([initialRows[1]]);
    expect(observed).toEqual([undefined]);
    expect(mutations).toHaveBeenCalledWith(expect.objectContaining({ rowIds: ['a'] }));
    unsubscribe();
    store.applyTransaction({ add: [initialRows[0]] });
    expect(observed).toEqual([undefined]);
  });

  it('publishes the final record once when a transaction removes and re-adds its identity', () => {
    const store = makeStore();
    const observed: Array<Row | undefined> = [];
    store.subscribeRow('a', () => observed.push(store.getRow('a')));
    store.applyTransaction({ remove: ['a'], add: [{ id: 'a', value: 9 }], update: [{ id: 'a', changes: { value: 10 } }] });
    expect(observed).toEqual([{ id: 'a', value: 10 }]);
  });

  it('rejects duplicate initial identities', () => {
    expect(() => createDataGridStore({ getRowId: (row: Row) => row.id,
      initialRows: [{ id: 'a', value: 1 }, { id: 'a', value: 2 }] })).toThrow('Duplicate DataGrid row ID');
  });

  it('leaves rows, structure and subscribers untouched when replacement IDs duplicate', () => {
    const store = makeStore();
    const before = store.getStructureSnapshot();
    const listener = vi.fn();
    store.subscribeStructure(listener); store.subscribeRow('a', listener); store.subscribeMutations(listener);
    expect(() => store.replaceRows([{ id: 'a', value: 9 }, { id: 'a', value: 10 }])).toThrow('Duplicate');
    expect(store.getStructureSnapshot()).toBe(before);
    expect(store.getRow('a')).toBe(initialRows[0]);
    expect(store.getRow('b')).toBe(initialRows[1]);
    expect(listener).not.toHaveBeenCalled();
  });

  it('rejects a mixed transaction atomically when an update changes identity', () => {
    const store = makeStore();
    const before = store.getStructureSnapshot();
    const listener = vi.fn();
    store.subscribeStructure(listener); store.subscribeRow('b', listener); store.subscribeMutations(listener);
    expect(() => store.applyTransaction({ remove: ['a'], add: [{ id: 'c', value: 3 }], update: [
      { id: 'b', changes: { value: 9 } }, { id: 'b', changes: { id: 'different' } },
    ] })).toThrow('cannot change row ID');
    expect(store.getStructureSnapshot()).toBe(before);
    expect(store.getRow('a')).toBe(initialRows[0]);
    expect(store.getRow('b')).toBe(initialRows[1]);
    expect(store.getRow('c')).toBeUndefined();
    expect(store.getRow('different')).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
  });

  it('rejects duplicate additions without applying removals or replacements', () => {
    const store = makeStore();
    expect(() => store.applyTransaction({ remove: ['a'], add: [{ id: 'b', value: 3 }, { id: 'b', value: 4 }] })).toThrow('Duplicate');
    expect(store.getStructureSnapshot().rowIds).toEqual(['a', 'b']);
    expect(store.getRow('b')).toBe(initialRows[1]);
  });

  it('preserves upsert, sequential updates and remove/add/update ordering', () => {
    const store = makeStore();
    const listener = vi.fn();
    store.subscribeMutations(listener);
    store.applyTransaction({ remove: ['a'], add: [{ id: 'a', value: 4 }, { id: 'b', value: 5 }], update: [
      { id: 'a', changes: { value: 6 } }, { id: 'a', changes: { label: 'updated' } },
      { id: 'missing', changes: { value: 99 } },
    ] });
    expect(store.getStructureSnapshot().rowIds).toEqual(['b', 'a']);
    expect(store.getRow('a')).toEqual({ id: 'a', value: 6, label: 'updated' });
    expect(store.getRow('b')).toEqual({ id: 'b', value: 5 });
    expect(store.getRow('missing')).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('validates computed IDs and updates only touched records', () => {
    const getRowId = vi.fn((row: Row) => `${row.id}:${row.label}`);
    const store = createDataGridStore({ getRowId,
      initialRows: Array.from({ length: 10_000 }, (_, i) => ({ id: String(i), value: i, label: 'stable' })) });
    const before = store.getStructureSnapshot();
    getRowId.mockClear();
    store.applyTransaction({ update: [{ id: '5000:stable', changes: { value: 8 } }] });
    expect(getRowId).toHaveBeenCalledTimes(1);
    expect(store.getStructureSnapshot()).toBe(before);
    expect(() => store.applyTransaction({ update: [{ id: '5000:stable', changes: { label: 'changed' } }] })).toThrow('cannot change row ID');
    expect(store.getRow('5000:stable')?.value).toBe(8);
  });
});
