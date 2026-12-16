/** Checks that data grid auto row height lifecycle applies the shared disclosure animation when details open. */

import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import type { DataGridColumn } from '../DataGrid.types';

interface TestRow {
  id: string;
  value: string;
}
const columns: DataGridColumn<TestRow>[] = [{ id: 'value', header: 'Value', accessor: (row) => row.value }];
const rows = [
  { id: 'one', value: 'one' },
  { id: 'two', value: 'two' },
];
const props = { columns, rows, getRowId: (row: TestRow) => row.id, rowHeight: 30 };
const observed = new Map<Element, Set<ResizeObserverCallback>>();
class TestObserver {
  constructor(private callback: ResizeObserverCallback) {}
  observe(el: Element) {
    if (!observed.has(el)) observed.set(el, new Set());
    observed.get(el)!.add(this.callback);
  }
  unobserve(el: Element) {
    observed.get(el)?.delete(this.callback);
  }
  disconnect() {
    for (const callbacks of observed.values()) callbacks.delete(this.callback);
  }
}
function resize(el: HTMLElement, height: number) {
  const entries = [{ target: el, borderBoxSize: [{ blockSize: height }] }] as ResizeObserverEntry[];
  act(() => observed.get(el)?.forEach((callback) => callback(entries, {} as ResizeObserver)));
}
describe('DataGrid auto row-height lifecycle', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', TestObserver);
    observed.clear();
  });
  afterEach(() => vi.unstubAllGlobals());
  it('applies the shared disclosure animation when details open', () => {
    const renderDetail = () => <div>Detail</div>;
    const view = render(<DataGrid {...props} renderDetail={renderDetail} expandedRowIds={new Set()} />);
    const details = () => view.container.querySelector('.data-grid-detail-scroll');
    expect(details()).toBeNull();
    view.rerender(<DataGrid {...props} renderDetail={renderDetail} expandedRowIds={new Set(['one'])} />);
    expect(details()).toHaveClass('ui-disclosure-enter');
    const open = details();
    view.rerender(<DataGrid {...props} renderDetail={renderDetail} expandedRowIds={new Set(['one'])} rowHeight={38} />);
    expect(details()).toBe(open);
    view.rerender(<DataGrid {...props} renderDetail={renderDetail} expandedRowIds={new Set()} />);
    expect(details()).toBeNull();
  });
  it.each(['auto', 'fixed'] as const)('measures open details independently in %s row mode', (rowHeightMode) => {
    const settings = {
      ...props,
      expandedRowIds: new Set(['one', 'two']),
      renderDetail: ({ row }: { row: TestRow }) => <div>Detail {row.id}</div>,
      rowHeightMode,
    };
    const view = render(<DataGrid {...settings} />);
    const body = view.container.querySelector<HTMLElement>('.data-grid-body')!;
    const [first, second] = body.querySelectorAll<HTMLElement>('.data-grid-detail-row');
    expect(first.querySelector('.data-grid-detail-scroll')).toHaveTextContent('Detail one');
    resize(first, 60);
    resize(second, 380);
    expect(second.style.transform).toBe('translateY(120px)');
    expect(body.style.height).toBe('500px');
    resize(first, 140);
    expect(second.style.transform).toBe('translateY(200px)');
    view.rerender(<DataGrid {...settings} rowHeight={40} />);
    expect(second.style.transform).toBe('translateY(220px)');
    expect(body.style.height).toBe('600px');
  });
  it('updates fixed row, group and detail estimates independently', () => {
    const settings = {
      ...props,
      rows: rows.slice(0, 1),
      rowHeightMode: 'fixed' as const,
      grouping: { getPath: () => [{ id: 'a', label: 'A' }], defaultExpanded: true },
      expandedRowIds: new Set(['one']),
      renderDetail: () => <div>Detail</div>,
      detailEstimatedHeight: 90,
      groupRowHeight: 35,
    };
    const view = render(<DataGrid {...settings} />);
    const body = view.container.querySelector<HTMLElement>('.data-grid-body')!;
    expect(body.style.height).toBe('155px');
    view.rerender(<DataGrid {...settings} rowHeight={40} />);
    expect(body.style.height).toBe('165px');
    view.rerender(<DataGrid {...settings} rowHeight={40} detailEstimatedHeight={300} groupRowHeight={45} />);
    expect(body.style.height).toBe('385px');
  });
  it('preserves measured heights on live updates', () => {
    const view = render(<DataGrid {...props} />);
    const body = view.container.querySelector<HTMLElement>('.data-grid-body')!;
    resize(body.children[0] as HTMLElement, 80);
    view.rerender(<DataGrid {...props} rows={[{ ...rows[0], value: 'changed' }, rows[1]]} />);
    expect(body.style.height).toBe('110px');
    expect(body.firstElementChild).toHaveTextContent('changed');
  });
  it('retires removed row heights and keeps retained measurements', () => {
    const view = render(<DataGrid {...props} />);
    const body = view.container.querySelector<HTMLElement>('.data-grid-body')!;
    resize(body.children[0] as HTMLElement, 48);
    resize(body.children[1] as HTMLElement, 80);
    view.rerender(<DataGrid {...props} rows={[rows[1]]} />);
    expect(body.style.height).toBe('80px');
    view.rerender(<DataGrid {...props} />);
    expect(body.style.height).toBe('110px');
    expect((body.children[1] as HTMLElement).style.transform).toBe('translateY(30px)');
  });
});
