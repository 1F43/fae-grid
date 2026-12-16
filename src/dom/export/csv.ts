/** Formats selected grid records for CSV download or clipboard copy. */

import { serializeDataGridCsv } from '../../data/exportValues.js';
import { downloadDataGridBlob } from './download.js';
import type { DataGridExportPayload } from './types.js';

export { serializeDataGridCsv };

export function exportDataGridCsv<T>(payload: DataGridExportPayload<T>): void {
  const { columns, rows, fileName, csvBom } = payload;
  const csv = serializeDataGridCsv(columns, rows, payload);
  const blob = new Blob([csvBom === false ? '' : '\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
  downloadDataGridBlob(blob, fileName + '.csv');
}

export async function copyDataGridCsv<T>(payload: DataGridExportPayload<T>): Promise<void> {
  const write = payload.writeClipboardText ?? ((text) => navigator.clipboard.writeText(text));
  await write(serializeDataGridCsv(payload.columns, payload.rows, payload));
}
