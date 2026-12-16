/** Checks that data grid context menu freezes either edge and unfreezes columns from the default header menu. */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import type { DataGridColumn } from '../DataGrid.types';
import { LocaleProvider } from '@fae-suite/ui/localization';


interface TestRow { id: string; name: string; value: number; group: string }

const rows: TestRow[] = [
  { id: 'one', name: 'Alpha', value: 2, group: 'A' },
  { id: 'two', name: 'Beta', value: 1, group: 'A' },
];

const columns: DataGridColumn<TestRow>[] = [
  { id: 'name', header: 'Name', accessor: (row) => row.name },
  { id: 'value', header: 'Value', accessor: (row) => row.value, dataType: 'number' },
];

describe('DataGrid context menus', () => {
  it('freezes either edge and unfreezes columns from the default header menu', async () => {
    const onLayoutStateChange = vi.fn();
    const view = render(<DataGrid columns={columns} rows={rows} getRowId={row => row.id} onLayoutStateChange={onLayoutStateChange} />);
    const header = () => view.container.querySelector<HTMLElement>('[role="columnheader"][data-column-id="name"]')!;
    const openFreezeMenu = () => {
      fireEvent.contextMenu(header(), { clientX: 20, clientY: 20 });
      const menu = screen.getByRole('menuitem', { name: 'Freeze column' });
      expect(menu.querySelector('svg')).not.toBeNull();
      menu.focus();
      fireEvent.keyDown(menu, { key: 'ArrowRight' });
    };

    for (const edge of ['left', 'right'] as const) {
      openFreezeMenu();
      const command = screen.getByRole('menuitemcheckbox', { name: `Freeze to ${edge}` });
      expect(command.querySelector('svg')).not.toBeNull();
      fireEvent.click(command);
      expect(header()).toHaveClass(`is-fixed-${edge}`);
      expect(view.container.querySelector('[role="cell"][data-column-id="name"]')).toHaveClass(`is-fixed-${edge}`);
      await waitFor(() => expect(onLayoutStateChange).toHaveBeenLastCalledWith(expect.objectContaining({ fixedColumns: { name: edge } })));
    }

    openFreezeMenu();
    expect(screen.getByRole('menuitemcheckbox', { name: 'Freeze to right' })).toHaveAttribute('aria-checked', 'true');
    const unfreeze = screen.getByRole('menuitemcheckbox', { name: 'Unfreeze column' });
    expect(unfreeze.querySelector('svg')).not.toBeNull();
    fireEvent.click(unfreeze);
    expect(header()).not.toHaveClass('is-fixed-left', 'is-fixed-right');
    await waitFor(() => expect(onLayoutStateChange).toHaveBeenLastCalledWith(expect.objectContaining({ fixedColumns: {} })));
  });

  it.each([false, { enabled: false }])('can disable column freezing with %j', (columnFixing) => {
    const view = render(<DataGrid columns={[{ ...columns[0], fixed: true }, columns[1]]} rows={rows} getRowId={row => row.id} columnFixing={columnFixing} />);
    const header = view.container.querySelector<HTMLElement>('[role="columnheader"][data-column-id="name"]')!;
    fireEvent.contextMenu(header);
    expect(screen.queryByRole('menuitem', { name: 'Freeze column' })).toBeNull();
    expect(header).not.toHaveClass('is-fixed-left');
  });

  it.each([
    ['en', 'Freeze column', 'Freeze to left', 'Unfreeze column'],
    ['fr', 'Figer la colonne', 'Figer à gauche', 'Libérer la colonne'],
    ['es', 'Inmovilizar columna', 'Inmovilizar a la izquierda', 'Movilizar columna'],
    ['de', 'Spalte fixieren', 'Links fixieren', 'Spaltenfixierung aufheben'],
    ['zh', '冻结列', '冻结到左侧', '取消冻结列'],
  ])('localizes freezing commands in %s', (locale, freeze, left, unfreeze) => {
    const view = render(<LocaleProvider locale={locale}><DataGrid columns={columns} rows={rows} getRowId={row => row.id} /></LocaleProvider>);
    fireEvent.contextMenu(view.container.querySelector('[role="columnheader"][data-column-id="name"]')!);
    const menu = screen.getByRole('menuitem', { name: freeze });
    menu.focus();
    fireEvent.keyDown(menu, { key: 'ArrowRight' });
    expect(screen.getByRole('menuitemcheckbox', { name: left })).toBeInTheDocument();
    expect(screen.getByRole('menuitemcheckbox', { name: unfreeze })).toBeInTheDocument();
  });

  it('provides built-in sorting, sizing, visibility, and layout commands on headers', () => {
    const onSortChange = vi.fn();
    const view = render(<DataGrid
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      onSortChange={onSortChange}
      columnVirtualization={false}
    />);
    const nameHeader = view.container.querySelector<HTMLElement>('[role="columnheader"][data-column-id="name"]')!;

    fireEvent.contextMenu(nameHeader, { clientX: 20, clientY: 20 });
    expect(screen.getByRole('menuitemcheckbox', { name: 'Sort ascending' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Auto-size column' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Hide column' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Reset column layout' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Move column' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Sort ascending' }));
    expect(onSortChange).toHaveBeenLastCalledWith([{ id: 'name', desc: false }]);

    fireEvent.contextMenu(nameHeader, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hide column' }));
    expect(view.container.querySelector('[role="columnheader"][data-column-id="name"]')).not.toBeInTheDocument();
  });

  it('passes cell context and actions, copies values, filters, and invokes opt-in row commands', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const onEditRow = vi.fn();
    const onDeleteRows = vi.fn();
    const getCellContextMenuItems = vi.fn(() => [{ label: 'Custom cell action', action: vi.fn() }]);
    const view = render(<DataGrid
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      onEditRow={onEditRow}
      onDeleteRows={onDeleteRows}
      getCellContextMenuItems={getCellContextMenuItems}
      columnVirtualization={false}
    />);
    const nameCell = view.container.querySelector<HTMLElement>('[role="cell"][data-column-id="name"]')!;

    fireEvent.contextMenu(nameCell, { clientX: 30, clientY: 30 });
    expect(screen.getByRole('menuitem', { name: 'Copy cell' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Filter to this value' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Edit row' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete row' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Custom cell action' })).toBeInTheDocument();
    expect(getCellContextMenuItems).toHaveBeenCalledWith(
      expect.objectContaining({ rowId: 'one', columnId: 'name', value: 'Alpha' }),
      expect.objectContaining({ copyCell: expect.any(Function), filterToValue: expect.any(Function) }),
    );

    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy cell' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Alpha'));

    fireEvent.contextMenu(nameCell, { clientX: 30, clientY: 30 });
    const filter = screen.getByRole('button', { name: 'Filter Name' });
    expect(filter).not.toHaveClass('is-active');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Filter to this value' }));
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Beta')).not.toBeInTheDocument();
    expect(filter).toHaveClass('is-active');
    expect(filter).toHaveAccessibleDescription('Filter applied');

    fireEvent.contextMenu(nameCell, { clientX: 30, clientY: 30 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit row' }));
    expect(onEditRow).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'one', columnId: 'name' }));
  });

  it('targets selected rows for copy and delete and opens from Shift+F10', () => {
    const onDeleteRows = vi.fn();
    const view = render(<DataGrid
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      selectionMode="multiple"
      defaultSelectedRowIds={['one', 'two']}
      onDeleteRows={onDeleteRows}
      columnVirtualization={false}
    />);
    const firstRow = view.container.querySelectorAll<HTMLElement>('.data-grid-row-block[role="row"]')[0];
    firstRow.focus();
    fireEvent.keyDown(firstRow, { key: 'F10', shiftKey: true });

    expect(screen.getByRole('menuitem', { name: 'Copy 2 selected rows' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete 2 rows' }));
    expect(onDeleteRows).toHaveBeenCalledWith(rows, expect.objectContaining({ rowId: 'one' }));
    expect(firstRow).toHaveFocus();
  });

  it('provides group expansion commands and application-owned grouping commands', () => {
    const onGroupByColumn = vi.fn();
    const onUngroupColumn = vi.fn();
    const view = render(<DataGrid
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      grouping={{ getPath: (row) => [{ id: row.group, label: row.group }] }}
      onGroupByColumn={onGroupByColumn}
      onUngroupColumn={onUngroupColumn}
      groupedColumnIds={['name']}
      columnVirtualization={false}
    />);

    const nameHeader = view.container.querySelector<HTMLElement>('[role="columnheader"][data-column-id="name"]')!;
    fireEvent.contextMenu(nameHeader, { clientX: 10, clientY: 10 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ungroup column' }));
    expect(onUngroupColumn).toHaveBeenCalledWith(columns[0]);

    const groupButton = screen.getByRole('button', { name: 'A 2' });
    fireEvent.contextMenu(groupButton, { clientX: 10, clientY: 10 });
    expect(screen.getByRole('menuitem', { name: 'Collapse group' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Expand all groups' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Collapse group' }));
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
  });
});
