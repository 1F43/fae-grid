/** Downloads selected grid records as JSON. */

import { serializeDataGridJson } from '../../data/exportValues.js';
import { downloadDataGridBlob } from './download.js';
import type { DataGridExportPayload } from './types.js';

export { serializeDataGridJson };

export function exportDataGridJson<T>({ columns, rows, fileName }: DataGridExportPayload<T>): void {
  const json = serializeDataGridJson(columns, rows);
  downloadDataGridBlob(new Blob([json], { type: 'application/json' }), fileName + '.json');
}
