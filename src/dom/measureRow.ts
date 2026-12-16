/** Measures rendered row content so the grid can assign automatic row heights. */

function elementHeight(element: HTMLElement | null): number {
  if (!element) return 0;
  return Math.max(element.getBoundingClientRect().height, element.offsetHeight, element.scrollHeight);
}

/**
 * Measures an auto-height row from its complete rendered contents.
 *
 * A virtual row's border box can temporarily remain at the estimate while a
 * nested cell is taller (for example, a two-line button inside an
 * overflow-clipped cell). Measuring only that border box causes the
 * virtualizer to cache the estimate and collapse the row. Cell scroll heights
 * preserve the intrinsic content size even in that state.
 */
export function measureAutoDataGridRow(element: Element, minimumHeight: number): number {
  const rowBlock = element as HTMLElement;
  const row = rowBlock.querySelector<HTMLElement>(':scope > .data-grid-row');
  let height = Math.max(minimumHeight, elementHeight(rowBlock), elementHeight(row));

  // Plain, single-line cells have no nested content escaping the row's box.
  // Templates, wrapping, editors and custom row/cell classes retain the full fallback.
  if (row?.dataset.autoMeasure === 'row') return Math.ceil(height);

  row?.querySelectorAll<HTMLElement>(':scope > .data-grid-cell').forEach((cell) => {
    height = Math.max(height, elementHeight(cell));
  });

  return Math.ceil(height);
}
