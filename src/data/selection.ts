/** Defines selection fields for added row IDS, removed row IDS, and row ID. */

import { selectKey, selectRange } from '@fae-suite/core/state';
import type { DataGridRowId } from './DataGrid.types.js';

export type DataGridSelectionMode = 'single' | 'multiple';
export type DataGridMultipleSelectionBehavior = 'replace' | 'toggle';

export function gridSelectionChanges(current: ReadonlySet<DataGridRowId>, next: ReadonlySet<DataGridRowId>) {
  return {
    addedRowIds: new Set([...next].filter(id => !current.has(id))),
    removedRowIds: new Set([...current].filter(id => !next.has(id))),
  };
}

export function selectGridRow(options: {
  rowId: DataGridRowId;
  selectableRowIds: readonly DataGridRowId[];
  current: ReadonlySet<DataGridRowId>;
  anchor: DataGridRowId | null;
  mode: DataGridSelectionMode;
  behavior?: DataGridMultipleSelectionBehavior;
  extend?: boolean;
  toggle?: boolean;
}) {
  const { rowId, selectableRowIds, current, mode, extend, toggle, behavior } = options;
  const multiple = mode === 'multiple';
  const anchorIndex = multiple && extend && options.anchor !== null ? selectableRowIds.indexOf(options.anchor) : -1;
  const targetIndex = anchorIndex < 0 ? -1 : selectableRowIds.indexOf(rowId);
  const next = targetIndex >= 0
    ? selectRange(anchorIndex, targetIndex, index => selectableRowIds[index], toggle ? current : undefined)
    : selectKey(current, rowId, { multiple, toggle: multiple && !!(toggle || behavior === 'toggle') });
  return { next, anchor: targetIndex >= 0 ? options.anchor! : rowId, ...gridSelectionChanges(current, next) };
}
