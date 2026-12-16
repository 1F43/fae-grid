/** Connects data grid export to React. */

import { exportDataGridPdf as pdf, exportDataGridXlsx as xlsx, type DataGridExportPayload } from '../../dom/export/index.js';
import type { DataGridColumn } from './DataGrid.types.js';
import { exportColumns } from './DataGrid.exportValues.js';
export { downloadDataGridBlob } from '../../dom/export/index.js';

type ReactExportPayload<T> = Omit<DataGridExportPayload<T>, 'columns'> & { columns: readonly DataGridColumn<T>[] };
export function exportDataGridPdf<T>(options: ReactExportPayload<T>) { return pdf({ ...options, columns: exportColumns(options.columns) }); }
export function exportDataGridXlsx<T>(options: ReactExportPayload<T>) { return xlsx({ ...options, columns: exportColumns(options.columns) }); }
