/** Checks that data grid resize previews column resizing without rerendering rows and commits only the final width. */

import { act,fireEvent,render,screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import type { DataGridColumn,DataGridLayoutState } from '../DataGrid.types';
import { makeRows,type StressRow } from './gridRows';

describe('DataGrid resizing and layout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('previews column resizing without rerendering rows and commits only the final width', () => {
    const renderCell = vi.fn((row: StressRow) => row.symbol);
    const onLayoutStateChange = vi.fn();
    const view = render(
      <DataGrid
        columns={[
          { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol, size: 140, cell: ({ row }) => renderCell(row) },
          { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, size: 140 },
        ]}
        rows={makeRows(2)}
        getRowId={(row) => row.id}
        onLayoutStateChange={onLayoutStateChange}
      />,
    );
    const initialCellRenders = renderCell.mock.calls.length;
    const headers = screen.getAllByRole('columnheader');
    headers.forEach((header) => {
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
        width: 140,
        height: 30,
        top: 0,
        right: 140,
        bottom: 30,
        left: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
    });
    const grid = view.container.querySelector<HTMLElement>('.data-grid')!;
    const handle = view.container.querySelector<HTMLElement>('.data-grid-resize-handle')!;

    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 7 });
    fireEvent.pointerMove(document, { clientX: 110, pointerId: 7 });
    fireEvent.pointerMove(document, { clientX: 125, pointerId: 7 });
    act(() => vi.runAllTimers());

    expect(grid.style.getPropertyValue('--data-grid-template-columns')).toBe('165px 115px');
    expect(renderCell).toHaveBeenCalledTimes(initialCellRenders);
    expect(onLayoutStateChange).not.toHaveBeenCalled();

    fireEvent.pointerUp(document, { clientX: 125, pointerId: 7 });
    act(() => vi.runAllTimers());
    expect(onLayoutStateChange).toHaveBeenCalledTimes(1);
    expect(onLayoutStateChange).toHaveBeenLastCalledWith(expect.objectContaining({
      columnWidths: { symbol: 165, price: 115 },
    }));
  });

  it('keeps a resize preview stable through rapid direction changes and live parent rerenders', () => {
    const onLayoutStateChange = vi.fn();
    const columns: DataGridColumn<StressRow>[] = [
      { id: 'symbol', header: 'Symbol', accessor: (row) => row.symbol, size: 140 },
      { id: 'price', header: 'Price', accessor: (row) => row.price, size: 140 },
      { id: 'quantity', header: 'Quantity', accessor: (row) => row.offscreenValue, size: 140 },
    ];
    const view = render(<DataGrid
      columns={columns}
      rows={makeRows(20)}
      getRowId={(row) => row.id}
      onLayoutStateChange={onLayoutStateChange}
    />);
    screen.getAllByRole('columnheader').forEach((header) => {
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
        width: 140, height: 30, top: 0, right: 140, bottom: 30, left: 0, x: 0, y: 0, toJSON: () => ({}),
      });
    });
    const grid = view.container.querySelector<HTMLElement>('.data-grid')!;
    const handle = view.container.querySelector<HTMLElement>('.data-grid-resize-handle')!;
    const deltas = Array.from({ length: 80 }, (_, index) => (
      index % 4 === 0 ? 28 : index % 4 === 1 ? -18 : index % 4 === 2 ? 12 : -6
    ));

    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 11 });
    deltas.forEach((delta, index) => {
      fireEvent.pointerMove(document, { clientX: 100 + delta, pointerId: 11 });
      act(() => vi.runAllTimers());
      view.rerender(<DataGrid
        columns={columns.map(column => ({ ...column }))}
        rows={makeRows(20).map((row) => ({ ...row, price: row.price + index }))}
        getRowId={(row) => row.id}
        onLayoutStateChange={onLayoutStateChange}
      />);
      expect(grid.style.getPropertyValue('--data-grid-template-columns')).toBe(
        `${140 + delta}px ${140 - delta}px 140px`,
      );
    });

    fireEvent.pointerUp(document, { clientX: 94, pointerId: 11 });
    act(() => vi.runAllTimers());
    expect(grid).not.toHaveClass('is-column-resizing');
    expect(onLayoutStateChange).toHaveBeenCalledTimes(1);
    expect(onLayoutStateChange).toHaveBeenLastCalledWith(expect.objectContaining({
      columnWidths: { symbol: 134, price: 146, quantity: 140 },
    }));
  });

  it('does not echo a sanitized controlled layout back into the persistence adapter', () => {
    const onPersist = vi.fn();
    function ControlledGrid() {
      const [layout, setLayout] = useState<DataGridLayoutState>();
      return <DataGrid
        columns={[
          { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol, size: 140 },
          { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, size: 140 },
        ]}
        rows={makeRows(2)}
        getRowId={(row) => row.id}
        layoutState={layout}
        onLayoutStateChange={(state) => {
          onPersist(state);
          setLayout({
            ...(state.columnOrder?.length ? { columnOrder: state.columnOrder } : {}),
            ...(state.hiddenColumnIds?.length ? { hiddenColumnIds: state.hiddenColumnIds } : {}),
            ...(state.columnWidths && Object.keys(state.columnWidths).length ? { columnWidths: state.columnWidths } : {}),
            ...(state.sorting?.length ? { sorting: state.sorting } : {}),
          });
        }}
      />;
    }
    const view = render(<ControlledGrid />);
    screen.getAllByRole('columnheader').forEach((header) => {
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
        width: 140, height: 30, top: 0, right: 140, bottom: 30, left: 0, x: 0, y: 0, toJSON: () => ({}),
      });
    });
    const handle = view.container.querySelector<HTMLElement>('.data-grid-resize-handle')!;

    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 3 });
    fireEvent.pointerMove(document, { clientX: 120, pointerId: 3 });
    fireEvent.pointerUp(document, { clientX: 120, pointerId: 3 });
    act(() => vi.runAllTimers());
    act(() => vi.runAllTimers());

    expect(onPersist).toHaveBeenCalledTimes(1);
    expect(onPersist).toHaveBeenCalledWith(expect.objectContaining({
      columnWidths: { symbol: 160, price: 120 },
    }));
  });

  it('does not echo semantically identical nested layout objects with different property order', () => {
    const onPersist = vi.fn();
    function ControlledGrid() {
      const [layout, setLayout] = useState<DataGridLayoutState>({
        comparisons: { price: { operator: 'gte', value: '1' } },
        sorting: [{ id: 'price', desc: false }],
      });
      return <DataGrid
        columns={[
          { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol, size: 140 },
          { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, size: 140 },
        ]}
        rows={makeRows(2)}
        getRowId={(row) => row.id}
        layoutState={layout}
        onLayoutStateChange={(state) => {
          onPersist(state);
          const comparison = state.comparisons?.price;
          setLayout({
            ...state,
            comparisons: comparison ? {
              price: { valueTo: comparison.valueTo, value: comparison.value, operator: comparison.operator },
            } : undefined,
            sorting: state.sorting?.map((sort) => ({ desc: sort.desc, id: sort.id })),
          });
        }}
      />;
    }
    const view = render(<ControlledGrid />);
    screen.getAllByRole('columnheader').forEach((header) => {
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
        width: 140, height: 30, top: 0, right: 140, bottom: 30, left: 0, x: 0, y: 0, toJSON: () => ({}),
      });
    });
    const handle = view.container.querySelector<HTMLElement>('.data-grid-resize-handle')!;

    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 13 });
    fireEvent.pointerMove(document, { clientX: 120, pointerId: 13 });
    fireEvent.pointerUp(document, { clientX: 120, pointerId: 13 });
    act(() => vi.runAllTimers());
    act(() => vi.runAllTimers());

    expect(onPersist).toHaveBeenCalledTimes(1);
  });

  it('keeps adjacent columns within both columns constraints during resize', () => {
    const view = render(<DataGrid
      columns={[
        { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol, minSize: 80, maxSize: 160 },
        { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, minSize: 90, maxSize: 130 },
      ]}
      rows={makeRows(2)}
      getRowId={(row) => row.id}
      layoutState={{ columnWidths: { symbol: 110, price: 110 } }}
    />);
    screen.getAllByRole('columnheader').forEach((header) => {
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
        width: 110, height: 30, top: 0, right: 110, bottom: 30, left: 0, x: 0, y: 0, toJSON: () => ({}),
      });
    });
    const grid = view.container.querySelector<HTMLElement>('.data-grid')!;
    const handle = view.container.querySelector<HTMLElement>('.data-grid-resize-handle')!;

    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 5 });
    fireEvent.pointerMove(document, { clientX: 0, pointerId: 5 });
    act(() => vi.runAllTimers());
    expect(grid.style.getPropertyValue('--data-grid-template-columns')).toBe('90px 130px');
    fireEvent.pointerUp(document, { clientX: 0, pointerId: 5 });
  });

  it('finishes an interrupted resize at the last valid position', () => {
    const onLayoutStateChange = vi.fn();
    const view = render(<DataGrid
      columns={[
        { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol, size: 140 },
        { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, size: 140 },
      ]}
      rows={makeRows(2)}
      getRowId={(row) => row.id}
      onLayoutStateChange={onLayoutStateChange}
    />);
    screen.getAllByRole('columnheader').forEach((header) => {
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
        width: 140, height: 30, top: 0, right: 140, bottom: 30, left: 0, x: 0, y: 0, toJSON: () => ({}),
      });
    });
    const handle = view.container.querySelector<HTMLElement>('.data-grid-resize-handle')!;

    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 9 });
    fireEvent.pointerMove(document, { clientX: 130, pointerId: 4 });
    fireEvent.pointerMove(document, { clientX: 120, pointerId: 9 });
    fireEvent.pointerCancel(document, { pointerId: 9 });
    act(() => vi.runAllTimers());

    expect(view.container.querySelector('.data-grid')).not.toHaveClass('is-column-resizing');
    expect(onLayoutStateChange).toHaveBeenCalledTimes(1);
    expect(onLayoutStateChange).toHaveBeenCalledWith(expect.objectContaining({
      columnWidths: { symbol: 160, price: 120 },
    }));
  });

  it('cancels a queued preview frame before committing synchronously', () => {
    const requestFrame = vi.spyOn(window, 'requestAnimationFrame');
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame');
    const view = render(<DataGrid
      columns={[
        { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol, size: 140 },
        { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, size: 140 },
      ]}
      rows={makeRows(2)}
      getRowId={(row) => row.id}
    />);
    screen.getAllByRole('columnheader').forEach((header) => {
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
        width: 140, height: 30, top: 0, right: 140, bottom: 30, left: 0, x: 0, y: 0, toJSON: () => ({}),
      });
    });
    const handle = view.container.querySelector<HTMLElement>('.data-grid-resize-handle')!;

    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 15 });
    fireEvent.pointerMove(document, { clientX: 120, pointerId: 15 });
    const pendingPreviewFrame = requestFrame.mock.results.at(-1)?.value;
    fireEvent.pointerUp(document, { clientX: 120, pointerId: 15 });

    expect(pendingPreviewFrame).toBeDefined();
    expect(cancelFrame).toHaveBeenCalledWith(pendingPreviewFrame);
    act(() => vi.runAllTimers());
    requestFrame.mockRestore();
    cancelFrame.mockRestore();
  });
});
