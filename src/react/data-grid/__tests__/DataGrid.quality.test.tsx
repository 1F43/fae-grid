/** Checks that row styling and expanded details can change without rebuilding unrelated rows. */

import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import { createDataGridStore } from '../DataGridStore';

type RecordRow = { id: string; value: number; ready: boolean };
const getRowId = (row: RecordRow) => row.id;
const columns = [{ id: 'value', header: 'Value', accessor: (row: RecordRow) => row.value }];
const rows = Array.from({ length: 1000 }, (_, value) => ({ id: String(value), value, ready: true }));

// Real TanStack virtualization, with deterministic viewport dimensions in jsdom.
beforeEach(() => {
  vi.useFakeTimers();
  for (const property of ['offsetWidth', 'clientWidth'] as const) vi.spyOn(HTMLElement.prototype, property, 'get').mockReturnValue(800);
  for (const property of ['offsetHeight', 'clientHeight'] as const) vi.spyOn(HTMLElement.prototype, property, 'get').mockReturnValue(300);
  vi.stubGlobal('scrollTo', vi.fn());
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: function (options: ScrollToOptions) {
    this.scrollTop = options.top ?? this.scrollTop;
    this.scrollLeft = options.left ?? this.scrollLeft;
  } });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('DataGrid subscription and accessibility contracts', () => {
  it('updates row styling, capabilities and expanded details without rebuilding unrelated rows', () => {
    const identify = vi.fn(getRowId);
    const store = createDataGridStore({ getRowId, initialRows: rows });
    const cell = vi.fn(({ value }: { value: unknown }) => String(value));
    const renderDetail = vi.fn(({ row }: { row: RecordRow }) => <span>Detail {row.value}</span>);
    const view = render(<DataGrid columns={[{ ...columns[0], cell }]} store={store} getRowId={identify} rowHeightMode="fixed"
      expandedRowIds={new Set(['0'])} renderDetail={renderDetail} getRowClassName={row => row.ready ? 'ready' : 'blocked'}
      getRowCanExpand={row => row.ready} getRowDraggable={row => row.ready} />);
    identify.mockClear(); cell.mockClear(); renderDetail.mockClear();
    act(() => { store.applyTransaction({ update: [{ id: '0', changes: { value: 42, ready: false } }] }); });
    const row = view.container.querySelector('[data-grid-navigation-key="row:0"]')!;
    expect(row).toHaveAttribute('draggable', 'false');
    expect(row.querySelector('.data-grid-row')).toHaveClass('blocked');
    expect(row.querySelector('.data-grid-master-expand')).toBeNull();
    expect(row.querySelector('.data-grid-cell')).toHaveTextContent('42');
    expect(screen.getByText('Detail 42')).toBeInTheDocument();
    expect(identify).not.toHaveBeenCalled();
    expect(cell).toHaveBeenCalledTimes(1);
    expect(renderDetail).toHaveBeenCalledTimes(1);
    act(() => store.applyTransaction({ remove: ['0'] }));
    expect(screen.queryByText('Detail 42')).not.toBeInTheDocument();
  });

  it('indexes headerless rows, detail rows and totals consistently', () => {
    const view = render(<DataGrid columns={columns} rows={rows.slice(0, 2)} getRowId={getRowId} rowHeightMode="fixed"
      showHeader={false} expandedRowIds={new Set(['0'])} renderDetail={() => 'Details'}
      summaries={{ totalItems: [{ columnId: 'value', summaryType: 'sum' }] }} />);
    expect(screen.getByRole('table')).toHaveAttribute('aria-rowcount', '4');
    expect(screen.getAllByRole('row').map(row => row.getAttribute('aria-rowindex'))).toEqual(['1', '2', '3', '4']);
    view.rerender(<DataGrid columns={columns} rows={rows.slice(0, 2)} getRowId={getRowId} selectionMode="single" rowHeightMode="fixed" />);
    expect(screen.getAllByRole('gridcell')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Value' }));
    expect(screen.getByRole('columnheader')).toHaveAttribute('aria-sort', 'descending');
    fireEvent.click(screen.getByRole('button', { name: 'Value' }));
    expect(screen.getByRole('columnheader')).toHaveAttribute('aria-sort', 'ascending');
  });

  it('exposes logical column indices when horizontal virtualization omits columns', () => {
    const wideColumns = Array.from({ length: 30 }, (_, index) => ({ id: `col-${index}`, header: `C${index}`, size: 140, grow: 0, accessor: (row: RecordRow) => row.value }));
    const view = render(<DataGrid columns={wideColumns} rows={rows.slice(0, 1)} getRowId={getRowId} rowHeightMode="fixed" />);
    const viewport = view.container.querySelector<HTMLElement>('.data-grid-scroll')!;
    fireEvent.scroll(viewport, { target: { scrollLeft: 1800 } });
    act(() => vi.runOnlyPendingTimers());
    expect(screen.getByRole('table')).toHaveAttribute('aria-colcount', '30');
    const headers = screen.getAllByRole('columnheader');
    expect(headers.length).toBeLessThan(30);
    expect(Number(headers[0].getAttribute('aria-colindex'))).toBeGreaterThan(1);
    expect(screen.getAllByRole('cell').map(cell => cell.getAttribute('aria-colindex')))
      .toEqual(headers.map(header => header.getAttribute('aria-colindex')));
  });

  it('navigates beyond mounted rows without changing selection or taking editor keys', () => {
    const onSelectionChange = vi.fn();
    const view = render(<DataGrid columns={columns} rows={rows} getRowId={getRowId} rowHeightMode="fixed"
      selectionMode="multiple" onSelectionChange={onSelectionChange} />);
    const first = view.container.querySelector<HTMLElement>('[data-grid-navigation-key="row:0"]')!;
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'End' });
    expect(document.activeElement).toHaveAttribute('data-grid-navigation-key', 'row:999');
    expect(view.container.querySelectorAll('.data-grid-row').length).toBeLessThan(40);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(document.activeElement).toHaveAttribute('data-grid-navigation-key', 'row:998');
    expect(onSelectionChange).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: ' ' });
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    view.rerender(<DataGrid columns={[{ ...columns[0], editor: { type: 'number', ariaLabel: 'Edit value', onCommit: vi.fn() } }]}
      rows={rows.slice(0, 1)} getRowId={getRowId} rowHeightMode="fixed" />);
    const input = screen.getByLabelText('Edit value');
    act(() => input.focus());
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(input);
  });
});
