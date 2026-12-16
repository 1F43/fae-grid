/** Connects data grid, filter index, and value filter for header filter. */

import type { DataGridComparisonFilter, DataGridValueFilter } from '../../data/DataGrid.types.js';
import { DataGridFilterIndex, type DataGridFilterOption } from '../../data/filterIndex.js';
import { openValueFilter } from '../valueFilter.js';
import { attachColumnFilter } from './columnHeader.js';
import { presentFilterChoices } from './filterChoicePresentation.js';
import type { GridColumn } from './gridTypes.js';
import type { GridWorkspace } from './workspace.js';

export function appendColumnFilter<T>(workspace: GridWorkspace<T>, column: GridColumn<T>, cell: HTMLElement) {
  const { columns, model, filters, query, pages } = workspace;
  return attachColumnFilter(cell, model.translate('Filter {column}', { column: column.header }), (filter) => {
    filters.closeFilter();
    const openedId = column.id;
    filters.filterColumnId = openedId;
    let indexedColumn = columns.columnById.get(column.id)!,
      indexedLocale = model.translate;
    let index = new DataGridFilterIndex(indexedColumn, model.options.locale, model.translate);
    function current() {
      return columns.columnById.get(openedId) ?? indexedColumn;
    }
    function inferDataType() {
      for (const id of model.store.getStructureSnapshot().rowIds) {
        const value = indexedColumn.accessor(model.store.getRow(id)!);
        if (value != null) return typeof value === 'number' ? 'number' : 'text';
      }
      return 'text';
    }
    const dataType = indexedColumn.dataType ?? inferDataType();

    filters.invalidateOpenFilter = (mutation) => index.invalidate(mutation) || !!current().renderFilterValue;
    const settings = () => ({
      t: model.translate,
      locale: model.options.locale,
      query: query.snapshot(),
      cache: filters.filterCache,
      limiter: model.limiter,
      remote: filters.activeFilterSource,
      showCounts: !model.options.dataSource && !pages.remote.filtering,
      present: (choices: readonly DataGridFilterOption<T>[]) =>
        presentFilterChoices(workspace, current(), index, choices),
      onPresented: model.options.onContentChange,
      comparison: () => ({
        dataType: current().dataType ?? dataType,
        value: filters.comparisons()[column.id],
        step: current().comparisonStep,
        t: model.translate,
        locale: model.options.locale,
        onChange: (value: DataGridComparisonFilter | undefined) => filters.changeComparison(column.id, value),
      }),
      choices: () => index.read([], () => '', model.store, model.store.getStructureSnapshot()),
      read: () => filters.valueFilters()[column.id],
      close: filters.closeFilter,
      change: (value: DataGridValueFilter | undefined) => filters.changeFilter(column.id, value),
    });
    const view = openValueFilter(filter, column.id, column.header, settings());
    filters.filterPopup = {
      update: () => {
        if (indexedColumn !== current() || indexedLocale !== model.translate) {
          indexedColumn = current();
          indexedLocale = model.translate;
          index = new DataGridFilterIndex(indexedColumn, model.options.locale, model.translate);
        }
        view.update(settings());
      },
      dispose() {
        view.dispose();
      },
    };
  });
}
