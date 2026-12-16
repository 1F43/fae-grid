/** Defines property rows, editor hooks, and public property grid settings. */

import type { LocaleScope } from '@fae-suite/core/locale';
import type { Messages } from '@fae-suite/ui/locale';
import type { PropertyGridSchemaItem } from '../../data/propertySchema.js';
import type { DataGridSort, DataGridValueFilter } from '../../data/DataGrid.types.js';
import type { PropertyEditorMount } from './editor.js';

export const propertyColumnIds = ['property', 'value'] as const;
export type PropertyGridColumnId = (typeof propertyColumnIds)[number];
export type PropertyGridSort = DataGridSort & { id: PropertyGridColumnId };
export type PropertyGridValueFilters = Readonly<Partial<Record<PropertyGridColumnId, DataGridValueFilter>>>;

export interface PropertyGridItem extends PropertyGridSchemaItem {
  mountEditor?: PropertyEditorMount;
}
export interface PropertyGridOptions {
  schema: readonly PropertyGridItem[];
  values: Readonly<Record<string, unknown>>;
  onValueChange(id: string, value: unknown): void;
  ariaLabel?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  globalFilter?: string;
  onGlobalFilterChange?(value: string): void;
  sorting?: readonly PropertyGridSort[];
  onSortingChange?(sorting: readonly PropertyGridSort[]): void;
  valueFilters?: PropertyGridValueFilters;
  onValueFiltersChange?(filters: PropertyGridValueFilters): void;
  emptyContent?: string | Node;
  className?: string;
  locale?: string;
  rowHeight?: number;
  overscan?: number;
  defaultExpanded?: boolean;
  collapsedCategories?: ReadonlySet<string>;
  onCategoryExpandedChange?(category: string, expanded: boolean): void;
  localeScope?: LocaleScope;
  messages?: Messages;
}
