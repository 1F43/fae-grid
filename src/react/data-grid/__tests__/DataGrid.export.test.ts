/** Checks that data grid export creates a zipped OpenXML workbook without retaining a workbook dependency. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { strFromU8, unzipSync } from 'fflate';
import { exportDataGridPdf, exportDataGridXlsx } from '../DataGrid.export';
import { serializeDataGridCsv, serializeDataGridJson } from '../DataGrid.exportValues';
import type { DataGridColumn } from '../DataGrid.types';

const pdf = vi.hoisted(() => ({ save: vi.fn(), text: vi.fn(), rect: vi.fn(), addPage: vi.fn(), fontFile: vi.fn(), font: vi.fn() }));

vi.mock('jspdf', () => ({
  jsPDF: class {
    pages = 1;
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    setFont() {}
    setFontSize() {}
    setTextColor() {}
    setFillColor() {}
    setDrawColor() {}
    setLineWidth() {}
    setProperties() {}
    setPage() {}
    addFileToVFS = pdf.fontFile;
    addFont = pdf.font;
    getTextWidth(value: string) { return value.length * 1.5; }
    getNumberOfPages() { return this.pages; }
    rect = pdf.rect;
    splitTextToSize(value: string) { return value.split('\n'); }
    text = pdf.text;
    addPage() { this.pages++; pdf.addPage(); }
    save = pdf.save;
  },
}));

interface Row { id: string; value: number }
const columns: DataGridColumn<Row>[] = [
  { id: 'id', header: 'ID', accessor: (row) => row.id },
  { id: 'value', header: 'Value', accessor: (row) => row.value },
];
const rows: Row[] = [{ id: 'A&B', value: 42 }];

describe('DataGrid document exports', () => {
  const createObjectURL = vi.fn(() => 'blob:grid-export');
  const revokeObjectURL = vi.fn();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

  afterEach(() => {
    vi.unstubAllGlobals();
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
    click.mockClear();
    pdf.save.mockClear();
    pdf.text.mockClear();
    pdf.addPage.mockClear();
    pdf.rect.mockClear();
    pdf.fontFile.mockClear();
    pdf.font.mockClear();
  });

  it('creates a zipped OpenXML workbook without retaining a workbook dependency', async () => {
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    await exportDataGridXlsx({ columns, rows, fileName: 'grid', sheetName: 'Rows' });

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:grid-export');
  });

  it('lays out and saves a PDF only when the PDF exporter is invoked', async () => {
    await exportDataGridPdf({ columns, rows, fileName: 'grid' });
    expect(pdf.text).toHaveBeenCalled();
    expect(pdf.save).toHaveBeenCalledWith('grid.pdf');
  });

  it('exports styled, frozen worksheets with typed values and safe text cells', async () => {
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    const records = [
      { id: '=1+1', amount: '1234.50', when: new Date(1900, 1, 28), time: '13:30', active: true },
      { id: '00123', amount: '9007199254740993', when: new Date(1900, 2, 1), time: '09:00', active: false },
    ];
    const fields: DataGridColumn<typeof records[number]>[] = [
      { id: 'id', header: createElement('span', null, 'Reference'), accessor: row => row.id },
      { id: 'amount', header: 'Raw amount', exportHeader: 'Amount (USD)', accessor: row => row.amount, dataType: 'number', exportNumberFormat: '$#,##0.00' },
      { id: 'when', header: 'Date', accessor: row => row.when, dataType: 'date' },
      { id: 'time', header: 'Time', accessor: row => row.time, dataType: 'time' },
      { id: 'active', header: 'Active', accessor: row => row.active },
    ];
    await exportDataGridXlsx({ columns: fields, rows: records, fileName: 'styled', sheetName: "'Sales/October'" });
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(reader.result as ArrayBuffer); reader.onerror = reject; reader.readAsArrayBuffer(blob);
    });
    const files = unzipSync(new Uint8Array(bytes));
    const sheet = new DOMParser().parseFromString(strFromU8(files['xl/worksheets/sheet1.xml']), 'application/xml');
    const cell = (reference: string) => sheet.querySelector(`c[r="${reference}"]`)!;
    expect(sheet.querySelector('parsererror')).toBeNull();
    expect(sheet.querySelector('pane')?.getAttribute('state')).toBe('frozen');
    expect(sheet.querySelector('pane')?.getAttribute('topLeftCell')).toBe('A2');
    expect(sheet.querySelector('autoFilter')?.getAttribute('ref')).toBe('A1:E3');
    expect(cell('A1').textContent).toBe('Reference');
    expect(cell('B1').textContent).toBe('Amount (USD)');
    expect(cell('A2').getAttribute('t')).toBe('inlineStr');
    expect(cell('A2').textContent).toBe('=1+1');
    expect(cell('A3').textContent).toBe('00123');
    expect(cell('B2').textContent).toBe('1234.5');
    expect(cell('B3').getAttribute('t')).toBe('inlineStr');
    expect(cell('B3').textContent).toBe('9007199254740993');
    expect(cell('C2').textContent).toBe('59');
    expect(cell('C3').textContent).toBe('61');
    expect(cell('D2').textContent).toBe('0.5625');
    expect(cell('E2').getAttribute('t')).toBe('b');
    expect(cell('A2').getAttribute('s')).not.toBe(cell('A3').getAttribute('s'));
    const styles = strFromU8(files['xl/styles.xml']);
    expect(styles).toContain('FF253047');
    expect(styles).toContain('FFF4F6FA');
    expect(styles).toContain('formatCode="$#,##0.00"');
    expect(styles).toContain('yyyy-mm-dd');
    expect(strFromU8(files['xl/workbook.xml'])).toContain('name="Sales October"');
  });

  it('keeps delimiters, line breaks, quotes, dates and export overrides intact in CSV', () => {
    const fields: DataGridColumn<{ id: string }>[] = [
      { id: 'id', header: createElement('span', null, 'Reference'), accessor: row => row.id, exportValue: row => `Order ${row.id}` },
      { id: 'note', header: 'Note', accessor: () => 'a;"b"\nc' },
      { id: 'date', header: 'Date', accessor: () => new Date('2026-10-03T13:00:00Z') },
    ];
    expect(serializeDataGridCsv(fields, [{ id: '7' }], { csvDelimiter: ';' }))
      .toBe('Reference;Note;Date\r\nOrder 7;"a;""b""\nc";2026-10-03T13:00:00.000Z');
  });

  it('preserves JSON field ids, missing fields and large integers', () => {
    const fields: DataGridColumn<unknown>[] = [
      { id: 'one', header: 'Same', accessor: () => 9007199254740993n },
      { id: 'two', header: 'Same', accessor: () => undefined },
      { id: 'status', header: 'Status', accessor: () => 1, exportValue: () => 'Open' },
    ];
    expect(JSON.parse(serializeDataGridJson(fields, [{}]))).toEqual([{ one: '9007199254740993', two: null, status: 'Open' }]);
  });

  it('adds report context, right-aligned numbers, page numbers and optional fonts', async () => {
    await exportDataGridPdf({ columns, rows, fileName: 'grid', title: 'Quarterly orders',
      pdfFont: { family: 'Report', normal: 'normal-font', bold: 'bold-font' } });
    expect(pdf.text).toHaveBeenCalledWith(['Quarterly orders'], 12, 17);
    expect(pdf.text.mock.calls.some(([text]) => text === '1 row')).toBe(true);
    expect(pdf.text.mock.calls.some(([text, , , options]) => text === '42' && options?.align === 'right')).toBe(true);
    expect(pdf.text.mock.calls.some(([text]) => text === 'Page 1 of 1')).toBe(true);
    expect(pdf.fontFile).toHaveBeenCalledWith('grid-normal.ttf', 'normal-font');
    expect(pdf.font).toHaveBeenCalledWith('grid-bold.ttf', 'Report', 'bold');
  });

  it('keeps a short multiline row together on the next page and repeats its header', async () => {
    const records = Array.from({ length: 25 }, (_, index) => ({ text: index === 24 ? 'last-one\nlast-two\nlast-three' : `row-${index}` }));
    await exportDataGridPdf({ columns: [{ id: 'text', header: 'Description', accessor: row => row.text }], rows: records, fileName: 'pages' });
    const [, , firstY] = pdf.text.mock.calls.find(([value]) => value === 'last-one')!;
    const [, , lastY] = pdf.text.mock.calls.find(([value]) => value === 'last-three')!;
    expect(lastY - firstY).toBe(9);
    expect(pdf.text.mock.calls.filter(([value]) => value === 'Description').length).toBeGreaterThan(1);
  });
  it('keeps all columns and multiline data on printable pages, including an oversized cell', async () => {
    const wide = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, header: `Header ${i}`,
      accessor: () => i === 0 ? Array.from({ length: 200 }, (_, line) => `line-${line}`).join('\n') : `value-${i}` }));
    await exportDataGridPdf({ columns: wide, rows: [{}], fileName: 'wide' });
    for (const [x, y, width, height] of pdf.rect.mock.calls) {
      expect(x).toBeGreaterThanOrEqual(10); expect(y).toBeGreaterThanOrEqual(10);
      expect(x + width).toBeLessThanOrEqual(200.00001); expect(y + height).toBeLessThanOrEqual(287.00001);
    }
    const text = pdf.text.mock.calls.map(([value]) => value);
    for (let i = 0; i < 20; i++) expect(text).toContain(`Header ${i}`);
    for (let i = 1; i < 20; i++) expect(text).toContain(`value-${i}`);
    for (let line = 0; line < 200; line++) expect(text.filter(value => value === `line-${line}`)).toHaveLength(1);
    expect(pdf.addPage).toHaveBeenCalled();
  });
});
