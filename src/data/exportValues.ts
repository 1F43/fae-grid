/** Provides export label, export text, and export number for export values. */

import { parseNeutralDateTime } from '@fae-suite/ui/formatting';
import type { GridExportColumn, DataGridDataType, DataGridExportOptions } from './columns.js';

export function exportLabel<T>(column: GridExportColumn<T>): string {
  return column.exportHeader ?? column.header;
}

export function exportValue<T>(column: Pick<GridExportColumn<T>, 'exportValue' | 'accessor'>, row: T): unknown {
  return column.exportValue ? column.exportValue(row) : column.accessor(row);
}

export function exportText(value: unknown): string {
  if (value == null) return '';
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : String(value);
  if (typeof value !== 'object') return String(value);
  try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
}

export function exportNumber(value: unknown, dataType?: DataGridDataType): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (dataType === 'number' && typeof value === 'string' && value.trim()) {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && (!Number.isInteger(numeric) || Number.isSafeInteger(numeric))) return numeric;
  }
  return undefined;
}

export function exportDate(value: unknown, dataType?: DataGridDataType): Date | null {
  if (!(value instanceof Date) && !['date', 'datetime', 'time'].includes(dataType ?? '')) return null;
  if (dataType === 'time' && typeof value === 'string') {
    const time = value.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/);
    if (time && Number(time[1]) < 24 && Number(time[2]) < 60 && Number(time[3] ?? 0) < 60) {
      return new Date(2000, 0, 1, Number(time[1]), Number(time[2]), Number(time[3] ?? 0), Number((time[4] ?? '').padEnd(3, '0')));
    }
  }
  return value instanceof Date || typeof value === 'string' || typeof value === 'number' ? parseNeutralDateTime(value) : null;
}

export function serializeDataGridCsv<T>(columns: readonly GridExportColumn<T>[], rows: readonly T[], options: Pick<DataGridExportOptions, 'csvDelimiter' | 'escapeCsvFormulas'> = {}): string {
  const delimiter = options.csvDelimiter ?? ',';
  const escape = (value: unknown, dataType?: DataGridDataType) => {
    const text = exportText(value);
    // A plain finite number such as "-1.25" cannot run as a formula, whatever the column type.
    const numericText = text.trim() !== '' && Number.isFinite(Number(text));
    const protect = options.escapeCsvFormulas !== false && exportNumber(value, dataType) === undefined && !numericText
      && /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/.test(text);
    const result = `${protect ? "'" : ''}${text}`;
    return protect || result.includes(delimiter) || /["\r\n]/.test(result) ? `"${result.replace(/"/g, '""')}"` : result;
  };
  return [columns.map(column => escape(exportLabel(column))).join(delimiter),
    ...rows.map(row => columns.map(column => escape(exportValue(column, row), column.dataType)).join(delimiter)),
  ].join('\r\n');
}

export function serializeDataGridJson<T>(columns: readonly Pick<GridExportColumn<T>, 'id' | 'accessor' | 'exportValue'>[], rows: readonly T[]): string {
  return JSON.stringify(rows.map(row => Object.fromEntries(columns.map(column => [column.id, exportValue(column, row) ?? null]))),
    (_key, value) => typeof value === 'bigint' ? String(value) : value, 2);
}
