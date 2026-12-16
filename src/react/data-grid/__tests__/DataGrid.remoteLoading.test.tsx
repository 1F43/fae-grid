/** Checks that data grid remote loading traverses 50,000 records forward and backward while retaining at most 800 rows. */

import React, { StrictMode } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import { DataGridFilterPopup } from '../DataGridFilterPopup';
import { createDataGridPageSource, type DataGridPage } from '../DataGridPageSource';
import { createDataGridRequestLimiter } from '../DataGridRequestLimiter';
import { requestRetryAfterMs } from '../requestRetryAfter';
import type { DataGridQueryState } from '../DataGrid.types';

// These tests exercise scheduling and query correctness. The browser harness
// separately uses the real virtualizer, layout engine, HTTP server and GC.

type RecordRow = { id: string; amount: number; name: string };
const query: DataGridQueryState = { globalFilter: '', columnFilters: [], valueFilters: {}, excludedValues: {}, comparisons: {}, sorting: [] };
const columns = [{ id: 'amount', header: 'Amount', dataType: 'number' as const, accessor: (r: RecordRow) => r.amount }];
const getRowId = (r: RecordRow) => r.id;
const record = (i: number): RecordRow => ({ id: String(i), amount: i, name: `Record ${i}` });
const onePage = (i: number): DataGridPage<RecordRow> => ({ rows: [record(i)], before: null, after: null });
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const resources: Array<{ dispose(): void }> = [];
const own = <T extends { dispose(): void }>(resource: T): T => { resources.push(resource); return resource; };

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); resources.splice(0).forEach(r => r.dispose()); vi.useRealTimers(); });

describe('large remote datasets and failures', () => {
  it('traverses 50,000 records forward and backward while retaining at most 800 rows', async () => {
    let active = 0, maximumActive = 0, maximumRows = 0;
    const source = own(createDataGridPageSource<RecordRow>({ getRowId, pageSize: 100, maxPages: 8,
      load: async ({ cursor, limit, signal }) => {
        active++; maximumActive = Math.max(maximumActive, active);
        await Promise.resolve(); expect(signal.aborted).toBe(false);
        const start = Number(cursor ?? 0); active--;
        return { rows: Array.from({ length: limit }, (_, i) => record(start + i)),
          before: start === 0 ? null : String(start - limit), after: start + limit >= 50000 ? null : String(start + limit) };
      },
    }));
    source.subscribe(() => { maximumRows = Math.max(maximumRows, source.getSnapshot().rows.length); });
    source.setQuery(query); await flush();
    for (let start = 100; start < 50000; start += 100) {
      source.setVisibleRows([String(start - 1)]); source.loadAfter(); source.loadAfter(); await flush();
      expect(source.getSnapshot().rows.at(-1)?.id).toBe(String(start + 99));
    }
    expect(source.getSnapshot().after).toBeNull();
    for (let start = 49100; start >= 0; start -= 100) {
      source.setVisibleRows([source.getSnapshot().rows[0].id]); source.loadBefore(); await flush();
      expect(source.getSnapshot().rows[0].id).toBe(String(start));
    }
    expect(maximumRows).toBe(800); expect(maximumActive).toBe(1);
    source.dispose(); expect(vi.getTimerCount()).toBe(0);
    console.log(JSON.stringify({ case: '50k-bidirectional', maximumRows, maximumActive, disposedRows: source.getSnapshot().rows.length }));
  });

  it('rejects late results after twenty rapid server query replacements', async () => {
    const resolvers: Array<(value: DataGridPage<RecordRow>) => void> = [];
    const calls: DataGridQueryState[] = [];
    const source = own(createDataGridPageSource<RecordRow>({ getRowId,
      load: ({ query }) => { calls.push(query); return new Promise(resolve => resolvers.push(resolve)); },
    }));
    source.setQuery(query); await flush();
    for (let i = 1; i <= 20; i++) source.setQuery({ ...query, globalFilter: String(i), sorting: [{ id: 'amount', desc: true }] });
    resolvers[0](onePage(0)); await flush();
    expect(source.getSnapshot().rows).toHaveLength(0); expect(calls).toHaveLength(2);
    expect(calls[1].globalFilter).toBe('20'); resolvers[1](onePage(20)); await flush();
    expect(source.getSnapshot().rows[0].id).toBe('20');
  });

  it('surfaces HTTP 429-style errors without an automatic retry storm and recovers explicitly', async () => {
    const error = Object.assign(new Error('Too many requests'), { status: 429, retryAfterMs: 5000 });
    const load = vi.fn().mockRejectedValueOnce(error).mockResolvedValue(onePage(7));
    const source = own(createDataGridPageSource<RecordRow>({ getRowId, load }));
    source.setQuery(query); await flush();
    for (let i = 0; i < 1000; i++) source.loadAfter();
    await vi.advanceTimersByTimeAsync(10000);
    expect(load).toHaveBeenCalledTimes(1); expect(source.getSnapshot().error).toBe(error);
    source.retry(); await flush(); expect(source.getSnapshot().rows[0].id).toBe('7');
  });

  it('cleans subscriptions, rows and pending deadlines after 100 owner lifecycle cycles', async () => {
    for (let i = 0; i < 100; i++) {
      const source = createDataGridPageSource<RecordRow>({ getRowId, load: async () => ({ ...onePage(0), after: '100' }) });
      const listener = vi.fn(); const off = source.subscribe(listener);
      source.setQuery(query); await flush(); off(); const count = listener.mock.calls.length;
      source.dispose(); source.loadAfter(); source.setQuery(query);
      expect(source.getSnapshot().rows).toHaveLength(0); expect(listener).toHaveBeenCalledTimes(count);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports the deadline when an adapter honors abort and allows retry', async () => {
    const source = own(createDataGridPageSource<RecordRow>({ getRowId, timeoutMs: 100,
      load: ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
    }));
    source.setQuery(query); await flush(); await vi.advanceTimersByTimeAsync(100);
    expect(source.getSnapshot().loading).toBeNull(); expect(String(source.getSnapshot().error)).toContain('timed out');
    source.retry(); await flush(); expect(source.getSnapshot().loading).toBe('initial');
  });
});

describe('request limiter stress', () => {
  it('honors Retry-After for retries and other transports sharing the grid', async () => {
    const limiter = own(createDataGridRequestLimiter());
    const starts: number[] = [];
    const load = vi.fn(() => {
      starts.push(Date.now());
      return load.mock.calls.length === 1
        ? Promise.reject({ status: 429, headers: new Headers({ 'Retry-After': '5' }) })
        : Promise.resolve(onePage(1));
    });
    const source = own(createDataGridPageSource<RecordRow>({ getRowId, load }));
    source.setRequestLimiter!(limiter); source.setQuery(query); await flush();
    source.retry(); source.retry();
    const choices = limiter.schedule('filter:amount', () => starts.push(Date.now()));
    await vi.advanceTimersByTimeAsync(4999); expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1000); await choices;
    expect(starts.map(t => t - starts[0])).toEqual([0, 5000, 6000]);
    source.dispose(); limiter.dispose(); expect(vi.getTimerCount()).toBe(0);
  });

  it('accepts adapter cooldowns and HTTP dates without negative or invalid waits', () => {
    const now = Date.UTC(2026, 8, 12);
    expect(requestRetryAfterMs({ retryAfterMs: 1250 }, now)).toBe(1250);
    expect(requestRetryAfterMs({ response: { headers: { 'Retry-After': new Date(now + 5000).toUTCString() } } }, now)).toBe(5000);
    expect(requestRetryAfterMs({ retryAfter: new Date(now - 1000).toUTCString() }, now)).toBe(0);
    expect(requestRetryAfterMs({ retryAfter: 'invalid' }, now)).toBe(0);
  });

  it('coalesces 10,000 query changes and bounds distinct pending keys to 32', async () => {
    const limiter = own(createDataGridRequestLimiter());
    await limiter.schedule('initial', () => undefined);
    const starts: number[] = [];
    const jobs = Array.from({ length: 10000 }, (_, i) => limiter.schedule('query', () => starts.push(i)).catch(e => e.name));
    await vi.advanceTimersByTimeAsync(1000); await Promise.all(jobs);
    expect(starts).toEqual([9999]);
    const results = Array.from({ length: 100 }, (_, i) => limiter.schedule(`distinct-${i}`, () => i).catch(e => e.message));
    await vi.advanceTimersByTimeAsync(32000);
    expect((await Promise.all(results)).filter(r => r === 'DataGrid request queue is full.')).toHaveLength(68);
    limiter.dispose(); expect(vi.getTimerCount()).toBe(0);
  });

  it('spaces query, page and filter starts with a slow in-flight request', async () => {
    const limiter = own(createDataGridRequestLimiter()); const starts: number[] = [];
    let resolve!: () => void;
    const a = limiter.schedule('query', () => { starts.push(Date.now()); return new Promise<void>(r => { resolve = r; }); });
    const b = limiter.schedule('filter:amount', () => starts.push(Date.now()));
    const c = limiter.schedule('page', () => starts.push(Date.now()));
    await vi.advanceTimersByTimeAsync(2000); resolve(); await Promise.all([a, b, c]);
    expect(starts.map(t => t - starts[0])).toEqual([0, 1000, 2000]);
  });
});

describe('remote loading regressions', () => {
  it('continues remote query loading after React StrictMode effect replay', async () => {
    const load = vi.fn(async () => onePage(0));
    const source = own(createDataGridPageSource<RecordRow>({ getRowId, load }));
    const view = render(<StrictMode><DataGrid columns={columns} getRowId={getRowId} dataSource={source} /></StrictMode>);
    await flush();
    view.rerender(<StrictMode><DataGrid columns={columns} getRowId={getRowId} dataSource={source} globalFilter="changed" /></StrictMode>);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(load.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('emits numeric comparison changes for server filtering without paging', async () => {
    const onQueryChange = vi.fn();
    const props = { columns, rows: [record(0)], getRowId, remoteOperations: true, onQueryChange, requestLimit: false as const };
    const view = render(<DataGrid {...props} />); await flush();
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' }));
    fireEvent.click(view.getByText('Compare'));
    fireEvent.change(view.getByLabelText('Filter value'), { target: { value: '1000' } }); await flush();
    expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ comparisons: { amount: expect.objectContaining({ operator: 'gte', value: '1000' }) } }));
  });

  it('does not lose a queued infinite page when its parent rerenders', async () => {
    const onLoadMore = vi.fn(); const onQueryChange = vi.fn(); const rows = Array.from({ length: 100 }, (_, i) => record(i));
    const props = { columns, rows, getRowId, remoteOperations: true, onQueryChange, rowHeightMode: 'fixed' as const };
    const paging = () => ({ mode: 'infinite' as const, hasNextPage: true, loadKey: 'page-2', onLoadMore });
    const view = render(<DataGrid {...props} paging={paging()} />);
    const viewport = view.container.querySelector('.data-grid-scroll')!;
    Object.defineProperties(viewport, { clientHeight: { configurable: true, value: 300 }, scrollHeight: { configurable: true, value: 3000 } });
    viewport.scrollTop = 2700; fireEvent.scroll(viewport); await flush();
    expect(onLoadMore).not.toHaveBeenCalled();
    view.rerender(<DataGrid {...props} paging={paging()} />); await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); }); fireEvent.scroll(viewport); await flush();
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('invalidates the old source query as soon as a new filter is queued', async () => {
    let resolve!: (value: DataGridPage<RecordRow>) => void; let signal!: AbortSignal;
    const source = own(createDataGridPageSource<RecordRow>({ getRowId,
      load: request => { signal = request.signal; return new Promise(r => { resolve = r; }); },
    }));
    const view = render(<DataGrid columns={columns} getRowId={getRowId} dataSource={source} />); await flush();
    view.rerender(<DataGrid columns={columns} getRowId={getRowId} dataSource={source} globalFilter="new" />); await flush();
    const abortedAtEdit = signal.aborted; resolve(onePage(0)); await flush();
    expect({ abortedAtEdit, staleRows: source.getSnapshot().rows.length }).toEqual({ abortedAtEdit: true, staleRows: 0 });
  });

  it('keeps actual transport starts 1000 ms apart when an aborted request settles late', async () => {
    const starts: number[] = []; const resolvers: Array<(page: DataGridPage<RecordRow>) => void> = [];
    const source = own(createDataGridPageSource<RecordRow>({ getRowId,
      load: () => { starts.push(Date.now()); return new Promise(r => resolvers.push(r)); },
    }));
    const filterOptionsSource = { load: async () => { starts.push(Date.now()); return { items: [] }; }, debounceMs: 0 };
    const props = { columns, getRowId, dataSource: source, filterOptionsSource };
    const view = render(<DataGrid {...props} />); await flush();
    view.rerender(<DataGrid {...props} globalFilter="new" />); await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    resolvers[0](onePage(0)); await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    console.log(JSON.stringify({ case: 'late-abort-transport-starts', starts: starts.map(t => t - starts[0]) }));
    expect(starts).toHaveLength(3);
    expect(starts.slice(1).every((t, i) => t - starts[i] >= 1000)).toBe(true);
  });

  it('keeps a deadline observable after query replacement when an adapter ignores abort', async () => {
    let resolve!: (page: DataGridPage<RecordRow>) => void;
    const load = vi.fn(() => new Promise<DataGridPage<RecordRow>>(done => { resolve = done; }));
    const source = own(createDataGridPageSource<RecordRow>({ getRowId, timeoutMs: 100, load }));
    source.setQuery(query); await flush(); await vi.advanceTimersByTimeAsync(50);
    source.setQuery({ ...query, globalFilter: 'replacement' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(source.getSnapshot().error).toBeInstanceOf(Error);
    source.retry(); expect(load).toHaveBeenCalledTimes(1);
    resolve(onePage(0)); await flush();
    expect(source.getSnapshot().rows).toHaveLength(0);
    source.retry(); await flush(); expect(load).toHaveBeenCalledTimes(2);
    resolve(onePage(1)); await flush(); expect(source.getSnapshot().rows[0].id).toBe('1');
  });

  it('cancels a queued source request on unmount and resumes its query on remount', async () => {
    const load = vi.fn(async () => onePage(0));
    const source = own(createDataGridPageSource<RecordRow>({ getRowId, load }));
    const props = { columns, getRowId, dataSource: source };
    const view = render(<DataGrid {...props} />); await flush();
    view.rerender(<DataGrid {...props} globalFilter="new" />); await flush(); view.unmount();
    await vi.advanceTimersByTimeAsync(2000); expect(load).toHaveBeenCalledTimes(1);
    const next = render(<DataGrid {...props} globalFilter="new" />); await flush();
    expect(load).toHaveBeenCalledTimes(2); expect(source.getSnapshot().rows).toHaveLength(1);
    next.unmount(); source.dispose(); await flush(); expect(vi.getTimerCount()).toBe(0);
  });
});

describe('remote filter-option retention', () => {
  it('caps a 10,000-option dataset and keeps later options reachable through search', async () => {
    const cache = new Map();
    const requestLimiter = own(createDataGridRequestLimiter({ minimumIntervalMs: 0 }));
    const source = { cacheSize: 1, pageSize: 100, debounceMs: 0,
      load: vi.fn(async ({ cursor, search }: { cursor?: string; search?: string }) => {
        if (search === 'Option 9999') return { items: [{ key: '9999', label: 'Option 9999' }] };
        const start = Number(cursor ?? 0);
        return { items: Array.from({ length: 100 }, (_, i) => ({ key: String(start + i), label: `Option ${start + i}` })),
          nextCursor: start + 100 < 10000 ? String(start + 100) : undefined };
      }),
    };
    const view = render(<DataGridFilterPopup anchorRect={new DOMRect(0, 0, 100, 30)} columnId="amount" columnLabel="Amount"
      options={[]} dataType="number" remoteOptions={{ source, query, cache, requestLimiter }}
      onToggle={vi.fn()} onToggleAll={vi.fn()} onClose={vi.fn()} />);
    await flush();
    const viewport = view.getByRole('dialog').querySelector('.data-grid-filter-scroll > div')!;
    Object.defineProperties(viewport, { clientHeight: { configurable: true, value: 200 }, scrollHeight: { configurable: true, value: 1000 } });
    for (let page = 1; page < 100; page++) {
      viewport.scrollTop = 800; fireEvent.scroll(viewport); await flush();
    }
    expect(source.load).toHaveBeenCalledTimes(10);
    expect(cache.size).toBe(1); expect([...cache.values()][0].options).toHaveLength(1000);
    expect(view.getByRole('status')).toHaveTextContent('Showing 1,000 values. Search to narrow the results.');
    console.log(JSON.stringify({ case: 'filter-options-retention', cachedQueries: cache.size, cachedOptions: [...cache.values()][0].options.length, mountedCheckboxes: view.getAllByRole('checkbox').length }));
    fireEvent.change(view.getByLabelText('Search Amount values'), { target: { value: 'Option 9999' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(view.getByRole('checkbox', { name: 'Option 9999' })).toBeInTheDocument();
    expect(cache.size).toBe(1); expect([...cache.values()][0].options).toHaveLength(1);
    expect(view.queryByRole('status')).not.toBeInTheDocument();
  });
});
