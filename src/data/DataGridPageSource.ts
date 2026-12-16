/** Fetches remote pages with opaque cursors, rate limits requests, and publishes loading and error state. */

import type { DataGridQueryState, DataGridRowId } from './DataGrid.types.js';
import { createDataGridRequestLimiter, type DataGridRequestLimiter } from './DataGridRequestLimiter.js';
import { requestRetryAfterMs } from './requestRetryAfter.js';
import { dataGridTimeout } from './dataGridTimeout.js';

export interface DataGridPage<T> {
  rows: readonly T[];
  /** Re-fetchable opaque cursors, including across empty pages. Null is authoritative exhaustion. */
  before: string | null;
  after: string | null;
}
export interface DataGridPageSnapshot<T> {
  revision: number;
  rows: readonly T[];
  before: string | null;
  after: string | null;
  loading: 'initial' | 'before' | 'after' | null;
  error: unknown;
  pageCount: number;
}
export interface DataGridPageSource<T> {
  getSnapshot(): DataGridPageSnapshot<T>;
  subscribe(listener: () => void): () => void;
  /** Bind the owning grid's clock; undefined detaches it and pauses new requests until reattached. */
  setRequestLimiter?(limiter: DataGridRequestLimiter | undefined): void;
  setQuery(query: DataGridQueryState): void;
  /** Nearby prefetched rows resist idle expiry, but remain evictable at capacity. */
  setVisibleRows(ids: readonly DataGridRowId[], nearbyIds?: readonly DataGridRowId[]): void;
  /** Optional dispatch guard for queued automatic loads. Manual calls need no guard. */
  loadBefore(shouldLoad?: () => boolean): void;
  loadAfter(shouldLoad?: () => boolean): void;
  retry(): void;
  dispose(): void;
}

/** Owns a contiguous, bounded window of remote pages. Evicted edges are reloadable by cursor. */
export function createDataGridPageSource<T>(options: {
  getRowId: (row: T) => DataGridRowId;
  load: (request: { cursor: string | null; direction: 'initial' | 'before' | 'after';
    limit: number; query: DataGridQueryState; signal: AbortSignal }) => Promise<DataGridPage<T>>;
  pageSize?: number;
  maxPages?: number;
  idleMs?: number;
  timeoutMs?: number;
}): DataGridPageSource<T> {
  const pageSize = options.pageSize ?? 100;
  const maxPages = options.maxPages ?? 5;
  const idleMs = options.idleMs ?? 2 * 60_000;
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isInteger(pageSize) || pageSize < 1 || !Number.isInteger(maxPages) || maxPages < 2
    || !Number.isFinite(idleMs) || idleMs <= 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid page source limits.');
  type Page = DataGridPage<T> & { unusedSince: number | null; nearby: boolean };
  let pages: Page[] = [];
  // Only retained IDs are indexed; scroll reports never scan the row payloads.
  const rowPages = new Map<DataGridRowId, Page>();
  let rowsChanged = false;
  let query: DataGridQueryState | null = null;
  let queryKey = '';
  let generation = 0;
  let disposed = false;
  type Direction = 'initial' | 'before' | 'after';
  type Request = { controller: AbortController; started: boolean; direction: Direction; generation: number; timedOut?: Error };
  let active: Request | null = null;
  const standaloneLimiter = createDataGridRequestLimiter({ minimumIntervalMs: 0 });
  let requestLimiter = standaloneLimiter;
  let attached = false;
  let bindingRevision = 0;
  let retryAt = 0;
  let cancelDeadline: (() => void) | undefined;
  let cancelExpiry: (() => void) | undefined;
  let failedDirection: 'initial' | 'before' | 'after' | null = null;
  let emptyProgress: { direction: 'before' | 'after'; checkpoint: string; span: number; distance: number } | null = null;
  const listeners = new Set<() => void>();
  let snapshot: DataGridPageSnapshot<T> = { revision: 0, rows: [], before: null, after: null, loading: null, error: null, pageCount: 0 };
  const publish = (patch: Partial<DataGridPageSnapshot<T>> = {}) => {
    const rows = rowsChanged ? pages.flatMap((page) => page.rows) : snapshot.rows;
    rowsChanged = false;
    snapshot = { ...snapshot, ...patch, revision: snapshot.revision + 1, rows,
      before: pages[0]?.before ?? null, after: pages[pages.length - 1]?.after ?? null, pageCount: pages.length };
    for (const listener of listeners) listener();
  };
  const observeEmptyPage = (direction: 'before' | 'after', cursor: string | null, nextCursor: string | null) => {
    if (nextCursor === null) { emptyProgress = null; return; }
    if (emptyProgress?.direction !== direction) emptyProgress = null;
    if (!emptyProgress) {
      emptyProgress = { direction, checkpoint: cursor ?? nextCursor, span: 1, distance: 0 };
      if (cursor === null) return;
    }
    if (emptyProgress.checkpoint === nextCursor) throw new Error('Server empty-page cursors form a cycle.');
    // One checkpoint with an exponentially growing span detects repeating
    // sequences without retaining an ever-growing history of empty pages.
    emptyProgress.distance += 1;
    if (emptyProgress.distance === emptyProgress.span) {
      emptyProgress.checkpoint = nextCursor;
      emptyProgress.span *= 2;
      emptyProgress.distance = 0;
    }
  };
  const prune = (reserve = 0, incoming?: 'before' | 'after'): boolean => {
    cancelExpiry?.();
    cancelExpiry = undefined;
    const now = Date.now();
    // A queued or active cursor still depends on its adjacent edge. Keep that edge
    // until settlement, and exclude it from expiry scheduling to avoid a timer loop.
    const protectedEdge = incoming ?? (active && active.generation === generation
      && !active.controller.signal.aborted && active.direction !== 'initial' ? active.direction : undefined);
    const canPrune = (index: number) => pages[index]?.unusedSince != null
      && (protectedEdge !== 'before' || index !== 0)
      && (protectedEdge !== 'after' || index !== pages.length - 1);
    let changed = false;
    while (pages.length > 1) {
      const candidates = [0, pages.length - 1].filter(canPrune);
      candidates.sort((a, b) => pages[a].unusedSince! - pages[b].unusedSince!);
      const index = candidates.find((index) => pages.length + reserve > maxPages
        || (!pages[index].nearby && now - pages[index].unusedSince! >= idleMs));
      if (index === undefined) break;
      const [removed] = pages.splice(index, 1);
      for (const row of removed.rows) rowPages.delete(options.getRowId(row));
      rowsChanged = true;
      changed = true;
    }
    const edges = [0, pages.length - 1].filter(canPrune).map((index) => pages[index]).filter(page => !page.nearby);
    if (pages.length > 1 && edges.length && !disposed) {
      const next = Math.min(...edges.map((page) => page.unusedSince! + idleMs));
      cancelExpiry = dataGridTimeout(() => { if (prune()) publish(); }, Math.max(1, next - now));
    }
    return changed;
  };

  const load = (direction: 'initial' | 'before' | 'after', shouldLoad?: () => boolean) => {
    if (disposed || active || !query || failedDirection) return;
    // Never-attached sources remain usable on their own. A previously mounted
    // owner keeps its query intent while hidden, but must reattach before dispatch.
    if (!attached && bindingRevision > 0) return;
    const cursor = direction === 'initial' ? null : direction === 'before' ? pages[0]?.before : pages[pages.length - 1]?.after;
    if (direction !== 'initial' && cursor == null) return;
    const controller = new AbortController();
    const request: Request = { controller, started: false, direction, generation };
    active = request;
    const requestBinding = bindingRevision;
    const requestGeneration = generation;
    const requestQuery = query;
    publish({ loading: direction, error: null });
    requestLimiter.deferFor(retryAt - Date.now());
    void requestLimiter.schedule('source:page', () => {
      if (shouldLoad && !shouldLoad()) {
        controller.abort();
        throw controller.signal.reason;
      }
      request.started = true;
      cancelDeadline = dataGridTimeout(() => {
        if (disposed || active !== request) return;
        request.timedOut = new Error('Page request timed out.');
        controller.abort(request.timedOut);
        // Cancellation does not release a noncooperative transport's slot or deadline.
        failedDirection = requestGeneration === generation ? direction : 'initial';
        publish({ error: request.timedOut, loading: null });
      }, timeoutMs);
      return options.load({ cursor: cursor ?? null, direction, limit: pageSize, query: requestQuery, signal: controller.signal });
    }, controller.signal)
      .then((page) => {
        if (disposed || controller.signal.aborted || requestGeneration !== generation) return;
        if (page.rows.length > pageSize) throw new Error('Server page exceeds the requested row limit.');
        if (direction !== 'initial' && page[direction] === cursor) throw new Error('Server cursor did not advance.');
        if (page.rows.length) emptyProgress = null;
        else {
          const progressDirection = direction === 'before' ? 'before' : 'after';
          observeEmptyPage(progressDirection, cursor ?? null, page[progressDirection]);
        }
        const ids = new Set<DataGridRowId>();
        for (const row of page.rows) {
          const id = options.getRowId(row);
          if (rowPages.has(id) || ids.has(id)) throw new Error('Remote pages must contain unique, non-overlapping row IDs.');
          ids.add(id);
        }
        // Empty pages advance boundary metadata without retaining an empty page chain.
        if (!page.rows.length && pages.length) {
          if (direction === 'before') pages[0].before = page.before;
          else pages[pages.length - 1].after = page.after;
          return;
        }
        if (pages.length === 1 && pages[0].rows.length === 0) pages = [];
        prune(1, direction === 'initial' ? undefined : direction);
        if (pages.length >= maxPages) throw new Error('Visible rows fill the page budget; increase maxPages or reduce the viewport.');
        // Do not retain unrelated server metadata or aliases of the response payload.
        const entry: Page = { before: page.before, after: page.after, rows: [...page.rows],
          unusedSince: direction === 'initial' ? null : Date.now(), nearby: false };
        if (direction === 'before') pages.unshift(entry); else pages.push(entry);
        for (const id of ids) rowPages.set(id, entry);
        rowsChanged = true;
      }).catch((error: unknown) => {
        if (!disposed) {
          const cooldown = requestRetryAfterMs(error);
          retryAt = Math.max(retryAt, Date.now() + cooldown);
          requestLimiter.deferFor(cooldown);
        }
        if (!disposed && requestGeneration === generation && !controller.signal.aborted) {
          failedDirection = direction;
          publish({ error });
        }
      }).finally(() => {
        if (active !== request) return;
        active = null;
        cancelDeadline?.();
        cancelDeadline = undefined;
        if (disposed) return;
        const bindingCancelled = requestBinding !== bindingRevision && !request.started && controller.signal.aborted;
        if (!attached && bindingRevision > 0) { prune(); publish({ loading: null }); return; }
        if (!failedDirection && (requestGeneration !== generation || bindingCancelled)) {
          load(requestGeneration !== generation ? 'initial' : direction,
            requestGeneration !== generation ? undefined : shouldLoad);
          return;
        }
        prune();
        publish({ loading: null });
      });
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { if (disposed) return () => undefined; listeners.add(listener); return () => { listeners.delete(listener); }; },
    setRequestLimiter(limiter) {
      if (disposed || (limiter ?? standaloneLimiter) === requestLimiter) return;
      bindingRevision += 1;
      attached = Boolean(limiter);
      requestLimiter = limiter ?? standaloneLimiter;
      requestLimiter.deferFor(retryAt - Date.now());
      // Leave active transports alone; queued work belongs to the mounted owner.
      if (active && !active.started) active.controller.abort();
    },
    setQuery(next) {
      if (disposed) return;
      // Page navigation is owned here; sorting/filtering/grouping define the dataset generation.
      const { pageIndex: _, pageSize: __, ...dataset } = next;
      const key = JSON.stringify(dataset);
      if (key === queryKey) {
        if (!active && !pages.length && !failedDirection) load('initial');
        return;
      }
      queryKey = key;
      query = next;
      generation += 1;
      active?.controller.abort();
      cancelExpiry?.();
      cancelExpiry = undefined;
      pages = [];
      rowPages.clear();
      rowsChanged = true;
      emptyProgress = null;
      failedDirection = null;
      if (active?.timedOut) failedDirection = 'initial';
      publish({ error: active?.timedOut ?? null, loading: active && !active.timedOut ? 'initial' : null });
      load('initial');
    },
    setVisibleRows(ids, nearbyIds = []) {
      if (disposed || !ids.length) return;
      const visiblePages = new Set<Page>();
      for (const id of ids) {
        const page = rowPages.get(id);
        if (page) visiblePages.add(page);
      }
      const nearbyPages = new Set<Page>();
      for (const id of nearbyIds) {
        const page = rowPages.get(id);
        if (page) nearbyPages.add(page);
      }
      const now = Date.now();
      let changed = false;
      for (const page of pages) {
        const unusedSince = visiblePages.has(page) ? null : page.unusedSince ?? now;
        const nearby = nearbyPages.has(page);
        changed ||= unusedSince !== page.unusedSince || nearby !== page.nearby;
        page.unusedSince = unusedSince;
        page.nearby = nearby;
      }
      // Existing expiry timers already cover unchanged visibility. Avoid cancelling
      // and allocating another timer for every pixel of a scroll within a page.
      if (changed && prune()) publish();
    },
    loadBefore: (shouldLoad) => load('before', shouldLoad),
    loadAfter: (shouldLoad) => load('after', shouldLoad),
    retry() {
      // A detached owner cannot dispatch. Preserve the failed request for reattachment.
      if (disposed || active || (!attached && bindingRevision > 0)) return;
      const direction = failedDirection;
      failedDirection = null;
      emptyProgress = null;
      if (direction) load(direction);
    },
    dispose() {
      disposed = true;
      generation += 1;
      active?.controller.abort();
      standaloneLimiter.dispose();
      cancelDeadline?.();
      cancelExpiry?.();
      cancelDeadline = cancelExpiry = undefined;
      pages = [];
      rowPages.clear();
      rowsChanged = true;
      emptyProgress = null;
      publish({ error: null, loading: null });
      listeners.clear();
      query = null;
      queryKey = '';
    },
  };
}
