/** Checks that data grid remote requests keeps an initial filter-option error stopped until explicit retry. */

import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import { DataGridFilterPopup } from '../DataGridFilterPopup';
import { createDataGridPageSource, type DataGridPage } from '../DataGridPageSource';
import { createDataGridRequestLimiter } from '../DataGridRequestLimiter';
import type { DataGridQueryState } from '../DataGrid.types';

// Regression coverage for request ownership, explicit retries, and stable row snapshots.

type Row = { id: string; amount: number };
const getRowId = (row: Row) => row.id;
const columns = [{ id: 'amount', header: 'Amount', dataType: 'number' as const, accessor: (row: Row) => row.amount }];
const page = (start: number): DataGridPage<Row> => ({ rows: Array.from({ length: 100 }, (_, i) => ({ id: String(start + i), amount: start + i })), before: start ? String(start - 100) : null, after: String(start + 100) });
const query: DataGridQueryState = { globalFilter: '', columnFilters: [], valueFilters: {}, excludedValues: {}, comparisons: {}, sorting: [] };
const resources: Array<{ dispose(): void }> = [];
const own = <T extends { dispose(): void }>(resource: T): T => { resources.push(resource); return resource; };
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const report = (name: string, details: unknown) => console.log(JSON.stringify({ name, details }));
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => { cleanup(); resources.splice(0).forEach(resource => resource.dispose()); vi.useRealTimers(); });

describe('remote request ownership', () => {
  it('keeps an initial filter-option error stopped until explicit retry', async () => {
    const requestLimiter = own(createDataGridRequestLimiter({ minimumIntervalMs: 1000 }));
    const source = { load: vi.fn(async () => { throw new Error('Server unavailable'); }) };
    const view = render(<DataGridFilterPopup columnId="amount" columnLabel="Amount" anchorRect={new DOMRect()}
      options={[]} dataType="number" remoteOptions={{ source, query, cache: new Map(), requestLimiter }}
      onValueFilterChange={vi.fn()} onComparisonChange={vi.fn()} onClose={vi.fn()} />);
    await flush(); await tick(3000);
    expect(source.load).toHaveBeenCalledTimes(1);
    fireEvent.click(view.getByRole('button', { name: 'Retry' })); await flush();
    expect(source.load).toHaveBeenCalledTimes(2);
  });

  it('stops automatic filter-option loading after a next-page error', async () => {
    const requestLimiter = own(createDataGridRequestLimiter({ minimumIntervalMs: 1000 }));
    const starts: Array<{ cursor?: string; time: number }> = [];
    let recovered = false;
    const source = { debounceMs: 0, load: vi.fn(async ({ cursor }: { cursor?: string }) => {
      starts.push({ cursor, time: Date.now() });
      if (!cursor) return { items: [{ key: '0', label: 'Option 0' }], nextCursor: '100' };
      if (recovered) return { items: [{ key: '1', label: 'Option 1' }] };
      throw new Error('Server unavailable');
    }) };
    const view = render(<DataGridFilterPopup columnId="amount" columnLabel="Amount" anchorRect={new DOMRect()}
      options={[]} dataType="number" remoteOptions={{ source, query, cache: new Map(), requestLimiter }}
      onValueFilterChange={vi.fn()} onComparisonChange={vi.fn()} onClose={vi.fn()} />);
    // In jsdom the zero-size viewport is at its end, so a short initial page loads more.
    await flush(); await tick(1000); await tick(1000); await tick(1000);
    report('filter-append-failure-loop', { starts, alert: view.queryByRole('alert')?.textContent });
    expect(starts).toHaveLength(2);
    expect(view.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    fireEvent.scroll(document.querySelector('.data-grid-filter-scroll > div')!);
    await tick(1000); expect(starts).toHaveLength(2);
    fireEvent.click(view.getByRole('button', { name: 'Retry' })); await flush();
    await tick(2000); expect(starts).toHaveLength(3);
    recovered = true;
    fireEvent.click(view.getByRole('button', { name: 'Retry' })); await flush();
    expect(starts).toHaveLength(4);
    expect(starts.slice(1).every(start => start.cursor === '100')).toBe(true);
    expect(view.getByRole('checkbox', { name: 'Option 1' })).toBeInTheDocument();
  });

  it('uses the current callback when a queued query finally starts', async () => {
    const oldHandler = vi.fn(); const currentHandler = vi.fn();
    const props = { columns, getRowId, rows: page(0).rows, remoteOperations: true };
    const view = render(<DataGrid {...props} onQueryChange={oldHandler} />); await flush();
    view.rerender(<DataGrid {...props} globalFilter="latest" onQueryChange={oldHandler} />); await flush();
    view.rerender(<DataGrid {...props} globalFilter="latest" onQueryChange={currentHandler} />); await tick(1000);
    report('queued-callback-replacement', { old: oldHandler.mock.calls.map(([q]) => q.globalFilter), current: currentHandler.mock.calls.map(([q]) => q.globalFilter) });
    expect(currentHandler).toHaveBeenCalledWith(expect.objectContaining({ globalFilter: 'latest' }));
    expect(oldHandler).toHaveBeenCalledTimes(1);
  });

  it.each(['1', '2'])('loads a replaced source once with current filter %s', async nextFilter => {
    const starts: Array<{ source: string; filter: string; time: number }> = [];
    const makeSource = (name: string) => own(createDataGridPageSource<Row>({ getRowId, load: async ({ query }) => {
      starts.push({ source: name, filter: String(query.columnFilters[0]?.value ?? ''), time: Date.now() });
      return { ...page(0), after: null };
    } }));
    const first = makeSource('first'); const second = makeSource('second');
    const view = render(<DataGrid columns={columns} getRowId={getRowId} dataSource={first} columnFilters={[{ id: 'amount', value: '1' }]} />);
    await flush(); await tick(2000);
    // Column filters are not deferred; source and complete query change together.
    view.rerender(<DataGrid columns={columns} getRowId={getRowId} dataSource={second} columnFilters={[{ id: 'amount', value: nextFilter }]} />);
    await tick(2000);
    report('source-replacement', starts);
    expect(starts.filter(start => start.source === 'second')).toHaveLength(1);
    expect(starts.at(-1)).toEqual({ source: 'second', filter: nextFilter, time: 2000 });
  });

  it('invalidates a superseded filter before a simultaneous interval reduction dispatches it', async () => {
    const starts: string[] = [];
    const source = own(createDataGridPageSource<Row>({ getRowId, load: async ({ query }) => {
      starts.push(String(query.columnFilters[0]?.value ?? '')); return { ...page(0), after: null };
    } }));
    const props = { columns, getRowId, dataSource: source };
    const view = render(<DataGrid {...props} />); await flush();
    view.rerender(<DataGrid {...props} columnFilters={[{ id: 'amount', value: 'old' }]} />); await flush();
    view.rerender(<DataGrid {...props} columnFilters={[{ id: 'amount', value: 'latest' }]} requestLimit={false} />); await flush();
    report('interval-query-same-commit', starts);
    expect(starts).toEqual(['', 'latest']);
  });

  it('applies an increased interval before dispatching a query from the same commit', async () => {
    const starts: number[] = [];
    const onQueryChange = vi.fn(() => starts.push(Date.now()));
    const props = { columns, getRowId, rows: page(0).rows, remoteOperations: true, onQueryChange };
    const view = render(<DataGrid {...props} requestLimit={false} />); await flush();
    view.rerender(<DataGrid {...props} requestLimit={{ minimumIntervalMs: 2000 }} columnFilters={[{ id: 'amount', value: 'latest' }]} />);
    await tick(1999); expect(starts).toEqual([0]);
    await tick(1); expect(starts).toEqual([0, 2000]);
  });

  it('drops the queued previous page while a filter resets standard pagination', async () => {
    const onQueryChange = vi.fn();
    const props = { columns, getRowId, rows: page(0).rows, remoteOperations: true, onQueryChange,
      paging: { mode: 'standard' as const, pageSize: 100, totalRowCount: 5000 } };
    const view = render(<DataGrid {...props} />); await flush();
    fireEvent.click(view.getByRole('button', { name: 'Next' })); await flush();
    view.rerender(<DataGrid {...props} requestLimit={false} columnFilters={[{ id: 'amount', value: 'latest' }]} />); await flush();
    expect(onQueryChange.mock.calls.map(([q]) => [q.pageIndex, q.columnFilters[0]?.value ?? ''])).toEqual([[0, ''], [0, 'latest']]);
  });
});

describe('retained rows and empty-page progress', () => {
  it('reuses local choices through loading, error, and retry until records change', async () => {
    const filterValue = vi.fn((row: Row) => row.amount);
    const indexedColumns = [{ ...columns[0], filterValue }];
    let rejectNext!: (error: Error) => void;
    let resolveNext!: (page: DataGridPage<Row>) => void;
    const source = own(createDataGridPageSource<Row>({ getRowId, maxPages: 8, load: ({ cursor }) => cursor === '800'
      ? new Promise((resolve, reject) => { resolveNext = resolve; rejectNext = reject; }) : Promise.resolve(page(Number(cursor ?? 0))),
    }));
    const view = render(<DataGrid columns={indexedColumns} getRowId={getRowId} dataSource={source} requestLimit={false} />);
    await flush();
    for (let i = 0; i < 7; i++) { source.loadAfter(); await flush(); }
    expect(source.getSnapshot().rows).toHaveLength(800);
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await flush();
    act(() => view.getByRole('dialog', { name: 'Filter Amount' }).focus());
    filterValue.mockClear();
    view.rerender(<DataGrid columns={indexedColumns} getRowId={getRowId} dataSource={source} requestLimit={false} />); await flush();
    expect(filterValue.mock.calls.length).toBe(0);
    const previousRows = source.getSnapshot().rows;
    source.setVisibleRows(['799']);
    source.loadAfter(); await flush();
    report('loading-only-index-rebuild', { retained: source.getSnapshot().rows.length,
      recordsUnchanged: source.getSnapshot().rows.every((row, index) => row === previousRows[index]),
      filterValueCalls: filterValue.mock.calls.length });
    expect(filterValue.mock.calls.length).toBe(0);
    expect(source.getSnapshot().rows).toBe(previousRows);
    rejectNext(new Error('Offline')); await flush();
    expect(source.getSnapshot().rows).toBe(previousRows);
    expect(filterValue.mock.calls.length).toBe(0);
    source.retry(); await flush();
    expect(source.getSnapshot().rows).toBe(previousRows);
    expect(filterValue.mock.calls.length).toBe(0);
    resolveNext(page(800)); await flush();
    expect(source.getSnapshot().rows[0].amount).toBe(100);
    expect(source.getSnapshot().rows.at(-1)?.amount).toBe(899);
    expect(filterValue).toHaveBeenCalledWith(expect.objectContaining({ amount: 899 }));
  });

  it('rejects a two-cursor cycle through empty remote pages', async () => {
    const starts: Array<string | null> = [];
    let repaired = false;
    const source = own(createDataGridPageSource<Row>({ getRowId, load: async ({ cursor }) => {
      starts.push(cursor);
      return repaired ? { ...page(0), before: null, after: null } : { rows: [], before: null, after: cursor === 'A' ? 'B' : 'A' };
    } }));
    source.setQuery(query); await flush();
    for (let i = 0; i < 20; i++) { source.loadAfter(); await flush(); }
    report('empty-cursor-cycle', { starts, pageCount: source.getSnapshot().pageCount, error: source.getSnapshot().error });
    expect(source.getSnapshot().error).toBeInstanceOf(Error);
    expect(starts.length).toBeLessThanOrEqual(4);
    repaired = true; source.retry(); await flush();
    expect(source.getSnapshot().error).toBeNull();
    expect(source.getSnapshot().rows).toHaveLength(100);
  });

  it.each(['before', 'after'] as const)('detects long empty-page cycles while loading %s with bounded state', async direction => {
    let requests = 0;
    const source = own(createDataGridPageSource<Row>({ getRowId, load: async ({ cursor }) => {
      requests++;
      if (cursor === null) return direction === 'before'
        ? { ...page(100), before: '0', after: null } : { rows: [], before: null, after: '0' };
      return { rows: [], before: null, after: null, [direction]: String((Number(cursor) + 1) % 97) };
    } }));
    source.setQuery(query); await flush();
    const loadNext = direction === 'before' ? source.loadBefore : source.loadAfter;
    for (let i = 0; i < 400 && !source.getSnapshot().error; i++) { loadNext(); await flush(); }
    expect(String(source.getSnapshot().error)).toContain('cycle');
    expect(requests).toBeLessThan(400);
    expect(source.getSnapshot().pageCount).toBe(1);
  });

  it('allows a long sequence of distinct empty pages to reach records', async () => {
    const source = own(createDataGridPageSource<Row>({ getRowId, load: async ({ cursor }) => {
      const index = Number(cursor ?? 0);
      return index < 200 ? { rows: [], before: null, after: String(index + 1) } : { ...page(1000), before: null, after: null };
    } }));
    source.setQuery(query); await flush();
    for (let i = 0; i < 200; i++) { source.loadAfter(); await flush(); }
    expect(source.getSnapshot().error).toBeNull();
    expect(source.getSnapshot().rows[0].amount).toBe(1000);
    expect(source.getSnapshot().pageCount).toBe(1);
  });
});

