/** Checks that data grid remote cursor progress allows the next-page cursor to be reused by a new infinite query. */

import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import { DataGridFilterPopup } from '../DataGridFilterPopup';
import { createDataGridRequestLimiter } from '../DataGridRequestLimiter';
import type { DataGridQueryState } from '../DataGrid.types';

// Regression coverage for structured queries, cursor reuse, and sparse options.
type Row = { id: string; amount: number };
const getRowId = (row: Row) => row.id;
const columns = [{ id: 'amount', header: 'Amount', dataType: 'number' as const, accessor: (row: Row) => row.amount }];
const rows = (start = 0) => Array.from({ length: 100 }, (_, i) => ({ id: String(start + i), amount: start + i }));
const query: DataGridQueryState = { globalFilter: '', columnFilters: [], valueFilters: {}, excludedValues: {}, comparisons: {}, sorting: [] };
const resources: Array<{ dispose(): void }> = [];
const own = <T extends { dispose(): void }>(resource: T): T => { resources.push(resource); return resource; };
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const report = (name: string, details: unknown) => console.log(JSON.stringify({ name, details }));
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => { cleanup(); resources.splice(0).forEach(resource => resource.dispose()); vi.useRealTimers(); });

describe('remote query and cursor progress', () => {
  it.each([
    { label: 'object range', first: { min: 0, max: 99 }, second: { min: 1000, max: 1099 } },
    { label: 'primitive control', first: '1', second: '2' },
    { label: 'array values', first: [1, '2'], second: ['1', 2] },
  ])('emits changed $label server filters and resets the current page', async ({ label, first, second }) => {
    const onQueryChange = vi.fn(); const onChange = vi.fn();
    const props = { columns, getRowId, rows: rows(), remoteOperations: true, requestLimit: false as const, onQueryChange,
      paging: { mode: 'standard' as const, defaultPageIndex: 4, pageSize: 100, totalRowCount: 5000, onChange } };
    const view = render(<DataGrid {...props} columnFilters={[{ id: 'amount', value: first }]} />); await flush();
    view.rerender(<DataGrid {...props} columnFilters={[{ id: 'amount', value: second }]} />); await flush();
    report('structured-server-filter', { label, calls: onQueryChange.mock.calls.map(([q]) => ({ page: q.pageIndex, filters: q.columnFilters })), resets: onChange.mock.calls });
    expect(onQueryChange).toHaveBeenCalledTimes(2);
    expect(onQueryChange.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ pageIndex: 0, columnFilters: [{ id: 'amount', value: second }] }));
  });

  it('allows the next-page cursor to be reused by a new infinite query', async () => {
    const onLoadMore = vi.fn(); const onQueryChange = vi.fn();
    const props = { columns, getRowId, remoteOperations: true, requestLimit: false as const, onQueryChange };
    const paging = { mode: 'infinite' as const, hasNextPage: true, loadKey: '100', onLoadMore };
    const view = render(<DataGrid {...props} rows={rows()} paging={paging} />); await flush();
    const viewport = view.container.querySelector('.data-grid-scroll')!;
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, value: 300 }, scrollHeight: { configurable: true, value: 3000 },
    });
    viewport.scrollTop = 2700; fireEvent.scroll(viewport); await flush();
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    // Same-query rerenders and scrolling must remain deduplicated.
    view.rerender(<DataGrid {...props} rows={rows()} paging={paging} />); fireEvent.scroll(viewport); await flush();
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    // The consumer retains cursor metadata during its refresh, then supplies
    // the new query's first page with the same offset cursor.
    view.rerender(<DataGrid {...props} rows={rows(1000)} paging={paging} columnFilters={[{ id: 'amount', value: 'new' }]} />);
    fireEvent.scroll(viewport); await flush();
    report('infinite-cursor-new-query', { loads: onLoadMore.mock.calls.length, queries: onQueryChange.mock.calls.map(([q]) => q.columnFilters) });
    expect(onLoadMore).toHaveBeenCalledTimes(2);
  });

  it('stops cyclic filter-option pagination before repeated cursors create an endless request chain', async () => {
    const requestLimiter = own(createDataGridRequestLimiter({ minimumIntervalMs: 1000 }));
    const starts: Array<string | undefined> = [];
    let repaired = false;
    const source = { load: vi.fn(async ({ cursor }: { cursor?: string }) => {
      starts.push(cursor);
      return repaired ? { items: [{ key: 'recovered', label: 'Recovered option' }] }
        : { items: [{ key: 'same', label: 'Same option' }], nextCursor: cursor === 'A' ? 'B' : 'A' };
    }) };
    const view = render(<DataGridFilterPopup columnId="amount" columnLabel="Amount" anchorRect={new DOMRect()}
      options={[]} dataType="number" remoteOptions={{ source, query, cache: new Map(), requestLimiter }}
      onComparisonChange={vi.fn()} onClose={vi.fn()} />);
    await flush(); for (let i = 0; i < 8; i++) await tick(1000);
    report('options-cursor-cycle', { starts, choices: view.getAllByRole('checkbox').length - 1, error: view.queryByRole('alert')?.textContent });
    expect(view.getByRole('alert')).toBeInTheDocument();
    expect(starts.length).toBeLessThanOrEqual(5);
    const count = starts.length; await tick(5000); expect(starts).toHaveLength(count);
    repaired = true; fireEvent.click(view.getByRole('button', { name: 'Retry' })); await flush();
    expect(starts.at(-1)).toBe(starts[count - 1]);
    expect(view.getByRole('checkbox', { name: 'Recovered option' })).toBeInTheDocument();
    expect(view.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([0, 1])('retries the failed next-page cursor after %s initial options', async initialCount => {
    const requestLimiter = own(createDataGridRequestLimiter({ minimumIntervalMs: 1000 }));
    const starts: Array<string | undefined> = [];
    let recovered = false;
    const source = { load: vi.fn(async ({ cursor }: { cursor?: string }) => {
      starts.push(cursor);
      if (cursor === undefined) return { items: Array.from({ length: initialCount }, (_, i) => ({ key: String(i), label: `Option ${i}` })), nextCursor: 'A' };
      if (!recovered) throw Object.assign(new Error('Rate limited'), { status: 429, retryAfterMs: 2000 });
      return { items: [{ key: 'recovered', label: 'Recovered option' }] };
    }) };
    const view = render(<DataGridFilterPopup columnId="amount" columnLabel="Amount" anchorRect={new DOMRect()}
      options={[]} dataType="number" remoteOptions={{ source, query, cache: new Map(), requestLimiter }}
      onComparisonChange={vi.fn()} onClose={vi.fn()} />);
    await flush(); await tick(1000);
    expect(starts).toEqual([undefined, 'A']);
    expect(view.getByRole('alert')).toBeInTheDocument();
    recovered = true; fireEvent.click(view.getByRole('button', { name: 'Retry' }));
    await tick(1999); expect(starts).toHaveLength(2);
    await tick(1);
    report('empty-options-retry', { initialCount, starts });
    expect(starts[2]).toBe('A');
    expect(view.getByRole('checkbox', { name: 'Recovered option' })).toBeInTheDocument();
  });

  it.each(['empty', 'duplicate'])('allows distinct cursors through %s option pages to reach new values', async mode => {
    const requestLimiter = own(createDataGridRequestLimiter({ minimumIntervalMs: 1 }));
    const source = { load: vi.fn(async ({ cursor }: { cursor?: string }) => {
      const page = Number(cursor ?? 0);
      return page < 40 ? { items: mode === 'empty' ? [] : [{ key: 'same', label: 'Same option' }], nextCursor: String(page + 1) }
        : { items: [{ key: 'last', label: 'Last option' }] };
    }) };
    const view = render(<DataGridFilterPopup columnId="amount" columnLabel="Amount" anchorRect={new DOMRect()}
      options={[]} dataType="number" remoteOptions={{ source, query, cache: new Map(), requestLimiter }}
      onComparisonChange={vi.fn()} onClose={vi.fn()} />);
    await flush(); for (let i = 0; i < 40; i++) await tick(1);
    expect(source.load).toHaveBeenCalledTimes(41);
    expect(view.queryByRole('alert')).not.toBeInTheDocument();
    expect(view.getByRole('checkbox', { name: 'Last option' })).toBeInTheDocument();
  });

  it('cancels an old queued page before delivering a replacement query and its page', async () => {
    const events: string[] = [];
    const props = { columns, getRowId, rows: rows(), remoteOperations: true, onQueryChange: (q: DataGridQueryState) => { events.push(`query:${q.columnFilters[0]?.value ?? ''}`); } };
    const paging = { mode: 'infinite' as const, hasNextPage: true, loadKey: '100', onLoadMore: () => events.push('page') };
    const view = render(<DataGrid {...props} paging={paging} />); await flush();
    const viewport = view.container.querySelector('.data-grid-scroll')!;
    Object.defineProperties(viewport, { clientHeight: { configurable: true, value: 300 }, scrollHeight: { configurable: true, value: 3000 } });
    viewport.scrollTop = 2700; fireEvent.scroll(viewport); await flush();
    expect(events).toEqual(['query:']);
    const filters = [{ id: 'amount', value: 'new' }];
    view.rerender(<DataGrid {...props} paging={paging} columnFilters={filters} />);
    fireEvent.scroll(viewport); await flush();
    await tick(1000); expect(events).toEqual(['query:', 'query:new']);
    await tick(1000); expect(events).toEqual(['query:', 'query:new', 'page']);
  });

  it('preserves non-JSON caller-owned filter values without crashing query identity', async () => {
    const onQueryChange = vi.fn();
    const props = { columns, getRowId, rows: rows(), remoteOperations: true, requestLimit: false as const, onQueryChange };
    const view = render(<DataGrid {...props} columnFilters={[{ id: 'amount', value: BigInt(1) }]} />); await flush();
    view.rerender(<DataGrid {...props} columnFilters={[{ id: 'amount', value: BigInt(2) }]} />); await flush();
    expect(onQueryChange).toHaveBeenCalledTimes(2);
    expect(onQueryChange.mock.calls.at(-1)?.[0].columnFilters[0].value).toBe(BigInt(2));
  });
});

