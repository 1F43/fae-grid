/** Connects data grid, filter index, and filtering for query. */

import type { DataGridQueryState } from '../../data/DataGrid.types.js';
import { matchesValueFilter } from '../../data/filterIndex.js';
import { createGlobalFilter, matchesComparison, matchesExternalFilter } from '../../data/filtering.js';
import { groupGridRows, type GridGroup } from '../../data/grouping.js';
import { gridQueryMetadata, gridQuerySignature, retainRowOrder } from '../../data/paging.js';
import { createGridValueComparer } from '../../data/sorting.js';
import { attachPager } from '../pager.js';
import type { GridWorkspace } from './workspace.js';
import { gridStateHint } from './gridStateHint.js';

export class GridQuery<T> {
  constructor(private readonly workspace: GridWorkspace<T>) {}

  lastQuery = '';

  snapshot = (): DataGridQueryState => {
    const { filters, model, columns, pages } = this.workspace;
    const valueFilters = filters.valueFilters();
    return {
      globalFilter: model.options.globalFilter ?? '',
      columnFilters: model.options.columnFilters ?? [],
      comparisons: filters.comparisons(),
      valueFilters,
      excludedValues: Object.fromEntries(
        Object.entries(valueFilters)
          .filter(([, filter]) => filter.mode === 'exclude')
          .map(([id, filter]) => [id, filter.keys]),
      ),
      sorting: columns.allSorts(),
      ...gridQueryMetadata(model.options.grouping, model.options.summaries),
      ...(pages.paging ? { pageIndex: pages.effectiveIndex, pageSize: pages.effectiveSize } : {}),
    };
  };
  order: readonly string[] = [];
  pageIds: readonly string[] = [];
  filteredIds: readonly string[] = [];

  private projectRecords() {
    const { model, columns, filters, pages } = this.workspace;
    this.order = model.store.getStructureSnapshot().rowIds;
    if (model.options.newestFirst) this.order = [...this.order].reverse();
    const locale = model.options.locale ?? 'en';
    const search = createGlobalFilter(model.options.globalFilter, locale);
    const external = model.options.columnFilters?.filter((f) => columns.columnById.has(f.id)) ?? [];
    const comparisonEntries = Object.entries(filters.comparisons()).filter(
      ([id, filter]) =>
        columns.columnById.has(id) &&
        (filter.value.trim() || (filter.operator === 'between' && filter.valueTo?.trim())),
    );
    const values = Object.entries(filters.valueFilters())
      .filter(([id]) => columns.columnById.has(id))
      .map(([id, filter]) => ({
        column: columns.columnById.get(id)!,
        mode: filter.mode,
        keys: new Set(filter.keys),
      }));
    if (
      !model.options.dataSource &&
      !model.options.manualFiltering &&
      !pages.remote.filtering &&
      (search || external.length || comparisonEntries.length || values.length)
    )
      this.order = this.order.filter((id) => {
        const row = model.store.getRow(id)!;
        return (
          (!search ||
            model.options.columns.some(
              (c) =>
                c.searchable !== false && search((c.searchValue ?? c.accessor)(row)),
            )) &&
          external.every((f) => {
            const col = columns.columnById.get(f.id)!;
            return matchesExternalFilter(col.accessor(row), f.value, col.dataType ?? 'text', locale);
          }) &&
          comparisonEntries.every(([id, filter]) => {
            const col = columns.columnById.get(id)!;
            return matchesComparison(col.accessor(row), filter, col.dataType ?? 'number');
          }) &&
          values.every(({ column, mode, keys }) =>
            matchesValueFilter((column.filterValue ?? column.accessor)(row), mode, keys),
          )
        );
      });
    const sorting = columns.allSorts().flatMap((key) => {
      const col = columns.columnById.get(key.id);
      return col ? [{ col, desc: key.desc }] : [];
    });
    if (!model.options.dataSource && !model.options.manualSorting && !pages.remote.sorting && sorting.length) {
      const compareValues = createGridValueComparer(locale);
      this.order = [...this.order].sort((a, b) => {
        const left = model.store.getRow(a)!,
          right = model.store.getRow(b)!;
        for (const { col, desc } of sorting) {
          const x = col.accessor(left),
            y = col.accessor(right);
          const diff = col.compare
            ? col.compare(left, right)
            : compareValues(x, y);
          if (diff) return desc ? -diff : diff;
        }
        return 0;
      });
    }
    if (model.options.freezeRowOrder && this.filteredIds.length)
      this.order = retainRowOrder(this.order, this.filteredIds, (id) => id);
    this.filteredIds = this.order;
    return Boolean(search || external.length || values.length || comparisonEntries.length);
  }

  private projectPage() {
    const { model, pages } = this.workspace;
    pages.effectiveSize = Math.max(1, pages.paging?.pageSize ?? pages.pageSize);
    const requested = Math.max(0, pages.paging?.pageIndex ?? pages.pageIndex);
    if (!model.options.loading) pages.settledCount = pages.paging?.totalRowCount;
    pages.totalCount =
      (pages.manualPage() && model.options.loading ? pages.settledCount : undefined) ??
      pages.paging?.totalRowCount ??
      this.order.length;
    const canClamp = !pages.manualPage() || (!model.options.loading && pages.paging?.totalRowCount !== undefined);
    pages.effectiveIndex = canClamp
      ? Math.min(requested, Math.max(0, Math.ceil(pages.totalCount / pages.effectiveSize) - 1))
      : requested;
    const keyQuery = this.snapshot();
    const signature = gridQuerySignature(
      {
        ...keyQuery,
        pageIndex: undefined,
        pageSize: undefined,
        grouped: undefined,
        grouping: undefined,
        summaries: undefined,
      },
      {},
    );
    const wasPending = pages.pendingPageReset;
    if (pages.pageSignature && signature !== pages.pageSignature) {
      model.limiter.cancel('page');
      pages.lastInfiniteKey = '';
      if (pages.paging && requested) pages.pendingPageReset = true;
    }
    if (!pages.paging || !requested) pages.pendingPageReset = false;
    const changed = signature !== pages.pageSignature;
    pages.pageSignature = signature;
    if (pages.pendingPageReset && changed && !wasPending) {
      if (pages.paging?.pageIndex === undefined) {
        pages.effectiveIndex = pages.pageIndex = 0;
        pages.pendingPageReset = false;
      }
      pages.paging?.onChange?.({ pageIndex: 0, pageSize: pages.effectiveSize });
    }
    if (
      pages.paging &&
      !pages.pendingPageReset &&
      requested !== pages.effectiveIndex &&
      canClamp &&
      pages.paging.mode !== 'infinite' &&
      pages.pageIndex !== pages.effectiveIndex
    ) {
      pages.pageIndex = pages.effectiveIndex;
      pages.paging.onChange?.({ pageIndex: pages.effectiveIndex, pageSize: pages.effectiveSize });
    }
    if (pages.paging && pages.paging.mode !== 'infinite' && !pages.manualPage())
      this.order = this.order.slice(
        pages.effectiveIndex * pages.effectiveSize,
        (pages.effectiveIndex + 1) * pages.effectiveSize,
      );
    this.pageIds = this.order;
  }

  private collapsedGroups = new Set<string>();

  private projectGroups() {
    const { model, groups, rows } = this.workspace;
    if (model.options.grouping) {
      const grouping = model.options.grouping;
      if (
        !groups.treeCache ||
        groups.treeCache.revision !== groups.groupRevision ||
        groups.treeCache.path !== grouping.getPath ||
        groups.treeCache.rows.length !== this.order.length ||
        groups.treeCache.rows.some((id, i) => id !== this.order[i])
      ) {
        groups.treeCache = {
          rows: this.order,
          revision: groups.groupRevision,
          path: grouping.getPath,
          tree: groupGridRows(this.order, (id) => grouping.getPath(model.store.getRow(id)!)),
        };
      }
      const tree = groups.treeCache.tree;
      groups.byId = tree.groupsById;
      const visible: string[] = [],
        selectable: string[] = [];
      const previous = this.collapsedGroups;
      this.collapsedGroups = new Set();
      const collapsed = this.collapsedGroups;
      function addRow(id: string, entering = false) {
        const key = 'r:' + id;
        visible.push(key);
        selectable.push(id);
        if (entering) rows.enteringGroupRows.add(key);
      }
      function addGroup(group: GridGroup<string, string | Node>, entering = false) {
        const key = 'g:' + group.id;
        visible.push(key);
        if (entering) rows.enteringGroupRows.add(key);
        if (!groups.expanded(group.id)) {
          collapsed.add(group.id);
          return;
        }
        const showContents = entering || previous.has(group.id);
        for (const child of group.children) addGroup(child, showContents);
        for (const id of group.directRows) addRow(id, showContents);
      }
      for (const group of tree.roots) addGroup(group);
      for (const id of tree.ungrouped) addRow(id);
      rows.visibleKeys = visible;
      this.order = selectable;
    } else {
      this.collapsedGroups.clear();
      rows.visibleKeys = this.order.map((id) => 'r:' + id);
    }
    if (model.options.mountDetail && rows.expandedRows().size)
      rows.visibleKeys = rows.visibleKeys.flatMap((key) => {
        if (!key.startsWith('r:')) return [key];
        const id = key.slice(2);
        return rows.expandedRows().has(id) && (model.options.getRowCanExpand?.(model.store.getRow(id)!) ?? true)
          ? [key, 'd:' + id]
          : [key];
      });
  }

  private notifyQuery() {
    const { model, pages } = this.workspace;
    if (!pages.pendingPageReset && (model.options.onQueryChange || model.options.dataSource)) {
      const nextQuery = this.snapshot(),
        key = gridQuerySignature(nextQuery, pages.remote);
      if (key !== this.lastQuery) {
        this.lastQuery = key;
        const deliver = () => {
          model.options.dataSource?.setQuery(nextQuery);
          model.options.onQueryChange?.(nextQuery);
        };
        if (model.options.dataSource?.setRequestLimiter) deliver();
        else void model.limiter.schedule('query', deliver).catch(() => undefined);
      }
    } else {
      model.limiter.cancel('query');
      this.lastQuery = '';
    }
  }

  private drawPager() {
    const { model, pages, surface } = this.workspace;
    if (pages.paging && pages.paging.mode !== 'infinite') {
      const settings = {
        t: model.translate,
        locale: this.workspace.model.options.locale ?? 'en',
        pageIndex: pages.effectiveIndex,
        pageSize: pages.effectiveSize,
        totalRowCount: pages.totalCount,
        pageSizes: pages.paging.pageSizes,
        onChange: (page: number, size = pages.effectiveSize) => {
          if (pages.paging?.pageIndex === undefined) pages.pageIndex = page;
          if (pages.paging?.pageSize === undefined) pages.pageSize = size;
          pages.paging?.onChange?.({ pageIndex: page, pageSize: size });
          this.refresh();
        },
      };
      if (!pages.pager) {
        surface.grid.append(pages.pagerElement);
        pages.pager = attachPager(pages.pagerElement, settings);
      } else pages.pager.update(settings);
    } else if (pages.pager) {
      pages.pager.dispose();
      pages.pager = undefined;
      pages.pagerElement.remove();
    }
  }

  private drawStatus(hasFilters: boolean) {
    const { model, pages, rows, surface } = this.workspace;
    const snapshot = pages.pageSource?.getSnapshot();
    const infinite = !!snapshot || pages.paging?.mode === 'infinite';
    const busy = !!model.options.loading || !!snapshot?.loading || (infinite && !!pages.paging?.loadingNextPage);
    const loading = busy && (!rows.visibleKeys.length || (!infinite && !pages.manualPage()));
    const error =
      model.options.errorContent ??
      (snapshot?.error && !rows.visibleKeys.length ? model.translate('Unable to load rows.') : undefined);
    if (!rows.visibleKeys.length || loading || error) {
      const filtered = !!model.store.getStructureSnapshot().rowIds.length || hasFilters;
      const message =
        error ??
        (loading
          ? (model.options.loadingContent ?? model.translate('Loading…'))
          : filtered
            ? (model.options.noResultsContent ?? model.translate('No matching rows.'))
            : (model.options.emptyContent ?? model.translate('No rows.')));
      const tone = error
        ? (model.options.errorTone ?? 'error')
        : filtered
          ? (model.options.noResultsTone ?? 'info')
          : (model.options.emptyTone ?? 'info');
      const showLoader = loading && !error;
      surface.status.replaceChildren(showLoader ? message : gridStateHint(surface.doc, tone, message));
      if (message instanceof surface.win.Node && showLoader) surface.status.removeAttribute('role');
      else surface.status.setAttribute('role', tone === 'error' || tone === 'warning' ? 'alert' : 'status');
      if (snapshot?.error) {
        surface.retry.textContent = model.translate('Retry');
        surface.status.append(surface.retry);
      }
      if (!surface.status.parentNode) surface.body.after(surface.status);
    } else surface.status.remove();
    if (busy) surface.grid.setAttribute('aria-busy', 'true');
    else surface.grid.removeAttribute('aria-busy');
    surface.viewport.classList.toggle('is-body-loading', loading && !error);
    surface.body.hidden = !!loading || !!error;
    surface.footer.hidden = surface.body.hidden;
    pages.showLoader(infinite && busy && !surface.body.hidden);
    model.options.onContentChange?.();
    pages.schedulePage();
    const logicalCount =
      pages.paging && !model.options.grouping
        ? pages.totalCount + rows.visibleKeys.length - this.pageIds.length
        : rows.visibleKeys.length;
    const count =
      logicalCount +
      (model.options.showHeader === false ? 0 : 1) +
      Number(!!surface.footer.parentNode && !surface.footer.hidden);
    surface.grid.setAttribute('aria-rowcount', String(count));
    surface.footer.setAttribute('aria-rowindex', String(count));
  }

  refresh = () => {
    const { rows, totals, filters, header, headerMenu } = this.workspace;
    const hasFilters = this.projectRecords();
    this.projectPage();
    this.projectGroups();
    rows.paintRows();
    totals.drawTotals();
    header.updateFilterButtons();
    filters.filterPopup?.update();
    headerMenu.updateChooser();
    this.notifyQuery();
    this.drawPager();
    this.drawStatus(hasFilters);
  };
}
