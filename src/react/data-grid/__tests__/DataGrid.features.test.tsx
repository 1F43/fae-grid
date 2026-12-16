/** Checks that data grid features uses the shared loader for its default loading state. */

import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import { DataGridFilterPopup } from '../DataGridFilterPopup';
import { createDataGridRequestLimiter } from '../DataGridRequestLimiter';
import type { DataGridColumn, DataGridQueryState } from '../DataGrid.types';
import { formatUserDateTime } from '@fae-suite/ui/formatting';


interface Row { id: string; group: string; value: number }
const rows = (count: number): Row[] => Array.from({ length: count }, (_, index) => ({
  id: `row-${index}`,
  group: index < Math.ceil(count / 2) ? 'A' : 'B',
  value: index + 1,
}));
const columns: DataGridColumn<Row>[] = [
  { id: 'id', header: 'ID', accessor: (row) => row.id },
  { id: 'value', header: 'Value', accessor: (row) => row.value, dataType: 'number', align: 'right' },
];

afterEach(() => vi.useRealTimers());

describe('DataGrid advanced opt-in features', () => {
  it('uses the shared loader for its default loading state', () => {
    const view = render(<DataGrid columns={columns} rows={[]} getRowId={(row) => row.id} loading />);

    expect(screen.getByRole('status', { name: 'Loading' })).toHaveClass('slim-loader');
    expect(view.container.querySelector('[data-testid="loading-spinner"]')).not.toBeInTheDocument();
  });

  it('renders datetime columns responsively by default and supports opting out', () => {
    const occurredAt = new Date(2026, 8, 4, 13, 45);
    const dateRows = [{ id: 'event', occurredAt }];
    const view = render(<DataGrid
      columns={[
        { id: 'adaptive', header: 'Adaptive', accessor: (row) => row.occurredAt, dataType: 'datetime' },
        { id: 'duplicate', header: 'Duplicate', accessor: (row) => row.occurredAt, dataType: 'datetime', cell: () => 'application date text' },
        { id: 'custom', header: 'Custom', accessor: (row) => row.occurredAt, dataType: 'datetime', cell: () => <strong>Custom full value</strong> },
        { id: 'raw', header: 'Raw', accessor: (row) => row.occurredAt.toISOString(), dataType: 'datetime', adaptiveDateTime: false },
      ] satisfies DataGridColumn<(typeof dateRows)[number]>[]}
      rows={dateRows}
      getRowId={(row) => row.id}
      columnVirtualization={false}
    />);

    const adaptive = view.container.querySelector('[role="cell"][data-column-id="adaptive"]');
    expect(adaptive?.querySelector('.data-grid-adaptive-date-time > .is-full')).toHaveTextContent(formatUserDateTime(occurredAt));
    expect(adaptive?.querySelector('.data-grid-adaptive-date-time > .is-compact')).toHaveTextContent(formatUserDateTime(occurredAt, true));
    expect(view.container.querySelector('[role="cell"][data-column-id="duplicate"] .is-full')).toHaveTextContent(formatUserDateTime(occurredAt));
    expect(view.container.querySelector('[role="cell"][data-column-id="duplicate"]')).not.toHaveTextContent('application date text');
    expect(view.container.querySelector('[role="cell"][data-column-id="custom"] .is-full')).toHaveTextContent('Custom full value');
    expect(view.container.querySelector('[role="cell"][data-column-id="raw"]')).toHaveTextContent(occurredAt.toISOString());
  });

  it('uses DevExpress-style paging defaults when paging is enabled', () => {
    const onChange = vi.fn();
    render(<DataGrid columns={columns} rows={rows(45)} getRowId={(row) => row.id} paging={{ onChange }} />);

    expect(screen.getAllByRole('row')).toHaveLength(21);
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rows per page' })).toHaveTextContent('20');
    expect(screen.getByText('row-19')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    expect(screen.getByText('row-20')).toBeInTheDocument();
    expect(screen.getByText('row-20').closest('[role="row"]')).toHaveAttribute('aria-rowindex', '22');
    expect(onChange).toHaveBeenLastCalledWith({ pageIndex: 1, pageSize: 20 });
  });

  it('delegates the complete query and preserves server-supplied row order', async () => {
    const onQueryChange = vi.fn<(query: DataGridQueryState) => void>();
    render(<DataGrid
      columns={columns}
      rows={rows(3)}
      getRowId={(row) => row.id}
      globalFilter="not-on-this-page"
      initialSort={[{ id: 'value', desc: true }]}
      remoteOperations
      onQueryChange={onQueryChange}
      grouping={{
        getPath: (row) => [{ id: row.group, label: row.group }],
        remoteDescriptors: [{ columnId: 'group' }],
      }}
      paging={{ pageIndex: 2, pageSize: 25, totalRowCount: 100 }}
    />);

    expect(screen.getByText('row-0')).toBeInTheDocument();
    await waitFor(() => expect(onQueryChange).toHaveBeenCalledTimes(1));
    expect(onQueryChange).toHaveBeenCalledWith(expect.objectContaining({
      globalFilter: 'not-on-this-page',
      sorting: [{ id: 'value', desc: true }],
      pageIndex: 2,
      pageSize: 25,
      grouped: true,
      grouping: [{ columnId: 'group' }],
    }));
  });

  it('shares the default request-start interval across a grid query and its remote filter choices', async () => {
    vi.useFakeTimers();
    const onQueryChange = vi.fn<(query: DataGridQueryState) => void>();
    const load = vi.fn().mockResolvedValue({ items: [{ key: 'remote:a', label: 'Remote A' }] });
    const view = render(<DataGrid
      columns={columns}
      rows={rows(1)}
      getRowId={(row) => row.id}
      remoteOperations={{ filtering: true }}
      onQueryChange={onQueryChange}
      filterOptionsSource={{ load, debounceMs: 0 }}
    />);

    expect(onQueryChange).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Filter ID' }));
    expect(load).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(999); });
    expect(load).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(load).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('renders client total and group summaries and accepts authoritative remote totals', () => {
    const view = render(<DataGrid
      columns={columns}
      rows={rows(4)}
      getRowId={(row) => row.id}
      grouping={{ getPath: (row) => [{ id: row.group, label: row.group }] }}
      summaries={{
        totalItems: [{ id: 'value-total', columnId: 'value', summaryType: 'sum', label: 'Total' }],
        groupItems: [{ id: 'group-average', columnId: 'value', summaryType: 'avg', label: 'Average' }],
      }}
    />);
    const totals = screen.getByRole('row', { name: 'Totals' });
    expect(within(totals).getByText('Total')).toBeInTheDocument();
    expect(within(totals).getByText('10')).toBeInTheDocument();
    expect(screen.getAllByText('Average')).toHaveLength(2);

    view.rerender(<DataGrid
      columns={columns}
      rows={rows(2)}
      getRowId={(row) => row.id}
      remoteOperations={{ summaries: true }}
      summaries={{
        totalItems: [{ id: 'value-total', columnId: 'value', summaryType: 'sum', label: 'Total' }],
        remoteValues: { 'value-total': 9_999 },
      }}
    />);
    expect(within(screen.getByRole('row', { name: 'Totals' })).getByText('9,999')).toBeInTheDocument();
  });

  it('renders configured fixed columns with persisted offsets', () => {
    const fixedColumns: DataGridColumn<Row>[] = [
      { ...columns[0], fixed: true },
      { ...columns[1], fixed: true, fixedPosition: 'right' },
    ];
    const view = render(<DataGrid
      columns={fixedColumns}
      rows={rows(1)}
      getRowId={(row) => row.id}
      columnFixing
    />);

    expect(view.container.querySelector('.data-grid-header-cell[data-column-id="id"]')).toHaveClass('is-fixed-left');
    expect(view.container.querySelector('.data-grid-header-cell[data-column-id="value"]')).toHaveClass('is-fixed-right');
    expect(view.container.querySelector('.data-grid-cell[data-column-id="id"]')).toHaveStyle({ '--data-grid-fixed-offset': 'var(--data-grid-pin-1, 0px)' });
  });

  it('bounds mounted cells by default and supports opting out of column virtualization', () => {
    const wideColumns: DataGridColumn<Row>[] = Array.from({ length: 100 }, (_, index) => ({
      id: `column-${index}`,
      header: `Column ${index}`,
      accessor: (row) => `${row.id}:${index}`,
      size: 140,
    }));
    const unvirtualized = render(<DataGrid columns={wideColumns} rows={rows(2)} getRowId={(row) => row.id} columnVirtualization={false} />);
    expect(unvirtualized.container.querySelectorAll('[role="cell"]')).toHaveLength(200);
    unvirtualized.unmount();

    const virtualized = render(<DataGrid columns={wideColumns} rows={rows(2)} getRowId={(row) => row.id} />);
    expect(virtualized.container.querySelectorAll('[role="columnheader"]').length).toBeLessThan(20);
    expect(virtualized.container.querySelectorAll('[role="cell"]').length).toBeLessThan(40);
    expect(virtualized.container.querySelector('.data-grid-column-spacer')).toBeInTheDocument();

    const viewport = virtualized.container.querySelector('.data-grid-scroll') as HTMLDivElement;
    viewport.scrollLeft = 7_000;
    fireEvent.scroll(viewport);
    return waitFor(() => {
      expect(virtualized.container.querySelector('[role="columnheader"][data-column-id="column-50"]')).toBeInTheDocument();
      expect(virtualized.container.querySelector('[role="columnheader"][data-column-id="column-0"]')).not.toBeInTheDocument();
    });
  });

  it('cancels a queued horizontal virtualization update on unmount', () => {
    vi.useFakeTimers();
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame');
    const view = render(<DataGrid columns={columns} rows={rows(2)} getRowId={(row) => row.id} columnVirtualization />);
    const viewport = view.container.querySelector('.data-grid-scroll') as HTMLDivElement;
    viewport.scrollLeft = 100;
    fireEvent.scroll(viewport);
    view.unmount();
    expect(cancelFrame).toHaveBeenCalled();
    act(() => vi.runAllTimers());
    vi.useRealTimers();
  });

  it('requests each infinite page once near the viewport end', () => {
    vi.useFakeTimers();
    const onLoadMore = vi.fn();
    const view = render(<DataGrid
      columns={columns}
      rows={rows(20)}
      getRowId={(row) => row.id}
      paging={{ mode: 'infinite', hasNextPage: true, loadKey: 'cursor-1', onLoadMore }}
      rowHeightMode="fixed"
      rowHeight={30}
    />);
    const viewport = view.container.querySelector('.data-grid-scroll') as HTMLDivElement;
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, value: 300 },
      scrollHeight: { configurable: true, value: 600 },
    });
    viewport.scrollTop = 300;
    fireEvent.scroll(viewport);
    act(() => vi.runAllTimers());
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    fireEvent.scroll(viewport);
    act(() => vi.runAllTimers());
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    view.rerender(<DataGrid
      columns={columns}
      rows={rows(20)}
      getRowId={(row) => row.id}
      paging={{ mode: 'infinite', hasNextPage: true, loadKey: 'cursor-2', onLoadMore }}
      rowHeightMode="fixed"
      rowHeight={30}
    />);
    fireEvent.scroll(viewport);
    act(() => vi.runAllTimers());
    expect(onLoadMore).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it.each([true, { filtering: true }])('hides loaded-row filter counts with remote operations %j', (remoteOperations) => {
    const data = rows(2);
    const getRowId = (row: Row) => row.id;
    const view = render(<DataGrid columns={columns} rows={data} getRowId={getRowId} />);

    fireEvent.click(screen.getByRole('button', { name: 'Filter ID' }));
    expect(screen.getByRole('checkbox', { name: 'row-0 (1)' })).toBeInTheDocument();

    view.rerender(<DataGrid columns={columns} rows={data} getRowId={getRowId} remoteOperations={remoteOperations} />);
    expect(screen.getByRole('checkbox', { name: 'row-0' })).toBeInTheDocument();
    expect(screen.getByRole('dialog').querySelector('.data-grid-filter-option-count')).toBeNull();
  });

  it('loads remote filter values and emits explicit include semantics', async () => {
    const onQueryChange = vi.fn<(query: DataGridQueryState) => void>();
    const load = vi.fn().mockResolvedValue({
      items: [{ key: 'remote:a', label: 'Remote A', count: 6 }],
    });
    render(<DataGrid
      columns={columns}
      rows={rows(1)}
      getRowId={(row) => row.id}
      remoteOperations={{ filtering: true }}
      onQueryChange={onQueryChange}
      filterOptionsSource={{ load, debounceMs: 0 }}
      requestLimit={false}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Filter ID' }));
    expect(await screen.findByRole('checkbox', { name: 'Remote A' })).toBeInTheDocument();
    expect(screen.getByRole('dialog').querySelector('.data-grid-filter-option-count')).toBeNull();
    expect(load).toHaveBeenCalledWith(expect.objectContaining({
      columnId: 'id',
      search: '',
      pageSize: 100,
      signal: expect.any(AbortSignal),
    }));

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));
    await waitFor(() => expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({
      valueFilters: { id: { mode: 'include', keys: [] } },
    })));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Remote A' }));
    await waitFor(() => expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({
      valueFilters: { id: { mode: 'include', keys: ['remote:a'] } },
    })));
  });

  it('omits its own filters and keeps choices stable until reopening with a changed query', async () => {
    const query: DataGridQueryState = {
      globalFilter: 'north',
      columnFilters: [{ id: 'value', value: '10' }, { id: 'id', value: 'row' }],
      valueFilters: { value: { mode: 'include', keys: ['number:10'] }, id: { mode: 'exclude', keys: ['string:old'] } },
      excludedValues: { value: ['number:20'], id: ['string:old'] },
      comparisons: { value: { operator: 'gte', value: '10' }, other: { operator: 'lt', value: '50' } },
      sorting: [{ id: 'value', desc: true }], pageIndex: 4, pageSize: 10,
    };
    const original = structuredClone(query);
    let resolve!: (page: { items: { key: string; label: string }[] }) => void;
    const load = vi.fn().mockImplementationOnce(() => new Promise(accept => { resolve = accept; }))
      .mockResolvedValue({ items: [{ key: 'number:30', label: '30' }] });
    const source = { load, debounceMs: 0 };
    const cache = new Map();
    const requestLimiter = createDataGridRequestLimiter({ minimumIntervalMs: 0 });
    const popup = (active: DataGridQueryState) => <DataGridFilterPopup
      anchorRect={new DOMRect(0, 0, 100, 30)} columnId="value" columnLabel="Value" options={[]}
      dataType="number" remoteOptions={{ source, query: active, cache, requestLimiter }}
      onToggle={vi.fn()} onToggleAll={vi.fn()} onComparisonChange={vi.fn()} onClose={vi.fn()}/>;
    const view = render(popup(query));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(load.mock.calls[0][0].query).toEqual({
      globalFilter: 'north', columnFilters: [{ id: 'id', value: 'row' }],
      valueFilters: { id: query.valueFilters.id }, excludedValues: { id: ['string:old'] },
      comparisons: { other: query.comparisons.other }, sorting: query.sorting,
    });
    const signal = load.mock.calls[0][0].signal as AbortSignal;
    const changedOwn: DataGridQueryState = { ...query, columnFilters: query.columnFilters.slice(1),
      valueFilters: { ...query.valueFilters, value: { mode: 'exclude', keys: ['number:30'] } },
      excludedValues: { ...query.excludedValues, value: ['number:30'] },
      comparisons: { ...query.comparisons, value: { operator: 'lte', value: '100' } } };
    view.rerender(popup(changedOwn));
    expect(signal.aborted).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ items: [{ key: 'number:20', label: '20' }] }));
    expect(await screen.findByRole('checkbox', { name: '20' })).toBeInTheDocument();
    view.rerender(popup(query));
    expect(load).toHaveBeenCalledTimes(1);
    const changedOther: DataGridQueryState = { ...query, comparisons: { ...query.comparisons, other: { operator: 'lt', value: '40' } } };
    view.rerender(popup(changedOther));
    expect(screen.getByRole('checkbox', { name: '20' })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
    view.unmount();
    render(popup(changedOther));
    expect(await screen.findByRole('checkbox', { name: '30' })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[1][0].query.comparisons.other.value).toBe('40');
    expect(query).toEqual(original);
    requestLimiter.dispose();
  });

  it('automatically requests the next remote filter-value page near the bottom and aborts on close', async () => {
    let pendingSignal: AbortSignal | undefined;
    const load = vi.fn()
      .mockResolvedValueOnce({ items: [{ key: 'a', label: 'A' }], nextCursor: 'next' })
      .mockResolvedValueOnce({ items: [{ key: 'b', label: 'B' }], nextCursor: 'last' })
      .mockImplementationOnce(({ signal }: { signal: AbortSignal }) => new Promise((_, reject) => {
        pendingSignal = signal;
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }));
    const view = render(<DataGrid
      columns={columns}
      rows={rows(1)}
      getRowId={(row) => row.id}
      remoteOperations={{ filtering: true }}
      filterOptionsSource={{ load }}
      requestLimit={false}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Filter ID' }));
    const viewport = screen.getByRole('dialog').querySelector<HTMLElement>('.data-grid-filter-scroll > div')!;
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, value: 100 },
      scrollHeight: { configurable: true, value: 200 },
    });
    expect(await screen.findByRole('checkbox', { name: 'A' })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
    viewport.scrollTop = 100;
    fireEvent.scroll(viewport);
    expect(await screen.findByRole('checkbox', { name: 'B' })).toBeInTheDocument();
    await waitFor(() => expect(load.mock.calls.map(([request]) => request.cursor)).toEqual([undefined, 'next', 'last']));
    expect(pendingSignal?.aborted).toBe(false);
    view.unmount();
    expect(pendingSignal?.aborted).toBe(true);
  });
});
