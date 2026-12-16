/** Mounts the browser data grid and exposes methods for updates, selection, and cleanup. */

import { GridWorkspace } from './grid/workspace.js';
import type { DataGridOptions } from './grid/gridTypes.js';
export type { DataGridOptions, GridCellState, MountedCell, GridColumn, GridGroupContext } from './grid/gridTypes.js';

export type DataGridApi<T> = {
  exportRows: GridWorkspace<T>['exports']['exportRows'];
  exportFile: GridWorkspace<T>['exports']['exportFile'];
  setLayout: GridWorkspace<T>['columns']['setLayout'];
};

export function createDataGrid<T>(host: HTMLElement, initial: DataGridOptions<T>) {
  const workspace = new GridWorkspace(host, initial);
  const api: DataGridApi<T> = {
    exportRows: workspace.exports.exportRows,
    exportFile: workspace.exports.exportFile,
    setLayout: workspace.columns.setLayout,
  };
  try {
    initial.onReady?.(api);
  } catch (error) {
    workspace.dispose();
    throw error;
  }
  return { ...api, update: workspace.model.update, dispose: workspace.dispose };
}
