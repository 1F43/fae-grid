/** Owns the mounted grid surfaces and connects their layout and interaction controls. */

import { GridCells } from './cells.js';
import { GridColumns } from './columns.js';
import { GridExport } from './exports.js';
import { GridFilters } from './filters.js';
import { createGridSurface } from './gridSurface.js';
import type { DataGridOptions } from './gridTypes.js';
import { GridGroups } from './groups.js';
import { GridHeader } from './header.js';
import { GridHeaderMenu } from './headerMenu.js';
import { GridRowMenu } from './menus.js';
import { GridModel } from './model.js';
import { GridObservers } from './observers.js';
import { GridPaging } from './pages.js';
import { GridQuery } from './query.js';
import { GridRows } from './rows.js';
import { GridTotals } from './totals.js';

export class GridWorkspace<T> {
  readonly surface;
  readonly pages: GridPaging<T>;
  readonly model: GridModel<T>;
  readonly query: GridQuery<T>;
  readonly filters: GridFilters<T>;
  readonly rows: GridRows<T>;
  readonly columns: GridColumns<T>;
  readonly groups: GridGroups<T>;
  readonly menus: GridRowMenu<T>;
  readonly cells: GridCells<T>;
  readonly headerMenu: GridHeaderMenu<T>;
  readonly header: GridHeader<T>;
  readonly totals: GridTotals<T>;
  readonly observers: GridObservers<T>;
  readonly exports: GridExport<T>;

  constructor(host: HTMLElement, initial: DataGridOptions<T>) {
    this.surface = createGridSurface(host, () => this.model.options.dataSource?.retry());
    this.model = new GridModel(this, initial);
    this.columns = new GridColumns(this, initial);
    this.pages = new GridPaging(this, initial);
    this.filters = new GridFilters(this, initial);
    this.query = new GridQuery(this);
    this.groups = new GridGroups(this);
    this.cells = new GridCells(this);
    this.menus = new GridRowMenu(this);
    this.rows = new GridRows(this, initial);
    this.headerMenu = new GridHeaderMenu(this);
    this.header = new GridHeader(this);
    this.totals = new GridTotals(this);
    this.exports = new GridExport(this);
    this.observers = new GridObservers(this);
    try {
      this.pages.connect();
      this.observers.connect();
      this.model.update(initial);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  private disposed = false;

  readonly dispose = () => {
    if (this.disposed) return;
    this.disposed = true;
    this.observers.dispose();
    this.pages.dispose();
    this.headerMenu.clearColumnHighlight?.();
    this.headerMenu.closeChooser();
    this.columns.resize.dispose();
    this.menus.closeMenu();
    this.filters.closeFilter();
    this.model.dispose();
    this.rows.virtualRows.dispose();
    this.surface.detachScroll();
    this.surface.grid.remove();
  };
}
