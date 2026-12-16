/** Applies column filters and multi-column sorting while keeping property rows in their categories. */

import { isValueFilterActive, matchesValueFilter } from '../../data/filterIndex.js';
import { propertyColumnIds, type PropertyGridColumnId, type PropertyGridItem, type PropertyGridSort, type PropertyGridValueFilters } from './types.js';

export function queryPropertyGroups(
  baseGroups: Map<string, PropertyGridItem[]>,
  sorts: readonly PropertyGridSort[],
  filters: PropertyGridValueFilters,
  columnValue: (id: PropertyGridColumnId, item: PropertyGridItem) => unknown,
  compareValues: (left: unknown, right: unknown) => number,
): Map<string, PropertyGridItem[]> {
  const matches = propertyColumnIds.flatMap((id) => {
    const filter = filters[id];
    return filter && isValueFilterActive(filter) ? [{ id, mode: filter.mode, keys: new Set(filter.keys) }] : [];
  });
  if (!sorts.length && !matches.length) return baseGroups;
  const groups = new Map<string, PropertyGridItem[]>();
  for (const [category, entries] of baseGroups) {
    let visible = matches.length
      ? entries.filter((item) =>
          matches.every(({ id, mode, keys }) => matchesValueFilter(columnValue(id, item), mode, keys)),
        )
      : entries;
    if (!visible.length) continue;
    if (sorts.length) {
      visible = visible.map((item) => ({ item, values: sorts.map(({ id }) => columnValue(id, item)) }))
        .sort((left, right) => {
          for (let index = 0; index < sorts.length; index++) {
            const order = compareValues(left.values[index], right.values[index]);
            if (order) return sorts[index].desc ? -order : order;
          }
          return 0;
        })
        .map(({ item }) => item);
    }
    groups.set(category, visible);
  }
  return groups;
}
