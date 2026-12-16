/** Checks that data grid remote transitions preserves the requested remote page and settled count while loading clears rows and totals. */

import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import { createDataGridPageSource } from '../DataGridPageSource';

// Regression coverage for hidden paging, source caches, and query availability.

type Row = { id: string; amount: number };
const getRowId = (row: Row) => row.id;
const columns = [{ id: 'amount', header: 'Amount', dataType: 'number' as const, accessor: (row: Row) => row.amount }];
const rows = Array.from({ length: 100 }, (_, amount) => ({ id: String(amount), amount }));
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const report = (name: string, details: unknown) => console.log(JSON.stringify({ name, details }));
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('remote source transitions', () => {
  it.each([0, 300])('checks page-source loading after a height-only resize from %s pixels', async initialHeight => {
    const observers: Array<{ callback: ResizeObserverCallback; targets: Set<Element> }> = [];
    vi.stubGlobal('ResizeObserver', class {
      targets = new Set<Element>();
      constructor(readonly callback: ResizeObserverCallback) { observers.push(this); }
      observe(target: Element) { this.targets.add(target); }
      unobserve(target: Element) { this.targets.delete(target); }
      disconnect() { this.targets.clear(); }
    });
    const load = vi.fn(async ({ cursor }: { cursor: string | null }) => ({
      rows: cursor === null ? rows : rows.map(row => ({ ...row, id: `next-${row.id}` })),
      before: null, after: cursor === null ? '100' : null,
    }));
    const source = createDataGridPageSource({ getRowId, load });
    try {
      const view = render(<DataGrid columns={columns} getRowId={getRowId} dataSource={source} requestLimit={false} />);
      const viewport = view.container.querySelector('.data-grid-scroll')!;
      let height = initialHeight;
      Object.defineProperties(viewport, {
        clientHeight: { configurable: true, get: () => height }, scrollHeight: { configurable: true, value: 3000 },
      });
      await tick(100);
      expect(load).toHaveBeenCalledTimes(1);
      height = 3100;
      act(() => observers.filter(observer => observer.targets.has(viewport))
        .forEach(observer => observer.callback([], observer as unknown as ResizeObserver)));
      await flush();
      expect(load).toHaveBeenCalledTimes(2);
      expect(source.getSnapshot().rows).toHaveLength(200);
      view.unmount();
      expect(observers.every(observer => observer.targets.size === 0)).toBe(true);
    } finally { source.dispose(); }
  });

  it.each([
    ['hidden', false], ['away', false], ['hidden', true], ['away', true],
  ] as const)('drops a queued source page when the viewport becomes %s (factory=%s)', async (state, factory) => {
    const load = vi.fn(async ({ cursor }: { cursor: string | null }) => ({
      rows: cursor === null ? rows : rows.map(row => ({ ...row, id: `next-${row.id}` })),
      before: null, after: cursor === null ? '100' : null,
    }));
    const owner = createDataGridPageSource({ getRowId, load });
    // An adapter without transport-level pacing uses the grid's command queue.
    const source = factory ? owner : { ...owner, setRequestLimiter: undefined };
    try {
      const view = render(<DataGrid columns={columns} getRowId={getRowId} dataSource={source} rowHeightMode="fixed" rowHeight={30} />);
      const viewport = view.container.querySelector('.data-grid-scroll')!;
      let height = 300;
      Object.defineProperties(viewport, {
        clientHeight: { configurable: true, get: () => height }, scrollHeight: { configurable: true, value: 3000 },
      });
      await flush();
      viewport.scrollTop = 2700; fireEvent.scroll(viewport); await tick(100);
      expect(load).toHaveBeenCalledTimes(1);
      // Dispatch must check even without receiving a scroll/resize notification.
      if (state === 'hidden') height = 0; else viewport.scrollTop = 0;
      await tick(1000);
      expect(load).toHaveBeenCalledTimes(1);
      height = 300; viewport.scrollTop = 2700; fireEvent.scroll(viewport); await tick(1000);
      expect(load).toHaveBeenCalledTimes(2);
      view.unmount();
    } finally { owner.dispose(); }
  });

  it('preserves the requested remote page and settled count while loading clears rows and totals', async () => {
    const onQueryChange = vi.fn();
    const props = { columns, getRowId, remoteOperations: true, requestLimit: false as const, onQueryChange };
    const paging = { mode: 'standard' as const, defaultPageIndex: 4, pageSize: 100, totalRowCount: 1000 };
    const view = render(<DataGrid {...props} rows={rows} paging={paging} />); await flush();
    view.rerender(<DataGrid {...props} rows={[]} loading paging={{ ...paging, totalRowCount: 0 }} />); await flush();
    expect(onQueryChange.mock.calls.map(([query]) => query.pageIndex)).toEqual([4]);
    expect(view.getByText('Page 5 of 10')).toBeInTheDocument();
    view.rerender(<DataGrid {...props} rows={rows} paging={paging} />); await flush();
    expect(onQueryChange).toHaveBeenCalledTimes(1);
  });

  it('commits an authoritative count shrink without returning to the old page when totals grow', async () => {
    const onQueryChange = vi.fn(); const onChange = vi.fn();
    const props = { columns, getRowId, rows, remoteOperations: true, requestLimit: false as const, onQueryChange };
    const paging = { mode: 'standard' as const, defaultPageIndex: 4, pageSize: 100, totalRowCount: 1000, onChange };
    const view = render(<DataGrid {...props} paging={paging} />); await flush();
    view.rerender(<DataGrid {...props} paging={{ ...paging, totalRowCount: 200 }} />); await flush();
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ pageIndex: 1, pageSize: 100 });
    view.rerender(<DataGrid {...props} paging={paging} />); await flush();
    expect(onQueryChange.mock.calls.map(([query]) => query.pageIndex)).toEqual([4, 1]);
  });

  it('does not clamp an initial remote page against an unknown count', async () => {
    const onQueryChange = vi.fn();
    render(<DataGrid columns={columns} getRowId={getRowId} rows={[]} remoteOperations onQueryChange={onQueryChange}
      paging={{ mode: 'standard', pageIndex: 4, pageSize: 100 }} requestLimit={false} />);
    await flush();
    expect(onQueryChange).toHaveBeenCalledWith(expect.objectContaining({ pageIndex: 4 }));
  });

  it('builds local choices for a server filter only while its dropdown is open', async () => {
    const filterValue = vi.fn((row: Row) => row.amount);
    const definition = [{ ...columns[0], filterValue }];
    const layoutState = { valueFilters: { amount: { mode: 'exclude' as const, keys: ['number:2'] } } };
    const props = { columns: definition, getRowId, remoteOperations: true, layoutState };
    const view = render(<DataGrid {...props} rows={rows} />); await flush();
    expect(filterValue).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await flush();
    expect(view.getByRole('checkbox', { name: '2' })).not.toBeChecked();
    expect(filterValue).toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' }); await flush();
    filterValue.mockClear();
    const nextRows = rows.map(row => ({ ...row, amount: row.amount + 10 }));
    view.rerender(<DataGrid {...props} rows={nextRows} />); await flush();
    expect(filterValue).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await flush();
    expect(view.getByRole('checkbox', { name: '10' })).toBeInTheDocument();
    expect(view.queryByRole('checkbox', { name: '0' })).not.toBeInTheDocument();
    // First test in the file: it also pays the cold component import, which
    // exceeds the default 5 s budget under a loaded parallel run.
  }, 15_000);

  it('captures filter choices on open and keeps their query stable until the next opening', async () => {
    const load = vi.fn(async () => ({ items: [{ key: 'stable', label: 'Stable choice' }] }));
    const grid = (globalFilter: string) => <DataGrid columns={columns} getRowId={getRowId} rows={rows}
      remoteOperations globalFilter={globalFilter} requestLimit={false} filterOptionsSource={{ load, debounceMs: 0 }} />;
    const view = render(grid('first')); await flush();
    expect(load).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await flush();
    const choice = view.getByRole('checkbox', { name: 'Stable choice' });
    for (const filter of ['second', 'third', 'latest']) {
      view.rerender(grid(filter)); await tick(1000);
      expect(view.getByRole('checkbox', { name: 'Stable choice' })).toBe(choice);
    }
    expect(load).toHaveBeenCalledTimes(1);
    fireEvent.change(view.getByRole('textbox', { name: 'Search Amount values' }), { target: { value: 'search' } });
    await tick(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[1][0]).toEqual(expect.objectContaining({ search: 'search', query: expect.objectContaining({ globalFilter: 'first' }) }));
    fireEvent.keyDown(window, { key: 'Escape' }); await flush();
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await flush();
    expect(load).toHaveBeenCalledTimes(3);
    expect(load.mock.calls[2][0].query.globalFilter).toBe('latest');
  });

  it('does not abort pending filter choices when the row query changes', async () => {
    let resolve!: (value: { items: { key: string; label: string }[] }) => void;
    const load = vi.fn(() => new Promise(done => { resolve = done; }));
    const grid = (globalFilter: string) => <DataGrid columns={columns} getRowId={getRowId} rows={rows}
      remoteOperations globalFilter={globalFilter} requestLimit={false} filterOptionsSource={{ load }} />;
    const view = render(grid('first'));
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await flush();
    view.rerender(grid('latest')); await tick(1000);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0][0].signal.aborted).toBe(false);
    await act(async () => resolve({ items: [{ key: 'stable', label: 'Stable choice' }] }));
    expect(view.getByRole('checkbox', { name: 'Stable choice' })).toBeInTheDocument();
  });

  it.each(['standard', 'infinite'] as const)('keeps existing remote rows mounted while %s paging loads', async mode => {
    const props = { columns, getRowId, rows, remoteOperations: true, paging: { mode, totalRowCount: 500 } };
    const view = render(<DataGrid {...props} />); await flush();
    const cell = view.getAllByRole('cell')[0];
    view.rerender(<DataGrid {...props} loading loadingContent={<span>Loading replacement</span>} />); await flush();
    expect(view.getAllByRole('cell')[0]).toBe(cell);
    expect(view.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    expect(view.queryByText('Loading replacement')).not.toBeInTheDocument();
    view.rerender(<DataGrid {...props} />); await flush();
    expect(view.getAllByRole('cell')[0]).toBe(cell);
    view.rerender(<DataGrid {...props} rows={[]} loading loadingContent={<span>Loading replacement</span>} />);
    expect(view.getByText('Loading replacement')).toBeInTheDocument();
  });

  it('shows the default slim loader only while more infinite rows are loading', () => {
    const props = { columns, getRowId, rows, remoteOperations: true };
    const view = render(<DataGrid {...props} paging={{ mode: 'infinite', loadingNextPage: true }} />);
    const loader = view.getByRole('status', { name: 'Loading more rows' });
    expect(loader).toHaveClass('slim-loader', 'data-grid-infinite-loader');
    expect(loader.querySelectorAll('.slim-loader__dot')).toHaveLength(3);
    expect(loader.style.getPropertyValue('--slim-loader-color')).toBe('');
    view.rerender(<DataGrid {...props} paging={{ mode: 'infinite', loadingNextPage: false }} />);
    expect(loader).not.toBeInTheDocument();
  });

  it.each([true, false])('keeps infinite rows visible while loading with showHeader=%s', showHeader => {
    const view = render(<DataGrid columns={columns} getRowId={getRowId} rows={rows} showHeader={showHeader} loading
      paging={{ mode: 'infinite', loadingNextPage: true }} />);
    expect(view.getAllByRole('cell')[0]).toBeVisible();
    expect(view.getByRole('status')).toHaveClass('data-grid-infinite-loader');
  });

  it.each([true, false])('centers one loader during the initial infinite request with loading=%s', loading => {
    const view = render(<DataGrid columns={columns} getRowId={getRowId} rows={[]} remoteOperations loading={loading}
      paging={{ mode: 'infinite', loadingNextPage: true }} />);
    expect(view.getAllByRole('status')).toHaveLength(1);
    expect(view.getByRole('status')).toHaveAttribute('aria-label', 'Loading');
    expect(view.getByRole('status').closest('.data-grid-scroll')).toHaveClass('is-body-loading');
  });

  it.each([true, false])('drops queued infinite loading after leaving the edge (scroll event=%s)', async notifyScroll => {
    const onLoadMore = vi.fn();
    const view = render(<DataGrid columns={columns} getRowId={getRowId} rows={rows} remoteOperations onQueryChange={vi.fn()}
      paging={{ mode: 'infinite', hasNextPage: true, loadKey: '100', onLoadMore }} />);
    const viewport = view.container.querySelector('.data-grid-scroll')!;
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, value: 300 },
      scrollHeight: { configurable: true, value: 1000 },
    });
    viewport.scrollTop = 700; fireEvent.scroll(viewport); await tick(100);
    expect(onLoadMore).not.toHaveBeenCalled();
    viewport.scrollTop = 0;
    if (notifyScroll) fireEvent.scroll(viewport);
    await tick(1000);
    expect(onLoadMore).not.toHaveBeenCalled();
    viewport.scrollTop = 700; fireEvent.scroll(viewport); await tick(1000);
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    for (let index = 0; index < 20; index++) fireEvent.scroll(viewport);
    await tick(1000);
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('keeps open choices and their cache across live row renders with equivalent source objects', async () => {
    const load = vi.fn(async () => ({ items: [{ key: 'stable', label: 'Stable choice' }] }));
    const grid = (revision: number) => <DataGrid columns={columns} getRowId={getRowId}
      rows={[{ id: 'live', amount: revision }]} filterOptionsSource={{ load, pageSize: 50 }} />;
    const view = render(grid(0));
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await flush();
    const choice = view.getByRole('checkbox', { name: 'Stable choice' });
    for (let revision = 1; revision <= 3; revision++) {
      view.rerender(grid(revision)); await tick(1000);
      expect(view.getByRole('checkbox', { name: 'Stable choice' })).toBe(choice);
    }
    expect(load).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' }); await flush();
    view.rerender(grid(4));
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await tick(1000);
    expect(load).toHaveBeenCalledTimes(1);
    fireEvent.change(view.getByRole('textbox', { name: 'Search Amount values' }), { target: { value: 'new' } });
    await tick(1000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ search: 'new' }));
  });

  it('preserves a pending choices request across equivalent source objects but reloads changed settings', async () => {
    let resolve!: (value: { items: { key: string; label: string }[] }) => void;
    const load = vi.fn().mockImplementationOnce(() => new Promise(done => { resolve = done; }))
      .mockResolvedValue({ items: [{ key: 'updated', label: 'Updated settings' }] });
    const grid = (pageSize: number) => <DataGrid columns={columns} getRowId={getRowId} rows={rows}
      filterOptionsSource={{ load, pageSize }} />;
    const view = render(grid(50));
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await flush();
    const signal = load.mock.calls[0][0].signal;
    for (let revision = 0; revision < 3; revision++) {
      view.rerender(grid(50)); await tick(1000);
    }
    expect(load).toHaveBeenCalledTimes(1);
    expect(signal.aborted).toBe(false);
    await act(async () => resolve({ items: [{ key: 'first', label: 'Pending result' }] }));
    expect(view.getByRole('checkbox', { name: 'Pending result' })).toBeInTheDocument();
    view.rerender(grid(25)); await tick(1000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[1][0].pageSize).toBe(25);
    expect(view.getByRole('checkbox', { name: 'Updated settings' })).toBeInTheDocument();
  });

  it('reloads choices when their source is replaced while the popup is open', async () => {
    const first = { load: vi.fn(async () => ({ items: [{ key: 'first', label: 'First dataset' }] })) };
    const second = { load: vi.fn(async () => ({ items: [{ key: 'second', label: 'Second dataset' }] })) };
    const props = { columns, getRowId, rows, requestLimit: false as const };
    const view = render(<DataGrid {...props} filterOptionsSource={first} />);
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await flush();
    expect(view.getByRole('checkbox', { name: 'First dataset' })).toBeInTheDocument();
    view.rerender(<DataGrid {...props} filterOptionsSource={second} />); await flush();
    report('open-options-source-replacement', {
      firstCalls: first.load.mock.calls.length, secondCalls: second.load.mock.calls.length,
      firstVisible: Boolean(view.queryByRole('checkbox', { name: 'First dataset' })),
      secondVisible: Boolean(view.queryByRole('checkbox', { name: 'Second dataset' })),
    });
    expect(second.load).toHaveBeenCalledTimes(1);
    expect(view.getByRole('checkbox', { name: 'Second dataset' })).toBeInTheDocument();
    expect(view.queryByRole('checkbox', { name: 'First dataset' })).not.toBeInTheDocument();
  });

  it('reloads choices from a replaced source when the popup was closed', async () => {
    const first = { load: vi.fn(async () => ({ items: [{ key: 'first', label: 'First dataset' }] })) };
    const second = { load: vi.fn(async () => ({ items: [{ key: 'second', label: 'Second dataset' }] })) };
    const props = { columns, getRowId, rows, requestLimit: false as const };
    const view = render(<DataGrid {...props} filterOptionsSource={first} />);
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await flush();
    fireEvent.keyDown(window, { key: 'Escape' }); await flush();
    view.rerender(<DataGrid {...props} filterOptionsSource={second} />); await flush();
    fireEvent.click(view.getByRole('button', { name: 'Filter Amount' })); await flush();
    expect(second.load).toHaveBeenCalledTimes(1);
    expect(view.getByRole('checkbox', { name: 'Second dataset' })).toBeInTheDocument();
  });

  it('cancels a queued remote query when remote operations are disabled', async () => {
    const onQueryChange = vi.fn();
    const props = { columns, getRowId, rows, onQueryChange };
    const filters = [{ id: 'amount', value: '49' }];
    const view = render(<DataGrid {...props} remoteOperations />); await flush();
    view.rerender(<DataGrid {...props} remoteOperations columnFilters={filters} />); await flush();
    view.rerender(<DataGrid {...props} remoteOperations={false} columnFilters={filters} />); await tick(1000);
    report('remote-disabled-with-pending-query', onQueryChange.mock.calls.map(([q]) => q.columnFilters));
    expect(onQueryChange).toHaveBeenCalledTimes(1);
  });

  it('delivers the current query when a loading callback becomes available', async () => {
    const onQueryChange = vi.fn();
    const props = { columns, getRowId, rows, remoteOperations: true, requestLimit: false as const };
    const view = render(<DataGrid {...props} />); await flush();
    view.rerender(<DataGrid {...props} onQueryChange={onQueryChange} />); await flush();
    report('loading-callback-enabled', { calls: onQueryChange.mock.calls.length });
    expect(onQueryChange).toHaveBeenCalledTimes(1);
  });

  it('waits for a controlled page reset to be acknowledged before emitting new filters', async () => {
    const onQueryChange = vi.fn();
    const onChange = vi.fn();
    const paging = { mode: 'standard' as const, pageIndex: 4, pageSize: 100, totalRowCount: 5000, onChange };
    const props = { columns, getRowId, rows, remoteOperations: true, requestLimit: false as const, onQueryChange };
    const filters = [{ id: 'amount', value: '49' }];
    const view = render(<DataGrid {...props} paging={paging} />); await flush();
    view.rerender(<DataGrid {...props} paging={paging} columnFilters={filters} />); await flush();
    expect(onChange).toHaveBeenCalledWith({ pageIndex: 0, pageSize: 100 });
    // Parent is waiting to commit page zero; another parent render is allowed.
    view.rerender(<DataGrid {...props} paging={paging} columnFilters={filters} />); await flush();
    const latestFilters = [{ id: 'amount', value: '48' }];
    view.rerender(<DataGrid {...props} paging={paging} columnFilters={latestFilters} />); await flush();
    expect(onChange).toHaveBeenCalledTimes(1);
    const beforeAcknowledgement = onQueryChange.mock.calls.map(([q]) => [q.pageIndex, q.columnFilters[0]?.value ?? '']);
    view.rerender(<DataGrid {...props} paging={{ ...paging, pageIndex: 0 }} columnFilters={latestFilters} />); await flush();
    report('controlled-page-reset', { beforeAcknowledgement,
      final: onQueryChange.mock.calls.map(([q]) => [q.pageIndex, q.columnFilters[0]?.value ?? '']) });
    expect(beforeAcknowledgement).toEqual([[4, '']]);
    expect(onQueryChange).toHaveBeenCalledTimes(2);
    expect(onQueryChange.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ pageIndex: 0, columnFilters: latestFilters }));
  });

  it.each([true, false])('handles infinite-scroll events only with a visible viewport (hidden=%s)', async hidden => {
    const onLoadMore = vi.fn();
    const view = render(<DataGrid columns={columns} getRowId={getRowId} rows={rows} requestLimit={false}
      paging={{ mode: 'infinite', hasNextPage: true, loadKey: '100', onLoadMore }} />);
    const viewport = view.container.querySelector('.data-grid-scroll')!;
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, value: hidden ? 0 : 600 },
      scrollHeight: { configurable: true, value: hidden ? 0 : 620 },
    });
    fireEvent.scroll(viewport); await flush();
    report('infinite-viewport-visibility', { hidden, calls: onLoadMore.mock.calls.length });
    expect(onLoadMore).toHaveBeenCalledTimes(hidden ? 0 : 1);
  });

  it('drops a queued infinite page if hidden before dispatch, then resumes on resize and cleans observers', async () => {
    const observers: TestResizeObserver[] = [];
    class TestResizeObserver {
      targets = new Set<Element>();
      disconnected = false;
      constructor(readonly callback: ResizeObserverCallback) { observers.push(this); }
      observe(target: Element) { this.targets.add(target); }
      unobserve(target: Element) { this.targets.delete(target); }
      disconnect() { this.disconnected = true; }
    }
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    const onLoadMore = vi.fn(); const onQueryChange = vi.fn();
    const view = render(<DataGrid columns={columns} getRowId={getRowId} rows={rows} remoteOperations onQueryChange={onQueryChange}
      paging={{ mode: 'infinite', hasNextPage: true, loadKey: '100', onLoadMore }} />);
    const viewport = view.container.querySelector('.data-grid-scroll')!;
    let height = 300;
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, get: () => height },
      scrollHeight: { configurable: true, value: 600 },
    });
    viewport.scrollTop = 300; fireEvent.scroll(viewport); await flush();
    expect(onQueryChange).toHaveBeenCalledTimes(1);
    expect(onLoadMore).not.toHaveBeenCalled();
    // No observer notification: dispatch itself must still check visibility.
    height = 0; await tick(1000);
    expect(onLoadMore).not.toHaveBeenCalled();
    height = 300;
    act(() => observers.filter(observer => !observer.disconnected && observer.targets.has(viewport))
      .forEach(observer => observer.callback([], observer as unknown as ResizeObserver)));
    await tick(1000);
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(observers.filter(observer => observer.targets.has(viewport)).every(observer => observer.disconnected)).toBe(true);
  });

  it('cancels before an interval reduction and resumes only the latest query when remote loading returns', async () => {
    const starts: Array<{ time: number; filter: unknown }> = [];
    const onQueryChange = vi.fn(query => starts.push({ time: Date.now(), filter: query.columnFilters[0]?.value ?? '' }));
    const props = { columns, getRowId, rows, onQueryChange };
    const view = render(<DataGrid {...props} remoteOperations />); await flush();
    view.rerender(<DataGrid {...props} remoteOperations columnFilters={[{ id: 'amount', value: 'old' }]} />); await flush();
    view.rerender(<DataGrid {...props} remoteOperations={false} requestLimit={false} columnFilters={[{ id: 'amount', value: 'latest' }]} />);
    await tick(1000); expect(starts).toEqual([{ time: 0, filter: '' }]);
    view.rerender(<DataGrid {...props} remoteOperations requestLimit={{ minimumIntervalMs: 2000 }} columnFilters={[{ id: 'amount', value: 'latest' }]} />);
    await tick(999); expect(starts).toHaveLength(1);
    await tick(1); expect(starts).toEqual([{ time: 0, filter: '' }, { time: 2000, filter: 'latest' }]);
  });

  it('handles callback removal and restoration without duplicating ordinary callback replacements', async () => {
    const first = vi.fn(); const second = vi.fn();
    const props = { columns, getRowId, rows, remoteOperations: true };
    const view = render(<DataGrid {...props} onQueryChange={first} />); await flush();
    view.rerender(<DataGrid {...props} onQueryChange={second} />); await flush();
    expect(second).not.toHaveBeenCalled();
    view.rerender(<DataGrid {...props} onQueryChange={second} columnFilters={[{ id: 'amount', value: 'old' }]} />); await flush();
    view.rerender(<DataGrid {...props} columnFilters={[{ id: 'amount', value: 'latest' }]} />); await tick(1000);
    expect(second).not.toHaveBeenCalled();
    view.rerender(<DataGrid {...props} onQueryChange={second} columnFilters={[{ id: 'amount', value: 'latest' }]} />); await flush();
    expect(second).toHaveBeenCalledTimes(1);
    expect(second.mock.calls[0][0].columnFilters).toEqual([{ id: 'amount', value: 'latest' }]);
    expect(first).toHaveBeenCalledTimes(1);
  });

  it('releases a pending controlled reset when pagination is removed', async () => {
    const onQueryChange = vi.fn();
    const props = { columns, getRowId, rows, remoteOperations: true, requestLimit: false as const, onQueryChange };
    const paging = { mode: 'standard' as const, defaultPageIndex: 4, pageIndex: 4, pageSize: 100, totalRowCount: 5000, onChange: vi.fn() };
    const filters = [{ id: 'amount', value: '49' }];
    const view = render(<DataGrid {...props} paging={paging} />); await flush();
    view.rerender(<DataGrid {...props} paging={paging} columnFilters={filters} />); await flush();
    view.rerender(<DataGrid {...props} columnFilters={filters} />); await flush();
    expect(onQueryChange).toHaveBeenCalledTimes(2);
    expect(onQueryChange.mock.calls.at(-1)?.[0].columnFilters).toEqual(filters);
    expect(onQueryChange.mock.calls.at(-1)?.[0].pageIndex).toBeUndefined();
  });
});

