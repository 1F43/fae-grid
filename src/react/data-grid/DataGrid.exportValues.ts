/** Connects data grid export values to React. */

import { isValidElement, type ReactNode } from 'react';
import type { DataGridColumn, DataGridExportOptions } from './DataGrid.types.js';
import type { GridExportColumn } from '../../data/columns.js';
import { serializeDataGridCsv as serialize } from '../../data/exportValues.js';
export { exportDate, exportNumber, exportText } from '../../data/exportValues.js';

function headerText(value: ReactNode): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (Array.isArray(value)) return value.map(headerText).join('');
  if (isValidElement<{ children?: ReactNode }>(value)) return headerText(value.props.children);
  return '';
}

export function exportLabel<T>(column: DataGridColumn<T>): string {
  if (column.exportHeader !== undefined) return column.exportHeader;
  const header = typeof column.header === 'function' ? column.header({ column }) : column.header;
  if (typeof header === 'string') return header;
  return headerText(header) || column.id;
}

export function exportColumns<T>(columns: readonly DataGridColumn<T>[]): GridExportColumn<T>[] {
  return columns.map(column => ({ ...column, header: exportLabel(column) }));
}
export function serializeDataGridCsv<T>(columns: readonly DataGridColumn<T>[], rows: readonly T[], options?: DataGridExportOptions) {
  return serialize(exportColumns(columns), rows, options);
}
export { serializeDataGridJson } from '../../data/exportValues.js';
