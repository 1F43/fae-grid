/** Checks that data grid request limiter starts the first request immediately and spaces later starts by the configured interval. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDataGridRequestLimiter } from '../DataGridRequestLimiter';

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('DataGrid request limiter', () => {
  afterEach(() => vi.useRealTimers());

  it('starts the first request immediately and spaces later starts by the configured interval', async () => {
    vi.useFakeTimers();
    const limiter = createDataGridRequestLimiter({ minimumIntervalMs: 1000 });
    const starts: number[] = [];

    const first = limiter.schedule('first', () => { starts.push(Date.now()); return 'first'; });
    const second = limiter.schedule('second', () => { starts.push(Date.now()); return 'second'; });
    const third = limiter.schedule('third', () => { starts.push(Date.now()); return 'third'; });
    await flush();
    expect(await first).toBe('first');
    expect(starts).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(999);
    expect(starts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await second).toBe('second');
    expect(starts[1] - starts[0]).toBe(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await third).toBe('third');
    expect(starts[2] - starts[1]).toBe(1000);
    limiter.dispose();
  });

  it('keeps only the latest pending request for the same purpose', async () => {
    vi.useFakeTimers();
    const limiter = createDataGridRequestLimiter();
    await limiter.schedule('initial', () => undefined);
    const stale = limiter.schedule('query', () => 'stale').catch((error: unknown) => error);
    const latest = limiter.schedule('query', () => 'latest');

    expect((await stale as DOMException).name).toBe('AbortError');
    await vi.advanceTimersByTimeAsync(1000);
    expect(await latest).toBe('latest');
    limiter.dispose();
  });

  it('drops aborted queued requests and clears all timers on disposal', async () => {
    vi.useFakeTimers();
    const limiter = createDataGridRequestLimiter();
    await limiter.schedule('initial', () => undefined);
    const controller = new AbortController();
    const queued = limiter.schedule('filter', () => 'unused', controller.signal).catch((error: unknown) => error);
    controller.abort();

    expect((await queued as DOMException).name).toBe('AbortError');
    expect(vi.getTimerCount()).toBe(0);
    void limiter.schedule('page', () => 'unused').catch(() => undefined);
    expect(vi.getTimerCount()).toBe(1);
    limiter.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('can be disabled with a zero interval', async () => {
    const limiter = createDataGridRequestLimiter({ minimumIntervalMs: 0 });
    const starts: string[] = [];
    await Promise.all([
      limiter.schedule('query', () => { starts.push('query'); }),
      limiter.schedule('page', () => { starts.push('page'); }),
    ]);
    expect(starts).toEqual(['query', 'page']);
    limiter.dispose();
  });

  it('reschedules queued starts when the interval changes without resetting its clock', async () => {
    vi.useFakeTimers(); vi.setSystemTime(0);
    const limiter = createDataGridRequestLimiter();
    const starts: number[] = [];
    await limiter.schedule('initial', () => starts.push(Date.now()));
    const queued = limiter.schedule('query', () => starts.push(Date.now()));
    await vi.advanceTimersByTimeAsync(100);
    limiter.setMinimumIntervalMs!(2000);
    await vi.advanceTimersByTimeAsync(1899); expect(starts).toEqual([0]);
    await vi.advanceTimersByTimeAsync(1); await queued; expect(starts).toEqual([0, 2000]);
    const next = limiter.schedule('next', () => starts.push(Date.now()));
    await vi.advanceTimersByTimeAsync(100);
    limiter.setMinimumIntervalMs!(500);
    await vi.advanceTimersByTimeAsync(399); expect(starts).toEqual([0, 2000]);
    await vi.advanceTimersByTimeAsync(1); await next; expect(starts).toEqual([0, 2000, 2500]);
    expect(vi.getTimerCount()).toBe(0);
    limiter.dispose();
  });
});
