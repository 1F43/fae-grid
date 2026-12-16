/** Provides data grid request limit options, maximum pending requests, and aborted for data grid request limiter. */

export interface DataGridRequestLimiter {
  schedule<T>(key: string, request: () => T | PromiseLike<T>, signal?: AbortSignal): Promise<T>;
  cancel(key: string): void;
  /** Cancel queued work without resetting the request clock. */
  cancelPending(): void;
  /** Extend the server cooldown shared by this grid's transports. */
  deferFor(milliseconds: number): void;
  /** Factory limiters can change pacing without losing queued work or server cooldowns. */
  setMinimumIntervalMs?(milliseconds: number): void;
  /** Apply synchronous queue/configuration changes before starting pending requests. */
  batch?(update: () => void): void;
  dispose(): void;
}

export interface DataGridRequestLimitOptions {
  /** Minimum time between request starts for one grid. Defaults to 1000 ms. */
  minimumIntervalMs?: number;
}

interface PendingRequest {
  key: string;
  signal?: AbortSignal;
  abortListener?: () => void;
  start: () => void;
  reject: (reason: unknown) => void;
}

const MAXIMUM_PENDING_REQUESTS = 32;

function aborted(): DOMException {
  return new DOMException('DataGrid request was cancelled.', 'AbortError');
}

/** Lightweight per-grid request-start limiter with latest-wins pending keys. */
export function createDataGridRequestLimiter(
  options: DataGridRequestLimitOptions = {},
): DataGridRequestLimiter {
  let minimumIntervalMs = options.minimumIntervalMs ?? 1000;
  if (!Number.isFinite(minimumIntervalMs) || minimumIntervalMs < 0) {
    throw new Error('DataGrid request interval must be a non-negative finite number.');
  }

  const pending: PendingRequest[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastStartedAt = Number.NEGATIVE_INFINITY;
  let notBefore = Number.NEGATIVE_INFINITY;
  let disposed = false;
  let batchDepth = 0;

  const detach = (entry: PendingRequest) => {
    if (entry.signal && entry.abortListener) entry.signal.removeEventListener('abort', entry.abortListener);
  };

  const remove = (entry: PendingRequest, reason: unknown) => {
    const index = pending.indexOf(entry);
    if (index < 0) return false;
    pending.splice(index, 1);
    detach(entry);
    entry.reject(reason);
    if (!pending.length && timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    return true;
  };

  const pump = () => {
    if (disposed || batchDepth || timer || !pending.length) return;
    const delay = Math.max(0, Math.max(lastStartedAt + minimumIntervalMs, notBefore) - Date.now());
    if (delay > 0) {
      timer = setTimeout(() => {
        timer = undefined;
        pump();
      }, Math.min(delay, 2_147_483_647));
      return;
    }

    const entry = pending.shift()!;
    detach(entry);
    if (entry.signal?.aborted) {
      entry.reject(entry.signal.reason ?? aborted());
      pump();
      return;
    }
    lastStartedAt = Date.now();
    entry.start();
    pump();
  };

  const cancelPending = () => {
    clearTimeout(timer);
    timer = undefined;
    for (const entry of pending.splice(0)) {
      detach(entry);
      entry.reject(aborted());
    }
  };

  return {
    schedule<T>(key: string, request: () => T | PromiseLike<T>, signal?: AbortSignal): Promise<T> {
      if (disposed || signal?.aborted) return Promise.reject(signal?.reason ?? aborted());
      if (!key.trim()) return Promise.reject(new Error('DataGrid request key must not be blank.'));
      const previous = pending.find((entry) => entry.key === key);
      if (previous) remove(previous, aborted());
      if (pending.length >= MAXIMUM_PENDING_REQUESTS) {
        return Promise.reject(new Error('DataGrid request queue is full.'));
      }

      return new Promise<T>((resolve, reject) => {
        const entry: PendingRequest = {
          key,
          signal,
          reject,
          start: () => {
            try {
              void Promise.resolve(request()).then(resolve, reject);
            } catch (error) {
              reject(error);
            }
          },
        };
        if (signal) {
          entry.abortListener = () => {
            if (remove(entry, signal.reason ?? aborted())) pump();
          };
          signal.addEventListener('abort', entry.abortListener, { once: true });
        }
        pending.push(entry);
        pump();
      });
    },
    cancel(key) {
      const entry = pending.find((candidate) => candidate.key === key);
      if (entry && remove(entry, aborted())) pump();
    },
    cancelPending,
    batch(update) {
      batchDepth += 1;
      try { update(); }
      finally { batchDepth -= 1; pump(); }
    },
    setMinimumIntervalMs(milliseconds) {
      if (!Number.isFinite(milliseconds) || milliseconds < 0) {
        throw new Error('DataGrid request interval must be a non-negative finite number.');
      }
      if (disposed || milliseconds === minimumIntervalMs) return;
      minimumIntervalMs = milliseconds;
      clearTimeout(timer);
      timer = undefined;
      pump();
    },
    deferFor(milliseconds) {
      if (disposed || !Number.isFinite(milliseconds) || milliseconds <= 0) return;
      notBefore = Math.max(notBefore, Date.now() + milliseconds);
      clearTimeout(timer);
      timer = undefined;
      pump();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelPending();
    },
  };
}
