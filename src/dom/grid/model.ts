/** Coordinates the grid store, paging, request limits, and locale for the mounted browser view. */

import { createDataGridRequestLimiter } from '../../data/DataGridRequestLimiter.js';
import type { DataGridStore } from '../../data/DataGrid.types.js';
import { createDataGridStore } from '../../data/DataGridStore.js';
import { affectsColumn } from '../../data/filterIndex.js';
import { dataGridLayoutSignature } from '../../data/layout.js';
import { resolvePagingOptions, resolveRemoteOperations } from '../../data/paging.js';
import { createGridTranslator } from '../../localization/locale.js';
import type { DataGridOptions } from './gridTypes.js';
import type { GridWorkspace } from './workspace.js';

export class GridModel<T> {
  constructor(
    private readonly workspace: GridWorkspace<T>,
    initial: DataGridOptions<T>,
  ) {
    this.limiter = createDataGridRequestLimiter(
      initial.requestLimit === false ? { minimumIntervalMs: 0 } : initial.requestLimit,
    );
    this.options = initial;
    this.translate = createGridTranslator(initial.locale, initial.messages);
    this.numbers = new Intl.NumberFormat(this.options.locale, { maximumSignificantDigits: 21 });
  }

  readonly limiter;
  options;
  store!: DataGridStore<T>;
  ownStore: DataGridStore<T> | undefined;
  inputRows: readonly T[] | undefined;
  getId: ((row: T) => string) | undefined;
  mutationFrame: number | undefined;
  viewDirty = false;
  totalsDirty = false;
  filterDirty = false;
  applying = false;
  stopStructure: (() => void) | undefined;
  stopMutations: (() => void) | undefined;
  translate;
  numbers;

  applyOptions = (next: DataGridOptions<T>) => {
    const { menus, columns, filters, pages, query, groups, surface, header } = this.workspace;
    if (next.locale !== this.options.locale || next.messages !== this.options.messages) {
      this.translate = createGridTranslator(next.locale, next.messages);
      menus.updateMenu?.();
      this.numbers = new Intl.NumberFormat(next.locale, { maximumSignificantDigits: 21 });
      columns.sourceColumns = undefined;
    }
    const source = next.filterOptionsSource;
    if (
      !source !== !filters.activeFilterSource ||
      source?.load !== filters.activeFilterSource?.load ||
      source?.timeoutMs !== filters.activeFilterSource?.timeoutMs ||
      source?.pageSize !== filters.activeFilterSource?.pageSize ||
      source?.debounceMs !== filters.activeFilterSource?.debounceMs ||
      source?.cacheSize !== filters.activeFilterSource?.cacheSize ||
      source?.maxOptions !== filters.activeFilterSource?.maxOptions
    ) {
      filters.activeFilterSource = source;
      filters.filterCache = new Map();
    }
    if (
      next.columnFixing !== this.options.columnFixing ||
      next.fitColumnsToWidth !== this.options.fitColumnsToWidth ||
      next.columnVirtualization !== this.options.columnVirtualization
    )
      columns.sourceColumns = undefined;
    if (this.options.collapsedGroupIds && !next.collapsedGroupIds) {
      groups.releaseControl(this.options.collapsedGroupIds);
    }
    this.options = next;
    this.workspace.rows.sync(next);
    pages.paging = resolvePagingOptions(next.paging);
    pages.remote = resolveRemoteOperations(next.remoteOperations);
    if (next.layoutState) {
      const signature = dataGridLayoutSignature(next.layoutState);
      if (signature !== columns.priorLayout) {
        columns.layout = next.layoutState;
        columns.localSorting = columns.layout.sorting ?? [];
        filters.localFilters =
          columns.layout.valueFilters ??
          Object.fromEntries(
            Object.entries(columns.layout.excludedValues ?? {}).map(([id, keys]) => [
              id,
              { mode: 'exclude', keys },
            ]),
          );
        columns.sourceColumns = undefined;
        columns.priorLayout = signature;
      }
    }
    this.limiter.setMinimumIntervalMs?.(
      next.requestLimit === false ? 0 : (next.requestLimit?.minimumIntervalMs ?? 1000),
    );
    if (pages.pageSource !== next.dataSource) {
      pages.stopPages?.();
      pages.pageSource?.setRequestLimiter?.(undefined);
      pages.pageSource = next.dataSource;
      query.lastQuery = '';
      pages.direction = undefined;
      pages.pageSource?.setRequestLimiter?.(this.limiter);
      pages.stopPages = pages.pageSource?.subscribe(() => {
        if (pages.snapshotPending) return;
        pages.snapshotPending = true;
        void Promise.resolve().then(() => {
          pages.snapshotPending = false;
          if (!pages.disposed && pages.pageSource) this.update(this.options);
        });
      });
    }
    const records = pages.pageSource?.getSnapshot().rows ?? next.rows;
    let nextStore = next.store;
    if (!nextStore) {
      const identityChanged = this.getId !== next.getRowId;
      this.getId = next.getRowId;
      if (!this.ownStore)
        this.ownStore = createDataGridStore({ getRowId: (row) => this.getId!(row), initialRows: records });
      else if (this.inputRows !== records || identityChanged) this.ownStore.replaceRows(records!);
      this.inputRows = records;
      nextStore = this.ownStore;
    }
    if (this.store !== nextStore) {
      filters.closeFilter();
      this.stopStructure?.();
      this.stopMutations?.();
      this.store = nextStore;
      groups.groupRevision++;
      groups.treeCache = undefined;
      this.stopStructure = this.store.subscribeStructure(() => {
        if (!this.applying) query.refresh();
      });
      this.stopMutations = this.store.subscribeMutations((mutation) => {
        groups.groupRevision++;
        const changes = (id: string) => {
          const col = columns.columnById.get(id);
          return !!col && affectsColumn(mutation, col);
        };
        this.filterDirty = !!filters.invalidateOpenFilter?.(mutation) || this.filterDirty;
        this.viewDirty ||=
          !!this.options.grouping ||
          (!pages.manualPage() &&
            !this.options.manualSorting &&
            !pages.remote.sorting &&
            columns.allSorts().some((key) => changes(key.id))) ||
          (!this.options.manualFiltering &&
            !pages.remote.filtering &&
            !this.options.dataSource &&
            ((!!this.options.globalFilter &&
              this.options.columns.some((c) => c.searchable !== false && affectsColumn(mutation, c))) ||
              this.options.columnFilters?.some((f) => changes(f.id)) === true ||
              Object.keys(filters.valueFilters()).some(changes) ||
              Object.keys(filters.comparisons()).some(changes)));
        this.totalsDirty ||= !!this.options.summaries?.totalItems?.some(
          (item) =>
            item.summaryType === 'custom' ||
            !!item.format ||
            (item.summaryType !== 'count' && changes(item.valueColumnId ?? item.columnId)),
        );
        if (
          this.applying ||
          this.mutationFrame !== undefined ||
          (!this.filterDirty && !this.viewDirty && !this.totalsDirty)
        )
          return;
        this.mutationFrame = surface.win.requestAnimationFrame(() => {
          this.mutationFrame = undefined;
          const view = this.viewDirty,
            totals = this.totalsDirty,
            filter = this.filterDirty;
          this.viewDirty = this.totalsDirty = this.filterDirty = false;
          if (view) query.refresh();
          else {
            if (totals) this.workspace.totals.drawTotals();
            if (filter) filters.filterPopup?.update();
            this.options.onContentChange?.();
          }
        });
      });
    }
    this.viewDirty = this.filterDirty = this.totalsDirty = false;
    header.drawHeader();
    surface.header.style.display = next.showHeader === false ? 'none' : '';
    surface.grid.className = ['data-grid', 'data-grid-table', next.className].filter(Boolean).join(' ');
    if (next.selectionMode === 'multiple') surface.grid.setAttribute('aria-multiselectable', 'true');
    else surface.grid.removeAttribute('aria-multiselectable');
    surface.grid.setAttribute('role', next.semanticRole ?? 'grid');
    surface.grid.setAttribute('aria-label', next.ariaLabel ?? this.translate('Data grid'));
    surface.grid.setAttribute('aria-colcount', String(columns.displayColumns.length));
    query.refresh();
  };

  update = (next: DataGridOptions<T>) => {
    this.applying = true;
    try {
      if (this.limiter.batch) this.limiter.batch(() => this.applyOptions(next));
      else this.applyOptions(next);
    } finally {
      this.applying = false;
    }
  };

  dispose() {
    if (this.mutationFrame !== undefined) this.workspace.surface.win.cancelAnimationFrame(this.mutationFrame);
    this.limiter.dispose();
    this.stopStructure?.();
    this.stopMutations?.();
  }
}
