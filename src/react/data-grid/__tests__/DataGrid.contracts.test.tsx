/** Verifies update contracts such as replacing a timestamp renderer while cells remain mounted. */

import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import { createDataGridStore } from '../DataGridStore';
import { copyDataGridCsv, exportDataGridCsv } from '../../../dom/export/csv';
import { exportDataGridJson } from '../../../dom/export/json';
import type { DataGridColumn, DataGridInlineEditor, DataGridLayoutState, DataGridQueryState, DataGridHeaderContextMenuActions, DataGridContextMenuActions } from '../DataGrid.types';


type Row = { id: string; symbol: string; amount: number };
const rows: Row[] = [{ id: 'a', symbol: 'BTC', amount: 5 }, { id: 'b', symbol: 'ETH', amount: 8 }];
const getRowId = (row: Row) => row.id;
const columns: DataGridColumn<Row>[] = [
  { id: 'symbol', header: 'Symbol', accessor: row => row.symbol, dependencies: ['symbol'] },
  { id: 'amount', header: 'Amount', accessor: row => row.amount, dependencies: ['amount'], dataType: 'number' },
];

it('replaces an adaptive timestamp renderer while its React cells are mounted', () => {
  const stamp: DataGridColumn<Row> = {
    id: 'time', header: 'Time', dataType: 'datetime', accessor: () => Date.UTC(2026, 11, 7, 19, 46),
  };
  const props = { rows, getRowId };
  const view = render(<DataGrid {...props} columns={[{ ...stamp, cell: () => <span>Original time</span> }]} />);
  expect(screen.getAllByText('Original time')).toHaveLength(rows.length);
  view.rerender(<DataGrid {...props} columns={[{ ...stamp, cell: () => <strong>Updated time</strong> }]} />);
  expect(screen.getAllByText('Updated time')).toHaveLength(rows.length);
  view.rerender(<DataGrid {...props} columns={[stamp]} />);
  expect(screen.queryByText('Updated time')).not.toBeInTheDocument();
  expect(view.container.querySelector('.data-grid-adaptive-date-time .is-full')).not.toBeEmptyDOMElement();
});

it('renders the empty hint inside the padded state and removes it when rows arrive', () => {
  const view = render(<DataGrid columns={columns} rows={[]} getRowId={getRowId} emptyContent="No orders." />);
  const state = screen.getByRole('status');
  const hint = state.querySelector(':scope > .app-hint-message');
  expect(hint?.classList.contains('app-hint-message--panel')).toBe(true);
  expect(hint?.querySelector('.app-hint-message__icon')).toHaveAttribute('aria-hidden', 'true');
  expect(hint?.querySelector('.app-hint-message__icon svg')).toBeInTheDocument();
  expect(hint?.querySelector('.app-hint-message__content')).toHaveTextContent('No orders.');
  expect(state).not.toHaveClass('app-hint-message');
  view.rerender(<DataGrid columns={columns} rows={rows} getRowId={getRowId} />);
  expect(state).not.toBeInTheDocument();
});

describe('persistent filter intent', () => {
  it.each(['include', 'exclude'] as const)('retains %s choices through empty data, absence and return', async mode => {
    const layoutState: DataGridLayoutState = { valueFilters: { symbol: { mode, keys: ['string:BTC'] } } };
    const onLayoutStateChange = vi.fn();
    const props = { columns, getRowId, layoutState, onLayoutStateChange };
    const view = render(<DataGrid {...props} rows={rows} />);
    view.rerender(<DataGrid {...props} rows={[]} />);
    view.rerender(<DataGrid {...props} rows={[rows[1]]} />);
    view.rerender(<DataGrid {...props} rows={rows} />);
    expect(screen.queryByText('BTC') !== null).toBe(mode === 'include');
    expect(screen.queryByText('ETH') !== null).toBe(mode === 'exclude');
    fireEvent.click(screen.getByRole('button', { name: 'Filter Symbol' }));
    expect(screen.getByRole('checkbox', { name: /BTC/ })).toHaveAttribute('aria-checked', String(mode === 'include'));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.contextMenu(screen.getByRole('columnheader', { name: /Symbol/ }), { clientX: 10, clientY: 10 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear this column filter' }));
    expect(screen.getByText('BTC')).toBeInTheDocument();
    expect(screen.getByText('ETH')).toBeInTheDocument();
    await waitFor(() => expect(onLayoutStateChange).toHaveBeenLastCalledWith(expect.objectContaining({ valueFilters: {} })));
  });

  it('retains a restored selection before the first records arrive', () => {
    const props = { columns, getRowId, layoutState: { valueFilters: { symbol: { mode: 'include' as const, keys: ['string:BTC'] } } } };
    const view = render(<DataGrid {...props} rows={[]} />);
    view.rerender(<DataGrid {...props} rows={rows} />);
    expect(screen.getByText('BTC')).toBeInTheDocument();
    expect(screen.queryByText('ETH')).not.toBeInTheDocument();
  });

  it('retains choices across live store transactions', async () => {
    const store = createDataGridStore({ getRowId, initialRows: rows });
    render(<DataGrid columns={columns} getRowId={getRowId} store={store}
      layoutState={{ valueFilters: { symbol: { mode: 'include', keys: ['string:BTC'] } } }} />);
    act(() => store.applyTransaction({ update: [{ id: 'a', changes: { symbol: 'LTC' } }] }));
    await waitFor(() => expect(screen.queryByText('BTC')).not.toBeInTheDocument());
    act(() => store.applyTransaction({ update: [{ id: 'a', changes: { symbol: 'BTC' } }] }));
    await waitFor(() => expect(screen.getByText('BTC')).toBeInTheDocument());
    expect(screen.queryByText('ETH')).not.toBeInTheDocument();
  });
});

function renderEditor(overrides: Partial<DataGridInlineEditor<Row>> = {}) {
  const onCommit = vi.fn();
  const onError = vi.fn();
  const editor: DataGridInlineEditor<Row> = { type: 'number', min: 0, max: 10, step: 1, ariaLabel: 'Edit amount', onCommit, onError, ...overrides };
  const editColumns = [{ ...columns[1], editor }];
  const props = { columns: editColumns, getRowId, rowHeightMode: 'fixed' as const, rowHeight: 30 };
  const view = render(<DataGrid {...props} rows={[rows[0]]} />);
  const input = screen.getByRole('spinbutton', { name: 'Edit amount' }) as HTMLInputElement;
  return { view, input, onCommit, onError,
    update: (amount: number) => view.rerender(<DataGrid {...props} rows={[{ ...rows[0], amount }]} />),
    change: (draft: string) => { act(() => input.focus()); fireEvent.change(input, { target: { value: draft } }); },
    blur: () => act(() => input.blur()),
  };
}

describe('inline editor commit contract', () => {
  it('steps a numeric draft with the shared arrows and commits on Enter', () => {
    const editor = renderEditor();
    editor.change('9');
    const up = screen.getByRole('button', { name: 'Increment Edit amount' });
    fireEvent.click(up);
    expect(editor.input).toHaveFocus();
    expect(editor.input).toHaveValue(10);
    expect(up).toBeDisabled();
    expect(editor.onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(editor.input, { key: 'Enter' });
    expect(editor.onCommit).toHaveBeenCalledExactlyOnceWith(rows[0], 10);
  });
  it('does not commit or cancel while an IME composition is active', () => {
    const editor = renderEditor();
    editor.change('6');
    fireEvent.keyDown(editor.input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(editor.input, { key: 'Escape', isComposing: true });
    expect(editor.input).toHaveFocus();
    expect(editor.input).toHaveValue(6);
    expect(editor.onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(editor.input, { key: 'Enter' });
    expect(editor.onCommit).toHaveBeenCalledExactlyOnceWith(rows[0], 6);
  });
  it('commits a valid edit once on Enter without changing row geometry', () => {
    const editor = renderEditor();
    editor.change('9');
    fireEvent.keyDown(editor.input, { key: 'Enter' });
    expect(editor.onCommit).toHaveBeenCalledExactlyOnceWith(rows[0], 9);
    expect(editor.input.closest('.data-grid-row-block')).toHaveStyle({ height: '30px' });
    expect(editor.onError).not.toHaveBeenCalled();
  });

  it.each(['11', '-1', '5.5', ''])('rejects invalid numeric draft %s before commit', draft => {
    const editor = renderEditor();
    editor.change(draft); editor.blur();
    expect(editor.onCommit).not.toHaveBeenCalled();
    expect(editor.input).toHaveValue(5);
    expect(editor.input).toHaveAttribute('aria-invalid', 'true');
    expect(editor.input).not.toHaveAttribute('title');
    expect(editor.input.getAttribute('aria-description')).toBeTruthy();
    expect(editor.onError).toHaveBeenCalledOnce();
  });

  it('shows an invalid edit in the themed tooltip', async () => {
    const editor = renderEditor();
    editor.change('11'); editor.blur();
    const description = editor.input.getAttribute('aria-description');
    expect(description).toBeTruthy();
    fireEvent.pointerMove(editor.input, { pointerType: 'mouse' });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveAttribute('data-variant', 'validation');
    expect(alert).toHaveTextContent(description!);
    expect(editor.input).toHaveAttribute('aria-describedby', alert.id);
  });

  it('validates parsed numbers and steps relative to a nonzero minimum', () => {
    const editor = renderEditor({ min: 0.05, max: 10, step: 0.1, parse: draft => Number(draft) });
    editor.change('0.25'); editor.blur();
    expect(editor.onCommit).toHaveBeenLastCalledWith(rows[0], 0.25);
    editor.change('0.2'); editor.blur();
    expect(editor.onCommit).toHaveBeenCalledOnce();
    expect(editor.onError).toHaveBeenCalledOnce();
  });

  it('does not allow a custom parser to bypass the numeric limits', () => {
    const editor = renderEditor({ parse: () => 20 });
    editor.change('6'); editor.blur();
    expect(editor.onCommit).not.toHaveBeenCalled();
    expect(editor.onError).toHaveBeenCalledOnce();
  });

  it('does not overwrite a live update when focus leaves an unchanged draft', () => {
    const editor = renderEditor();
    act(() => editor.input.focus());
    editor.update(7);
    expect(editor.input).toHaveValue(5);
    editor.blur();
    expect(editor.input).toHaveValue(7);
    expect(editor.onCommit).not.toHaveBeenCalled();
    expect(editor.onError).not.toHaveBeenCalled();
  });

  it('rejects an edited draft if its original cell value changed', () => {
    const editor = renderEditor();
    editor.change('6'); editor.update(7); editor.blur();
    expect(editor.input).toHaveValue(7);
    expect(editor.onCommit).not.toHaveBeenCalled();
    expect(editor.onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Value changed') }), expect.objectContaining({ value: 7 }));
    editor.change('8'); editor.blur();
    expect(editor.input).not.toHaveAttribute('aria-invalid');
    expect(editor.onCommit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ amount: 7 }), 8);
  });

  it('does not commit a draft changed back to its original text or cancelled with Escape', () => {
    const editor = renderEditor();
    editor.change('6'); fireEvent.change(editor.input, { target: { value: '5' } }); editor.blur();
    editor.change('9'); fireEvent.keyDown(editor.input, { key: 'Escape' });
    expect(editor.input).toHaveValue(5);
    expect(editor.onCommit).not.toHaveBeenCalled();
    expect(editor.onError).not.toHaveBeenCalled();
  });

  it.each(['parser', 'callback', 'refusal'] as const)('restores the value and reports a %s failure', kind => {
    const failure = new Error('Rejected by application');
    const editor = renderEditor(kind === 'parser' ? { parse: () => { throw failure; } }
      : { onCommit: kind === 'callback' ? () => { throw failure; } : () => false });
    editor.change('6'); editor.blur();
    expect(editor.input).toHaveValue(5);
    expect(editor.input).toHaveAttribute('aria-invalid', 'true');
    expect(editor.onError).toHaveBeenCalledOnce();
  });

  it('blocks repeat commits while awaiting acceptance and restores the latest value on rejection', async () => {
    let reject!: (error: unknown) => void;
    const onCommit = vi.fn(() => new Promise<void>((_, fail) => { reject = fail; }));
    const editor = renderEditor({ onCommit });
    editor.change('6'); editor.blur();
    expect(editor.input).toBeDisabled();
    expect(editor.input).toHaveAttribute('aria-busy', 'true');
    fireEvent.blur(editor.input);
    editor.update(7);
    await act(async () => reject(new Error('Server refused the edit')));
    expect(onCommit).toHaveBeenCalledOnce();
    expect(editor.input).toBeEnabled();
    expect(editor.input).toHaveValue(7);
    expect(editor.onError).toHaveBeenCalledOnce();
  });

  it('ignores late commit failures after the row is unmounted', async () => {
    let reject!: (error: unknown) => void;
    const editor = renderEditor({ onCommit: () => new Promise<void>((_, fail) => { reject = fail; }) });
    editor.change('6'); editor.blur(); editor.view.unmount();
    await act(async () => reject(new Error('Late failure')));
    expect(editor.onError).not.toHaveBeenCalled();
  });
});

describe('combined grid contracts', () => {
  it('combines caller filters with header filters and refreshes them on live updates', async () => {
    const store = createDataGridStore({ getRowId, initialRows: rows });
    const props = { columns, getRowId, store, columnFilters: [{ id: 'symbol', value: 'BTC' }] };
    const view = render(<DataGrid {...props} />);
    expect(screen.getByText('BTC')).toBeInTheDocument();
    expect(screen.queryByText('ETH')).not.toBeInTheDocument();
    view.rerender(<DataGrid {...props} layoutState={{ valueFilters: { symbol: { mode: 'exclude', keys: ['string:BTC'] } } }} />);
    expect(screen.queryByText('BTC')).not.toBeInTheDocument();
    expect(screen.queryByText('ETH')).not.toBeInTheDocument();
    view.rerender(<DataGrid {...props} layoutState={{ valueFilters: {} }} />);
    act(() => store.applyTransaction({ update: [{ id: 'a', changes: { symbol: 'LTC' } }] }));
    await waitFor(() => expect(screen.queryByText('BTC')).not.toBeInTheDocument());
    act(() => store.applyTransaction({ update: [{ id: 'b', changes: { symbol: 'BTC' } }] }));
    await waitFor(() => expect(screen.getByText('BTC')).toBeInTheDocument());
    expect(screen.getByText('8')).toBeInTheDocument();
  });

  it('hands selection back to the grid at the accepted row', () => {
    const props = { columns, getRowId, rows, selectionMode: 'single' as const };
    const { rerender } = render(<DataGrid {...props} selectedRowIds={new Set(['b'])} />);
    fireEvent.click(screen.getByText('BTC'));
    rerender(<DataGrid {...props} />);
    expect(screen.getByText('ETH').closest('[role="row"]')).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByText('BTC'));
    expect(screen.getByText('BTC').closest('[role="row"]')).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the selection anchor while extending and shrinking a range', () => {
    const data = Array.from({ length: 4 }, (_, i) => ({ id: String(i), symbol: `Symbol ${i}`, amount: i }));
    render(<DataGrid columns={columns} getRowId={getRowId} rows={data} selectionMode="multiple" />);
    const dataRows = screen.getAllByRole('row').slice(1);
    fireEvent.click(dataRows[0]); fireEvent.click(dataRows[2], { shiftKey: true }); fireEvent.click(dataRows[3], { shiftKey: true });
    expect(dataRows.map(row => row.getAttribute('aria-selected'))).toEqual(['true', 'true', 'true', 'true']);
    fireEvent.click(dataRows[1], { shiftKey: true });
    expect(dataRows.map(row => row.getAttribute('aria-selected'))).toEqual(['true', 'true', 'false', 'false']);
  });

  it('exports selected loaded rows even when filters hide them, using their latest values', async () => {
    const clipboard = vi.fn().mockResolvedValue(undefined);
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clipboard } });
    const store = createDataGridStore({ getRowId, initialRows: rows });
    let actions!: DataGridHeaderContextMenuActions;
    const capture = (_: unknown, value: DataGridHeaderContextMenuActions) => { actions = value; return []; };
    try {
      render(<DataGrid columns={columns} getRowId={getRowId} store={store} globalFilter="BTC"
        selectedRowIds={new Set(['a', 'b'])} selectionMode="multiple"
        exportOptions={{ scope: 'selected', exporters: { clipboard: copyDataGridCsv } }} getHeaderContextMenuItems={capture} />);
      fireEvent.contextMenu(screen.getByRole('columnheader', { name: /Symbol/ }), { clientX: 10, clientY: 10 });
      act(() => store.applyTransaction({ update: [{ id: 'b', changes: { amount: 9 } }] }));
      await act(async () => actions.export('clipboard'));
      expect(clipboard).toHaveBeenCalledWith('Symbol,Amount\r\nBTC,5\r\nETH,9');
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('requires a registered exporter for every file and clipboard format', async () => {
    let actions!: DataGridHeaderContextMenuActions;
    const onError = vi.fn();
    const formats = ['csv', 'json', 'clipboard', 'xlsx', 'pdf'] as const;
    render(<DataGrid columns={columns} rows={rows} getRowId={getRowId}
      exportOptions={{ formats, onError }}
      getHeaderContextMenuItems={(_, value) => { actions = value; return []; }} />);
    fireEvent.contextMenu(screen.getAllByRole('columnheader')[0]);
    expect(screen.queryByRole('menuitem', { name: 'Export', exact: true })).toBeNull();
    for (const format of formats) {
      await actions.export(format);
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining(format) }), format);
    }
  });

  it.each([true, false])('exports chosen column values with configurable CSV encoding (%s)', async csvBom => {
    let actions!: DataGridHeaderContextMenuActions;
    let blob!: Blob;
    const createURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const revokeURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: (value: Blob) => { blob = value; return 'blob:test'; } });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      render(<DataGrid columns={[
        { ...columns[0], exportHeader: 'Asset', exportValue: row => `Market ${row.symbol}` },
        { ...columns[1], exportable: false },
      ]} rows={[rows[0]]} getRowId={getRowId} exportOptions={{ csvBom, exporters: { csv: exportDataGridCsv } }}
        getHeaderContextMenuItems={(_, value) => { actions = value; return []; }} />);
      fireEvent.contextMenu(screen.getAllByRole('columnheader')[0]);
      await act(async () => actions.export('csv'));
      const buffer = await new Promise<ArrayBuffer>(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as ArrayBuffer); reader.readAsArrayBuffer(blob); });
      const bytes = new Uint8Array(buffer);
      expect(Array.from(bytes.slice(0, 3))).toEqual(csvBom ? [239, 187, 191] : [65, 115, 115]);
      expect(new TextDecoder().decode(bytes)).toBe('Asset\r\nMarket BTC');
      expect(blob.type).toBe('text/csv;charset=utf-8');
    } finally {
      click.mockRestore();
      if (createURL) Object.defineProperty(URL, 'createObjectURL', createURL); else Reflect.deleteProperty(URL, 'createObjectURL');
      if (revokeURL) Object.defineProperty(URL, 'revokeObjectURL', revokeURL); else Reflect.deleteProperty(URL, 'revokeObjectURL');
    }
  });

  it('does not overwrite JSON fields when display headers match', async () => {
    let actions!: DataGridHeaderContextMenuActions;
    let blob!: Blob;
    const createURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const revokeURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: (value: Blob) => { blob = value; return 'blob:test'; } });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      render(<DataGrid columns={columns.map(column => ({ ...column, header: 'Same' }))} rows={[rows[0]]} getRowId={getRowId}
        exportOptions={{ exporters: { json: exportDataGridJson } }}
        getHeaderContextMenuItems={(_, value) => { actions = value; return []; }} />);
      fireEvent.contextMenu(screen.getAllByRole('columnheader')[0], { clientX: 10, clientY: 10 });
      await act(async () => actions.export('json'));
      const text = await new Promise<string>(resolve => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(blob); });
      expect(JSON.parse(text)).toEqual([{ symbol: 'BTC', amount: 5 }]);
    } finally {
      click.mockRestore();
      if (createURL) Object.defineProperty(URL, 'createObjectURL', createURL); else Reflect.deleteProperty(URL, 'createObjectURL');
      if (revokeURL) Object.defineProperty(URL, 'revokeObjectURL', revokeURL); else Reflect.deleteProperty(URL, 'revokeObjectURL');
    }
  });

  it('copies values from the store at action time when an open menu outlives a live update', async () => {
    let actions!: DataGridContextMenuActions<Row>;
    const clipboard = vi.fn().mockResolvedValue(undefined);
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clipboard } });
    try {
      const store = createDataGridStore({ getRowId, initialRows: rows });
      render(<DataGrid columns={columns} store={store} getRowId={getRowId}
        getCellContextMenuItems={(_, value) => { actions = value; return []; }} />);
      fireEvent.contextMenu(screen.getByRole('cell', { name: '5' }), { clientX: 10, clientY: 10 });
      act(() => store.applyTransaction({ update: [{ id: 'a', changes: { amount: 17 } }] }));
      await actions.copyCell();
      expect(clipboard).toHaveBeenLastCalledWith('17');
      await actions.copyRow();
      expect(clipboard).toHaveBeenLastCalledWith('BTC\t17');
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original); else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('rejects duplicate column and raw row identities before rendering ambiguous content', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => render(<DataGrid columns={[columns[0], columns[0]]} rows={rows} getRowId={getRowId} />)).toThrow(/column IDs must be unique/);
      expect(() => render(<DataGrid columns={columns} rows={[rows[0], rows[0]]} getRowId={getRowId} />)).toThrow(/Duplicate DataGrid row ID/);
    } finally { consoleError.mockRestore(); }
  });

  it('keeps mandatory columns visible and ignores invalid saved widths', () => {
    const view = render(<DataGrid columns={[{ ...columns[0], hideable: false, minSize: 60, maxSize: 200, grow: 0 }, columns[1]]}
      rows={rows} getRowId={getRowId} layoutState={{ hiddenColumnIds: ['symbol'], columnWidths: { symbol: Number.NaN } }} />);
    expect(screen.getByRole('columnheader', { name: /Symbol/ })).toBeInTheDocument();
    expect(view.container.querySelector('.data-grid')?.getAttribute('style')).not.toContain('NaN');
    view.rerender(<DataGrid columns={columns} rows={rows} getRowId={getRowId}
      layoutState={{ hiddenColumnIds: ['symbol'] }} />);
    expect(screen.queryByRole('columnheader', { name: /Symbol/ })).not.toBeInTheDocument();
    view.rerender(<DataGrid columns={[{ ...columns[0], hideable: false }, columns[1]]} rows={rows} getRowId={getRowId}
      layoutState={{ hiddenColumnIds: ['symbol'] }} />);
    expect(screen.getByRole('columnheader', { name: /Symbol/ })).toBeInTheDocument();
  });

  it('keeps row, detail and group identities separate even for collision-shaped IDs', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(<DataGrid columns={columns} getRowId={getRowId} rows={[
        { ...rows[0], id: 'a' }, { ...rows[1], id: 'a:detail' }, { ...rows[1], id: 'group:/G' },
      ]} grouping={{ getPath: () => [{ id: 'G', label: 'Group' }] }} expandedRowIds={new Set(['a'])} renderDetail={() => <div>Detail text</div>} />);
      expect(screen.getByText('Detail text')).toBeInTheDocument();
      expect(screen.getAllByText('ETH')).toHaveLength(2);
      expect(consoleError.mock.calls.flat().join(' ')).not.toContain('same key');
    } finally { consoleError.mockRestore(); }
  });
});

describe('remote summary queries', () => {
  it('emits source columns and total/group scopes, and reissues changed calculations', async () => {
    const onQueryChange = vi.fn<(query: DataGridQueryState) => void>();
    const props = { columns, rows, getRowId, onQueryChange, remoteOperations: true, requestLimit: false as const };
    const total = { id: 'shared', columnId: 'symbol', valueColumnId: 'amount', summaryType: 'sum' as const };
    const view = render(<DataGrid {...props} summaries={{ totalItems: [total], groupItems: [total], remoteValues: { shared: 13 } }} />);
    await waitFor(() => expect(onQueryChange).toHaveBeenCalledOnce());
    expect(onQueryChange.mock.calls[0][0].summaries).toEqual([
      { ...total, scope: 'total' }, { ...total, scope: 'group' },
    ]);
    expect(within(screen.getByRole('row', { name: 'Totals' })).getByText('13')).toBeInTheDocument();
    view.rerender(<DataGrid {...props} summaries={{ totalItems: [{ ...total, valueColumnId: undefined }] }} />);
    await waitFor(() => expect(onQueryChange).toHaveBeenCalledTimes(2));
    expect(onQueryChange.mock.calls[1][0].summaries).toEqual([{ ...total, valueColumnId: 'symbol', scope: 'total' }]);
  });
});

describe('core action contracts', () => {
  it('reports one sort change per action under StrictMode', () => {
    const onSortChange = vi.fn();
    render(<React.StrictMode><DataGrid columns={columns} getRowId={getRowId} rows={rows} onSortChange={onSortChange} /></React.StrictMode>);
    fireEvent.click(screen.getByRole('button', { name: 'Amount' }));
    expect(onSortChange).toHaveBeenCalledTimes(1);
  });

  it('exports and copies selected rows in on-screen order, then filtered-out selections', async () => {
    const clipboard = vi.fn().mockResolvedValue(undefined);
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clipboard } });
    const ordered: Row[] = [...rows, { id: 'c', symbol: 'SOL', amount: 1 }];
    let actions!: DataGridHeaderContextMenuActions;
    let rowActions!: DataGridContextMenuActions<Row>;
    try {
      render(<DataGrid columns={columns} getRowId={getRowId} rows={ordered} initialSort={[{ id: 'amount', desc: true }]}
        columnFilters={[{ id: 'symbol', value: ['ETH', 'SOL'] }]} selectedRowIds={new Set(['a', 'b', 'c'])} selectionMode="multiple"
        exportOptions={{ scope: 'selected', exporters: { clipboard: copyDataGridCsv } }}
        getHeaderContextMenuItems={(_, value) => { actions = value; return []; }}
        getRowContextMenuItems={(_, __, value) => { rowActions = value; return []; }} />);
      fireEvent.contextMenu(screen.getByRole('columnheader', { name: /Symbol/ }), { clientX: 10, clientY: 10 });
      await act(async () => actions.export('clipboard'));
      expect(clipboard).toHaveBeenLastCalledWith('Symbol,Amount\r\nETH,8\r\nSOL,1\r\nBTC,5');
      fireEvent.contextMenu(screen.getByText('SOL'), { clientX: 10, clientY: 10 });
      await act(async () => rowActions.copySelectedRows());
      expect(clipboard).toHaveBeenLastCalledWith('Symbol\tAmount\r\nETH\t8\r\nSOL\t1\r\nBTC\t5');
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('auto-sizes columns from displayed text rather than raw values', () => {
    type Timed = { id: string; at: Date };
    const timed: DataGridColumn<Timed>[] = [{ id: 'at', header: 'At', accessor: row => row.at, dataType: 'datetime', maxSize: 2000 }];
    const onLayoutStateChange = vi.fn();
    let actions!: DataGridHeaderContextMenuActions;
    vi.useFakeTimers();
    try {
      render(<DataGrid columns={timed} getRowId={row => row.id} rows={[{ id: 'a', at: new Date(Date.UTC(2026, 9, 5, 12)) }]}
        onLayoutStateChange={onLayoutStateChange} getHeaderContextMenuItems={(_, value) => { actions = value; return []; }} />);
      fireEvent.contextMenu(screen.getByRole('columnheader', { name: /At/ }), { clientX: 10, clientY: 10 });
      act(() => actions.autoSizeColumn());
      act(() => { vi.runOnlyPendingTimers(); });
      const width = onLayoutStateChange.mock.lastCall?.[0].columnWidths.at as number;
      // String(Date) is ~60 characters; the formatted date-time is far shorter.
      expect(width).toBeGreaterThan(24);
      expect(width).toBeLessThan(String(new Date()).length * 7 + 24);
    } finally {
      vi.useRealTimers();
    }
  });
});
