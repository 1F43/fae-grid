/** Checks that data grid column sizing preserves saved widths and gives spare width only to an explicitly growing column. */

import { act,render } from '@testing-library/react';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import type { DataGridColumn } from '../DataGrid.types';
import { makeRows,type StressRow } from './gridRows';

describe('DataGrid column sizing', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each([0, 2])('fills the viewport by default with %i rows', (rowCount) => {
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    try {
      const view = render(<DataGrid columns={[
        { id: 'symbol', header: 'Instrument with a long caption', accessor: (row: StressRow) => row.symbol },
        { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price },
      ]} rows={makeRows(rowCount)} getRowId={row => row.id} />);
      const widths = view.container.querySelector<HTMLElement>('.data-grid')!.style.getPropertyValue('--data-grid-template-columns').split(' ').map(Number.parseFloat);
      expect(widths).toHaveLength(2);
      expect(widths.every(width => width > 500)).toBe(true);
      expect(widths.reduce((total, width) => total + width, 0)).toBeCloseTo(1200);
      expect(view.container.querySelector<HTMLElement>('.data-grid')!.style.getPropertyValue('--data-grid-total-width')).toBe('1200px');
    } finally { clientWidth.mockRestore(); }
  });

  it('preserves saved widths and gives spare width only to an explicitly growing column', () => {
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
    try {
      const view = render(<DataGrid columns={[
        { id: 'symbol', header: 'Instrument', accessor: (row: StressRow) => row.symbol, grow: 0 },
        { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, grow: 1 },
      ]} rows={makeRows(2)} getRowId={row => row.id} layoutState={{ columnWidths: { symbol: 143 } }} />);
      expect(view.container.querySelector<HTMLElement>('.data-grid')!.style.getPropertyValue('--data-grid-template-columns')).toBe('143px 757px');
    } finally { clientWidth.mockRestore(); }
  });

  it('shares spare width between default and explicit growth weights without changing saved widths', () => {
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
    try {
      const layoutState = { columnWidths: { symbol: 100, price: 200 } };
      const onLayoutStateChange = vi.fn();
      const view = render(<DataGrid columns={[
        { id: 'symbol', header: 'Instrument', accessor: (row: StressRow) => row.symbol },
        { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, grow: 2 },
      ]} rows={makeRows(2)} getRowId={row => row.id} layoutState={layoutState} onLayoutStateChange={onLayoutStateChange} />);
      expect(view.container.querySelector<HTMLElement>('.data-grid')!.style.getPropertyValue('--data-grid-template-columns')).toBe('300px 600px');
      expect(layoutState.columnWidths).toEqual({ symbol: 100, price: 200 });
      expect(onLayoutStateChange).not.toHaveBeenCalled();
    } finally { clientWidth.mockRestore(); }
  });

  it('keeps columns at their base widths when every column explicitly opts out of growth', () => {
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
    try {
      const view = render(<DataGrid columns={[
        { id: 'symbol', header: 'Instrument', accessor: (row: StressRow) => row.symbol, size: 140, grow: 0 },
        { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, size: 100, grow: 0 },
      ]} rows={makeRows(2)} getRowId={row => row.id} />);
      expect(view.container.querySelector<HTMLElement>('.data-grid')!.style.getPropertyValue('--data-grid-template-columns')).toBe('140px 100px');
    } finally { clientWidth.mockRestore(); }
  });

  it('measures displayed content and responds to a smaller font without a fixed width floor', async () => {
    const rows = [{ id: 'one', symbol: 'A long instrument label', price: 1, offscreenValue: 0 }];
    const columns: DataGridColumn<StressRow>[] = [
      { id: 'symbol', header: 'Instrument', accessor: row => row.symbol },
      { id: 'value', header: 'Value', accessor: row => row.price },
    ];
    const view = render(<DataGrid columns={columns} rows={rows} getRowId={row => row.id} />);
    const grid = view.container.querySelector<HTMLElement>('.data-grid')!;
    await act(async () => { grid.style.fontSize = '14px'; });
    const before = grid.style.getPropertyValue('--data-grid-template-columns').split(' ').map(Number.parseFloat);
    await act(async () => { grid.style.fontSize = '10px'; });
    const after = grid.style.getPropertyValue('--data-grid-template-columns').split(' ').map(Number.parseFloat);
    expect(before[0]).toBeGreaterThan(before[1]);
    expect(after[0]).toBeLessThan(before[0]);
  });

  it('absorbs minor virtualized overflow through flexible columns', () => {
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(390);
    try {
      const view = render(<DataGrid
        columns={[
          { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol, size: 140, minSize: 100 },
          { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, size: 140, minSize: 100 },
          { id: 'value', header: 'Value', accessor: (row: StressRow) => row.offscreenValue, size: 140, minSize: 100 },
        ]}
        rows={makeRows(2)}
        getRowId={(row) => row.id}
      />);
      const grid = view.container.querySelector<HTMLElement>('.data-grid')!;

      expect(grid.style.getPropertyValue('--data-grid-template-columns')).toBe('130px 130px 130px');
      expect(grid.style.getPropertyValue('--data-grid-total-width')).toBe('390px');
    } finally {
      clientWidth.mockRestore();
    }
  });

  it('absorbs overflow that is smaller than one visible column even when minSize is tiny', () => {
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(370);
    try {
      const view = render(<DataGrid
        columns={[
          { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol, size: 140 },
          { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, size: 140 },
          { id: 'value', header: 'Value', accessor: (row: StressRow) => row.offscreenValue, size: 140 },
        ]}
        rows={makeRows(2)}
        getRowId={(row) => row.id}
      />);
      const grid = view.container.querySelector<HTMLElement>('.data-grid')!;

      const widths = grid.style.getPropertyValue('--data-grid-template-columns').split(' ').map(value => Number.parseFloat(value));
      expect(widths).toHaveLength(3);
      widths.forEach(width => expect(width).toBeCloseTo(370 / 3));
      expect(grid.style.getPropertyValue('--data-grid-total-width')).toBe('370px');
    } finally {
      clientWidth.mockRestore();
    }
  });

  it('retains horizontal overflow when a complete required column can be hidden', () => {
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(250);
    try {
      const view = render(<DataGrid
        columns={[
          { id: 'symbol', header: 'Symbol', accessor: (row: StressRow) => row.symbol, size: 140, minSize: 100 },
          { id: 'price', header: 'Price', accessor: (row: StressRow) => row.price, size: 140, minSize: 100 },
          { id: 'value', header: 'Value', accessor: (row: StressRow) => row.offscreenValue, size: 140, minSize: 100 },
        ]}
        rows={makeRows(2)}
        getRowId={(row) => row.id}
      />);
      const grid = view.container.querySelector<HTMLElement>('.data-grid')!;

      expect(grid.style.getPropertyValue('--data-grid-template-columns')).toBe('140px 140px 140px');
      expect(grid.style.getPropertyValue('--data-grid-total-width')).toBe('420px');
    } finally {
      clientWidth.mockRestore();
    }
  });

  it('fits columns to the viewport by grow down to minSize and only then overflows', () => {
    const columns: DataGridColumn<StressRow>[] = [
      { id: 'symbol', header: 'Symbol', accessor: (row) => row.symbol, size: 140, minSize: 100 },
      { id: 'title', header: 'Title', accessor: (row) => row.symbol, size: 200, minSize: 80, grow: 2 },
      { id: 'flag', header: 'Flag', accessor: (row) => row.price, size: 80, minSize: 80 },
    ];
    const renderAt = (width: number) => {
      const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
      try {
        const view = render(<DataGrid fitColumnsToWidth columns={columns} rows={makeRows(2)} getRowId={(row) => row.id} />);
        const grid = view.container.querySelector<HTMLElement>('.data-grid')!;
        const result = {
          widths: grid.style.getPropertyValue('--data-grid-template-columns').split(' ').map(value => Number.parseFloat(value)),
          total: grid.style.getPropertyValue('--data-grid-total-width'),
        };
        view.unmount();
        return result;
      } finally {
        clientWidth.mockRestore();
      }
    };

    const fitted = renderAt(300);
    expect(fitted.widths.map(Math.round)).toEqual([100, 120, 80]);
    expect(fitted.total).toBe('300px');

    const overflowing = renderAt(250);
    expect(overflowing.widths).toEqual([100, 80, 80]);
    expect(overflowing.total).toBe('260px');
  });

  it('lets fitted columns without minSize shrink below their natural widths', () => {
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200);
    try {
      const view = render(<DataGrid fitColumnsToWidth columns={[
        { id: 'long', header: 'Very long header', accessor: (row: StressRow) => row.symbol, size: 160 },
        { id: 'fixed', header: 'B', accessor: (row: StressRow) => row.price, size: 100, minSize: 100 },
      ]} rows={makeRows(2)} getRowId={(row) => row.id} />);
      const grid = view.container.querySelector<HTMLElement>('.data-grid')!;

      expect(grid.style.getPropertyValue('--data-grid-template-columns')).toBe('100px 100px');
      expect(grid.style.getPropertyValue('--data-grid-total-width')).toBe('200px');
    } finally {
      clientWidth.mockRestore();
    }
  });
});
