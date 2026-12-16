/** Checks that data grid page source keeps nearby prefetched pages through idle expiry but still evicts them at capacity. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDataGridPageSource, type DataGridPage } from '../DataGridPageSource';
import { createDataGridRequestLimiter } from '../DataGridRequestLimiter';
import type { DataGridQueryState } from '../DataGrid.types';

const query: DataGridQueryState = { globalFilter: '', columnFilters: [], valueFilters: {}, excludedValues: {}, comparisons: [], sorting: [] };
const flush = () => vi.advanceTimersByTimeAsync(0);
const page = (index: number): DataGridPage<{ id: string }> => ({ rows: [{ id: String(index) }], before: index === 0 ? null : String(index - 1), after: String(index + 1) });

describe('bounded remote grid pages', () => {
  afterEach(() => vi.useRealTimers());
  it('keeps nearby prefetched pages through idle expiry but still evicts them at capacity', async () => {
    vi.useFakeTimers();
    const source = createDataGridPageSource({ getRowId: (row: { id: string }) => row.id,
      load: async ({ cursor }) => page(Number(cursor ?? 0)), pageSize: 1, maxPages: 2, idleMs: 50 });
    try {
      source.setQuery(query); await flush(); source.loadAfter(); await flush();
      source.setVisibleRows(['0'], ['1']);
      await vi.advanceTimersByTimeAsync(500);
      expect(source.getSnapshot().rows).toEqual([{ id: '0' }, { id: '1' }]);
      expect(vi.getTimerCount()).toBe(0);
      source.setVisibleRows(['1'], ['0']); source.loadAfter(); await flush();
      expect(source.getSnapshot().rows).toEqual([{ id: '1' }, { id: '2' }]);
      expect(source.getSnapshot().error).toBeNull();
      source.setVisibleRows(['1']); await vi.advanceTimersByTimeAsync(51);
      expect(source.getSnapshot().rows).toEqual([{ id: '1' }]);
    } finally { source.dispose(); }
  });

  it('honors an idle timeout beyond the native timer maximum without an expiry loop', async () => {
    vi.useFakeTimers();
    const source = createDataGridPageSource({ getRowId: (row: { id: string }) => row.id,
      load: async ({ cursor }) => page(Number(cursor ?? 0)), idleMs: 2_147_483_647 + 1000 });
    try {
      source.setQuery(query); await flush(); source.loadAfter(); await flush(); source.setVisibleRows(['0']);
      await vi.advanceTimersByTimeAsync(2_147_483_647);
      expect(source.getSnapshot().rows).toHaveLength(2);
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(source.getSnapshot().rows).toHaveLength(1);
    } finally { source.dispose(); }
    expect(vi.getTimerCount()).toBe(0);
  });
  it('does no row scans or timer churn for visibility reports within the same page', async () => {
    vi.useFakeTimers();
    const getRowId = vi.fn((row: { id: string }) => row.id);
    const source = createDataGridPageSource({ getRowId, idleMs: 100,
      load: async ({ cursor }) => {
        const start = Number(cursor ?? 0);
        return { rows: Array.from({ length: 100 }, (_, index) => ({ id: String(start + index) })),
          before: start ? String(start - 100) : null, after: String(start + 100) };
      } });
    source.setQuery(query); await flush();
    source.loadAfter(); await flush(); source.loadAfter(); await flush();
    source.setVisibleRows(['100']);
    const rows = source.getSnapshot().rows;
    getRowId.mockClear();
    const timer = vi.spyOn(globalThis, 'setTimeout');
    try {
      for (let index = 0; index < 1000; index++) source.setVisibleRows([String(100 + index % 80)]);
      expect(getRowId).not.toHaveBeenCalled();
      expect(timer).not.toHaveBeenCalled();
      expect(source.getSnapshot().rows).toBe(rows);
      await vi.advanceTimersByTimeAsync(101);
      expect(source.getSnapshot().rows).toHaveLength(100);
      expect(source.getSnapshot().rows[0].id).toBe('100');
      source.loadBefore(); await flush();
      expect(source.getSnapshot().error).toBeNull();
      expect(source.getSnapshot().rows[0].id).toBe('0');
    } finally { timer.mockRestore(); source.dispose(); }
  });

  it('only extracts incoming row IDs while validating a new page', async () => {
    vi.useFakeTimers();
    const getRowId = vi.fn((row: { id: string }) => row.id);
    const source = createDataGridPageSource({ getRowId, load: async ({ cursor }) => page(Number(cursor ?? 0)) });
    try {
      source.setQuery(query); await flush(); source.loadAfter(); await flush();
      getRowId.mockClear(); source.loadAfter(); await flush();
      expect(getRowId).toHaveBeenCalledTimes(1);
      expect(getRowId).toHaveBeenCalledWith({ id: '2' });
      source.setQuery({ ...query, globalFilter: 'new dataset, same IDs' }); await flush();
      expect(source.getSnapshot().error).toBeNull();
      expect(source.getSnapshot().rows).toEqual([{ id: '0' }]);
    } finally { source.dispose(); }
  });

  it.each(['retained', 'incoming'])('still rejects duplicate IDs in %s rows', async kind => {
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValueOnce(page(0)).mockResolvedValueOnce({
      rows: kind === 'retained' ? [{ id: '0' }] : [{ id: '1' }, { id: '1' }], before: '0', after: '2',
    });
    const source = createDataGridPageSource({ getRowId: (row: { id: string }) => row.id, load });
    try {
      source.setQuery(query); await flush(); source.loadAfter(); await flush();
      expect(String(source.getSnapshot().error)).toContain('unique');
      expect(source.getSnapshot().rows).toEqual([{ id: '0' }]);
    } finally { source.dispose(); }
  });

  it('does not copy unrelated fields from a server response into retained pages', async () => {
    vi.useFakeTimers();
    const metadata = vi.fn(() => ({ largeUnrelatedPayload: [] }));
    const response = Object.defineProperty(page(0), 'metadata', { enumerable: true, get: metadata });
    const source = createDataGridPageSource({ getRowId: (row: { id: string }) => row.id, load: async () => response });
    try {
      source.setQuery(query); await flush();
      expect(source.getSnapshot().rows).toEqual([{ id: '0' }]);
      expect(metadata).not.toHaveBeenCalled();
    } finally { source.dispose(); }
  });

  it('preserves a failed request when Retry is called while detached', async () => {
    vi.useFakeTimers();
    const limiter = createDataGridRequestLimiter({ minimumIntervalMs: 0 });
    const load = vi.fn().mockResolvedValueOnce(page(0)).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(page(1));
    const source = createDataGridPageSource({ getRowId: (row: { id: string }) => row.id, load });
    try {
      source.setRequestLimiter(limiter); source.setQuery(query); await flush();
      source.loadAfter(); await flush();
      source.setRequestLimiter(undefined); source.retry(); await flush();
      expect(load).toHaveBeenCalledTimes(2);
      expect(source.getSnapshot().error).toBeInstanceOf(Error);
      source.setRequestLimiter(limiter); source.setQuery(query); source.retry(); await flush();
      expect(load).toHaveBeenCalledTimes(3);
      expect(load.mock.calls[2][0]).toMatchObject({ cursor: '1', direction: 'after' });
      expect(source.getSnapshot().error).toBeNull();
      expect(source.getSnapshot().rows).toEqual([{ id: '0' }, { id: '1' }]);
    } finally { source.dispose(); limiter.dispose(); }
    expect(vi.getTimerCount()).toBe(0);
  });
  it('evicts distant pages at capacity and reloads both directions with stable row IDs', async () => {
    vi.useFakeTimers();
    const load = vi.fn(async ({ cursor }: { cursor: string | null }) => page(Number(cursor ?? 0)));
    const source = createDataGridPageSource({ getRowId: (row: { id: string }) => row.id, load, pageSize: 1, maxPages: 3 });
    source.setQuery(query); await flush();
    for (let index = 1; index < 100; index++) {
      source.setVisibleRows([String(index - 1)]);
      source.loadAfter(); await flush();
      expect(source.getSnapshot().rows.length).toBeLessThanOrEqual(3);
    }
    expect(source.getSnapshot().rows.map((row) => row.id)).toEqual(['97', '98', '99']);
    source.setVisibleRows(['97']); source.loadBefore(); await flush();
    expect(source.getSnapshot().rows.map((row) => row.id)).toEqual(['96', '97', '98']);
    source.dispose();
    expect(source.getSnapshot().rows).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('expires unused edges while preserving a visible page and its reload cursors', async () => {
    vi.useFakeTimers();
    const source = createDataGridPageSource({ getRowId: (row: { id: string }) => row.id,
      load: async ({ cursor }) => page(Number(cursor ?? 0)), idleMs: 20 });
    source.setQuery(query); await flush(); source.loadAfter(); await flush();
    source.setVisibleRows(['1']); await vi.advanceTimersByTimeAsync(21);
    expect(source.getSnapshot().rows).toEqual([{ id: '1' }]);
    expect(source.getSnapshot().before).toBe('0');
    source.loadBefore(); await flush();
    expect(source.getSnapshot().rows).toEqual([{ id: '0' }, { id: '1' }]);
    source.dispose();
  });
  it('rejects old query results and retains a single active request', async () => {
    vi.useFakeTimers();
    let resolve!: (value: DataGridPage<{ id: string }>) => void;
    const load = vi.fn(() => new Promise<DataGridPage<{ id: string }>>((done) => { resolve = done; }));
    const source = createDataGridPageSource({ getRowId: (row: { id: string }) => row.id, load });
    source.setQuery(query); await flush();
    source.setQuery({ ...query, globalFilter: 'new' });
    resolve(page(0)); await flush();
    expect(source.getSnapshot().rows).toEqual([]);
    expect(load).toHaveBeenCalledTimes(2);
    resolve(page(9)); await flush();
    expect(source.getSnapshot().rows).toEqual([{ id: '9' }]);
    source.dispose();
  });
  it('advances empty pages and stops a repeated cursor without a fetch loop', async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValueOnce(page(0))
      .mockResolvedValueOnce({ rows: [], before: '0', after: '2' })
      .mockResolvedValueOnce({ rows: [], before: '1', after: '2' });
    const source = createDataGridPageSource({ getRowId: (row: { id: string }) => row.id, load });
    source.setQuery(query); await flush(); source.loadAfter(); await flush();
    expect(source.getSnapshot().after).toBe('2');
    source.loadAfter(); await flush(); source.loadAfter(); await flush();
    expect(load).toHaveBeenCalledTimes(3);
    expect(source.getSnapshot().error).toBeInstanceOf(Error);
    source.dispose();
  });
  it('does not discard visible rows to make room, and rejects oversized pages', async () => {
    vi.useFakeTimers();
    const source = createDataGridPageSource({ getRowId: (row: { id: string }) => row.id,
      load: async ({ cursor }) => page(Number(cursor ?? 0)), maxPages: 2 });
    source.setQuery(query); await flush(); source.loadAfter(); await flush();
    source.setVisibleRows(['0', '1']); source.loadAfter(); await flush();
    expect(source.getSnapshot().rows.map((row) => row.id)).toEqual(['0', '1']);
    expect(source.getSnapshot().error).toBeInstanceOf(Error);
    source.dispose();
    const large = createDataGridPageSource({ getRowId: (row: { id: string }) => row.id, pageSize: 1,
      load: async () => ({ ...page(0), rows: [{ id: '0' }, { id: '1' }] }) });
    large.setQuery(query); await flush();
    expect(large.getSnapshot().rows).toEqual([]);
    expect(large.getSnapshot().error).toBeInstanceOf(Error);
    large.dispose();
  });
});
