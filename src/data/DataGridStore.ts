/** Stores and updates data grid state. */

import type {
  DataGridMutation,
  DataGridRowId,
  DataGridStore,
  DataGridStructureSnapshot,
  DataGridTransaction,
} from './DataGrid.types.js';

export function createDataGridStore<T>({ getRowId, initialRows }: {
  getRowId: (row: T) => DataGridRowId;
  initialRows?: readonly T[];
}): DataGridStore<T> {
  const rows = new Map<DataGridRowId, T>();
  const structureListeners = new Set<() => void>();
  const mutationListeners = new Set<(mutation: DataGridMutation) => void>();
  const rowListeners = new Map<DataGridRowId, Set<() => void>>();
  let structure: DataGridStructureSnapshot = { version: 0, rowIds: [] };

  const publishStructure = (rowIds: readonly DataGridRowId[]) => {
    structure = { version: structure.version + 1, rowIds };
    structureListeners.forEach((listener) => listener());
  };

  const publishRows = (rowIds: readonly DataGridRowId[], changedFields?: ReadonlySet<string>) => {
    rowIds.forEach((rowId) => rowListeners.get(rowId)?.forEach((listener) => listener()));
    if (!rowIds.length) return;
    const mutation: DataGridMutation = { rowIds, changedFields };
    mutationListeners.forEach((listener) => listener(mutation));
  };

  const replaceRows = (nextRows: readonly T[]) => {
    const nextById = new Map<DataGridRowId, T>();
    const changedIds: DataGridRowId[] = [];

    nextRows.forEach((row) => {
      const rowId = getRowId(row);
      if (nextById.has(rowId)) throw new Error(`Duplicate DataGrid row ID: ${rowId}`);
      nextById.set(rowId, row);
    });
    nextById.forEach((row, rowId) => {
      if (rows.get(rowId) !== row) changedIds.push(rowId);
      rows.set(rowId, row);
    });

    structure.rowIds.forEach((rowId) => {
      if (!nextById.has(rowId)) {
        rows.delete(rowId);
        changedIds.push(rowId);
      }
    });

    const nextIds = [...nextById.keys()];
    const structureChanged = nextIds.length !== structure.rowIds.length
      || nextIds.some((rowId, index) => structure.rowIds[index] !== rowId);

    if (structureChanged) publishStructure(nextIds);
    publishRows(changedIds);
  };

  const applyTransaction = (transaction: DataGridTransaction<T>) => {
    // Stage only touched records, so an invalid batch is atomic without copying
    // the entire store on every live value update. Preserve remove/add/update order.
    const removed = new Set(transaction.remove);
    const staged = new Map<DataGridRowId, T>();
    const additions = (transaction.add ?? []).map((row) => {
      const id = getRowId(row);
      if (staged.has(id)) throw new Error(`Duplicate DataGrid row ID: ${id}`);
      staged.set(id, row);
      return { id, row };
    });
    const updates: { id: DataGridRowId; row: T; fields: readonly string[] }[] = [];
    transaction.update?.forEach(({ id, changes, changedFields }) => {
      const current = staged.has(id) ? staged.get(id) : removed.has(id) ? undefined : rows.get(id);
      if (current === undefined) return;
      const row = { ...current, ...changes };
      if (getRowId(row) !== id) throw new Error(`DataGrid updates cannot change row ID: ${id}`);
      staged.set(id, row);
      updates.push({ id, row, fields: (changedFields ?? Object.keys(changes)).map(String) });
    });

    let nextIds: DataGridRowId[] | undefined;
    const mutableRowIds = () => (nextIds ??= [...structure.rowIds]);
    const changedIds = new Set<DataGridRowId>();
    const changedFields = new Set<string>();
    let structureChanged = false;
    let unknownFields = false;

    if (transaction.remove?.length) {
      removed.forEach((rowId) => {
        if (!rows.delete(rowId)) return;
        structureChanged = true;
        changedIds.add(rowId);
        unknownFields = true;
      });
      if (structureChanged) nextIds = structure.rowIds.filter((id) => !removed.has(id));
    }

    additions.forEach(({ id: rowId, row }) => {
      if (!rows.has(rowId)) {
        mutableRowIds().push(rowId);
        structureChanged = true;
      }
      rows.set(rowId, row);
      changedIds.add(rowId);
      unknownFields = true;
    });

    updates.forEach(({ id, row, fields }) => {
      rows.set(id, row);
      changedIds.add(id);
      fields.forEach((field) => changedFields.add(field));
    });

    if (structureChanged && nextIds) publishStructure(nextIds);
    publishRows([...changedIds], !unknownFields && changedFields.size ? changedFields : undefined);
  };

  const store: DataGridStore<T> = {
    getRow: (rowId) => rows.get(rowId),
    getStructureSnapshot: () => structure,
    subscribeStructure(listener) {
      structureListeners.add(listener);
      return () => { structureListeners.delete(listener); };
    },
    subscribeRow(rowId, listener) {
      let listeners = rowListeners.get(rowId);
      if (!listeners) {
        listeners = new Set();
        rowListeners.set(rowId, listeners);
      }
      listeners.add(listener);
      return () => {
        const current = rowListeners.get(rowId);
        if (!current) return;
        current.delete(listener);
        if (!current.size) rowListeners.delete(rowId);
      };
    },
    subscribeMutations(listener) {
      mutationListeners.add(listener);
      return () => { mutationListeners.delete(listener); };
    },
    replaceRows,
    applyTransaction,
  };

  if (initialRows?.length) replaceRows(initialRows);
  return store;
}
