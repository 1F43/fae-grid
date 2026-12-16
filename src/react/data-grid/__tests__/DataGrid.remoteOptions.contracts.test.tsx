/** Checks that replacing a remote filter source restarts its options at the first page. */

import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataGridFilterPopup } from '../DataGridFilterPopup';
import { createDataGridRequestLimiter } from '../DataGridRequestLimiter';
import type { DataGridQueryState, DataGridRemoteFilterOptionsSource } from '../DataGrid.types';

const query: DataGridQueryState = { globalFilter: '', columnFilters: [], valueFilters: {}, excludedValues: {}, comparisons: {}, sorting: [] };
const resources: Array<{ dispose(): void }> = [];
afterEach(() => { cleanup(); resources.splice(0).forEach(resource => resource.dispose()); vi.useRealTimers(); });
const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
function popup(source: DataGridRemoteFilterOptionsSource) {
  const requestLimiter = createDataGridRequestLimiter({ minimumIntervalMs: 0 }); resources.push(requestLimiter);
  return render(<DataGridFilterPopup columnId="symbol" columnLabel="Symbol" options={[]} dataType="text" anchorRect={new DOMRect()}
    remoteOptions={{ source, query, cache: new Map(), requestLimiter }} onToggle={vi.fn()} onToggleAll={vi.fn()}
    onComparisonChange={vi.fn()} onClose={vi.fn()} />);
}

describe('remote filter option boundaries', () => {
  it('starts a replacement source at its first page even when the old choices are at the bottom', async () => {
    vi.useFakeTimers();
    const first = { load: vi.fn(async () => ({ items: [{ key: 'old', label: 'Old choice' }], nextCursor: 'old-next' })) };
    const second = { load: vi.fn(async () => ({ items: [{ key: 'new', label: 'New choice' }] })) };
    const requestLimiter = createDataGridRequestLimiter({ minimumIntervalMs: 0 }); resources.push(requestLimiter);
    const firstCache = new Map(); const secondCache = new Map();
    const renderPopup = (source: typeof first | typeof second, cache: Map<string, any>) => <DataGridFilterPopup
      columnId="symbol" columnLabel="Symbol" options={[]} dataType="text" anchorRect={new DOMRect()}
      remoteOptions={{ source, query, cache, requestLimiter }} onToggle={vi.fn()} onToggleAll={vi.fn()}
      onComparisonChange={vi.fn()} onClose={vi.fn()} />;
    const view = render(renderPopup(first, firstCache));
    const viewport = screen.getByRole('dialog').querySelector('.data-grid-filter-scroll > div')!;
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, value: 200 }, scrollHeight: { configurable: true, value: 1000 },
    });
    await tick();
    expect(first.load).toHaveBeenCalledTimes(1);
    viewport.scrollTop = 800;
    view.rerender(renderPopup(second, secondCache)); await tick();
    expect(second.load).toHaveBeenCalledTimes(1);
    expect(second.load.mock.calls[0][0].cursor).toBeUndefined();
    expect(screen.getByRole('checkbox', { name: 'New choice' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Old choice' })).not.toBeInTheDocument();
  });

  it('loads an empty-string cursor as an opaque continuation token', async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValueOnce({ items: [{ key: 'a', label: 'A' }], nextCursor: '' })
      .mockResolvedValueOnce({ items: [{ key: 'b', label: 'B' }] });
    popup({ load }); await tick();
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[1][0].cursor).toBe('');
    expect(screen.getByRole('checkbox', { name: 'B' })).toBeInTheDocument();
  });

  it('reports truncation at the option limit even with an empty continuation token', async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValue({ items: [{ key: 'a', label: 'A' }], nextCursor: '' });
    popup({ load, maxOptions: 1 }); await tick();
    expect(load).toHaveBeenCalledOnce();
    expect(screen.getByRole('status')).toHaveTextContent('Showing 1 values');
  });

  it('turns a timed-out load into an explicit failure and retries its request', async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockImplementationOnce(({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })))
      .mockResolvedValueOnce({ items: [{ key: 'ok', label: 'Recovered' }] });
    const view = popup({ load, timeoutMs: 100 }); await tick(100);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(load.mock.calls[0][0].signal.aborted).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await tick();
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('checkbox', { name: 'Recovered' })).toBeInTheDocument();
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a noncooperative request occupied until settlement and cleans its deadline on close', async () => {
    vi.useFakeTimers();
    let resolve!: (value: unknown) => void;
    const load = vi.fn().mockImplementationOnce(() => new Promise(done => { resolve = done; }))
      .mockResolvedValueOnce({ items: [{ key: 'ok', label: 'Recovered' }] });
    const view = popup({ load, timeoutMs: 100 }); await tick(100);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await tick();
    expect(load).toHaveBeenCalledOnce();
    await act(async () => resolve({ items: [{ key: 'old', label: 'Stale' }] }));
    expect(screen.queryByText('Stale')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await tick();
    expect(load).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
