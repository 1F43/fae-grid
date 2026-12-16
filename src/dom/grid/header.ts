/** Connects column header, cell text, and layout for header. */

import { attachColumnGrip, attachColumnMenu, createColumnHeader, nextSortDirection, setColumnFilterActive } from './columnHeader.js';
import { cellText } from '../../data/cellText.js';
import { sizingFromLayout } from '../../data/layout.js';
import { createHeaderMeasurer, layoutColumns, windowColumns, type RenderColumn } from '../columnLayout.js';
import type { GridColumn } from './gridTypes.js';
import { appendColumnFilter } from './headerFilter.js';
import type { GridWorkspace } from './workspace.js';

type HeaderCell<T> = ReturnType<typeof createColumnHeader> & {
  column: GridColumn<T>;
  title: string | Node;
  filter?: HTMLButtonElement;
  grip?: HTMLElement;
};

type HeaderTrack<T> = HeaderCell<T> | { cell: HTMLElement };

function hasSameControls<T>(previous: GridColumn<T>, next: GridColumn<T>) {
  return previous.header === next.header && previous.headerClassName === next.headerClassName &&
    !!previous.sortable === !!next.sortable && (previous.filterable !== false) === (next.filterable !== false) &&
    !!previous.movable === !!next.movable;
}

export class GridHeader<T> {
  private readonly measureHeaderLabel;
  private views = new Map<string, HeaderTrack<T>>();
  constructor(private readonly workspace: GridWorkspace<T>) {
    this.measureHeaderLabel = createHeaderMeasurer(workspace.surface.doc);
  }

  updateFilterButtons = () => {
    const { filters, model } = this.workspace;
    const active = filters.activeColumns();
    for (const view of this.views.values()) {
      if ('column' in view && view.filter) {
        setColumnFilterActive(view.filter, active.has(view.column.id) ? model.translate('Filter applied') : undefined);
      }
    }
  };

  private measureColumns(width: number, virtual: boolean) {
    const { columns, surface, model } = this.workspace;
    columns.sourceColumns = model.options.columns;
    columns.geometryWidth = width;
    surface.grid.style.setProperty('--grid-viewport-width', width ? width + 'px' : '100%');
    columns.columnById = new Map(columns.sourceColumns.map((col) => [col.id, col]));
    if (columns.columnById.size !== columns.sourceColumns.length) throw new Error('DataGrid column IDs must be unique.');
    const indexes = new Map((columns.layout.columnOrder ?? []).map((id, i) => [id, i]));
    const hidden = new Set(columns.hiddenIds()),
      widths = sizingFromLayout(columns.layout.columnWidths);
    const ordered = columns.sourceColumns
      .filter((col) => !hidden.has(col.id) && (!width || width >= (col.hideBelowWidth ?? 0)))
      .map((col) => ({
        ...col,
        size: widths[col.id] ?? col.size,
        fixedPosition:
          model.options.columnFixing === false
            ? undefined
            : columns.layout.fixedColumns
              ? columns.layout.fixedColumns[col.id]
              : col.fixedPosition,
      }))
      .sort((a, b) => (indexes.get(a.id) ?? Infinity) - (indexes.get(b.id) ?? Infinity));
    const fixed = Object.fromEntries(
      ordered.flatMap((col) => (col.fixedPosition ? [[col.id, col.fixedPosition]] : [])),
    );
    const style = surface.win.getComputedStyle(surface.grid),
      fontSize = parseFloat(style.fontSize) || 13,
      font = style.font || fontSize + 'px sans-serif';
    const sample = model.store.getStructureSnapshot().rowIds.slice(0, 32);
    const measure = (text: string) =>
      this.measureHeaderLabel(text.slice(0, 128), font) ?? text.slice(0, 128).length * fontSize * 0.55;
    const base = new Map(
      ordered.map((col) => {
        let size = col.size;
        if (size === undefined) {
          size = Math.min(6 * fontSize, measure(col.header) + (col.filterable === false ? 12 : 30) + 13);
          for (const id of sample) {
            const value = col.accessor(model.store.getRow(id)!),
              text = cellText(
                col.dataType,
                value,
                model.options.locale ?? 'en',
                model.numbers,
                col.adaptiveDateTime,
              );
            size = Math.max(size, measure(text.compact ?? text.full) + 16);
          }
          size = Math.min(size, 24 * fontSize);
        }
        return [col.id, Math.max(0, col.minSize ?? 0, size)];
      }),
    );
    columns.geometry = layoutColumns(ordered, base, fixed, {
      viewportWidth: width,
      columnFixingEnabled: true,
      columnVirtualizationEnabled: virtual,
      fitColumnsToWidth: !!model.options.fitColumnsToWidth,
      font: style.font,
      fontSize: parseFloat(style.fontSize) || 13,
      measureHeaderLabel: this.measureHeaderLabel,
    });
    columns.displayColumns = columns.geometry.orderedColumns;
    columns.pins.clear();
    columns.positions.clear();
    columns.displayColumns.forEach((col, i) => {
      columns.positions.set(col.id, i + 1);
      columns.pins.set(
        col.id,
        columns.geometry!.leftOffsets.get(col.id) ?? columns.geometry!.rightOffsets.get(col.id) ?? 0,
      );
    });

    surface.grid.style.setProperty(
      '--data-grid-total-width',
      Math.max(width, columns.geometry.totalGridWidth) + 'px',
    );
    surface.grid.setAttribute('aria-colcount', String(columns.displayColumns.length));
  }

  drawHeader = () => {
    const { columns, surface, model, filters } = this.workspace;
    if (columns.resize.active) return false;
    const sorting = columns.allSorts();
    const nextKey = JSON.stringify(sorting);
    const width = surface.viewport.clientWidth;
    const virtual = model.options.columnVirtualization !== false;
    const recalculate =
      model.options.columns !== columns.sourceColumns || columns.geometryWidth !== width || !columns.geometry;
    if (recalculate) this.measureColumns(width, virtual);
    const overscan =
      typeof model.options.columnVirtualization === 'object'
        ? Math.max(0, model.options.columnVirtualization.overscan ?? 2)
        : 2;
    const window = windowColumns(columns.geometry!, width, surface.viewport.scrollLeft, virtual, overscan);
    const active = surface.body.contains(surface.doc.activeElement)
      ? surface.doc.activeElement?.closest<HTMLElement>('[data-column-id]')?.dataset.columnId
      : undefined;
    const visibleTracks: RenderColumn<GridColumn<T>>[] = window.renderColumns.flatMap((track) => {
      if (!active || !track.spacerColumnIds?.includes(active)) return [track];
      const split = track.spacerColumnIds.indexOf(active),
        ids = track.spacerColumnIds;
      const spacer = (keys: readonly string[], side: string): RenderColumn<GridColumn<T>>[] =>
        keys.length
          ? [
              {
                key: track.key + side,
                spacerColumnIds: keys,
                width: keys.reduce((n, id) => n + columns.geometry!.widthsById.get(id)!, 0),
              },
            ]
          : [];
      return [
        ...spacer(ids.slice(0, split), 'before'),
        {
          key: 'column:' + active,
          column: columns.displayColumns[columns.positions.get(active)! - 1],
          width: columns.geometry!.widthsById.get(active)!,
        },
        ...spacer(ids.slice(split + 1), 'after'),
      ];
    });
    const key = JSON.stringify(visibleTracks.map((track) => track.key));
    if (!recalculate && columns.sortKey === nextKey && key === columns.windowKey) return false;
    columns.tracks = visibleTracks;
    columns.sortKey = nextKey;
    columns.windowKey = key;
    surface.grid.style.setProperty(
      '--data-grid-template-columns',
      columns.tracks.map((track) => track.width + 'px').join(' '),
    );
    const focused = surface.header.contains(surface.doc.activeElement)
      ? surface.doc.activeElement as HTMLElement
      : undefined;
    const nextViews = new Map<string, HeaderTrack<T>>();
    for (const track of columns.tracks) {
      const column = track.column;
      const previous = this.views.get(track.key);
      if (!column) {
        if (previous) {
          nextViews.set(track.key, previous);
          continue;
        }
        const spacer = surface.element('data-grid-column-spacer', 'presentation');
        spacer.setAttribute('aria-hidden', 'true');
        nextViews.set(track.key, { cell: spacer });
        continue;
      }
      const title = column.renderHeader?.() ?? column.header;
      const view = previous && 'column' in previous && hasSameControls(previous.column, column)
        ? previous
        : this.createCell(column, title);
      if (view.title !== title ||
        (typeof title !== 'string' && title.nodeType === title.DOCUMENT_FRAGMENT_NODE && title.hasChildNodes())) {
        view.label.replaceChildren(title);
        view.title = title;
      }
      view.column = column;
      columns.decorate(view.cell, column);
      const position = columns.positions.get(column.id)!;
      const followingColumns = columns.displayColumns.length - position;
      this.updateGrip(view, columns.displayColumns[position]);
      // Keep a collapsed frozen column's grip above the next header.
      view.cell.style.setProperty('--data-grid-fixed-header-layer', column.fixedPosition ? String(7 + followingColumns) : '');
      view.cell.classList.toggle('has-separator', followingColumns > 0);
      view.cell.toggleAttribute('data-chooser-reveal', column.id === this.workspace.headerMenu.revealedColumn);
      if (column.sortable) view.setSort(sorting.find((sort) => sort.id === column.id)?.desc);
      view.filter?.setAttribute('aria-label', model.translate('Filter {column}', { column: column.header }));
      view.grip?.setAttribute('aria-label', model.translate('Resize {column}', { column: column.header }));
      nextViews.set(track.key, view);
    }
    for (const [track, previous] of this.views) {
      if (nextViews.get(track) === previous) continue;
      if ('column' in previous && previous.column.id === filters.filterColumnId) filters.closeFilter();
      previous.cell.remove();
    }
    let position = surface.header.firstElementChild;
    for (const { cell } of nextViews.values()) {
      if (cell !== position) surface.header.insertBefore(cell, position);
      position = cell.nextElementSibling;
    }
    this.views = nextViews;
    if (focused && focused !== surface.doc.activeElement) {
      if (surface.header.contains(focused)) focused.focus({ preventScroll: true });
      else if (focused.dataset.columnId) {
        nextViews.get('column:' + focused.dataset.columnId)?.cell.querySelector('button')?.focus({ preventScroll: true });
      }
    }
    this.updateFilterButtons();
    return true;
  };

  private createCell(column: GridColumn<T>, title: string | Node): HeaderCell<T> {
    const { columns, surface, model, headerMenu } = this.workspace;
    const view: HeaderCell<T> = { ...createColumnHeader(surface.doc, title, column.sortable), column, title };
    const { cell, content } = view;
    const { id } = column;
    if (column.headerClassName) cell.className += ' ' + column.headerClassName;
    attachColumnMenu(cell, (event) => headerMenu.openHeaderMenu(event, view.column, cell));
    if (column.sortable) {
      const button = content as HTMLButtonElement;
      button.dataset.columnId = id;
      button.onclick = (event) => {
        const old = columns.allSorts().find((sort) => sort.id === id);
        const firstRow = model.store.getStructureSnapshot().rowIds[0];
        const sample = firstRow === undefined ? undefined : view.column.accessor(model.store.getRow(firstRow)!);
        const firstDesc = model.options.semanticRole !== undefined &&
          (view.column.dataType === 'number' || typeof sample === 'number');
        const desc = nextSortDirection(old?.desc, firstDesc);
        columns.setSort(desc === undefined ? undefined : { id, desc }, event.shiftKey, id);
      };
    }
    if (column.filterable !== false) view.filter = appendColumnFilter(this.workspace, column, cell);
    if (column.movable) {
      cell.draggable = true;
      cell.ondragstart = (event) => event.dataTransfer?.setData('application/x-ui-column', id);
      cell.ondragover = (event) => {
        if (event.dataTransfer?.types.includes('application/x-ui-column')) event.preventDefault();
      };
      cell.ondrop = (event) => {
        const moved = event.dataTransfer?.getData('application/x-ui-column');
        if (!moved || moved === id || !columns.columnById.get(moved)?.movable) return;
        event.preventDefault();
        const order = columns.displayColumns.map((c) => c.id).filter((key) => key !== moved);
        order.splice(order.indexOf(id), 0, moved);
        columns.changeColumns({ columnOrder: order });
      };
    }
    return view;
  }

  private updateGrip(view: HeaderCell<T>, neighbour: GridColumn<T> | undefined) {
    if (!view.column.resizable || !neighbour || neighbour.resizable === false) {
      view.grip?.remove();
      view.grip = undefined;
    } else if (!view.grip) {
      const { columns, surface } = this.workspace;
      const { id } = view.column;
      const apply = (widths: Record<string, number> | undefined) => {
        if (widths) columns.changeColumns({ columnWidths: { ...columns.layout.columnWidths, ...widths } });
      };
      const nudge = (delta: number) =>
        apply(columns.resize.nudge(columns.displayColumns, columns.geometry!.widthsById, id, delta));
      view.grip = attachColumnGrip(view.cell, '', nudge, (grip, event) => {
        const next = columns.displayColumns[columns.positions.get(id)!];
        const fixed = view.column.fixedPosition;
        const movingPin = fixed && fixed === next?.fixedPosition ? (fixed === 'left' ? next.id : id) : undefined;
        const property = movingPin === undefined ? undefined : columns.pinProperty(movingPin);
        const startingOffset = movingPin === undefined ? 0 : columns.pins.get(movingPin) ?? 0;
        columns.resize.begin(grip, event, id, {
          visibleColumns: columns.displayColumns,
          widthsById: columns.geometry!.widthsById,
          renderColumns: columns.tracks,
          templateColumns: surface.grid.style.getPropertyValue('--data-grid-template-columns'),
          onPreview: property ? (delta) => {
            if (delta === undefined) surface.grid.style.removeProperty(property);
            else surface.grid.style.setProperty(property, `${startingOffset + (fixed === 'left' ? delta : -delta)}px`);
          } : undefined,
          complete: (widths) => {
            if (widths) apply(widths);
            else this.workspace.observers.redrawColumns();
          },
        });
      });
    }
  }
}
