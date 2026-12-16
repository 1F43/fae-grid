/** Renders summary cells and aligns them with the visible grid columns. */

import { formatDataGridSummary, resolveDataGridSummaries } from '../../data/summary.js';
import type { GridWorkspace } from './workspace.js';

export class GridTotals<T> {
  constructor(private readonly workspace: GridWorkspace<T>) {}

  drawTotals = () => {
    const { model, surface, query, columns } = this.workspace;
    const totals = model.options.summaries?.totalItems;
    if (!totals?.length) {
      surface.footer.remove();
      return;
    }
    surface.footer.setAttribute('aria-label', model.translate('Totals'));
    const records = query.filteredIds.map((id) => model.store.getRow(id)!);
    const values = resolveDataGridSummaries(
      totals,
      records,
      columns.columnById,
      model.options.summaries?.remoteValues,
      undefined,
      model.options.locale,
    );
    surface.footer.replaceChildren();
    for (const track of columns.tracks) {
      const column = track.column;
      if (!column) {
        const spacer = surface.element('data-grid-column-spacer', 'presentation');
        spacer.setAttribute('aria-hidden', 'true');
        surface.footer.append(spacer);
        continue;
      }
      const cell = surface.element(
        'data-grid-summary-cell',
        model.options.semanticRole === 'table' ? 'cell' : 'gridcell',
      );
      columns.decorate(cell, column);
      for (const item of values.filter((value) => value.column.id === column.id)) {
        if (cell.childNodes.length) cell.append(' ');
        const value = surface.doc.createElement('span');
        value.className = 'data-grid-summary-value';
        const label = item.item.renderLabel?.() ?? item.item.label;
        if (label) {
          const title = surface.doc.createElement('span');
          title.className = 'data-grid-summary-label';
          title.append(label);
          value.append(title, ' ');
        }
        const result = surface.doc.createElement('span');
        result.append(formatDataGridSummary(item, records, undefined, model.options.locale) ?? '');
        value.append(result);
        cell.append(value);
      }
      surface.footer.append(cell);
    }
    if (!surface.footer.parentNode) surface.viewport.append(surface.footer);
  };
}
