/** Checks that data grid viewport anchoring updates live values and inserts at the top without synchronously measuring the viewport. */

import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import type { DataGridColumn } from '../DataGrid.types';
import { createDataGridPageSource } from '../DataGridPageSource';


interface LiveRow {
  id: string;
  value: string;
}

const columns: DataGridColumn<LiveRow>[] = [{
  id: 'value',
  header: 'Value',
  accessor: (row) => row.value,
}];

const rows = (count: number): LiveRow[] => Array.from({ length: count }, (_, index) => ({
  id: `row-${index}`,
  value: `Value ${index}`,
}));

describe('DataGrid live viewport anchoring', () => {
  it('updates live values and inserts at the top without synchronously measuring the viewport', () => {
    const props = { columns, getRowId: (row: LiveRow) => row.id, rowHeightMode: 'fixed' as const, rowHeight: 30 };
    const view = render(<DataGrid {...props} rows={rows(8)} />);
    const viewport = view.container.querySelector('.data-grid-scroll') as HTMLDivElement;
    const header = view.container.querySelector('.data-grid-header') as HTMLDivElement;
    const readViewport = vi.spyOn(viewport, 'clientHeight', 'get');
    const readHeader = vi.spyOn(header, 'offsetHeight', 'get');
    try {
      view.rerender(<DataGrid {...props} rows={rows(8).map(row => ({ ...row, value: `Updated ${row.id}` }))} />);
      expect(view.getByText('Updated row-0')).toBeInTheDocument();
      view.rerender(<DataGrid {...props} rows={[{ id: 'new', value: 'New row' }, ...rows(8)]} />);
      expect(view.getByText('New row')).toBeInTheDocument();
      expect(readViewport).not.toHaveBeenCalled();
      expect(readHeader).not.toHaveBeenCalled();
      expect(viewport.scrollTop).toBe(0);
    } finally {
      readViewport.mockRestore();
      readHeader.mockRestore();
    }
  });

  it('loads at the edge, evicts remote rows, and reloads before the retained window', async () => {
    const source = createDataGridPageSource<LiveRow>({
      getRowId: (row) => row.id, pageSize: 20, maxPages: 2,
      load: async ({ cursor }) => {
        const index = Number(cursor ?? 0);
        return { rows: Array.from({ length: 20 }, (_, offset) => ({ id: `${index * 20 + offset}`, value: `Remote ${index * 20 + offset}` })),
          before: index ? String(index - 1) : null, after: String(index + 1) };
      },
    });
    const view = render(<DataGrid columns={columns} dataSource={source} getRowId={(row) => row.id}
      rowHeightMode="fixed" rowHeight={30} requestLimit={false} />);
    await waitFor(() => expect(source.getSnapshot().rows).toHaveLength(20));
    const viewport = view.container.querySelector('.data-grid-scroll') as HTMLDivElement;
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, value: 60 },
      scrollHeight: { configurable: true, get: () => source.getSnapshot().rows.length * 30 },
    });
    viewport.scrollTop = 540; fireEvent.scroll(viewport);
    await waitFor(() => expect(source.getSnapshot().rows).toHaveLength(40));
    viewport.scrollTop = 1140; fireEvent.scroll(viewport);
    await waitFor(() => expect(source.getSnapshot().rows[0]?.id).toBe('20'));
    expect(source.getSnapshot().rows).toHaveLength(40);
    expect(viewport.scrollTop).toBe(540);
    viewport.scrollTop = 0; fireEvent.scroll(viewport);
    await waitFor(() => expect(source.getSnapshot().rows[0]?.id).toBe('0'));
    expect(viewport.scrollTop).toBe(600);
    view.unmount(); source.dispose();
  });
  it('keeps an open filter mounted while its own live grid scrolls', () => {
    const view = render(
      <DataGrid columns={columns} rows={rows(8)} getRowId={(row) => row.id} rowHeightMode="fixed" rowHeight={30} />,
    );
    fireEvent.click(view.getByRole('button', { name: 'Filter Value' }));
    expect(view.getByRole('dialog', { name: 'Filter Value' })).toBeInTheDocument();

    const viewport = view.container.querySelector('.data-grid-scroll') as HTMLDivElement;
    viewport.scrollTop = 30;
    fireEvent.scroll(viewport);

    expect(view.getByRole('dialog', { name: 'Filter Value' })).toBeInTheDocument();
  });

  it('moves scrollTop to keep the same row at the same viewport offset after a newest-first insert', () => {
    const view = render(
      <DataGrid
        columns={columns}
        rows={rows(8)}
        getRowId={(row) => row.id}
        newestFirst
        rowHeightMode="fixed"
        rowHeight={30}
      />,
    );
    const viewport = view.container.querySelector('.data-grid-scroll') as HTMLDivElement;
    viewport.scrollTop = 60;
    fireEvent.scroll(viewport);

    const anchoredBefore = view.getByText('Value 5').closest('.data-grid-row-block') as HTMLDivElement;
    expect(anchoredBefore.style.transform).toBe('translateY(60px)');

    act(() => {
      view.rerender(
        <DataGrid
          columns={columns}
          rows={rows(9)}
          getRowId={(row) => row.id}
          newestFirst
          rowHeightMode="fixed"
          rowHeight={30}
        />,
      );
    });

    const anchoredAfter = view.getByText('Value 5').closest('.data-grid-row-block') as HTMLDivElement;
    expect(anchoredAfter.style.transform).toBe('translateY(90px)');
    expect(viewport.scrollTop).toBe(90);
  });

  it('continues following newest-first rows while the viewport remains at the top', () => {
    const view = render(
      <DataGrid columns={columns} rows={rows(3)} getRowId={(row) => row.id} newestFirst rowHeightMode="fixed" rowHeight={30} />,
    );
    const viewport = view.container.querySelector('.data-grid-scroll') as HTMLDivElement;

    view.rerender(
      <DataGrid columns={columns} rows={rows(4)} getRowId={(row) => row.id} newestFirst rowHeightMode="fixed" rowHeight={30} />,
    );

    expect(viewport.scrollTop).toBe(0);
    expect(view.getByText('Value 3').closest('.data-grid-row-block')).toHaveStyle({ transform: 'translateY(0px)' });
  });
});
