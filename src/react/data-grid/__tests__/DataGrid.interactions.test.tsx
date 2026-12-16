/** Checks that data grid interactions offers no separator that would resize a non-resizable neighbour. */

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import { getDataGridCellPresentation } from '../DataGridCellPresentation';
import { serializeDataGridCsv } from '../DataGrid.exportValues';
import { formatDataGridSummary, resolveDataGridSummaries } from '../DataGrid.summary';
import { requestRetryAfterMs } from '../requestRetryAfter';
import type { DataGridColumn } from '../DataGrid.types';


type Row = { id: string; a: string; b: number; c: number };
const rows: Row[] = [{ id: 'x', a: 'A', b: 1, c: 2 }, { id: 'y', a: 'B', b: 3, c: 4 }];
const getRowId = (row: Row) => row.id;

describe('DataGrid interaction contracts', () => {
  it('offers no separator that would resize a non-resizable neighbour', () => {
    const view = render(<DataGrid rows={rows} getRowId={getRowId} columns={[
      { id: 'a', header: 'A', accessor: row => row.a },
      { id: 'b', header: 'B', accessor: row => row.b, resizable: false },
      { id: 'c', header: 'C', accessor: row => row.c },
      { id: 'd', header: 'D', accessor: row => row.c },
    ]} />);
    const handles = [...view.container.querySelectorAll('.data-grid-resize-handle')]
      .map(handle => handle.closest<HTMLElement>('[data-column-id]')?.dataset.columnId);
    expect(handles).toEqual(['c']);
    const separators = [...view.container.querySelectorAll('.data-grid-header-cell.has-separator')]
      .map(header => (header as HTMLElement).dataset.columnId);
    expect(separators).toEqual(['a', 'b', 'c']);
  });

  it('updates the resize handle when the adjacent column changes', () => {
    const a: DataGridColumn<Row> = { id: 'a', header: 'A', accessor: row => row.a };
    const b: DataGridColumn<Row> = { id: 'b', header: 'B', accessor: row => row.b };
    const grid = (columns: DataGridColumn<Row>[]) => <DataGrid rows={rows} getRowId={getRowId} columns={columns} />;
    const view = render(grid([a, b]));
    const handle = () => view.container.querySelector('.data-grid-resize-handle');
    expect(handle()).toHaveAccessibleName('Resize A');
    view.rerender(grid([a, { ...b, resizable: false }]));
    expect(handle()).toBeNull();
    view.rerender(grid([a, b]));
    expect(handle()).toHaveAttribute('tabindex', '0');
    view.rerender(grid([a]));
    expect(handle()).toBeNull();
  });

  it('names an inline editor after its column header by default', () => {
    const view = render(<DataGrid columns={[{ id: 'b', header: 'B', accessor: (row: Row) => row.b,
      editor: { type: 'number', onCommit: vi.fn() } }]} rows={rows} getRowId={getRowId} />);
    expect(view.container.querySelector('.data-grid-inline-editor')).toHaveAccessibleName('B');
  });

  it('keeps keyboard focus on the row after Enter or Escape in an inline editor', () => {
    const onCommit = vi.fn();
    const view = render(<DataGrid columns={[{ id: 'b', header: 'B', accessor: (row: Row) => row.b,
      editor: { type: 'number', onCommit } }]} rows={rows} getRowId={getRowId} selectionMode="single" />);
    const input = view.container.querySelector<HTMLInputElement>('.data-grid-inline-editor')!;
    act(() => input.focus());
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit).toHaveBeenCalledWith(rows[0], 7);
    expect(document.activeElement).toBe(input.closest('[data-grid-navigation-key]'));
    act(() => input.focus());
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(document.activeElement).toBe(input.closest('[data-grid-navigation-key]'));
  });

  it('moves focus into the filter popup, lets nested Escape stay nested, and restores focus on close', async () => {
    const view = render(<DataGrid rows={rows} getRowId={getRowId} columns={[{ id: 'a', header: 'A', accessor: (row: Row) => row.a }]} />);
    const button = screen.getByRole('button', { name: 'Filter A' });
    act(() => button.focus());
    fireEvent.click(button);
    const popup = screen.getByRole('dialog', { name: 'Filter A' });
    expect(popup.contains(document.activeElement)).toBe(true);
    const nested = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    nested.preventDefault();
    act(() => { window.dispatchEvent(nested); });
    expect(screen.getByRole('dialog', { name: 'Filter A' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(button);
    view.unmount();
  });

  it('formats Date and epoch values in date and time columns', () => {
    const formatter = new Intl.NumberFormat('en');
    const date = new Date(2026, 9, 5, 12, 30, 15);
    const present = (dataType: 'date' | 'time', value: unknown) => getDataGridCellPresentation(
      { id: 'd', header: 'D', accessor: () => value, dataType } as DataGridColumn<unknown>, value, undefined, 'en', formatter, 'full').text;
    for (const value of [date, date.getTime()]) {
      expect(present('date', value)).not.toContain('GMT');
      expect(present('date', value)).toMatch(/2026/);
      expect(present('time', value)).toMatch(/12:30:15|30:15/);
      expect(present('time', value)).not.toMatch(/2026/);
    }
    expect(present('date', '2026-10-05')).toBe('2026-10-05');
  });

  it('parses Retry-After asctime dates as GMT and header names case-insensitively', () => {
    const now = Date.UTC(1994, 10, 6, 8, 49, 0);
    expect(requestRetryAfterMs({ headers: { 'retry-after': 'Sun Nov  6 08:49:37 1994' } }, now)).toBe(37_000);
    expect(requestRetryAfterMs({ headers: { 'retry-after': 'Sun, 06 Nov 1994 08:49:37 GMT' } }, now)).toBe(37_000);
    expect(requestRetryAfterMs({ headers: { 'RETRY-AFTER': '5' } }, now)).toBe(5_000);
  });

  it('does not formula-protect plain numeric strings in untyped CSV columns', () => {
    const csv = serializeDataGridCsv([{ id: 'p', header: 'P', accessor: (row: { p: string }) => row.p }],
      [{ p: '-1.25' }, { p: '-1+2' }, { p: '=SUM(A1)' }]);
    expect(csv.split('\r\n')).toEqual(['P', '-1.25', `"'-1+2"`, `"'=SUM(A1)"`]);
  });

  it('presents computed sums without binary rounding noise', () => {
    const column: DataGridColumn<{ v: number }> = { id: 'v', header: 'V', accessor: row => row.v, dataType: 'number' };
    const data = [{ v: 0.1 }, { v: 0.2 }];
    const [summary] = resolveDataGridSummaries([{ columnId: 'v', summaryType: 'sum' }], data, new Map([['v', column]]), undefined, undefined, 'en');
    expect(formatDataGridSummary(summary, data, undefined, 'en')).toBe('0.3');
  });
});
