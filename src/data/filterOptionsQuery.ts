/** Defines global filter and column filters for filter options query. */

import type { DataGridQueryState } from './DataGrid.types.js';

/** Choices ignore their own column's filters, while rows retain the complete query. */
export function filterOptionsQuery(query: DataGridQueryState, columnId: string): DataGridQueryState {
  const valueFilters = { ...query.valueFilters };
  const excludedValues = { ...query.excludedValues };
  const comparisons = { ...query.comparisons };
  delete valueFilters[columnId];
  delete excludedValues[columnId];
  delete comparisons[columnId];
  return {
    globalFilter: query.globalFilter,
    columnFilters: query.columnFilters.filter(filter => filter.id !== columnId),
    valueFilters, excludedValues, comparisons, sorting: query.sorting,
  };
}
