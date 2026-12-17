/** Checks that data grid optimization retains key identity across data-only changes and invalidates on reordering. */

import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyDataGridCsv } from '../../../dom/export/csv';
import { DataGrid } from '../DataGrid';
import { DataGridFilterPopup } from '../DataGridFilterPopup';
import { createDataGridStore } from '../DataGridStore';
import type { DataGridColumn } from '../DataGrid.types';

interface TestRow { id: string; group: string; price: number }
const makeRows = (count: number): TestRow[] => Array.from({ length: count }, (_, i) => ({ id: `row-${i}`, group: i < count / 2 ? 'A' : 'B', price: i }));
const getRowId = (row: TestRow) => row.id;
const columns: DataGridColumn<TestRow>[] = [
  { id: 'id', header: 'ID', accessor: (row) => row.id, dataType: 'text', dependencies: ['id'] },
  { id: 'price', header: 'Price', accessor: (row) => row.price, dataType: 'number', dependencies: ['price'] },
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function () { return this.classList?.contains('data-grid-scroll') ? 300 : 28; });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800);
  HTMLElement.prototype.scrollTo = function (options: ScrollToOptions) {
    this.scrollTop = options.top ?? this.scrollTop;
    this.scrollLeft = options.left ?? this.scrollLeft;
  };
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('DataGrid optimization regressions with real virtualization', () => {
  it('retains key identity across data-only changes and invalidates on reordering', () => {
    const rows = makeRows(10_000);
    const view = render(<DataGrid columns={columns} rows={rows} getRowId={getRowId} rowHeightMode="fixed" />);
    const first = view.container.querySelector('[data-grid-navigation-key="row:row-0"]')!;
    const body = first.parentElement!;
    expect(screen.getAllByRole('row').length).toBeLessThan(30);
    view.rerender(<DataGrid columns={columns} rows={rows.map((row) => ({ ...row, price: row.price + 1 }))} getRowId={getRowId} rowHeightMode="fixed" />);
    expect(body.firstElementChild).toBe(first);
    expect(first).toHaveTextContent("1");
    view.rerender(<DataGrid columns={columns} rows={[...rows].reverse()} getRowId={getRowId} rowHeightMode="fixed" />);
    expect(body.firstElementChild).toHaveAttribute('data-grid-navigation-key','row:row-9999');
    expect(first.isConnected).toBe(false);
  });

  it('reuses group membership on expansion and updates live group membership and totals', () => {
    const store = createDataGridStore({ getRowId, initialRows: makeRows(1_000) });
    const getPath = vi.fn((row: TestRow) => [{ id: row.group, label: row.group }]);
    render(<DataGrid columns={columns} store={store} getRowId={getRowId} grouping={{ getPath }}
      summaries={{ totalItems: [{ columnId: 'price', summaryType: 'sum' }] }} />);
    expect(getPath).toHaveBeenCalledTimes(1_000);
    fireEvent.click(screen.getByRole('button', { name: 'A 500' }));
    expect(getPath).toHaveBeenCalledTimes(1_000);
    fireEvent.click(screen.getByRole('button', { name: 'A 500' }));
    expect(getPath).toHaveBeenCalledTimes(1_000);
    act(() => {
      store.applyTransaction({ update: [{ id: 'row-0', changes: { group: 'B', price: 100 } }] });
      vi.runAllTimers();
    });
    expect(screen.getByRole('button', { name: 'B 501' })).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: 'Totals' })).getByText('499,600')).toBeInTheDocument();
  });

  it('updates totals without rebuilding the table model or an unrelated open index', () => {
    const store = createDataGridStore({ getRowId, initialRows: makeRows(1_000) });
    const identify = vi.fn(getRowId);
    const filterValue = vi.fn((row: TestRow) => row.id);
    const definition = [{ ...columns[0], filterValue }, columns[1]];
    render(<DataGrid columns={definition} store={store} getRowId={identify}
      summaries={{ totalItems: [{ columnId: 'price', summaryType: 'sum' }] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter ID' }));
    identify.mockClear(); filterValue.mockClear();
    act(() => {
      store.applyTransaction({ update: [{ id: 'row-999', changes: { price: 0 } }] });
      vi.runAllTimers();
    });
    expect(identify).not.toHaveBeenCalled();
    expect(filterValue).not.toHaveBeenCalled();
    expect(within(screen.getByRole('row', { name: 'Totals' })).getByText('498,501')).toBeInTheDocument();
  });

  it('updates open value indexes on unsorted store edits', () => {
    const store = createDataGridStore({ getRowId, initialRows: makeRows(4) });
    render(<DataGrid columns={columns} store={store} getRowId={getRowId} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter Price' }));
    act(() => {
      store.applyTransaction({ update: [{ id: 'row-3', changes: { price: 22 } }] });
      vi.runAllTimers();
    });
    expect(screen.getByRole('checkbox', { name: '22 (1)' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: '3 (1)' })).not.toBeInTheDocument();
  });

  it('reuses the cell presentation and translated label in value filters', () => {
    const translatedColumns: DataGridColumn<TestRow>[] = [{
      id: 'group',
      header: 'Group',
      accessor: (row) => row.group,
      filterLabel: ({ value }) => value === 'A' ? 'Active' : 'Blocked',
      cell: ({ value }) => <span className="translated-state">{value === 'A' ? 'Active' : 'Blocked'}</span>,
    }];
    render(<DataGrid columns={translatedColumns} rows={makeRows(4)} getRowId={getRowId} />);

    fireEvent.click(screen.getByRole('button', { name: 'Filter Group' }));

    expect(screen.getByRole('checkbox', { name: 'Active (2)' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Blocked (2)' })).toBeInTheDocument();
    expect(screen.queryByText('A')).not.toBeInTheDocument();
    expect(screen.getAllByText('Active').some((node) => node.classList.contains('translated-state'))).toBe(true);
  });

  it('invalidates unmeasured offsets when automatic-height estimates change', () => {
    const rows = makeRows(1000);
    const view = render(<DataGrid columns={columns} rows={rows} getRowId={getRowId} rowHeight={30} />);
    const body = view.container.querySelector<HTMLElement>('.data-grid-body')!;
    expect(body.style.height).toBe('30000px');
    view.rerender(<DataGrid columns={columns} rows={rows} getRowId={getRowId} rowHeight={45} />);
    expect(body.style.height).toBe('45000px');
    expect((body.children[1] as HTMLElement).style.transform).toBe('translateY(45px)');
  });

  it('does not lose a pending summary update when callback identities change', () => {
    const store = createDataGridStore({ getRowId, initialRows: makeRows(4) });
    const view = render(<DataGrid columns={columns} store={store} getRowId={getRowId}
      summaries={{ totalItems: [{ columnId: 'price', summaryType: 'sum' }] }} />);
    act(() => store.applyTransaction({ update: [{ id: 'row-3', changes: { price: 100 } }] }));
    view.rerender(<DataGrid columns={columns} store={store} getRowId={getRowId}
      summaries={{ totalItems: [{ columnId: 'price', summaryType: 'sum' }] }} />);
    act(() => vi.runAllTimers());
    expect(within(screen.getByRole('row', { name: 'Totals' })).getByText('103')).toBeInTheDocument();
  });

  it('exports current remote-sorted records without rebuilding the local view', async () => {
    const store = createDataGridStore({ getRowId, initialRows: makeRows(4) });
    const identify = vi.fn(getRowId);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    let exportNow: () => Promise<void>;
    const view = render(<DataGrid columns={columns} store={store} getRowId={identify}
      remoteOperations={{ sorting: true }} initialSort={[{ id: 'price', desc: true }]}
      exportOptions={{ exporters: { clipboard: copyDataGridCsv } }}
      getHeaderContextMenuItems={(_context, actions) => {
        exportNow = () => actions.export('clipboard');
        return [];
      }} />);
    identify.mockClear();
    act(() => {
      store.applyTransaction({ update: [{ id: 'row-3', changes: { price: 100 } }] });
      vi.runAllTimers();
    });
    expect(identify).not.toHaveBeenCalled();
    fireEvent.contextMenu(view.container.querySelector('[role="columnheader"]')!);
    await act(async () => { await exportNow(); });
    expect(writeText).toHaveBeenCalledWith('ID,Price\r\nrow-0,0\r\nrow-1,1\r\nrow-2,2\r\nrow-3,100');
  });

  it('windows a large popup and keeps every value reachable by keyboard and search', () => {
    const options = Array.from({ length: 10_000 }, (_, i) => ({ key: String(i), label: `Value ${i}`, count: 1 }));
    const onToggle = vi.fn();
    render(<DataGridFilterPopup anchorRect={new DOMRect(0, 0, 100, 30)} columnId="value" columnLabel="Value"
      options={options} dataType="text" onToggle={onToggle} onToggleAll={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getAllByRole('checkbox').length).toBeLessThan(30);
    act(() => screen.getByRole('checkbox', { name: 'Select all' }).focus());
    for (let i = 0; i < 25; i++) fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toHaveAccessibleName('Value 24 (1)');
    fireEvent.click(document.activeElement!);
    expect(onToggle).toHaveBeenCalledWith('24', false);
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toHaveAccessibleName('Value 23 (1)');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search Value values' }), { target: { value: 'Value 9999' } });
    expect(screen.getByRole('checkbox', { name: 'Value 9999 (1)' })).toBeInTheDocument();
  });

  it('preserves focused option identity through reordering and scrolling', () => {
    const options = Array.from({ length: 1_000 }, (_, i) => ({ key: String(i), label: `Value ${i}`, count: 1 }));
    const props = { anchorRect: new DOMRect(0, 0, 100, 30), columnId: 'value', columnLabel: 'Value',
      dataType: 'text' as const, onToggle: vi.fn(), onToggleAll: vi.fn(), onClose: vi.fn() };
    const rendered = render(<DataGridFilterPopup {...props} options={options} />);
    const input = screen.getByRole('checkbox', { name: 'Value 2 (1)' });
    act(() => input.focus());
    rendered.rerender(<DataGridFilterPopup {...props} options={[{ key: 'new', label: 'A new value', count: 1 }, ...options]} />);
    const view = screen.getByRole('dialog');
    // Use a parent rerender to simulate a newly inserted distinct value.
    // The option remains mounted by its stable key even outside the visible range.
    const viewport = view.querySelector<HTMLElement>('.data-grid-filter-scroll > div')!;
    viewport.scrollTop = 5000;
    fireEvent.scroll(viewport);
    expect(document.activeElement).toBe(input);
    expect(input).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox').length).toBeLessThan(30);
  });

  it('cancels pending auxiliary refreshes and unsubscribes on unmount', () => {
    const store = createDataGridStore({ getRowId, initialRows: makeRows(100) });
    const subscribe = store.subscribeMutations;
    const detached = vi.fn();
    vi.spyOn(store, 'subscribeMutations').mockImplementation((listener) => {
      const cleanup = subscribe(listener);
      return () => { cleanup(); detached(); };
    });
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    const view = render(<DataGrid columns={columns} store={store} getRowId={getRowId}
      summaries={{ totalItems: [{ columnId: 'price', summaryType: 'sum' }] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter Price' }));
    act(() => store.applyTransaction({ update: [{ id: 'row-99', changes: { price: 100 } }] }));
    view.unmount();
    expect(detached).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalled();
    act(() => vi.runAllTimers());
  });
});
