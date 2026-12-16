/** Checks that the public grid data API updates rows in Node while preserving IDs and order. */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createDataGridStore } from '@fae-suite/grid/data';

test('the public data API updates a live row in Node', () => {
  const store = createDataGridStore({ getRowId: row => row.id, initialRows: [{ id: 'a', value: 1 }] });
  const values = [];
  const stop = store.subscribeRow('a', () => values.push(store.getRow('a')?.value));
  store.applyTransaction({ update: [{ id: 'a', changes: { value: 2 } }] });
  store.applyTransaction({ remove: ['a'] });
  stop();
  assert.deepEqual(values, [2, undefined]);
});

test('replacing rows preserves IDs and order when the input has empty slots', () => {
  const store = createDataGridStore({ getRowId: row => row.id, initialRows: [{ id: 'old' }] });
  const first = { id: 'first' };
  const second = { id: 'second' };
  const rows = new Array(4);
  rows[1] = first;
  rows[3] = second;
  store.replaceRows(rows);
  assert.deepEqual(store.getStructureSnapshot().rowIds, ['first', 'second']);
  assert.equal(store.getRow('first'), first);
  assert.equal(store.getRow('second'), second);
  assert.equal(store.getRow('old'), undefined);
});
