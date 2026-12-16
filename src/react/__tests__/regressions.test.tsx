/** Checks that regressions averages exclude missing whitespace values. */

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../data-grid/DataGrid';
import { DataGridFilterPopup } from '../data-grid/DataGridFilterPopup';
import { createDataGridStore } from '../data-grid/DataGridStore';
import { resolveDataGridSummaries } from '../data-grid/DataGrid.summary';
import { copyDataGridCsv } from '../../dom/export/csv';
import type { DataGridHeaderContextMenuActions } from '../data-grid/DataGrid.types';


afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('Interaction and data correctness regressions', () => {
  it('min/max summaries honor numeric and temporal column types', () => {
    const min = (values: unknown[], dataType: 'number' | 'datetime') => resolveDataGridSummaries(
      [{ columnId: 'v', summaryType: 'min' }], values.map(v => ({ v })),
      new Map([['v', { id: 'v', header: 'Value', accessor: (r: { v: unknown }) => r.v, dataType }]]),
    )[0].value;
    expect(min(['-2', '-10'], 'number')).toBe('-10');
    expect(min(['2026-10-03T10:00:00+02:00', '2026-10-03T09:00:00Z'], 'datetime')).toBe('2026-10-03T10:00:00+02:00');
  });

  it('averages exclude missing whitespace values', () => {
    const result = resolveDataGridSummaries([{ columnId: 'v', summaryType: 'avg' }], [{ v: ' ' }, { v: 10 }],
      new Map([['v', { id: 'v', header: 'Value', accessor: (r: { v: unknown }) => r.v, dataType: 'number' }]]));
    expect(result[0].value).toBe(10);
  });

  it('scrolling an owned temporal popup preserves the outer filter', () => {
    const close = vi.fn();
    render(<DataGridFilterPopup columnId="date" columnLabel="Date" options={[]} dataType="date"
      anchorRect={new DOMRect()} onClose={close} onComparisonChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Range' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose date range' }));
    fireEvent.scroll(document.querySelector('.app-temporal-picker-popover')!);
    expect(close).not.toHaveBeenCalled();
  });

  it('search finds populated records after an initial null', () => {
    const rows = [{ id: 'a', name: null }, { id: 'b', name: 'Needle' }];
    render(<DataGrid rows={rows} getRowId={row => row.id} globalFilter="Needle" columns={[
      { id: 'id', header: 'ID', accessor: row => row.id },
      { id: 'name', header: 'Name', accessor: row => row.name, searchValue: row => row.name ?? '' },
    ]} />);
    expect(screen.getByText('Needle')).toBeInTheDocument();
    expect(screen.queryByText('No matching rows.')).not.toBeInTheDocument();
  });

  it.each(['Filter to this value', 'Exclude this value'])('%s selects the correct epoch timestamp records', action => {
    const rows = [{ id: 'a', when: 1791025200000 }, { id: 'b', when: 1791025260000 }];
    const view = render(<DataGrid rows={rows} getRowId={row => row.id} columns={[
      { id: 'when', header: 'When', accessor: row => row.when, dataType: 'datetime' },
    ]} />);
    const originalText = view.container.querySelector('[role="cell"]')!.textContent;
    fireEvent.contextMenu(view.container.querySelector('[role="cell"]')!);
    fireEvent.click(screen.getByRole('menuitem', { name: action }));
    expect(screen.queryByText('No matching rows.')).not.toBeInTheDocument();
    const cells = screen.getAllByRole('cell');
    expect(cells).toHaveLength(1);
    expect(cells[0].textContent === originalText).toBe(action === 'Filter to this value');
  });

  it('Expand all includes hidden nested groups', () => {
    render(<DataGrid rows={[{ id: 'a' }]} getRowId={row => row.id} columns={[{ id: 'id', header: 'ID', accessor: row => row.id }]}
      grouping={{ defaultExpanded: false, getPath: () => [{ id: 'parent', label: 'Parent' }, { id: 'child', label: 'Child' }] }} />);
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Parent 1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Expand all groups' }));
    expect(screen.getByRole('button', { name: 'Child 1' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('a')).toBeInTheDocument();
  });

  it('an open filter normalizes only the changed record', () => {
    vi.useFakeTimers();
    const rows = Array.from({ length: 10000 }, (_, i) => ({ id: String(i), v: i % 10 }));
    const filterValue = vi.fn((row: typeof rows[number]) => row.v);
    const store = createDataGridStore({ getRowId: row => row.id, initialRows: rows });
    render(<DataGrid store={store} getRowId={row => row.id} columns={[
      { id: 'v', header: 'Value', accessor: row => row.v, filterValue, dependencies: ['v'] },
    ]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter Value' }));
    act(() => screen.getByRole('dialog', { name: 'Filter Value' }).focus());
    filterValue.mockClear();
    act(() => { store.applyTransaction({ update: [{ id: '9999', changes: { v: 100 } }] }); vi.runAllTimers(); });
    console.log(JSON.stringify({ audit: 'P01', rows: rows.length, filterValueCalls: filterValue.mock.calls.length }));
    expect(filterValue).toHaveBeenCalledTimes(1);
    expect(screen.getByText('100')).toBeInTheDocument();
  });

  it.each([true, false])('CSV formula escaping can be selected explicitly (%s)', async escapeCsvFormulas => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    let actions!: DataGridHeaderContextMenuActions;
    try {
      render(<DataGrid rows={[{ id: 'a', label: '=1+1' }]} getRowId={row => row.id}
        columns={[{ id: 'label', header: 'Label', accessor: row => row.label, dataType: 'text' }]}
        exportOptions={{ formats: ['clipboard'], escapeCsvFormulas, exporters: { clipboard: copyDataGridCsv } }}
        getHeaderContextMenuItems={(_, next) => { actions = next; return []; }} />);
      fireEvent.contextMenu(screen.getByRole('columnheader', { name: /Label/ }));
      await act(async () => actions.export('clipboard'));
      expect(writeText).toHaveBeenCalledWith(escapeCsvFormulas ? `Label\r\n"'=1+1"` : 'Label\r\n=1+1');
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });
});

