/** Coordinates column layout and the visible window of columns in the browser grid. */

import type { DataGridLayoutState, DataGridSort } from '../../data/DataGrid.types.js';
import { dataGridLayoutSignature, visibilityFromHidden } from '../../data/layout.js';
import { changeGridSorting } from '../../data/sorting.js';
import { layoutColumns, type RenderColumn } from '../columnLayout.js';
import { createColumnResize } from '../columnResize.js';
import type { DataGridOptions, GridColumn } from './gridTypes.js';
import type { GridWorkspace } from './workspace.js';

export class GridColumns<T> {
  constructor(
    private readonly workspace: GridWorkspace<T>,
    initial: DataGridOptions<T>,
  ) {
    this.layout = initial.layoutState ?? initial.initialLayout ?? {};
    this.priorLayout = dataGridLayoutSignature(this.layout);
    this.localSorting = this.layout.sorting ?? [];
  }

  layout: DataGridLayoutState;
  priorLayout;
  localSorting: readonly DataGridSort[];
  columnById = new Map<string, GridColumn<T>>();
  displayColumns: readonly GridColumn<T>[] = [];
  tracks: readonly RenderColumn<GridColumn<T>>[] = [];
  geometry: ReturnType<typeof layoutColumns<GridColumn<T>>> | undefined;
  geometryWidth = -1;
  windowKey = '';
  readonly positions = new Map<string, number>();
  readonly pins = new Map<string, number>();

  decorate = (cell: HTMLElement, column: GridColumn<T>) => {
    const index = this.positions.get(column.id);
    cell.dataset.columnId = column.id;
    if (index !== undefined) cell.setAttribute('aria-colindex', String(index));
    cell.classList.toggle('is-fixed-left', column.fixedPosition === 'left');
    cell.classList.toggle('is-fixed-right', column.fixedPosition === 'right');
    if (column.fixedPosition) cell.style.setProperty('--data-grid-fixed-offset', this.fixedOffset(column.id));
    else cell.style.removeProperty('--data-grid-fixed-offset');
  };
  pinProperty = (id: string) => `--data-grid-pin-${this.positions.get(id)}`;
  fixedOffset = (id: string) => `var(${this.pinProperty(id)}, ${this.pins.get(id) ?? 0}px)`;
  sourceColumns: readonly GridColumn<T>[] | undefined;
  sortKey: string | undefined;
  readonly resize: ReturnType<typeof createColumnResize> = createColumnResize();

  readonly allSorts = (): readonly DataGridSort[] =>
    this.workspace.model.options.sorting ??
    (Object.prototype.hasOwnProperty.call(this.workspace.model.options, 'sort')
      ? this.workspace.model.options.sort
        ? [this.workspace.model.options.sort]
        : []
      : this.localSorting);

  readonly sort = () => this.allSorts()[0];

  hiddenIds = () => {
    const { model } = this.workspace;
    return Object.keys(
      visibilityFromHidden(
        model.options.columns,
        this.layout.hiddenColumnIds ?? model.options.columns.filter((c) => c.hidden).map((c) => c.id),
      ),
    );
  };

  changeColumns = (patch: Partial<DataGridLayoutState>) => {
    const { filters } = this.workspace;
    this.setLayout({ ...this.layout, sorting: [...this.allSorts()], valueFilters: filters.valueFilters(), ...patch });
  };

  setLayout = (next: DataGridLayoutState) => {
    const { filters, header, query, model } = this.workspace;
    this.layout = next;
    filters.localFilters =
      next.valueFilters ??
      Object.fromEntries(
        Object.entries(next.excludedValues ?? {}).map(([id, keys]) => [id, { mode: 'exclude', keys }]),
      );
    this.localSorting = next.sorting ?? [];
    this.sourceColumns = undefined;
    header.drawHeader();
    query.refresh();
    model.options.onLayoutStateChange?.({
      ...this.layout,
      valueFilters: filters.valueFilters(),
      sorting: [...this.allSorts()],
    });
  };

  setSort = (next: DataGridSort | undefined, multi = false, id = next?.id) => {
    const { model, header, query, filters } = this.workspace;
    const sorting = changeGridSorting(this.allSorts(), next, id, multi);
    if (!model.options.sorting && !Object.prototype.hasOwnProperty.call(model.options, 'sort')) {
      this.localSorting = sorting;
      header.drawHeader();
      query.refresh();
    }
    model.options.onSortChange?.(sorting[0]);
    model.options.onSortingChange?.(sorting);
    model.options.onLayoutStateChange?.({
      ...this.layout,
      valueFilters: filters.valueFilters(),
      sorting: [...sorting],
    });
  };
}
