/** Defines filters fields for initial, local filters, and filter column ID. */

import type {
  DataGridComparisonFilter,
  DataGridMutation,
  DataGridValueFilter,
} from '../../data/DataGrid.types.js';
import type { FilterOptionsPage } from '../../data/filterOptions.js';
import { isValueFilterActive } from '../../data/filterIndex.js';
import { openValueFilter } from '../valueFilter.js';
import type { DataGridOptions } from './gridTypes.js';
import type { GridWorkspace } from './workspace.js';

export class GridFilters<T> {
  constructor(
    private readonly workspace: GridWorkspace<T>,
    initial: DataGridOptions<T>,
  ) {
    this.activeFilterSource = initial.filterOptionsSource;


    this.localFilters =
      workspace.columns.layout.valueFilters ??
      Object.fromEntries(
        Object.entries(workspace.columns.layout.excludedValues ?? {}).map(([key, keys]) => [
          key,
          { mode: 'exclude', keys },
        ]),
      );
  }

  localFilters: Readonly<Record<string, DataGridValueFilter>>;

  readonly comparisons = () =>
    this.workspace.model.options.comparisons ?? this.workspace.columns.layout.comparisons ?? {};
  filterColumnId: string | undefined;
  invalidateOpenFilter: ((mutation: DataGridMutation) => boolean) | undefined;
  activeFilterSource;
  filterPopup: ReturnType<typeof openValueFilter<T>> | undefined;
  filterCache = new Map<string, FilterOptionsPage<T>>();

  readonly valueFilters = () => this.workspace.model.options.valueFilters ?? this.localFilters;

  activeColumns() {
    const active = new Set<string>();
    for (const [id, filter] of Object.entries(this.valueFilters())) {
      if (isValueFilterActive(filter)) active.add(id);
    }
    for (const [id, filter] of Object.entries(this.comparisons())) {
      if (filter.value.trim() || (filter.operator === 'between' && filter.valueTo?.trim())) {
        active.add(id);
      }
    }
    for (const { id, value } of this.workspace.model.options.columnFilters ?? []) {
      if (value != null && value !== '') active.add(id);
    }
    return active;
  }

  closeFilter = () => {
    this.filterPopup?.dispose();
    this.filterPopup = undefined;
    this.filterColumnId = undefined;
    this.invalidateOpenFilter = undefined;
  };

  changeFilter = (id: string, value: DataGridValueFilter | undefined) => {
    const { model, query, columns } = this.workspace;
    const next = { ...this.valueFilters() };
    if (value) next[id] = value;
    else delete next[id];
    if (!model.options.valueFilters) {
      this.localFilters = next;
      query.refresh();
    }
    model.options.onValueFiltersChange?.(next);
    model.options.onLayoutStateChange?.({ ...columns.layout, valueFilters: next });
  };

  changeComparison = (id: string, value: DataGridComparisonFilter | undefined) => {
    const { model, columns, query } = this.workspace;
    const next = { ...this.comparisons() };
    if (value) next[id] = value;
    else delete next[id];
    if (!model.options.comparisons) {
      columns.layout = { ...columns.layout, comparisons: next };
      query.refresh();
    }
    model.options.onComparisonsChange?.(next);
    model.options.onLayoutStateChange?.({ ...columns.layout, comparisons: next, valueFilters: this.valueFilters() });
  };
}
