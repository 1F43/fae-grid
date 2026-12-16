/** Checks that data grid auto row height avoids per-cell layout reads for plain single-line rows. */

import { describe, expect, it } from 'vitest';
import { measureAutoDataGridRow } from '../DataGrid.measure';

function setHeightMetrics(
  element: HTMLElement,
  metrics: { border: number; offset?: number; scroll?: number },
) {
  element.getBoundingClientRect = () => ({
    width: 100,
    height: metrics.border,
    top: 0,
    right: 100,
    bottom: metrics.border,
    left: 0,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  Object.defineProperty(element, 'offsetHeight', {
    configurable: true,
    value: metrics.offset ?? metrics.border,
  });
  Object.defineProperty(element, 'scrollHeight', {
    configurable: true,
    value: metrics.scroll ?? metrics.border,
  });
}

describe('DataGrid automatic row measurement', () => {
  it('avoids per-cell layout reads for plain single-line rows', () => {
    const block = document.createElement('div');
    const row = document.createElement('div');
    row.className = 'data-grid-row';
    row.dataset.autoMeasure = 'row';
    const cell = document.createElement('div');
    cell.className = 'data-grid-cell';
    cell.getBoundingClientRect = () => { throw new Error('Plain cells should not be measured individually'); };
    row.append(cell); block.append(row);
    setHeightMetrics(block, { border: 36 });
    setHeightMetrics(row, { border: 36 });
    expect(measureAutoDataGridRow(block, 30)).toBe(36);
  });
  it('uses intrinsic cell content when the virtual row border box is still collapsed', () => {
    const block = document.createElement('div');
    const row = document.createElement('div');
    const cell = document.createElement('div');
    row.className = 'data-grid-row';
    cell.className = 'data-grid-cell';
    row.append(cell);
    block.append(row);

    setHeightMetrics(block, { border: 30 });
    setHeightMetrics(row, { border: 30, scroll: 30 });
    setHeightMetrics(cell, { border: 30, scroll: 51 });

    expect(measureAutoDataGridRow(block, 30)).toBe(51);
  });

  it('supports arbitrary content height without a declared line count', () => {
    const block = document.createElement('div');
    const row = document.createElement('div');
    const shortCell = document.createElement('div');
    const tallCell = document.createElement('div');
    row.className = 'data-grid-row';
    shortCell.className = 'data-grid-cell';
    tallCell.className = 'data-grid-cell';
    row.append(shortCell, tallCell);
    block.append(row);

    setHeightMetrics(block, { border: 30 });
    setHeightMetrics(row, { border: 30 });
    setHeightMetrics(shortCell, { border: 30, scroll: 30 });
    setHeightMetrics(tallCell, { border: 30, scroll: 86.4 });

    expect(measureAutoDataGridRow(block, 30)).toBe(87);
  });
});
