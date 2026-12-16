/** Measures grid headers, assigns column widths, and windows columns for the visible region. */

import type { DataGridColumnFixedPosition } from '../data/DataGrid.types.js';
interface ColumnGeometry {
  id: string;
  header: unknown;
  filterable?: boolean;
  minSize?: number;
  grow?: number;
}
export interface RenderColumn<C> {
  key: string;
  width: number;
  column?: C;
  fixed?: 'left' | 'right';
  fixedOffset?: number;
  isFirstDataColumn?: boolean;
  ariaColumnIndex?: number;
  spacerColumnIds?: readonly string[];
}

function findFirstColumnEndingAfter(widths: readonly number[], offset: number): number {
  let low = 0;
  let high = widths.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (widths[middle] <= offset) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Estimated width that keeps a header label and its filter affordance visible. */
function headerMinimumWidth(column: ColumnGeometry, fontSize = 13): number {
  const headerLabel = typeof column.header === 'string' ? column.header : column.id;
  return headerLabel.length * fontSize * 0.55 + (column.filterable === false ? 12 : 30);
}

export const HEADER_SORT_INDICATOR_WIDTH = 13;

export function createHeaderMeasurer(doc: Document) {
  const widths = new Map<string, number>();
  let context: CanvasRenderingContext2D | null | undefined;
  return (label: string, font: string): number | null => {
    if (!font) return null;
    if (context === undefined) {
      try {
        context = doc.createElement('canvas').getContext('2d');
      } catch {
        context = null;
      }
    }
    if (!context) return null;
    const key = font + '\n' + label;
    const cached = widths.get(key);
    if (cached !== undefined) return cached;
    context.font = font;
    const width = Math.ceil(context.measureText(label).width);
    if (widths.size >= 512) widths.clear();
    widths.set(key, width);
    return width;
  };
}

type HeaderMeasure = ReturnType<typeof createHeaderMeasurer>;

/**
 * Fit-to-width minimum for a header: the rendered label width when it can be
 * measured (character estimates overstate Latin labels and understate CJK
 * ones), plus room for padding and the sort/filter affordances.
 */
function fitHeaderMinimumWidth(column: ColumnGeometry, font: string, fontSize: number, measure?: HeaderMeasure): number {
  if (typeof column.header !== 'string') return headerMinimumWidth(column, fontSize);
  const labelWidth = measure?.(column.header, font) ?? null;
  return labelWidth === null
    ? headerMinimumWidth(column, fontSize)
    : labelWidth + (column.filterable === false ? 12 : 30) + HEADER_SORT_INDICATOR_WIDTH;
}

/**
 * Virtualized and fixed-column grids normally retain their natural width so a
 * genuinely hidden column remains reachable by horizontal scrolling. A small
 * remainder (for example after the vertical scrollbar or fractional layout
 * rounding consumes a few pixels) should not create a nearly full-width
 * horizontal thumb. Absorb overflow when it is smaller than every currently
 * visible column, and only through columns that participate in flexible
 * sizing. Once a complete visible column could be outside the viewport, keep
 * the natural widths and the horizontal scroll contract.
 */
function fitMinorColumnOverflow(
  columns: readonly ColumnGeometry[],
  widths: readonly number[],
  growWeights: readonly number[],
  viewportWidth: number,
): number[] {
  if (viewportWidth <= 0 || !columns.length) return [...widths];
  const totalWidth = widths.reduce((total, width) => total + width, 0);
  const overflow = totalWidth - viewportWidth;
  if (overflow <= 0) return [...widths];

  const minimumWidths = columns.map((column) => Math.max(0, column.minSize ?? 0));
  const smallestVisibleColumn = Math.min(...widths.filter((width) => width > 0));
  if (overflow >= smallestVisibleColumn) return [...widths];

  const capacities = widths.map((width, index) =>
    (growWeights[index] ?? 0) > 0 ? Math.max(0, width - minimumWidths[index]) : 0,
  );
  const totalCapacity = capacities.reduce((total, capacity) => total + capacity, 0);
  if (totalCapacity + Number.EPSILON < overflow) return [...widths];

  const fitted = [...widths];
  let remainingOverflow = overflow;
  let remainingCapacity = totalCapacity;
  capacities.forEach((capacity, index) => {
    if (capacity <= 0 || remainingOverflow <= 0) return;
    const shrink =
      remainingCapacity <= capacity ? remainingOverflow : (remainingOverflow * capacity) / remainingCapacity;
    fitted[index] = widths[index] - Math.min(capacity, shrink);
    remainingOverflow -= Math.min(capacity, shrink);
    remainingCapacity -= capacity;
  });
  return fitted;
}

/**
 * Shares the overflow among columns that can still shrink, weighted by `grow`
 * (at least 1, so a column that takes no spare width can still give up width
 * down to its minimum). A pass either clears the overflow or clamps a column
 * at its minimum, so the loop ends after at most one pass per column.
 */
function shrinkColumnsTo(
  fitted: number[],
  minimumWidths: readonly number[],
  shrinkWeights: readonly number[],
  viewportWidth: number,
): void {
  let overflow = fitted.reduce((total, width) => total + width, 0) - viewportWidth;
  while (overflow > 0.5) {
    const shrinking = fitted.flatMap((width, index) => (width > minimumWidths[index] ? [index] : []));
    if (!shrinking.length) return;
    const totalWeight = shrinking.reduce((total, index) => total + shrinkWeights[index], 0);
    let removed = 0;
    shrinking.forEach((index) => {
      const shrink = Math.min(
        (overflow * shrinkWeights[index]) / totalWeight,
        fitted[index] - minimumWidths[index],
      );
      fitted[index] -= shrink;
      removed += shrink;
    });
    overflow -= removed;
  }
}

/**
 * Fit-to-width grids remove the whole overflow, not only a minor remainder.
 * Columns first shrink only as far as their header labels stay readable. When
 * that still overflows, they shrink on to `minSize` and the headers ellipsize,
 * with zero as the default. Horizontal scrolling remains when configured
 * minimums cannot fit.
 */
function fitColumnsToViewport(
  columns: readonly ColumnGeometry[],
  widths: readonly number[],
  growWeights: readonly number[],
  viewportWidth: number,
  font: string,
  fontSize: number,
  measure?: HeaderMeasure,
): number[] {
  const fitted = [...widths];
  if (viewportWidth <= 0) return fitted;
  const contentMinimums = columns.map((column, index) => Math.min(widths[index], Math.max(0, column.minSize ?? 0)));
  const headerMinimums = columns.map((column, index) =>
    Math.min(widths[index], Math.max(contentMinimums[index], fitHeaderMinimumWidth(column, font, fontSize, measure))),
  );
  const shrinkWeights = growWeights.map((grow) => Math.max(1, grow));
  shrinkColumnsTo(fitted, headerMinimums, shrinkWeights, viewportWidth);
  shrinkColumnsTo(fitted, contentMinimums, shrinkWeights, viewportWidth);
  return fitted;
}

export function layoutColumns<C extends ColumnGeometry>(
  naturalColumns: readonly C[],
  baseWidthsById: ReadonlyMap<string, number>,
  fixedColumns: Readonly<Record<string, DataGridColumnFixedPosition>>,
  {
    viewportWidth,
    columnFixingEnabled,
    columnVirtualizationEnabled,
    fitColumnsToWidth,
    font,
    fontSize,
    measureHeaderLabel,
  }: {
    viewportWidth: number;
    columnFixingEnabled: boolean;
    columnVirtualizationEnabled: boolean;
    fitColumnsToWidth: boolean;
    font: string;
    fontSize: number;
    measureHeaderLabel?: HeaderMeasure;
  },
) {
  const baseWidths = naturalColumns.map((column) => baseWidthsById.get(column.id) ?? 140);
  const growWeights = naturalColumns.map((column) => Math.max(0, column.grow ?? 1));
  const shrinkWeights = naturalColumns.map((column) => Math.max(0, column.grow ?? 1));
  const totalGrow = growWeights.reduce((total, grow) => total + grow, 0);
  const hasFixedColumns = columnFixingEnabled && naturalColumns.some((column) => fixedColumns[column.id]);
  // Fit-to-width still scrolls horizontally once minimum widths overflow.
  const horizontalLayout = columnVirtualizationEnabled || hasFixedColumns || fitColumnsToWidth;
  const fittedBaseWidths = fitColumnsToWidth
    ? fitColumnsToViewport(naturalColumns, baseWidths, growWeights, viewportWidth, font, fontSize, measureHeaderLabel)
    : horizontalLayout
      ? fitMinorColumnOverflow(naturalColumns, baseWidths, shrinkWeights, viewportWidth)
      : baseWidths;
  const totalWidth = fittedBaseWidths.reduce((total, width) => total + width, 0);
  const availableExtra = Math.max(0, viewportWidth - totalWidth);
  const scale =
    !horizontalLayout && viewportWidth > 0 && totalWidth > viewportWidth ? viewportWidth / totalWidth : 1;
  const widthsById = new Map(
    naturalColumns.map((column, index) => {
      const width = fittedBaseWidths[index];
      const grow = growWeights[index] ?? 0;
      const resolvedWidth =
        totalGrow > 0 && availableExtra > 0 ? width + (availableExtra * grow) / totalGrow : width * scale;
      return [column.id, Math.max(0, resolvedWidth)] as const;
    }),
  );
  const leftColumns = columnFixingEnabled
    ? naturalColumns.filter((column) => fixedColumns[column.id] === 'left')
    : [];
  const rightColumns = columnFixingEnabled
    ? naturalColumns.filter((column) => fixedColumns[column.id] === 'right')
    : [];
  const centerColumns = naturalColumns.filter((column) => !columnFixingEnabled || !fixedColumns[column.id]);
  const orderedColumns = [...leftColumns, ...centerColumns, ...rightColumns];
  const centerEnds: number[] = [];
  let centerWidth = 0;
  centerColumns.forEach((column) => {
    centerWidth += widthsById.get(column.id) ?? 0;
    centerEnds.push(centerWidth);
  });
  const leftOffsets = new Map<string, number>();
  let leftWidth = 0;
  leftColumns.forEach((column) => {
    leftOffsets.set(column.id, leftWidth);
    leftWidth += widthsById.get(column.id) ?? 0;
  });
  const rightOffsets = new Map<string, number>();
  let rightWidth = 0;
  [...rightColumns].reverse().forEach((column) => {
    rightOffsets.set(column.id, rightWidth);
    rightWidth += widthsById.get(column.id) ?? 0;
  });
  return {
    centerEnds,
    centerColumns,
    horizontalLayout,
    leftColumns,
    leftOffsets,
    leftWidth,
    orderedColumns,
    rightColumns,
    rightOffsets,
    rightWidth,
    totalGridWidth: leftWidth + centerWidth + rightWidth,
    widthsById,
  };
}
export function windowColumns<C extends ColumnGeometry>(
  columnLayout: ReturnType<typeof layoutColumns<C>>,
  viewportWidth: number,
  horizontalOffset: number,
  columnVirtualizationEnabled: boolean,
  columnVirtualizationOverscan: number,
) {
  const {
    centerColumns,
    centerEnds,
    leftColumns,
    leftOffsets,
    leftWidth,
    orderedColumns,
    rightColumns,
    rightOffsets,
    rightWidth,
    totalGridWidth: resolvedTotalGridWidth,
    widthsById,
  } = columnLayout;
  let start = 0;
  let end = centerColumns.length;
  if (columnVirtualizationEnabled && centerColumns.length) {
    const usableViewportWidth = Math.max(1, (viewportWidth || 1120) - leftWidth - rightWidth);
    start = Math.max(0, findFirstColumnEndingAfter(centerEnds, horizontalOffset) - columnVirtualizationOverscan);
    const visibleEnd = horizontalOffset + usableViewportWidth;
    end = findFirstColumnEndingAfter(centerEnds, visibleEnd);
    if (end < centerColumns.length) end += 1;
    end = Math.min(centerColumns.length, end + columnVirtualizationOverscan);
  }
  const firstColumnId = orderedColumns[0]?.id;
  const ariaColumnIndexes = new Map(orderedColumns.map((column, index) => [column.id, index + 1]));
  const actual = (column: C, fixed?: DataGridColumnFixedPosition): RenderColumn<C> => ({
    key: `column:${column.id}`,
    width: widthsById.get(column.id) ?? 0,
    column,
    fixed,
    fixedOffset:
      fixed === 'left' ? leftOffsets.get(column.id) : fixed === 'right' ? rightOffsets.get(column.id) : undefined,
    isFirstDataColumn: column.id === firstColumnId,
    ariaColumnIndex: ariaColumnIndexes.get(column.id),
  });
  const next: RenderColumn<C>[] = leftColumns.map((column) => actual(column, 'left'));
  const leadingIds = centerColumns.slice(0, start).map((column) => column.id);
  if (leadingIds.length)
    next.push({
      key: 'virtual-leading',
      width: leadingIds.reduce((total, id) => total + (widthsById.get(id) ?? 0), 0),
      spacerColumnIds: leadingIds,
    });
  centerColumns.slice(start, end).forEach((column) => next.push(actual(column)));
  const trailingIds = centerColumns.slice(end).map((column) => column.id);
  if (trailingIds.length)
    next.push({
      key: 'virtual-trailing',
      width: trailingIds.reduce((total, id) => total + (widthsById.get(id) ?? 0), 0),
      spacerColumnIds: trailingIds,
    });
  rightColumns.forEach((column) => next.push(actual(column, 'right')));
  return {
    renderColumns: next,
    templateColumns: next.map((item) => `${item.width}px`).join(' '),
    totalGridWidth: resolvedTotalGridWidth,
  };
}
