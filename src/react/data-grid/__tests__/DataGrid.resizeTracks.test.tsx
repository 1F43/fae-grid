/** Checks that data grid resize tracks preserves widths for hidden columns when a visible separator is resized. */

import { act,fireEvent,render,screen } from '@testing-library/react';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import type { DataGridColumn } from '../DataGrid.types';
import { makeRows,type StressRow } from './gridRows';

describe('DataGrid resizing visible tracks', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('preserves widths for hidden columns when a visible separator is resized', () => {
    const onLayoutStateChange = vi.fn();
    const view = render(<DataGrid
      columns={[
        { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol, size: 140 },
        { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, size: 140 },
        { id: 'hidden', header: 'Hidden', accessor: (row: StressRow) => row.offscreenValue, size: 140 },
      ]}
      rows={makeRows(2)}
      getRowId={(row) => row.id}
      layoutState={{
        hiddenColumnIds: ['hidden'],
        columnWidths: { symbol: 140, price: 140, hidden: 222 },
      }}
      onLayoutStateChange={onLayoutStateChange}
    />);
    screen.getAllByRole('columnheader').forEach((header) => {
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
        width: 140, height: 30, top: 0, right: 140, bottom: 30, left: 0, x: 0, y: 0, toJSON: () => ({}),
      });
    });
    const handle = view.container.querySelector<HTMLElement>('.data-grid-resize-handle')!;

    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 17 });
    fireEvent.pointerMove(document, { clientX: 120, pointerId: 17 });
    fireEvent.pointerUp(document, { clientX: 120, pointerId: 17 });
    act(() => vi.runAllTimers());

    expect(onLayoutStateChange).toHaveBeenCalledTimes(1);
    expect(onLayoutStateChange).toHaveBeenCalledWith(expect.objectContaining({
      columnWidths: { symbol: 160, price: 120, hidden: 222 },
    }));
  });

  it('does not jump when responsive growth starts beyond configured maximum widths', () => {
    const view = render(<DataGrid
      columns={[
        { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol, maxSize: 100 },
        { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, maxSize: 100 },
      ]}
      rows={makeRows(2)}
      getRowId={(row) => row.id}
      layoutState={{ columnWidths: { symbol: 200, price: 200 } }}
    />);
    screen.getAllByRole('columnheader').forEach((header) => {
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
        width: 200, height: 30, top: 0, right: 200, bottom: 30, left: 0, x: 0, y: 0, toJSON: () => ({}),
      });
    });
    const grid = view.container.querySelector<HTMLElement>('.data-grid')!;
    const handle = view.container.querySelector<HTMLElement>('.data-grid-resize-handle')!;

    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 19 });
    fireEvent.pointerMove(document, { clientX: 100, pointerId: 19 });
    act(() => vi.runAllTimers());

    expect(grid.style.getPropertyValue('--data-grid-template-columns')).toBe('200px 200px');
    fireEvent.pointerUp(document, { clientX: 100, pointerId: 19 });
  });

  it('finishes cleanly if pointer capture is lost', () => {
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

    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 21 });
    fireEvent.pointerMove(document, { clientX: 120, pointerId: 21 });
    const lostCapture = new Event('lostpointercapture') as PointerEvent;
    Object.defineProperty(lostCapture, 'pointerId', { value: 21 });
    fireEvent(handle, lostCapture);
    act(() => vi.runAllTimers());

    expect(view.container.querySelector('.data-grid')).not.toHaveClass('is-column-resizing');
    expect(onLayoutStateChange).toHaveBeenCalledTimes(1);
    expect(onLayoutStateChange).toHaveBeenCalledWith(expect.objectContaining({
      columnWidths: { symbol: 160, price: 120 },
    }));
  });

  it('keeps simultaneous grid instances isolated during resize previews', () => {
    const columns: DataGridColumn<StressRow>[] = [
      { id: 'symbol', header: 'Symbol', accessor: (row) => row.symbol, size: 140 },
      { id: 'price', header: 'Price', accessor: (row) => row.price, size: 140 },
    ];
    const view = render(<>
      <DataGrid columns={columns} rows={makeRows(2)} getRowId={(row) => row.id} />
      <DataGrid columns={columns} rows={makeRows(2)} getRowId={(row) => row.id} />
    </>);
    const grids = [...view.container.querySelectorAll<HTMLElement>('.data-grid')];
    grids[0].querySelectorAll<HTMLElement>('.data-grid-header-cell').forEach((header) => {
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
        width: 140, height: 30, top: 0, right: 140, bottom: 30, left: 0, x: 0, y: 0, toJSON: () => ({}),
      });
    });
    const untouchedTemplate = grids[1].style.getPropertyValue('--data-grid-template-columns');
    const handle = grids[0].querySelector<HTMLElement>('.data-grid-resize-handle')!;

    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 23 });
    fireEvent.pointerMove(document, { clientX: 120, pointerId: 23 });
    act(() => vi.runAllTimers());

    expect(grids[0].style.getPropertyValue('--data-grid-template-columns')).toBe('160px 120px');
    expect(grids[1].style.getPropertyValue('--data-grid-template-columns')).toBe(untouchedTemplate);
    fireEvent.pointerUp(document, { clientX: 120, pointerId: 23 });
  });

  it('ignores non-primary pointer buttons on resize handles', () => {
    const onLayoutStateChange = vi.fn();
    const view = render(<DataGrid
      columns={[
        { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol },
        { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price },
      ]}
      rows={makeRows(2)}
      getRowId={(row) => row.id}
      onLayoutStateChange={onLayoutStateChange}
    />);
    const handle = view.container.querySelector<HTMLElement>('.data-grid-resize-handle')!;

    const secondaryPointer = new Event('pointerdown', { bubbles: true, cancelable: true });
    Object.defineProperties(secondaryPointer, {
      button: { value: 2 },
      clientX: { value: 100 },
      pointerId: { value: 25 },
    });
    fireEvent(handle, secondaryPointer);
    fireEvent.pointerMove(document, { clientX: 120, pointerId: 25 });
    fireEvent.pointerUp(document, { clientX: 120, pointerId: 25 });
    act(() => vi.runAllTimers());

    expect(view.container.querySelector('.data-grid')).not.toHaveClass('is-column-resizing');
    expect(onLayoutStateChange).not.toHaveBeenCalled();
  });

  it('keeps virtualized column tracks aligned and resizable at a spacer boundary', () => {
    const virtualColumns: DataGridColumn<Record<string, number | string>>[] = Array.from(
      { length: 30 },
      (_, index) => ({
        id: `column-${index}`,
        header: `Column ${index}`,
        accessor: (row) => row[`column-${index}`],
        size: 100,
        minSize: 50,
        maxSize: 200,
        grow: 0,
      }),
    );
    const row = Object.fromEntries(virtualColumns.map((column, index) => [column.id, index]));
    row.id = 'row-1';
    const view = render(<DataGrid
      columns={virtualColumns}
      rows={[row]}
      getRowId={(item) => String(item.id)}
      columnVirtualization={{ enabled: true, overscan: 0 }}
    />);
    const grid = view.container.querySelector<HTMLElement>('.data-grid')!;
    const headerTracks = [...view.container.querySelector('.data-grid-header')!.children];
    const rowTracks = [...view.container.querySelector('.data-grid-row')!.children];
    const initialTemplate = grid.style.getPropertyValue('--data-grid-template-columns').split(' ');

    expect(headerTracks).toHaveLength(initialTemplate.length);
    expect(rowTracks).toHaveLength(initialTemplate.length);
    expect(initialTemplate.length).toBeLessThan(virtualColumns.length);
    const lastRenderedHandle = headerTracks
      .flatMap((track) => [...track.querySelectorAll<HTMLElement>('.data-grid-resize-handle')])
      .at(-1)!;

    fireEvent.pointerDown(lastRenderedHandle, { button: 0, clientX: 100, pointerId: 27 });
    fireEvent.pointerMove(document, { clientX: 120, pointerId: 27 });
    act(() => vi.runAllTimers());

    const resizedTemplate = grid.style.getPropertyValue('--data-grid-template-columns').split(' ');
    const sum = (tracks: string[]) => tracks.reduce((total, track) => total + Number.parseFloat(track), 0);
    expect(resizedTemplate).toHaveLength(initialTemplate.length);
    expect(sum(resizedTemplate)).toBeCloseTo(sum(initialTemplate));
    expect(resizedTemplate).not.toEqual(initialTemplate);
    fireEvent.pointerUp(document, { clientX: 120, pointerId: 27 });
  });

  it('keeps fixed-column header and row tracks aligned while resizing', () => {
    const columns: DataGridColumn<StressRow>[] = [
      { id: 'symbol', header: 'Symbol', accessor: (row) => row.symbol, size: 100, grow: 0 },
      { id: 'price', header: 'Price', accessor: (row) => row.price, size: 100, grow: 0 },
      { id: 'value', header: 'Value', accessor: (row) => row.offscreenValue, size: 100, grow: 0 },
    ];
    const view = render(<DataGrid
      columns={columns}
      rows={makeRows(2)}
      getRowId={(row) => row.id}
      columnFixing
      layoutState={{
        fixedColumns: { symbol: 'left', price: 'left', value: 'right' },
        columnWidths: { symbol: 100, price: 100, value: 100 },
      }}
    />);
    const grid = view.container.querySelector<HTMLElement>('.data-grid')!;
    const header = view.container.querySelector('.data-grid-header')!;
    const firstRow = view.container.querySelector('.data-grid-row')!;
    const handle = header.querySelector<HTMLElement>('.data-grid-resize-handle')!;

    expect([...header.children]).toHaveLength(3);
    expect([...firstRow.children]).toHaveLength(3);
    expect(header.querySelector('.is-fixed-left')).toBeInTheDocument();
    expect(firstRow.querySelector('.is-fixed-left')).toBeInTheDocument();
    expect(header.querySelector('.is-fixed-right')).toBeInTheDocument();
    expect(firstRow.querySelector('.is-fixed-right')).toBeInTheDocument();

    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 29 });
    fireEvent.pointerMove(document, { clientX: 120, pointerId: 29 });
    act(() => vi.runAllTimers());

    expect(grid.style.getPropertyValue('--data-grid-template-columns')).toBe('120px 80px 100px');
    expect(grid.style.getPropertyValue('--data-grid-pin-2')).toBe('120px');
    fireEvent.pointerUp(document, { clientX: 120, pointerId: 29 });
    expect(grid.style.getPropertyValue('--data-grid-pin-2')).toBe('');
    expect(header.querySelector('[data-column-id="price"]')).toHaveStyle({ '--data-grid-fixed-offset': 'var(--data-grid-pin-2, 120px)' });

    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 30 });
    fireEvent.pointerUp(document, { clientX: -20, pointerId: 30 });
    expect(grid.style.getPropertyValue('--data-grid-template-columns')).toBe('0px 200px 100px');
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(grid.style.getPropertyValue('--data-grid-template-columns')).toBe('8px 192px 100px');
  });
});
