/** Checks that data grid timeout waits the full deadline across native timer chunks and fires once. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { dataGridTimeout } from '../dataGridTimeout';

describe('DataGrid long deadlines', () => {
  afterEach(() => vi.useRealTimers());
  it('waits the full deadline across native timer chunks and fires once', async () => {
    vi.useFakeTimers();
    const callback = vi.fn();
    dataGridTimeout(callback, 2_147_483_647 + 500);
    await vi.advanceTimersByTimeAsync(2_147_483_647);
    expect(callback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(499);
    expect(callback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('cancels a deadline after the first chunk has completed', async () => {
    vi.useFakeTimers();
    const callback = vi.fn(); const cancel = dataGridTimeout(callback, 2_147_483_647 + 500);
    await vi.advanceTimersByTimeAsync(2_147_483_647);
    cancel(); await vi.advanceTimersByTimeAsync(500);
    expect(callback).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
});
