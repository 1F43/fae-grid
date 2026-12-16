/** Checks that data grid performance keeps a 5,000-row dataset virtualized while repeated search changes remain bounded. */

import { act,fireEvent,render,screen } from '@testing-library/react';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import type { DataGridColumn } from '../DataGrid.types';
import { createDataGridStore } from '../DataGridStore';
import { makeRows,type StressRow } from './gridRows';

describe('DataGrid large datasets', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps a 5,000-row dataset virtualized while repeated search changes remain bounded', () => {
    const rows = makeRows(5_000);
    const columns: DataGridColumn<StressRow>[] = [
      { id: 'symbol', header: 'Symbol', accessor: (row) => row.symbol },
      { id: 'price', header: 'Price', accessor: (row) => row.price, dataType: 'number' },
    ];
    const view = render(<DataGrid columns={columns} rows={rows} getRowId={(row) => row.id} globalFilter="" />);

    expect(screen.getAllByRole('row')).toHaveLength(21);
    for (const query of ['SYMBOL', 'SYMBOL-4', 'SYMBOL-49', 'SYMBOL-499', 'SYMBOL-4999']) {
      view.rerender(<DataGrid columns={columns} rows={rows} getRowId={(row) => row.id} globalFilter={query} />);
      act(() => vi.runAllTimers());
      expect(screen.getAllByRole('row').length).toBeLessThanOrEqual(21);
    }
    expect(screen.getByText('SYMBOL-4999')).toBeInTheDocument();
  });

  it('does not build every distinct-value filter index on the live render path', () => {
    const rows = makeRows(5_000);
    const symbolAccessor = vi.fn((row: StressRow) => row.symbol);
    render(<DataGrid
      columns={[
        { id: 'symbol', header: 'Symbol', accessor: symbolAccessor },
        { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, dataType: 'number' },
      ]}
      rows={rows}
      getRowId={(row) => row.id}
    />);

    expect(symbolAccessor.mock.calls.length).toBeLessThan(250);
    expect(screen.getByRole('button', { name: 'Filter Symbol' })).toBeInTheDocument();
  });

  it('commits opt-in inline edits without expanding a fixed-height row', () => {
    const onCommit = vi.fn();
    render(<DataGrid
      columns={[{
        id: 'price',
        header: 'Price',
        accessor: (row: StressRow) => row.price,
        editor: {
          type: 'number',
          step: 0.01,
          ariaLabel: 'Edit price',
          onCommit,
        },
      }]}
      rows={[makeRows(1)[0]]}
      getRowId={(row) => row.id}
      rowHeightMode="fixed"
      rowHeight={30}
    />);

    const input = screen.getByLabelText('Edit price');
    fireEvent.change(input, { target: { value: '42.5' } });
    fireEvent.blur(input);

    expect(onCommit).toHaveBeenCalledWith(expect.objectContaining({ id: 'row-0' }), 42.5);
    expect((input.closest('.data-grid-row-block') as HTMLElement).style.height).toBe('30px');
    expect(input).toHaveClass('data-grid-inline-editor');
  });

  it('does not rerender visible rows when rapid transactions only update offscreen data', () => {
    const rows = makeRows(10_000);
    const store = createDataGridStore({ getRowId: (row: StressRow) => row.id, initialRows: rows });
    const renderCell = vi.fn((row: StressRow) => row.symbol);
    const columns: DataGridColumn<StressRow>[] = [{
      id: 'symbol',
      header: 'Symbol',
      accessor: (row) => row.symbol,
      dependencies: ['symbol'],
      cell: ({ row }) => renderCell(row),
    }];
    render(<DataGrid columns={columns} store={store} getRowId={(row) => row.id} />);
    const initialVisibleRenders = renderCell.mock.calls.length;
    expect(initialVisibleRenders).toBeGreaterThanOrEqual(20);
    expect(initialVisibleRenders).toBeLessThanOrEqual(40);

    act(() => {
      for (let index = 5_000; index < 5_500; index += 1) {
        store.applyTransaction({ update: [{ id: `row-${index}`, changes: { offscreenValue: index * 2 }, changedFields: ['offscreenValue'] }] });
      }
      vi.runAllTimers();
    });
    expect(renderCell).toHaveBeenCalledTimes(initialVisibleRenders);

    act(() => store.applyTransaction({ update: [{ id: 'row-0', changes: { symbol: 'VISIBLE-UPDATED' }, changedFields: ['symbol'] }] }));
    expect(screen.getByText('VISIBLE-UPDATED')).toBeInTheDocument();
    expect(renderCell.mock.calls.length).toBe(initialVisibleRenders + 1);
  });

  it('cancels pending filtered-store refresh work when unmounted', () => {
    const store = createDataGridStore({ getRowId: (row: StressRow) => row.id, initialRows: makeRows(1_000) });
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame');
    const columns: DataGridColumn<StressRow>[] = [{ id: 'symbol', header: 'Symbol', accessor: (row) => row.symbol, dependencies: ['symbol'] }];
    const view = render(<DataGrid columns={columns} store={store} getRowId={(row) => row.id} globalFilter="symbol" />);

    act(() => store.applyTransaction({ update: [{ id: 'row-900', changes: { symbol: 'changed' }, changedFields: ['symbol'] }] }));
    view.unmount();
    expect(cancelFrame).toHaveBeenCalled();
    act(() => vi.runAllTimers());
  });

  it('combines a numeric comparison with selected-value exclusions', () => {
    const rows = makeRows(4).map((row, index) => ({ ...row, price: [1, 2, 2, 3][index] }));
    const columns: DataGridColumn<StressRow>[] = [
      { id: 'symbol', header: 'Symbol', accessor: (row) => row.symbol },
      { id: 'price', header: 'Price', accessor: (row) => row.price, dataType: 'number' },
    ];
    render(<DataGrid
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      layoutState={{ excludedValues: { price: ['number:2'] }, comparisons: { price: { operator: 'gte', value: '2' } } }}
    />);
    expect(screen.getByText('SYMBOL-3')).toBeInTheDocument();
    expect(screen.queryByText('SYMBOL-0')).not.toBeInTheDocument();
    expect(screen.queryByText('SYMBOL-1')).not.toBeInTheDocument();
    expect(screen.queryByText('SYMBOL-2')).not.toBeInTheDocument();
  });

  it('supports an upper-only range so the end endpoint can be filtered independently', () => {
    const rows = makeRows(4).map((row, index) => ({ ...row, price: index + 1 }));
    render(<DataGrid
      columns={[{ id: 'symbol', header: 'Symbol', accessor: (row) => row.symbol }, { id: 'price', header: 'Price', accessor: (row) => row.price, dataType: 'number' }]}
      rows={rows}
      getRowId={(row) => row.id}
      layoutState={{ comparisons: { price: { operator: 'between', value: '', valueTo: '2' } } }}
    />);

    expect(screen.getByText('SYMBOL-0')).toBeInTheDocument();
    expect(screen.getByText('SYMBOL-1')).toBeInTheDocument();
    expect(screen.queryByText('SYMBOL-2')).not.toBeInTheDocument();
    expect(screen.queryByText('SYMBOL-3')).not.toBeInTheDocument();
  });

  it('clips wrapped templates and plain text at the virtual row boundary', () => {
    const row = makeRows(1)[0];
    render(<DataGrid
      columns={[
        { id: 'symbol', header: 'Symbol', accessor: (item) => item.symbol, wrapLines: 2, cell: ({ row: item }) => <button type="button">{item.symbol.repeat(8)}</button> },
        { id: 'label', header: 'Label', accessor: (item) => item.symbol.repeat(8), wrapLines: 3 },
      ]}
      rows={[row]}
      getRowId={(item) => item.id}
      rowHeightMode="fixed"
      rowHeight={49}
    />);

    const renderedRow = screen.getAllByRole('row')[1];
    const renderedRowBlock = renderedRow.closest('.data-grid-row-block') as HTMLElement;
    const [renderedCell, textCell] = screen.getAllByRole('cell');
    expect(renderedRowBlock.style.height).toBe('49px');
    expect(renderedRowBlock.style.overflow).toBe('clip');
    expect(renderedRow.style.height).toBe('49px');
    expect(renderedCell).toHaveClass('is-wrapped');
    expect(renderedCell.style.getPropertyValue('--data-grid-wrap-lines')).toBe('2');
    expect(textCell).toHaveClass('is-wrapped');
    expect(textCell.style.getPropertyValue('--data-grid-wrap-lines')).toBe('3');
    expect(textCell.firstElementChild).toHaveTextContent(row.symbol.repeat(8));
  });

  it('applies a different panel layout state without remounting', () => {
    const rows = makeRows(1);
    const columns: DataGridColumn<StressRow>[] = [
      { id: 'symbol', header: 'Symbol', accessor: (row) => row.symbol },
      { id: 'price', header: 'Price', accessor: (row) => row.price, dataType: 'number' },
    ];
    const view = render(<DataGrid columns={columns} rows={rows} getRowId={(row) => row.id} layoutState={{ hiddenColumnIds: ['price'] }} />);
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Symbol']);

    view.rerender(<DataGrid columns={columns} rows={rows} getRowId={(row) => row.id} layoutState={{ hiddenColumnIds: ['symbol'] }} />);
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Price']);
  });

  it('exposes optional click, double-click, and native drag lifecycle callbacks for rows', () => {
    const row = makeRows(1)[0];
    const onClick = vi.fn();
    const onDoubleClick = vi.fn();
    const onDragStart = vi.fn();
    const onDragOver = vi.fn();
    const onDrop = vi.fn();
    const onDragEnd = vi.fn();
    render(
      <DataGrid
        columns={[{ id: 'symbol', header: 'Symbol', accessor: (item) => item.symbol }]}
        rows={[row]}
        getRowId={(item) => item.id}
        onRowClick={onClick}
        onRowDoubleClick={onDoubleClick}
        getRowDraggable={() => true}
        onRowDragStart={onDragStart}
        onRowDragOver={onDragOver}
        onRowDrop={onDrop}
        onRowDragEnd={onDragEnd}
      />,
    );
    const renderedRow = screen.getAllByRole('row')[1];
    expect(renderedRow).toHaveAttribute('draggable', 'true');

    fireEvent.click(renderedRow);
    fireEvent.doubleClick(renderedRow);
    fireEvent.dragStart(renderedRow);
    fireEvent.dragOver(renderedRow);
    fireEvent.drop(renderedRow);
    fireEvent.dragEnd(renderedRow);

    expect(onClick).toHaveBeenCalledWith(expect.anything(), row);
    expect(onDoubleClick).toHaveBeenCalledWith(expect.anything(), row);
    expect(onDragStart).toHaveBeenCalledWith(expect.anything(), row);
    expect(onDragOver).toHaveBeenCalledWith(expect.anything(), row);
    expect(onDrop).toHaveBeenCalledWith(expect.anything(), row);
    expect(onDragEnd).toHaveBeenCalledWith(expect.anything(), row);
  });

  it('supports opt-in nested dropdown groups without changing flat-grid behavior', () => {
    const rows = makeRows(3);
    render(
      <DataGrid
        columns={[{ id: 'symbol', header: 'Symbol', accessor: (row) => row.symbol }]}
        rows={rows}
        getRowId={(row) => row.id}
        grouping={{
          getPath: (row) => [
            { id: row.id === 'row-2' ? 'puts' : 'calls', label: row.id === 'row-2' ? 'Puts' : 'Calls' },
            { id: row.id, label: `Expiry ${row.id}` },
          ],
        }}
      />,
    );

    expect(screen.getByRole('button', { name: /Calls 2/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('SYMBOL-0')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Calls 2/ }));
    expect(screen.queryByText('SYMBOL-0')).not.toBeInTheDocument();
    expect(screen.getByText('SYMBOL-2')).toBeInTheDocument();
  });
});
