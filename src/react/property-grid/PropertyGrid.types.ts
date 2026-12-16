/** Defines property grid types fields for property, disabled, and commit. */

import type { AriaAttributes, ReactNode } from 'react';

import type { PropertyGridSchemaItem } from '../../data/propertySchema.js';
import type { PropertyGridOptions } from '../../dom/propertyGrid.js';
export type { PropertyGridPrimitive, PropertyGridEditorType, PropertyGridOption } from '../../data/propertySchema.js';

export interface PropertyGridEditorContext<T = unknown> {
  property: PropertyGridDescriptor<T>;
  value: T;
  disabled: boolean;
  commit: (value: T) => void;
  /** Spread onto a custom editor's focusable input to connect descriptions and errors. */
  inputProps?: Pick<AriaAttributes, 'aria-invalid' | 'aria-describedby' | 'aria-description'>;
}

/**
 * Stable property metadata. Values and mutations are supplied separately so
 * callers do not need to rebuild descriptors whenever a value changes.
 */
export interface PropertyGridDescriptor<T = unknown> extends PropertyGridSchemaItem<T> {
  renderEditor?: (context: PropertyGridEditorContext<T>) => ReactNode;
}

export interface PropertyGridProps extends Pick<
  PropertyGridOptions,
  'sorting' | 'onSortingChange' | 'valueFilters' | 'onValueFiltersChange'
> {
  schema: readonly PropertyGridDescriptor[];
  values: Readonly<Record<string, unknown>>;
  onValueChange: (id: string, value: unknown) => void;
  ariaLabel?: string;
  className?: string;
  rowHeight?: number;
  overscan?: number;
  searchable?: boolean;
  searchPlaceholder?: string;
  globalFilter?: string;
  onGlobalFilterChange?: (value: string) => void;
  emptyContent?: ReactNode;
  defaultExpanded?: boolean;
  /** Controlled collapse state. Omit to use internal state, with optional notifications. */
  collapsedCategories?: ReadonlySet<string>;
  onCategoryExpandedChange?: (category: string, expanded: boolean) => void;
}
