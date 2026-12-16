/** Defines filter options fields for count, row, and column ID. */

import type { DataGridQueryState } from './DataGrid.types.js';
import type { DataGridRequestLimiter } from './DataGridRequestLimiter.js';
import { columnFiltersForQueryKey } from './layout.js';
import { filterOptionsQuery } from './filterOptionsQuery.js';
import { requestRetryAfterMs } from './requestRetryAfter.js';
import { dataGridTimeout } from './dataGridTimeout.js';

export interface DataGridRemoteFilterOption<T = never> {
  key: string;
  label: string;
  count?: number;
  /** Raw value for the column's built-in presentation. Keys remain opaque selection tokens. */
  value?: unknown;
  /** Representative record for reusing cell/editor renderers, including values outside loaded pages. */
  row?: T;
}

export interface DataGridRemoteFilterOptionsRequest {
  columnId: string;
  search: string;
  cursor?: string;
  pageSize: number;
  /** Other active filters and global search; DataGrid omits this column's filters and row paging. */
  query: DataGridQueryState;
  signal: AbortSignal;
}

export interface DataGridRemoteFilterOptionsPage<T = never> {
  items: readonly DataGridRemoteFilterOption<T>[];
  nextCursor?: string;
}

/**
 * Transport-independent source for server-backed distinct filter values.
 * DataGrid supplies the other-column query; load choices from the complete matching
 * server dataset, independently of the grid's loaded row pages.
 * The consumer owns authorization, serialization, and cursor interpretation.
 */
export interface DataGridRemoteFilterOptionsSource<T = never> {
  /** Keep this callback stable between renders. A changed loader or configuration resets cached choices. */
  load: (request: DataGridRemoteFilterOptionsRequest) => Promise<DataGridRemoteFilterOptionsPage<T>>;
  /** Transport deadline in milliseconds, starting when dispatched. Defaults to 30,000. Honor signal. */
  timeoutMs?: number;
  pageSize?: number;
  debounceMs?: number;
  /** Maximum number of option queries retained by one grid. Defaults to 12. */
  cacheSize?: number;
  /** Maximum options per query, including the open popup. Defaults to 1000; search narrows larger results. */
  maxOptions?: number;
}

export interface FilterOptionsPage<T> {
  options: readonly DataGridRemoteFilterOption<T>[];
  nextCursor?: string;
  truncated?: boolean;
}
export interface FilterOptionsSnapshot<T> extends FilterOptionsPage<T> {
  loading: boolean;
  error: boolean;
}
function remoteOptionsCacheKey(columnId: string, search: string, query: DataGridQueryState): string {
  return JSON.stringify([
    columnId,
    search,
    { ...query, columnFilters: columnFiltersForQueryKey(query.columnFilters) },
  ]);
}

function updateRemoteOptionsCache<T>(
  cache: Map<string, FilterOptionsPage<T>>,
  key: string,
  entry: FilterOptionsPage<T>,
  maximumSize: number,
) {
  cache.delete(key);
  cache.set(key, entry);
  while (cache.size > maximumSize) cache.delete(cache.keys().next().value as string);
}

export function createFilterOptionsSession<T>(
  columnId: string,
  query: DataGridQueryState,
  source: DataGridRemoteFilterOptionsSource<T>,
  cache: Map<string, FilterOptionsPage<T>>,
  requestLimiter: DataGridRequestLimiter,
  initialSearch = '',
) {
  const sourceQuery = filterOptionsQuery(query, columnId);
  let search = initialSearch.trim(),
    requested = search;
  let state: FilterOptionsSnapshot<T> = { options: [], loading: false, error: false };
  const listeners = new Set<() => void>();
  function publish(update: Partial<FilterOptionsSnapshot<T>>) {
    state = { ...state, ...update };
    for (const listener of listeners) listener();
  }
  let active: AbortController | undefined, cancelSearch: (() => void) | undefined;
  let disposed = false, lastAppend = '';
  function cancelActive() {
    const previous = active;
    active = undefined;
    previous?.abort();
  }
  let failed: { cursor?: string; append: boolean } | null = null;
  let progressCursor: { checkpoint: string; span: number; distance: number } | null = null;
  async function load(cursor?: string, append = false, ignoreCache = false) {
    if (disposed) return;
    const cacheKey = remoteOptionsCacheKey(columnId, search, sourceQuery);
    const maximumOptions =
      Number.isInteger(source.maxOptions) && source.maxOptions! > 0 ? source.maxOptions! : 1000;
    const maximumQueries = Number.isInteger(source.cacheSize) && source.cacheSize! > 0 ? source.cacheSize! : 12;
    const pageSize = Number.isInteger(source.pageSize) && source.pageSize! > 0 ? source.pageSize! : 100;
    if (append && state.options.length >= maximumOptions) return;
    const appendRequestKey = append ? `${cacheKey}:${cursor ?? ''}` : '';
    if (append && (active || (!ignoreCache && lastAppend === appendRequestKey))) return;
    cancelActive();
    lastAppend = appendRequestKey;
    failed = null;
    if (!append || ignoreCache) progressCursor = null;
    if (!append && !ignoreCache) {
      const cached = cache.get(cacheKey);
      if (cached) {
        const retained =
          cached.options.length > maximumOptions ? cached.options.slice(0, maximumOptions) : cached.options;
        const isTruncated = Boolean(
          cached.truncated ||
            cached.options.length > maximumOptions ||
            (retained.length >= maximumOptions && cached.nextCursor !== undefined),
        );
        const bounded = {
          options: retained,
          nextCursor: isTruncated ? undefined : cached.nextCursor,
          truncated: isTruncated,
        };
        updateRemoteOptionsCache(cache, cacheKey, bounded, maximumQueries);
        publish({ ...bounded, loading: false, error: false });
        return;
      }
    }

    const controller = new AbortController();
    active = controller;
    let cancelDeadline: (() => void) | undefined;
    const clearDeadline = () => {
      cancelDeadline?.();
      cancelDeadline = undefined;
    };
    controller.signal.addEventListener('abort', clearDeadline, { once: true });
    publish({
      loading: true,
      error: false,
      ...(!append && { options: [], nextCursor: undefined, truncated: false }),
    });
    try {
      const page = await requestLimiter.schedule(
        `filter:${columnId}`,
        () => {
          const timeoutMs =
            Number.isFinite(source.timeoutMs) && source.timeoutMs! > 0 ? source.timeoutMs! : 30_000;
          cancelDeadline = dataGridTimeout(() => {
            if (controller.signal.aborted || active !== controller) return;
            failed = { cursor, append };
            publish({ error: true, loading: false });
            controller.abort(new Error('Filter-option request timed out.'));
            // Keep the slot occupied until a noncooperative transport settles.
          }, timeoutMs);
          return source.load({
            columnId,
            search: search,
            cursor,
            pageSize: Math.min(pageSize, maximumOptions - state.options.length),
            query: sourceQuery,
            signal: controller.signal,
          });
        },
        controller.signal,
      );
      if (controller.signal.aborted || active !== controller) return;
      const previousCount = append ? state.options.length : 0;
      const merged = append ? [...state.options] : [];
      const seen = new Set(merged.map((option) => option.key));
      let omitted = false;
      for (const option of page.items) {
        if (seen.has(option.key)) continue;
        if (merged.length >= maximumOptions) {
          omitted = true;
          break;
        }
        seen.add(option.key);
        merged.push(option);
      }
      const isTruncated = omitted || (merged.length >= maximumOptions && page.nextCursor !== undefined);
      const next = isTruncated ? undefined : page.nextCursor;
      if (append && next !== undefined && next === cursor)
        throw new Error('Server filter-option cursor did not advance.');
      if (next === undefined || merged.length > previousCount) {
        progressCursor = null;
      } else {
        // A moving checkpoint detects cycles through pages with no new choices
        // without retaining every cursor in a valid, sparse result sequence.
        const progress = progressCursor ?? { checkpoint: cursor ?? next, span: 1, distance: 0 };
        progressCursor = progress;
        if (cursor !== undefined) {
          if (progress.checkpoint === next) throw new Error('Server filter-option cursors form a cycle.');
          progress.distance += 1;
          if (progress.distance === progress.span) {
            progress.checkpoint = next;
            progress.span *= 2;
            progress.distance = 0;
          }
        }
      }
      updateRemoteOptionsCache(
        cache,
        cacheKey,
        { options: merged, nextCursor: next, truncated: isTruncated },
        maximumQueries,
      );
      publish({ options: merged, truncated: isTruncated, nextCursor: next });
    } catch (loadError) {
      requestLimiter.deferFor(requestRetryAfterMs(loadError));
      if (!controller.signal.aborted && active === controller) {
        failed = { cursor, append };
        publish({ error: true });
      }
    } finally {
      clearDeadline();
      controller.signal.removeEventListener('abort', clearDeadline);
      if (active === controller) {
        active = undefined;
        if (!controller.signal.aborted) publish({ loading: false });
      }
    }
  }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      if (active) return;
      disposed = false;
      void load();
    },
    search(text: string) {
      if (disposed) return;
      const next = text.trim();
      if (next === requested) return;
      requested = next;
      cancelSearch?.();
      if (next === search) return;
      const replace = () => {
        search = next;
        void load();
      };
      if (next) cancelSearch = dataGridTimeout(replace, Math.max(0, source.debounceMs ?? 200));
      else replace();
    },
    loadMore() {
      if (!state.error && !active && state.nextCursor !== undefined) void load(state.nextCursor, true);
    },
    retry() {
      if (failed && !active) void load(failed.cursor, failed.append, true);
    },
    dispose() {
      disposed = true;
      cancelActive();
      cancelSearch?.();
      listeners.clear();
    },
  };
}
