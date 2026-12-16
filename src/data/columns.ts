/** Declares accessor operations for columns. */

import type { Translator } from '@fae-suite/core/locale';

export type DataGridAlignment = 'left' | 'center' | 'right';
export type DataGridDataType = 'text' | 'number' | 'date' | 'time' | 'datetime';
export type DataGridExportFormat = 'csv' | 'json' | 'clipboard' | 'xlsx' | 'pdf';
export type DataGridFileExporter = <T>(payload: DataGridExportPayload<T>) => Promise<void> | void;

export interface DataGridExportOptions {
  fileName?: string;
  /** PDF heading. Defaults to the grid's accessible label. */
  title?: string;
  formats?: readonly DataGridExportFormat[];
  exporters?: Partial<Record<DataGridExportFormat, DataGridFileExporter>>;
  /** Rows included in an export. Remote grids can only export rows supplied to the component. */
  scope?: 'filtered' | 'page' | 'selected';
  sheetName?: string;
  /** Prefix formula-like text in CSV exports. Defaults to true; false preserves raw machine-readable text. */
  escapeCsvFormulas?: boolean;
  csvDelimiter?: ',' | ';' | '\t';
  /** Include a UTF-8 byte order mark in CSV downloads. Defaults to true; clipboard text has none. */
  csvBom?: boolean;
  /** Print colors, sizes in points and spacing in millimeters. */
  pdfTheme?: Partial<typeof import('./pdfTheme.js').pdfTheme>;
  pdfOrientation?: 'auto' | 'portrait' | 'landscape';
  /** Base64-encoded TTF fonts for languages outside the built-in PDF font's character set. */
  pdfFont?: { family: string; normal: string; bold?: string };
  onError?: (error: unknown, format: DataGridExportFormat) => void;
}

export interface DataGridExportPayload<T> {
  columns: readonly GridExportColumn<T>[];
  rows: readonly T[];
  fileName: string;
  sheetName?: string;
  title?: string;
  locale?: string;
  csvDelimiter?: DataGridExportOptions['csvDelimiter'];
  csvBom?: boolean;
  escapeCsvFormulas?: boolean;
  writeClipboardText?: (text: string) => Promise<void>;
  pdfTheme?: DataGridExportOptions['pdfTheme'];
  pdfOrientation?: DataGridExportOptions['pdfOrientation'];
  pdfFont?: DataGridExportOptions['pdfFont'];
  t?: Translator;
}

export interface GridValueColumn<T> {
  id: string;
  accessor(row: T): unknown;
  dataType?: DataGridDataType;
  filterValue?(row: T): unknown;
  searchValue?(row: T): unknown;
  searchable?: boolean;
  dependencies?: readonly (keyof T | string)[];
}

export interface GridExportColumn<T> extends GridValueColumn<T> {
  header: string;
  size?: number;
  align?: DataGridAlignment;
  exportHeader?: string;
  exportable?: boolean;
  exportNumberFormat?: string;
  exportValue?(row: T): unknown;
}
