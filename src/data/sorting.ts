/** Provides grid value comparer, collator, and left number for sorting. */

import type { DataGridSort } from './DataGrid.types.js';

export function changeGridSorting<T extends DataGridSort>(
  sorting: readonly T[],
  next: T | undefined,
  id: string | undefined,
  multi: boolean,
): readonly T[] {
  const result = multi ? sorting.filter((item) => item.id !== id) : [];
  if (next) result.push(next);
  return result;
}

export function createGridValueComparer(locale: string, numbersFirst = false) {
  let collator: Intl.Collator | undefined;
  return (left: unknown, right: unknown) => {
    const leftNumber = typeof left === 'number';
    const rightNumber = typeof right === 'number';
    if (leftNumber && rightNumber) return left - right;
    if (numbersFirst && leftNumber !== rightNumber) return leftNumber ? -1 : 1;
    collator ??= new Intl.Collator(locale, { numeric: true });
    return collator.compare(String(left ?? ''), String(right ?? ''));
  };
}
