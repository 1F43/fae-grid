/** Provides pdf for export. */

import { pdfTheme } from '../../data/pdfTheme.js';
import { formatUserDate, formatUserDateTime, formatUserTime } from '@fae-suite/ui/formatting';
import type { GridExportColumn } from '../../data/columns.js';
import { exportDate, exportLabel, exportNumber, exportText, exportValue } from '../../data/exportValues.js';
import type { DataGridExportPayload } from './types.js';

export async function exportDataGridPdf<T>({
  columns,
  rows,
  fileName,
  title = fileName,
  locale = 'en',
  t,
  pdfOrientation = 'auto',
  pdfFont,
  pdfTheme: overrides,
}: DataGridExportPayload<T>) {
  const { jsPDF } = await import('jspdf');
  const orientation =
    pdfOrientation === 'auto'
      ? columns.length > 5 || columns.reduce((sum, column) => sum + (column.size ?? 140), 0) > 760
        ? 'landscape'
        : 'portrait'
      : pdfOrientation;
  const document = new jsPDF({ orientation, compress: true });
  const font = pdfFont?.family ?? 'helvetica';
  if (pdfFont) {
    document.addFileToVFS('grid-normal.ttf', pdfFont.normal);
    document.addFont('grid-normal.ttf', font, 'normal');
    document.addFileToVFS('grid-bold.ttf', pdfFont.bold ?? pdfFont.normal);
    document.addFont('grid-bold.ttf', font, 'bold');
  }
  document.setProperties({ title });
  const pageWidth = document.internal.pageSize.getWidth();
  const pageHeight = document.internal.pageSize.getHeight();
  const theme = { ...pdfTheme, ...overrides };
  const { margin, lineHeight, padding } = theme;
  if (!(lineHeight > 0 && margin >= 0 && padding >= 0 && theme.footerHeight >= 0 && margin * 2 < pageWidth))
    throw new RangeError('Invalid PDF row or page dimensions.');
  const bottom = pageHeight - theme.footerHeight;
  const availableWidth = pageWidth - margin * 2;
  const columnsPerPage = Math.max(1, Math.floor(availableWidth / 26));
  const labels = columns.map(exportLabel);
  const sample = rows.slice(0, 100).map((row) => columns.map((column) => exportValue(column, row)));
  const alignments = columns.map(
    (column, index) =>
      column.align ??
      (column.dataType === 'number' || sample.some((values) => typeof values[index] === 'number')
        ? 'right'
        : 'left'),
  );
  const numberFormatter = new Intl.NumberFormat(locale, { maximumSignificantDigits: 21 });
  const valueText = (value: unknown, column: GridExportColumn<T>) => {
    const date = exportDate(value, column.dataType);
    if (date)
      return column.dataType === 'date'
        ? formatUserDate(date, false, locale)
        : column.dataType === 'time'
          ? formatUserTime(date, true, locale)
          : formatUserDateTime(date, false, true, locale);
    const numeric = exportNumber(value, column.dataType);
    return numeric === undefined ? exportText(value) : numberFormatter.format(numeric);
  };
  const message = (key: string, values: Record<string, string | number> = {}) =>
    t ? t(key, values) : key.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
  document.setFont(font, 'normal');
  document.setFontSize(theme.fontSize);
  const desiredWidths = columns.map((column, index) =>
    Math.max(
      26,
      Math.min(
        90,
        Math.max(
          document.getTextWidth(labels[index]),
          ...sample.map((values) =>
            valueText(values[index], column)
              .split(/\r?\n/)
              .reduce((width, line) => Math.max(width, document.getTextWidth(line)), 0),
          ),
        ) +
          padding * 2,
      ),
    ),
  );
  for (let start = 0; start < Math.max(1, columns.length); start += columnsPerPage) {
    if (start) document.addPage();
    const band = columns.slice(start, start + columnsPerPage);
    const weights = desiredWidths.slice(start, start + band.length).map((width) => width - 25);
    const totalWeight = weights.reduce((sum, width) => sum + width, 0);
    const widths = weights.map((weight) => 25 + ((availableWidth - band.length * 25) * weight) / totalWeight);
    let y = margin;
    const startPage = () => {
      document.setFont(font, 'bold');
      document.setFontSize(theme.titleSize);
      document.setTextColor(theme.text);
      const titleLines: string[] = document.splitTextToSize(title, availableWidth);
      const heading = titleLines.slice(0, 2);
      if (titleLines.length > 2) heading[1] = `${heading[1].slice(0, -3)}...`;
      document.text(heading, margin, margin + 5);
      y = margin + Math.max(1, heading.length) * 6 + 4;
      document.setFont(font, 'normal');
      document.setFontSize(theme.fontSize);
      document.setTextColor(theme.muted);
      const context = message(rows.length === 1 ? '{count} row' : '{count} rows', {
        count: rows.length.toLocaleString(locale),
      });
      const bandLabel =
        columns.length > columnsPerPage
          ? `   |   ${message('Columns {from}-{to} of {count}', { from: start + 1, to: start + band.length, count: columns.length })}`
          : '';
      document.text(context + bandLabel, margin, y);
      y += 7;
    };
    startPage();
    const wrap = (values: readonly unknown[], bold: boolean): string[][] => {
      document.setFont(font, bold ? 'bold' : 'normal');
      document.setFontSize(theme.fontSize);
      return values.map((value, index) =>
        document.splitTextToSize(String(value ?? ''), widths[index] - padding * 2),
      );
    };
    const headers = wrap(labels.slice(start, start + band.length), true);
    const headerLines = Math.max(1, ...headers.map((lines) => lines.length));
    const headerHeight = headerLines * lineHeight + padding * 2;
    const repeatHeader = headerHeight <= (bottom - y) / 2;
    const pageTop = y;
    const paint = (cells: string[][], offset: number, count: number, bold: boolean, rowIndex = 0) => {
      document.setFont(font, bold ? 'bold' : 'normal');
      document.setFontSize(theme.fontSize);
      document.setTextColor(bold ? theme.headerText : theme.text);
      document.setDrawColor(bold ? theme.headerText : theme.border);
      document.setLineWidth(theme.borderWidth);
      const height = count * lineHeight + padding * 2;
      let x = margin;
      cells.forEach((lines, index) => {
        const columnWidth = widths[index];
        const align = bold ? 'center' : alignments[start + index];
        const textX =
          align === 'right' ? x + columnWidth - padding : align === 'center' ? x + columnWidth / 2 : x + padding;
        document.setFillColor(bold ? theme.header : rowIndex % 2 === 1 ? theme.alternateRow : theme.paper);
        document.rect(x, y, columnWidth, height, 'FD');
        lines.slice(offset, offset + count).forEach((line, lineIndex) => {
          document.text(line, textX, y + padding + lineHeight * (lineIndex + 0.8), { align });
        });
        x += columnWidth;
      });
      y += height;
    };
    const nextPage = (repeat: boolean) => {
      document.addPage();
      startPage();
      if (repeat && repeatHeader) paint(headers, 0, headerLines, true);
    };
    const drawRow = (cells: string[][], bold = false, rowIndex = 0) => {
      const lineCount = Math.max(1, ...cells.map((lines) => lines.length));
      const height = lineCount * lineHeight + padding * 2;
      if (!bold && height > bottom - y && height <= bottom - pageTop - (repeatHeader ? headerHeight : 0))
        nextPage(true);
      let offset = 0;
      while (offset < lineCount) {
        let capacity = Math.floor((bottom - y - padding * 2) / lineHeight);
        if (capacity < 1) {
          nextPage(!bold);
          capacity = Math.floor((bottom - y - padding * 2) / lineHeight);
        }
        if (capacity < 1) throw new RangeError('PDF theme leaves no space for a row.');
        const count = Math.min(capacity, lineCount - offset);
        paint(cells, offset, count, bold, rowIndex);
        offset += count;
      }
    };
    drawRow(headers, true);
    if (!rows.length) {
      if (y + 8 > bottom) nextPage(true);
      document.setFont(font, 'normal');
      document.setTextColor(theme.muted);
      document.text(message('No rows.'), margin + padding, y + 6);
    }
    if (band.length)
      rows.forEach((row, rowIndex) =>
        drawRow(
          wrap(
            band.map((column, index) =>
              valueText(
                rowIndex < sample.length ? sample[rowIndex][start + index] : exportValue(column, row),
                column,
              ),
            ),
            false,
          ),
          false,
          rowIndex,
        ),
      );
  }
  const pageCount = document.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    document.setPage(page);
    document.setFont(font, 'normal');
    document.setFontSize(theme.footerSize);
    document.setTextColor(theme.muted);
    document.text(
      message('Page {page} of {count}', { page, count: pageCount }),
      pageWidth - margin,
      pageHeight - 8,
      { align: 'right' },
    );
  }
  document.save(`${fileName}.pdf`);
}
