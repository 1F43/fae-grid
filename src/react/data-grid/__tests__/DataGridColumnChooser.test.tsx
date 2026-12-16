/** Checks that data grid column chooser omits empty-header utility columns unless explicitly included. */

import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataGridColumnChooser } from '../DataGridColumnChooser';
import type { DataGridColumn } from '../DataGrid.types';

interface Row { id: string }

describe('DataGridColumnChooser', () => {
  it('omits empty-header utility columns unless explicitly included', () => {
    const columns: DataGridColumn<Row>[] = [
      { id: 'name', header: 'Name', accessor: (row) => row.id },
      { id: 'actions', header: '', accessor: (row) => row.id },
      { id: 'utility', header: '', accessor: (row) => row.id, showInColumnChooser: true },
    ];
    const headers = new Map(columns.map((column) => [column.id, column.header]));
    render(<DataGridColumnChooser anchorRect={new DOMRect(0, 0, 100, 20)} columns={columns} headerContentById={headers}
      visibleColumnIds={new Set(columns.map((column) => column.id))} onToggle={() => {}} onClose={() => {}}/>);
    expect(screen.getByText('Name')).toBeInTheDocument();
    expect(screen.queryByText('actions')).not.toBeInTheDocument();
    expect(screen.getByText('utility')).toBeInTheDocument();
  });
  it('renders resolved header content and keeps column ids as search aliases', () => {
    const columns: DataGridColumn<Row>[] = [
      {
        id: 'order_id',
        header: ({ column }) => <span><strong>Order</strong> {column.id === 'order_id' ? 'reference' : ''}</span>,
        accessor: (row) => row.id,
      },
      { id: 'account', header: 'Account', accessor: (row) => row.id },
      { id: 'instrument', header: <span>Инструмент</span>, accessor: (row) => row.id },
      { id: 'side', header: 'Side', accessor: (row) => row.id },
      { id: 'filled_accepted', header: <><span>Filled</span><span> / accepted</span></>, accessor: (row) => row.id },
      { id: 'route_state', header: 'Route state', accessor: (row) => row.id },
    ];
    const headerContentById = new Map(columns.map((column) => [
      column.id,
      typeof column.header === 'function' ? column.header({ column }) : column.header,
    ] as const));
    const onToggle = vi.fn();
    render(<DataGridColumnChooser
      anchorRect={new DOMRect(20, 20, 0, 0)}
      columns={columns}
      headerContentById={headerContentById}
      visibleColumnIds={new Set(columns.map((column) => column.id))}
      onToggle={onToggle}
      onClose={vi.fn()}
    />);

    const chooser = screen.getByRole('dialog', { name: 'Change columns' });
    expect(within(chooser).getByRole('checkbox', { name: 'Order reference' })).toBeChecked();
    expect(within(chooser).getByRole('checkbox', { name: 'Инструмент' })).toBeChecked();
    expect(within(chooser).getByRole('checkbox', { name: /Filled.*accepted/ })).toBeChecked();
    expect(within(chooser).queryByText('order_id')).not.toBeInTheDocument();

    fireEvent.change(within(chooser).getByRole('textbox', { name: 'Search columns' }), {
      target: { value: 'filled_accepted' },
    });
    expect(within(chooser).getByRole('checkbox', { name: /Filled.*accepted/ })).toBeChecked();
    expect(within(chooser).queryByRole('checkbox', { name: 'Account' })).not.toBeInTheDocument();

    fireEvent.click(within(chooser).getByRole('checkbox', { name: /Filled.*accepted/ }));
    expect(onToggle).toHaveBeenCalledWith('filled_accepted', false);
  });
});
