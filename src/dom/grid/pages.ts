/** Manages scroll updates, keyboard navigation, and pointer gestures for pages. */

import { createSlimLoader } from '@fae-suite/ui/slim-loader';
import type { DataGridPageSource } from '../../data/DataGridPageSource.js';
import { resolvePagingOptions, resolveRemoteOperations } from '../../data/paging.js';
import { attachPager } from '../pager.js';
import type { DataGridOptions } from './gridTypes.js';
import type { GridWorkspace } from './workspace.js';

export class GridPaging<T> {
  constructor(
    private readonly workspace: GridWorkspace<T>,
    initial: DataGridOptions<T>,
  ) {
    this.paging = resolvePagingOptions(initial.paging);
    this.remote = resolveRemoteOperations(initial.remoteOperations);
    this.pageIndex = this.paging?.defaultPageIndex ?? 0;
    this.pageSize = this.paging?.defaultPageSize ?? 20;

    this.pagerElement = workspace.surface.doc.createElement('div');
    this.pageEvents = new workspace.surface.win.AbortController();
  }

  readonly pagerElement;
  pager: ReturnType<typeof attachPager> | undefined;
  private loader?: ReturnType<typeof createSlimLoader>;
  pageSource: DataGridPageSource<T> | undefined;
  stopPages: (() => void) | undefined;
  direction: 'before' | 'after' | undefined;
  previousTop = 0;
  pageFrame: number | undefined;
  snapshotPending = false;
  disposed = false;

  showLoader(visible: boolean) {
    if (!visible) {
      this.loader?.dispose();
      this.loader = undefined;
      return;
    }
    const { surface, model } = this.workspace;
    const settings = {
      className: 'data-grid-infinite-loader',
      label: model.translate('Loading more rows'),
    };
    if (this.loader) this.loader.update(settings);
    else this.loader = createSlimLoader(surface.grid, settings);
  }

  checkPage = () => {
    const { surface, model, rows } = this.workspace;
    const source = this.pageSource;
    if (!source && this.paging?.mode !== 'infinite') return;
    if (!surface.viewport.clientHeight) {
      model.limiter.cancel('page');
      return;
    }
    const nearAfter = (threshold: number) =>
      surface.viewport.clientHeight > 0 &&
      surface.viewport.scrollHeight - surface.viewport.clientHeight - surface.viewport.scrollTop <= threshold;
    if (!source) {
      if (!this.paging?.onLoadMore || this.paging.loadingNextPage || this.paging.hasNextPage === false) {
        model.limiter.cancel('page');
        return;
      }
      const threshold = this.paging.loadMoreThreshold ?? 4 * (model.options.rowHeight ?? 32);
      const key = () =>
        JSON.stringify([
          this.pageSignature,
          this.paging?.loadKey ?? [model.store.getStructureSnapshot().rowIds.length, this.totalCount],
        ]);
      const current = key();
      if (!nearAfter(threshold)) {
        model.limiter.cancel('page');
        return;
      }
      if (this.lastInfiniteKey === current) return;
      void model.limiter
        .schedule('page', () => {
          if (
            this.paging?.onLoadMore &&
            !this.paging.loadingNextPage &&
            this.paging.hasNextPage !== false &&
            key() === current &&
            this.lastInfiniteKey !== current &&
            nearAfter(threshold)
          ) {
            this.lastInfiniteKey = current;
            this.paging.onLoadMore();
          }
        })
        .catch(() => undefined);
      return;
    }
    const recordIds = (keys: readonly string[]) =>
      keys.filter((key) => key.startsWith('r:') || key.startsWith('d:')).map((key) => key.slice(2));
    source.setVisibleRows(
      recordIds(rows.virtualRows.visibleKeys()),
      recordIds(rows.virtualRows.visibleKeys(Math.max(4, model.options.overscan ?? 8))),
    );
    const state = source.getSnapshot();
    if (state.loading || state.error) {
      model.limiter.cancel('page');
      return;
    }
    const threshold = 4 * (model.options.rowHeight ?? 32);
    if (surface.viewport.scrollHeight <= surface.viewport.clientHeight) this.direction = undefined;
    const near = (edge: 'before' | 'after') =>
      surface.viewport.clientHeight > 0 &&
      (edge === 'before' ? surface.viewport.scrollTop <= threshold : nearAfter(threshold));
    const edge =
      this.direction !== 'after' && state.before !== null && near('before')
        ? 'before'
        : this.direction !== 'before' && state.after !== null && near('after')
          ? 'after'
          : undefined;
    if (!edge) {
      model.limiter.cancel('page');
      return;
    }
    const cursor = state[edge];
    const allowed = () =>
      source === this.pageSource &&
      (!this.direction || this.direction === edge) &&
      near(edge) &&
      !source.getSnapshot().error &&
      source.getSnapshot()[edge] === cursor;
    const load = () => {
      if (allowed() && !source.getSnapshot().loading) {
        this.direction = edge;
        if (edge === 'after') source.loadAfter(allowed);
        else source.loadBefore(allowed);
      }
    };
    if (source.setRequestLimiter) load();
    else void model.limiter.schedule('page', load).catch(() => undefined);
  };

  schedulePage = () => {
    const { surface } = this.workspace;
    if ((!this.pageSource && this.paging?.mode !== 'infinite') || this.pageFrame !== undefined) return;
    this.pageFrame = surface.win.requestAnimationFrame(() => {
      this.pageFrame = undefined;
      this.checkPage();
    });
  };
  readonly pageEvents;
  touchY: number | undefined;

  readonly endTouch = () => {
    this.touchY = undefined;
  };

  pageObserver?: ResizeObserver;
  paging;
  remote;
  pageIndex;
  pageSize;
  totalCount = 0;
  effectiveIndex = 0;
  effectiveSize = 20;
  settledCount: number | undefined;
  pendingPageReset = false;
  pageSignature = '';
  lastInfiniteKey = '';

  readonly manualPage = () => !!this.workspace.model.options.dataSource || !!this.remote.paging;

  connect() {
    this.workspace.surface.viewport.addEventListener(
      'scroll',
      () => {
        if (this.workspace.surface.viewport.scrollTop !== this.previousTop)
          this.direction = this.previousTop > this.workspace.surface.viewport.scrollTop ? 'before' : 'after';
        this.previousTop = this.workspace.surface.viewport.scrollTop;
        this.checkPage();
      },
      { passive: true, signal: this.pageEvents.signal },
    );
    this.workspace.surface.viewport.addEventListener(
      'wheel',
      (event) => {
        if (!event.ctrlKey && event.deltaY && Math.abs(event.deltaY) >= Math.abs(event.deltaX)) {
          this.direction = event.deltaY < 0 ? 'before' : 'after';
          this.checkPage();
        }
      },
      { passive: true, signal: this.pageEvents.signal },
    );
    this.workspace.surface.viewport.addEventListener(
      'keydown',
      (event) => {
        if (['PageUp', 'ArrowUp', 'Home'].includes(event.key)) this.direction = 'before';
        else if (['PageDown', 'ArrowDown', 'End'].includes(event.key)) this.direction = 'after';
        else return;
        this.checkPage();
      },
      { signal: this.pageEvents.signal },
    );
    this.workspace.surface.viewport.addEventListener(
      'pointerdown',
      (event) => {
        if (event.pointerType === 'touch' || event.pointerType === 'pen') this.touchY = event.clientY;
      },
      { passive: true, signal: this.pageEvents.signal },
    );
    this.workspace.surface.viewport.addEventListener(
      'pointermove',
      (event) => {
        if (this.touchY !== undefined && this.touchY !== event.clientY) {
          this.direction = event.clientY > this.touchY ? 'before' : 'after';
          this.touchY = event.clientY;
          this.checkPage();
        }
      },
      { passive: true, signal: this.pageEvents.signal },
    );
    this.workspace.surface.viewport.addEventListener('pointerup', this.endTouch, {
      signal: this.pageEvents.signal,
    });
    this.workspace.surface.viewport.addEventListener('pointercancel', this.endTouch, {
      signal: this.pageEvents.signal,
    });
    this.pageObserver =
      this.workspace.surface.win.ResizeObserver && new this.workspace.surface.win.ResizeObserver(this.checkPage);
    this.pageObserver?.observe(this.workspace.surface.viewport);
  }

  dispose() {
    this.disposed = true;
    this.loader?.dispose();
    this.pager?.dispose();
    this.stopPages?.();
    this.pageSource?.setRequestLimiter?.(undefined);
    if (this.pageFrame !== undefined) this.workspace.surface.win.cancelAnimationFrame(this.pageFrame);
    this.pageObserver?.disconnect();
    this.pageEvents.abort();
  }
}
