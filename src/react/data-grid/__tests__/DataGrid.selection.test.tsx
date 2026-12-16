/** Checks that data grid selection is opt-in and does not change the existing table semantics. */

import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import type { DataGridColumn, DataGridRowId } from '../DataGrid.types';


interface TestRow { id: string; name: string }
const rows: TestRow[] = ['Alpha', 'Bravo', 'Charlie', 'Delta'].map((name, index) => ({ id: String(index + 1), name }));
const columns: DataGridColumn<TestRow>[] = [{ id: 'name', header: 'Name', accessor: (row) => row.name }];

function ControlledGrid({ mode }: { mode: 'single' | 'multiple' }) {
  const [selected, setSelected] = useState<ReadonlySet<DataGridRowId>>(new Set());
  return <DataGrid columns={columns} rows={rows} getRowId={(row) => row.id} selectionMode={mode} selectedRowIds={selected} onSelectionChange={setSelected} />;
}

describe('DataGrid row selection', () => {
  it('is opt-in and does not change the existing table semantics', () => {
    render(<DataGrid columns={columns} rows={rows} getRowId={(row) => row.id} />);
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getAllByRole('row')[1]).not.toHaveAttribute('aria-selected');
  });

  it('selects one controlled row with standard styling and aria state', () => {
    render(<ControlledGrid mode="single" />);
    const dataRows = screen.getAllByRole('row').slice(1);
    fireEvent.click(dataRows[1]);
    expect(dataRows[1]).toHaveAttribute('aria-selected', 'true');
    expect(dataRows[1].querySelector('.data-grid-row')).toHaveClass('is-selected');
    fireEvent.click(dataRows[2]);
    expect(dataRows[1]).toHaveAttribute('aria-selected', 'false');
    expect(dataRows[2]).toHaveAttribute('aria-selected', 'true');
  });

  it('supports modifier toggles, range selection, and keyboard selection in multiple mode', () => {
    render(<ControlledGrid mode="multiple" />);
    expect(screen.getByRole('grid')).toHaveAttribute('aria-multiselectable', 'true');
    const dataRows = screen.getAllByRole('row').slice(1);
    fireEvent.click(dataRows[0]);
    fireEvent.click(dataRows[2], { ctrlKey: true });
    expect(dataRows.map((row) => row.getAttribute('aria-selected'))).toEqual(['true', 'false', 'true', 'false']);
    fireEvent.click(dataRows[3], { shiftKey: true });
    expect(dataRows.map((row) => row.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true', 'true']);
    fireEvent.keyDown(dataRows[1], { key: ' ', ctrlKey: true });
    expect(dataRows.map((row) => row.getAttribute('aria-selected'))).toEqual(['false', 'true', 'true', 'true']);
  });

  it('reports added and removed keys without suppressing the existing row click', () => {
    const onSelectionChange = vi.fn();
    const onRowClick = vi.fn();
    render(<DataGrid columns={columns} rows={rows} getRowId={(row) => row.id} selectionMode="multiple" defaultSelectedRowIds={['1']} onSelectionChange={onSelectionChange} onRowClick={onRowClick} />);
    fireEvent.click(screen.getAllByRole('row')[2], { ctrlKey: true });
    expect(onSelectionChange).toHaveBeenCalledWith(new Set(['1', '2']), expect.objectContaining({
      rowId: '2',
      addedRowIds: new Set(['2']),
      removedRowIds: new Set(),
    }));
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it('keeps keyed controlled selection while a row is filtered or virtualized away', () => {
    const selected = new Set<DataGridRowId>(['4']);
    const view = render(<DataGrid columns={columns} rows={rows} getRowId={(row) => row.id} selectionMode="single" selectedRowIds={selected} />);
    expect(screen.getByText('Delta').closest('[role="row"]')).toHaveAttribute('aria-selected', 'true');
    view.rerender(<DataGrid columns={columns} rows={rows} getRowId={(row) => row.id} selectionMode="single" selectedRowIds={selected} globalFilter="Alpha" />);
    expect(screen.queryByText('Delta')).not.toBeInTheDocument();
    view.rerender(<DataGrid columns={columns} rows={rows} getRowId={(row) => row.id} selectionMode="single" selectedRowIds={selected} />);
    expect(screen.getByText('Delta').closest('[role="row"]')).toHaveAttribute('aria-selected', 'true');
  });

  it('can preserve toggle-on-click behavior as an explicit multiple-selection variant', () => {
    render(<DataGrid columns={columns} rows={rows} getRowId={(row) => row.id} selectionMode="multiple" multipleSelectionBehavior="toggle" defaultSelectedRowIds={['1']} />);
    const dataRows = screen.getAllByRole('row').slice(1);
    fireEvent.click(dataRows[1]);
    expect(dataRows[0]).toHaveAttribute('aria-selected', 'true');
    expect(dataRows[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(dataRows[0]);
    expect(dataRows[0]).toHaveAttribute('aria-selected', 'false');
    expect(dataRows[1]).toHaveAttribute('aria-selected', 'true');
  });
});
