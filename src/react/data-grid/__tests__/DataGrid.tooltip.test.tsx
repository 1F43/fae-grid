/** Checks that data grid tooltip shows the styled component tooltip only for overflowing cell content. */

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataGrid } from '../DataGrid';
import type { DataGridColumn } from '../DataGrid.types';


interface Row {
  id: string;
  description: string;
  status: string;
}

const row: Row = {
  id: 'row-1',
  description: 'A complete description that does not fit in the cell',
  status: 'Ready',
};

const columns: DataGridColumn<Row>[] = [
  { id: 'description', header: 'Description', accessor: (item) => item.description },
  { id: 'status', header: 'Status', accessor: (item) => item.status },
];

function setDimensions(element: HTMLElement, clientWidth: number, scrollWidth: number) {
  Object.defineProperties(element, {
    clientWidth: { configurable: true, value: clientWidth },
    scrollWidth: { configurable: true, value: scrollWidth },
    clientHeight: { configurable: true, value: 18 },
    scrollHeight: { configurable: true, value: 18 },
  });
}

describe('DataGrid tooltips', () => {
  it('shows the styled component tooltip only for overflowing cell content', async () => {
    const view = render(<DataGrid
      columns={columns}
      rows={[row]}
      getRowId={(item) => item.id}
      columnVirtualization={false}
    />);
    const description = view.container.querySelector<HTMLElement>('[role="cell"][data-column-id="description"]')!;
    const status = view.container.querySelector<HTMLElement>('[role="cell"][data-column-id="status"]')!;
    setDimensions(description, 80, 240);
    setDimensions(status, 80, 80);

    fireEvent.mouseOver(description);
    await waitFor(() => expect(document.body.querySelector('.app-tooltip-content')).toHaveTextContent(row.description));
    expect(description).not.toHaveAttribute('title');

    fireEvent.mouseOut(description);
    await waitFor(() => expect(document.body.querySelector('.app-tooltip-content')).not.toBeInTheDocument());

    fireEvent.mouseOver(status);
    expect(document.body.querySelector('.app-tooltip-content')).not.toBeInTheDocument();
    expect(status).not.toHaveAttribute('title');
  });

  it('detects overflow inside a custom cell renderer without adding a title', async () => {
    const customColumns: DataGridColumn<Row>[] = [{
      id: 'description',
      header: 'Description',
      accessor: (item) => item.description,
      cell: ({ value }) => <span className="custom-cell-content">{String(value)}</span>,
    }];
    const view = render(<DataGrid
      columns={customColumns}
      rows={[row]}
      getRowId={(item) => item.id}
      columnVirtualization={false}
    />);
    const cell = view.container.querySelector<HTMLElement>('[role="cell"]')!;
    const content = cell.querySelector<HTMLElement>('.custom-cell-content')!;
    setDimensions(cell, 120, 120);
    setDimensions(content, 100, 220);

    fireEvent.focus(cell);
    await waitFor(() => expect(document.body.querySelector('.app-tooltip-content')).toHaveTextContent(row.description));
    expect(cell).not.toHaveAttribute('title');
  });
});
