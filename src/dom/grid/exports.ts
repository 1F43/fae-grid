/** Connects columns, export values, and workspace for exports. */

import type { DataGridExportFormat } from '../../data/columns.js';
import type { GridWorkspace } from './workspace.js';

export class GridExport<T> {
  constructor(private readonly workspace: GridWorkspace<T>) {}

  exportRows = (scope: 'filtered' | 'page' | 'selected' = 'filtered') => {
    const { rows, query, model } = this.workspace;
    const selected = rows.selection(),
      visibleSelected = scope === 'selected' ? query.filteredIds.filter((id) => selected.has(id)) : [];
    const seen = new Set(visibleSelected);
    const ids =
      scope === 'selected'
        ? [
            ...visibleSelected,
            ...model.store.getStructureSnapshot().rowIds.filter((id) => selected.has(id) && !seen.has(id)),
          ]
        : scope === 'page'
          ? query.pageIds
          : query.filteredIds;
    return ids.map((id) => model.store.getRow(id)!);
  };

  exportFile = async (format: DataGridExportFormat) => {
    const { model, columns: columnModel, surface } = this.workspace;
    const settings = model.options.exportOptions;
    const exporter = settings?.exporters?.[format];
    if (!exporter)
      throw new Error(`Configure exportOptions.exporters.${format} to enable this export.`);
    const columns = columnModel.displayColumns.filter((column) => column.exportable !== false);
    return exporter({
      ...settings,
      fileName: settings?.fileName ?? 'grid',
      columns,
      rows: this.exportRows(settings?.scope),
      t: model.translate,
      locale: model.options.locale,
      writeClipboardText: (text) => surface.win.navigator.clipboard.writeText(text),
    });
  };
}
