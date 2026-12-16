/** Provides xlsx for export. */

import { toNeutralLocalDateTime } from '@fae-suite/ui/formatting';
import type { DataGridAlignment, GridExportColumn } from '../../data/columns.js';
import { spreadsheetTheme } from '../../data/exportTheme.js';
import { exportDate, exportLabel, exportNumber, exportText, exportValue } from '../../data/exportValues.js';
import type { DataGridExportPayload } from './types.js';
import { downloadDataGridBlob } from './download.js';

function escapeXml(value: unknown): string {
  return (
    String(value ?? '')
      // XML 1.0 excludes these control characters from text nodes.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/[\ud800-\udfff\ufffe\uffff]/gu, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
  );
}

function excelColumnName(index: number): string {
  let value = index + 1;
  let name = '';
  while (value > 0) {
    value -= 1;
    name = String.fromCharCode(65 + (value % 26)) + name;
    value = Math.floor(value / 26);
  }
  return name;
}

function xlsxCell(value: unknown, row: number, column: number, style: number): string {
  const reference = `${excelColumnName(column)}${row}`;
  const attributes = `r="${reference}" s="${style}"`;
  if (typeof value === 'number' && Number.isFinite(value)) return `<c ${attributes}><v>${value}</v></c>`;
  if (typeof value === 'boolean') return `<c ${attributes} t="b"><v>${value ? 1 : 0}</v></c>`;
  const text = exportText(value);
  if (text.length > 32767) throw new RangeError(`Excel cell ${reference} exceeds 32,767 characters`);
  return `<c ${attributes} t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
}

function spreadsheetValue<T>(value: unknown, column: GridExportColumn<T>): { value: unknown; format: string } {
  const date = exportDate(value, column.dataType);
  if (date && date.getFullYear() >= 1900 && date.getFullYear() <= 9999) {
    const time =
      (date.getHours() * 3600000 + date.getMinutes() * 60000 + date.getSeconds() * 1000 + date.getMilliseconds()) /
      86400000;
    const days =
      (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(1899, 11, 31)) / 86400000;
    // Excel reserves serial 60 for the nonexistent 1900-02-29.
    const serial = days + (days >= 60 ? 1 : 0);
    return {
      value: column.dataType === 'time' ? time : serial + (column.dataType === 'date' ? 0 : time),
      format:
        column.exportNumberFormat ??
        (column.dataType === 'date'
          ? 'yyyy-mm-dd'
          : column.dataType === 'time'
            ? 'hh:mm:ss'
            : 'yyyy-mm-dd hh:mm:ss'),
    };
  }
  const numeric = exportNumber(value, column.dataType);
  return {
    value: numeric ?? value,
    format: column.exportNumberFormat ?? (typeof value === 'string' && numeric === undefined ? '@' : 'General'),
  };
}

function textWidth(value: string): number {
  return value.split(/\r?\n/).reduce(
    (longest, line) =>
      Math.max(
        longest,
        Array.from(line).reduce((width, character) => width + (character.codePointAt(0)! > 255 ? 2 : 1), 0),
      ),
    0,
  );
}

function spreadsheetText<T>(value: unknown, column: GridExportColumn<T>): string {
  const date = exportDate(value, column.dataType);
  if (!date) return exportText(value);
  const kind = column.dataType === 'date' || column.dataType === 'time' ? column.dataType : 'datetime';
  return (
    toNeutralLocalDateTime(date, kind).replace('T', ' ') +
    (kind === 'date' ? '' : `:${String(date.getSeconds()).padStart(2, '0')}`)
  );
}

export async function exportDataGridXlsx<T>({ columns, rows, fileName, sheetName, t }: DataGridExportPayload<T>) {
  if (columns.length > 16384 || rows.length > 1048575)
    throw new RangeError('The export exceeds Excel worksheet limits');
  const { strToU8, zipSync } = await import('fflate');
  const worksheetName =
    (sheetName ?? t?.('Data') ?? 'Data')
      .replace(/[\p{Cc}\p{Cs}\\/*?:[\]]/gu, ' ')
      .trim()
      .replace(/^'+|'+$/g, '')
      .slice(0, 31)
      .replace(/'+$/g, '')
      .trim() || 'Data';
  const labels = columns.map(exportLabel);
  const sample = rows.slice(0, 200).map((row) => columns.map((column) => exportValue(column, row)));
  const widths = columns.map((column, index) =>
    Math.max(
      12,
      Math.min(
        60,
        Math.max(
          (column.size ?? 0) / 7,
          textWidth(labels[index]) + 4,
          ...sample.map(
            (values) => textWidth(spreadsheetText(values[index], column)) + (column.exportNumberFormat ? 5 : 2),
          ),
        ),
      ),
    ),
  );
  const formats = new Map<string, number>();
  const styles: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const styleIds = new Map<string, number>();
  const styleFor = (alignment: DataGridAlignment, format: string, striped: boolean, header = false) => {
    const key = JSON.stringify([alignment, format, striped, header]);
    const existing = styleIds.get(key);
    if (existing !== undefined) return existing;
    let formatId = 0;
    if (format !== 'General') {
      if (!formats.has(format)) formats.set(format, 164 + formats.size);
      formatId = formats.get(format)!;
    }
    const index = styles.length;
    styles.push(
      `<xf numFmtId="${formatId}" fontId="${header ? 1 : 0}" fillId="${header ? 2 : striped ? 3 : 0}" borderId="${header ? 2 : 1}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="${alignment}" vertical="${header ? 'center' : 'top'}" indent="${!header && alignment !== 'center' ? 1 : 0}" wrapText="1"/></xf>`,
    );
    styleIds.set(key, index);
    return index;
  };
  const rowHeight = (values: readonly unknown[], header = false) =>
    Math.min(
      409,
      Math.max(
        header ? spreadsheetTheme.headerHeight : spreadsheetTheme.rowHeight,
        ...values.map(
          (value, index) =>
            exportText(value)
              .split(/\r?\n/)
              .reduce(
                (lines, line) => lines + Math.max(1, Math.ceil(textWidth(line) / Math.max(1, widths[index] - 4))),
                0,
              ) *
              spreadsheetTheme.lineHeight +
            8,
        ),
      ),
    );
  const sheetRows = [
    `<row r="1" ht="${rowHeight(labels, true)}" customHeight="1">${labels.map((label, index) => xlsxCell(label, 1, index, styleFor('center', 'General', false, true))).join('')}</row>`,
  ];
  rows.forEach((row, rowIndex) => {
    const values = sample[rowIndex] ?? columns.map((column) => exportValue(column, row));
    const cells = values
      .map((value, columnIndex) => {
        const column = columns[columnIndex];
        const cell = spreadsheetValue(value, column);
        const alignment =
          column.align ??
          (typeof cell.value === 'number' ? 'right' : typeof cell.value === 'boolean' ? 'center' : 'left');
        return xlsxCell(
          cell.value,
          rowIndex + 2,
          columnIndex,
          styleFor(alignment, cell.format, rowIndex % 2 === 1),
        );
      })
      .join('');
    sheetRows.push(
      `<row r="${rowIndex + 2}" ht="${rowHeight(values.map((value, index) => spreadsheetText(value, columns[index])))}" customHeight="1">${cells}</row>`,
    );
  });
  const columnWidths = widths
    .map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`)
    .join('');
  const lastColumn = columns.length ? excelColumnName(columns.length - 1) : 'A';
  const range = `A1:${lastColumn}${Math.max(1, rows.length + 1)}`;
  const { fontFamily, fontSize, palette } = spreadsheetTheme;
  const argb = (color: string) => 'FF' + color.slice(1);
  const styleSheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
    <numFmts count="${formats.size}">${Array.from(formats, ([format, id]) => `<numFmt numFmtId="${id}" formatCode="${escapeXml(format)}"/>`).join('')}</numFmts>
    <fonts count="2"><font><sz val="${fontSize}"/><color rgb="${argb(palette.text)}"/><name val="${escapeXml(fontFamily)}"/></font><font><b/><sz val="${fontSize}"/><color rgb="${argb(palette.headerText)}"/><name val="${escapeXml(fontFamily)}"/></font></fonts>
    <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="${argb(palette.header)}"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="${argb(palette.alternateRow)}"/><bgColor indexed="64"/></patternFill></fill></fills>
    <borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="hair"><color rgb="${argb(palette.border)}"/></bottom><diagonal/></border><border><left/><right style="thin"><color rgb="${argb(palette.paper)}"/></right><top/><bottom/><diagonal/></border></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${styles.length}">${styles.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`;
  const files = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(worksheetName)}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${escapeXml(worksheetName.replace(/'/g, "''"))}'!$1:$1</definedName></definedNames></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    ),
    'xl/styles.xml': strToU8(styleSheet),
    'xl/worksheets/sheet1.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="${range}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="${spreadsheetTheme.rowHeight}"/><cols>${columnWidths}</cols><sheetData>${sheetRows.join('')}</sheetData>${columns.length ? `<autoFilter ref="${range}"/>` : ''}<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="${columns.length > 5 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;C&amp;P / &amp;N</oddFooter></headerFooter></worksheet>`,
    ),
  };
  const archive = zipSync(files, { level: 6 });
  const buffer = archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength) as ArrayBuffer;
  downloadDataGridBlob(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `${fileName}.xlsx`,
  );
}
