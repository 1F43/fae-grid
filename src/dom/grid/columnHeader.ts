/** Provides header row, next sort direction, and column menu for column header. */

import { createIcon } from '@fae-suite/ui/icon';

export function createHeaderRow(doc: Document) {
  const row = doc.createElement('div');
  row.className = 'data-grid-header data-grid-table-header';
  row.setAttribute('role', 'row');
  row.setAttribute('aria-rowindex', '1');
  return row;
}

export function createColumnHeader(doc: Document, title: string | Node, sortable = false) {
  const cell = doc.createElement('div');
  cell.className = 'data-grid-header-cell data-grid-table-heading';
  cell.setAttribute('role', 'columnheader');
  const content = doc.createElement(sortable ? 'button' : 'div');
  content.className = 'data-grid-table-heading-content';
  const label = doc.createElement('span');
  label.className = 'data-grid-header-label';
  label.append(title);
  content.append(label);
  cell.append(content);
  if (sortable) {
    const button = content as HTMLButtonElement;
    button.type = 'button';
    button.classList.add('data-grid-header-button');
    cell.setAttribute('aria-sort', 'none');
  }
  let indicator: HTMLElement | undefined;
  let sortDirection: boolean | undefined;
  function setSort(desc: boolean | undefined) {
    if (desc === sortDirection) return;
    sortDirection = desc;
    cell.setAttribute('aria-sort', desc === undefined ? 'none' : desc ? 'descending' : 'ascending');
    indicator?.remove();
    indicator = undefined;
    if (desc === undefined) return;
    indicator = doc.createElement('span');
    indicator.className = 'data-grid-sort-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    createIcon(indicator, { name: desc ? 'ChevronDownIcon' : 'ChevronUpIcon' });
    content.append(indicator);
  }
  return { cell, label, content, setSort };
}

export function nextSortDirection(current: boolean | undefined, first = false) {
  if (current === undefined) return first;
  return current === first ? !first : undefined;
}

export function attachColumnMenu(cell: HTMLElement, open: (event: MouseEvent | KeyboardEvent) => void) {
  cell.oncontextmenu = open;
  cell.onkeydown = (event) => {
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) open(event);
  };
}

export function attachColumnFilter(cell: HTMLElement, label: string, open: (button: HTMLButtonElement) => void) {
  const button = cell.ownerDocument.createElement('button');
  button.type = 'button';
  button.className = 'data-grid-filter-button';
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-haspopup', 'dialog');
  createIcon(button, { name: 'FilterIcon' });
  button.onclick = () => open(button);
  cell.classList.add('is-filterable');
  cell.append(button);
  return button;
}

export function setColumnFilterActive(button: HTMLButtonElement, description: string | undefined) {
  button.classList.toggle('is-active', description !== undefined);
  if (description === undefined) button.removeAttribute('aria-description');
  else if (description !== button.getAttribute('aria-description')) button.setAttribute('aria-description', description);
}

export function attachColumnGrip(
  cell: HTMLElement,
  label: string,
  resize: (delta: number) => void,
  begin: (grip: HTMLElement, event: PointerEvent) => void,
) {
  const grip = cell.ownerDocument.createElement('span');
  grip.className = 'data-grid-resize-handle';
  grip.tabIndex = 0;
  grip.setAttribute('role', 'separator');
  grip.setAttribute('aria-orientation', 'vertical');
  grip.setAttribute('aria-label', label);
  grip.onkeydown = event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    resize(event.key === 'ArrowLeft' ? -8 : 8);
  };
  grip.onpointerdown = event => begin(grip, event);
  cell.append(grip);
  return grip;
}

