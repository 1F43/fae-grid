/** Checks that data grid remote lifecycle releases the protected edge and its expiry timer when a transport fails. */

import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import { createDataGridPageSource, type DataGridPage } from '../DataGridPageSource';
import { createDataGridRequestLimiter } from '../DataGridRequestLimiter';
import type { DataGridQueryState } from '../DataGrid.types';

// Regression coverage for page expiry, remote filter state, and request ownership.
// The real browser harness separately checks the UI without virtualizer mocks.

type Row = { id: string; amount: number };
const getRowId = (row: Row) => row.id;
const columns = [{ id: 'amount', header: 'Amount', dataType: 'number' as const, accessor: (row: Row) => row.amount }];
const row = (amount: number): Row => ({ id: String(amount), amount });
const page = (start: number): DataGridPage<Row> => ({
  rows: Array.from({ length: 100 }, (_, i) => row(start + i)),
  before: start ? String(start - 100) : null, after: String(start + 100),
});
const query: DataGridQueryState = { globalFilter: '', columnFilters: [], valueFilters: {}, excludedValues: {}, comparisons: {}, sorting: [] };
const resources: Array<{ dispose(): void }> = [];
const own = <T extends { dispose(): void }>(value: T): T => { resources.push(value); return value; };
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const report = (name: string, details: unknown) => console.log(JSON.stringify({ name, details }));
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => { cleanup(); resources.splice(0).forEach(resource => resource.dispose()); vi.useRealTimers(); });

describe('remote page and request lifecycle regressions', () => {
  it.each(['after', 'before'] as const)('keeps retained pages contiguous when idle expiry races a delayed %s load', async direction => {
    let resolve!: (value: DataGridPage<Row>) => void;
    let delayed = false;
    const starts: Array<string | null> = [];
    const source = own(createDataGridPageSource<Row>({ getRowId, idleMs: 1000,
      load: ({ cursor }) => {
        starts.push(cursor);
        if (delayed) return new Promise(r => { resolve = r; });
        return Promise.resolve(page(Number(cursor ?? (direction === 'after' ? 0 : 300))));
      },
    }));
    source.setQuery(query); await flush();
    const loadNext = direction === 'after' ? source.loadAfter : source.loadBefore;
    loadNext(); await flush(); loadNext(); await flush();
    source.setVisibleRows([direction === 'after' ? '0' : '300']);
    await tick(999); delayed = true; loadNext(); await flush();
    await tick(2);
    const during = source.getSnapshot().rows.map(r => r.amount);
    expect(during).toHaveLength(300);
    // Only the active transport deadline remains; an expired protected edge must
    // not schedule a new expiry callback every millisecond.
    expect(vi.getTimerCount()).toBe(1);
    resolve(page(direction === 'after' ? 300 : 0)); await flush();
    const amounts = source.getSnapshot().rows.map(r => r.amount);
    const gaps = amounts.flatMap((value, index) => index && value !== amounts[index - 1] + 1 ? [[amounts[index - 1], value]] : []);
    report(`idle-expiry-${direction}`, { starts, during: [during[0], during.at(-1)], rows: amounts.length, gaps, error: source.getSnapshot().error });
    expect(gaps).toEqual([]);
  });

  it.each(['after', 'before'] as const)('protects a queued %s cursor across idle expiry', async direction => {
    const load = vi.fn(async ({ cursor }: { cursor: string | null }) => page(Number(cursor ?? (direction === 'after' ? 0 : 300))));
    const source = own(createDataGridPageSource<Row>({ getRowId, idleMs: 1000, load }));
    source.setQuery(query); await flush();
    const loadNext = direction === 'after' ? source.loadAfter : source.loadBefore;
    loadNext(); await flush(); loadNext(); await flush();
    source.setVisibleRows([direction === 'after' ? '0' : '300']);
    const limiter = own(createDataGridRequestLimiter({ minimumIntervalMs: 5000 }));
    await limiter.schedule('initial', () => undefined);
    source.setRequestLimiter!(limiter); loadNext(); await tick(2000);
    expect(load).toHaveBeenCalledTimes(3);
    expect(source.getSnapshot().rows).toHaveLength(300);
    expect(vi.getTimerCount()).toBe(1);
    await tick(3000);
    expect(source.getSnapshot().rows.map(r => r.amount)).toEqual(Array.from({ length: 400 }, (_, i) => i));
    expect(load).toHaveBeenCalledTimes(4);
    source.dispose(); limiter.dispose(); expect(vi.getTimerCount()).toBe(0);
  });

  it('releases the protected edge and its expiry timer when a transport fails', async () => {
    let reject!: (error: Error) => void;
    const source = own(createDataGridPageSource<Row>({ getRowId, idleMs: 1000,
      load: ({ cursor }) => cursor === '200' ? new Promise((_, fail) => { reject = fail; }) : Promise.resolve(page(Number(cursor ?? 0))),
    }));
    source.setQuery(query); await flush(); source.loadAfter(); await flush();
    source.setVisibleRows(['0']); source.loadAfter(); await tick(2000);
    expect(source.getSnapshot().rows).toHaveLength(200);
    reject(new Error('Transport failed')); await flush();
    expect(source.getSnapshot().rows.map(r => r.amount)).toEqual(Array.from({ length: 100 }, (_, i) => i));
    expect(source.getSnapshot().error).toBeInstanceOf(Error);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('delivers a queued caller-owned query after requestLimit changes', async () => {
    const onQueryChange = vi.fn();
    const props = { columns, getRowId, rows: page(0).rows, remoteOperations: true, onQueryChange };
    const view = render(<DataGrid {...props} />); await flush();
    view.rerender(<DataGrid {...props} globalFilter="Record 49" />); await flush();
    expect(onQueryChange).toHaveBeenCalledTimes(1);
    view.rerender(<DataGrid {...props} globalFilter="Record 49" requestLimit={{ minimumIntervalMs: 2000 }} />);
    await tick(5000);
    report('queued-query-config-change', onQueryChange.mock.calls.map(([q]) => q.globalFilter));
    expect(onQueryChange.mock.calls.at(-1)?.[0].globalFilter).toBe('Record 49');
    expect(onQueryChange).toHaveBeenCalledTimes(2);
    view.rerender(<DataGrid {...props} globalFilter="Record 49" requestLimit={false} />); await flush();
    expect(onQueryChange).toHaveBeenCalledTimes(2);
  });

  it.each([2000, false] as const)('keeps a filter-choice Retry-After cooldown when requestLimit becomes %s', async interval => {
    const starts: Array<{ time: number; query: string }> = [];
    const source = own(createDataGridPageSource<Row>({ getRowId, load: async ({ query }) => {
      starts.push({ time: Date.now(), query: query.globalFilter }); return { ...page(0), after: null };
    } }));
    const filterOptionsSource = { debounceMs: 0, load: vi.fn(async () => {
      throw { status: 429, headers: new Headers({ 'Retry-After': '5' }) };
    }) };
    const props = { columns, getRowId, dataSource: source, filterOptionsSource };
    const view = render(<DataGrid {...props} />); await flush();
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' }));
    await tick(1000); expect(filterOptionsSource.load).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    await tick(100);
    view.rerender(<DataGrid {...props} globalFilter="changed" requestLimit={interval === false ? false : { minimumIntervalMs: interval }} />);
    await flush();
    report('cooldown-config-change', { starts, earliestAllowed: 6000 });
    expect(starts.filter(start => start.query === 'changed' && start.time < 6000)).toEqual([]);
    await tick(4899); expect(starts).toHaveLength(1);
    await tick(1); expect(starts).toEqual([{ time: 0, query: '' }, { time: 6000, query: 'changed' }]);
  });

  it('does not start a deferred replacement after the grid detaches', async () => {
    const calls: string[] = [];
    const source = own(createDataGridPageSource<Row>({ getRowId, load: ({ query, signal }) => {
      calls.push(query.globalFilter);
      if (query.globalFilter) return Promise.resolve({ ...page(0), after: null });
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    } }));
    const view = render(<DataGrid columns={columns} getRowId={getRowId} dataSource={source} />);
    await flush();
    // The source is owned by a retained panel. Query invalidation and panel detachment
    // happen in the same event, before the aborted transport's promise settles.
    act(() => { source.setQuery({ ...query, globalFilter: 'replacement' }); view.unmount(); });
    await flush();
    report('detached-replacement', { calls, loading: source.getSnapshot().loading });
    expect(calls).toEqual(['']);
    expect(source.getSnapshot().loading).toBeNull();
    source.setQuery({ ...query, globalFilter: 'latest' }); await flush();
    expect(calls).toEqual(['']);
    render(<DataGrid columns={columns} getRowId={getRowId} dataSource={source} globalFilter="latest" />); await flush();
    expect(calls).toEqual(['', 'latest']);
    expect(source.getSnapshot().rows).toHaveLength(100);
  });
});

describe('remote query controls', () => {
  it('delivers the queued query when the request interval stays unchanged', async () => {
    const onQueryChange = vi.fn();
    const props = { columns, getRowId, rows: page(0).rows, remoteOperations: true, onQueryChange };
    const view = render(<DataGrid {...props} />); await flush();
    view.rerender(<DataGrid {...props} globalFilter="Record 49" />); await tick(1000);
    expect(onQueryChange.mock.calls.at(-1)?.[0].globalFilter).toBe('Record 49');
  });

  it('preserves remote selection keys with an explicit remote options source', async () => {
    const onQueryChange = vi.fn();
    const layoutState = { valueFilters: { amount: { mode: 'exclude' as const, keys: ['number:0'] } } };
    const filterOptionsSource = { load: async () => ({ items: [] }) };
    const props = { columns, getRowId, remoteOperations: true, onQueryChange, requestLimit: false as const, layoutState, filterOptionsSource };
    const view = render(<DataGrid {...props} rows={page(0).rows} />); await flush();
    view.rerender(<DataGrid {...props} rows={page(0).rows.slice(1)} />); await flush();
    expect(onQueryChange.mock.calls.at(-1)?.[0].valueFilters.amount).toEqual(layoutState.valueFilters.amount);
  });
});

describe('remote filter state regressions', () => {
  it('preserves an exclusion when the server response no longer contains that value', async () => {
    const onQueryChange = vi.fn();
    const layoutState = { valueFilters: { amount: { mode: 'exclude' as const, keys: ['number:0'] } } };
    const props = { columns, getRowId, remoteOperations: true, onQueryChange, requestLimit: false as const, layoutState };
    const view = render(<DataGrid {...props} rows={page(0).rows} />); await flush();
    expect(onQueryChange.mock.calls.at(-1)?.[0].valueFilters.amount).toEqual(layoutState.valueFilters.amount);
    view.rerender(<DataGrid {...props} rows={page(0).rows.slice(1)} />); await flush();
    report('remote-exclusion', onQueryChange.mock.calls.map(([q]) => q.valueFilters));
    expect(onQueryChange.mock.calls.at(-1)?.[0].valueFilters.amount).toEqual(layoutState.valueFilters.amount);
  });

  it('preserves saved remote inclusion keys while the first page is loading', async () => {
    const onQueryChange = vi.fn();
    const layoutState = { valueFilters: { amount: { mode: 'include' as const, keys: ['number:9999'] } } };
    const view = render(<DataGrid columns={columns} getRowId={getRowId} rows={[]} remoteOperations
      requestLimit={false} onQueryChange={onQueryChange} layoutState={layoutState} />);
    await flush();
    report('saved-remote-inclusion', onQueryChange.mock.calls.map(([q]) => q.valueFilters));
    expect(onQueryChange.mock.calls.at(-1)?.[0].valueFilters.amount).toEqual(layoutState.valueFilters.amount);
    view.unmount();
  });
});

