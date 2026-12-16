/** Defines property schema fields for ID, category, and description. */

export type PropertyGridPrimitive = string | number | boolean | null;
export type PropertyGridEditorType = 'text' | 'number' | 'boolean' | 'select' | 'secret' | 'readonly' | 'custom';

export interface PropertyGridOption {
  value: string;
  label: string;
}

export interface PropertyGridSchemaItem<T = unknown> {
  id: string;
  label: string;
  category?: string;
  description?: string;
  defaultValue?: T;
  editor?: PropertyGridEditorType;
  options?: readonly PropertyGridOption[];
  /** Numeric edits must be finite and satisfy these bounds before onValueChange fires. */
  min?: number;
  max?: number;
  /** Positive increment from min (or zero). Omit to allow any finite number within the bounds. */
  step?: number;
  placeholder?: string;
  readOnly?: boolean;
  disabled?: boolean;
  visible?: boolean;
  visibleWhen?: {
    propertyId: string;
    equals: unknown;
  };
  error?: string;
}
