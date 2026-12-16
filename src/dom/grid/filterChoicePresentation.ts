/** Prepares available filter choices and their current selection state for the grid menu. */

import { cellText } from '../../data/cellText.js';
import { getFilterValue, type DataGridFilterIndex, type DataGridFilterOption } from '../../data/filterIndex.js';
import type { GridColumn } from './gridTypes.js';
import type { GridWorkspace } from './workspace.js';

export function presentFilterChoices<T>(
  workspace: GridWorkspace<T>,
  col: GridColumn<T>,
  index: DataGridFilterIndex<T>,
  choices: readonly DataGridFilterOption<T>[],
) {
  const { surface, model, filters, rows } = workspace;
  const full = Array.from(surface.body.querySelectorAll<HTMLElement>('[data-column-id]'))
    .find((el) => el.dataset.columnId === col.id)
    ?.querySelector<HTMLElement>('.data-grid-adaptive-date-time > .is-full');
  const compact = !!full && surface.win.getComputedStyle(full).display === 'none';
  const byRaw = new Map<string, { row: T; id: string }>();
  if (filters.activeFilterSource && choices.length)
    for (const id of model.store.getStructureSnapshot().rowIds) {
      const row = model.store.getRow(id)!,
        v = getFilterValue((col.filterValue ?? col.accessor)(row));
      if (v) {
        if (!byRaw.has(v.key)) byRaw.set(v.key, { row, id });
        if (!byRaw.has(v.label)) byRaw.set(v.label, { row, id });
      }
    }
  return choices.map((choice) => {
    const match =
      byRaw.get(
        Object.prototype.hasOwnProperty.call(choice, 'value')
          ? (getFilterValue(choice.value)?.key ?? '')
          : choice.key,
      ) ?? byRaw.get(choice.label);
    const representative = choice.row ?? match?.row ?? index.representative(choice.key, [], model.store);
    const id =
      representative === undefined
        ? undefined
        : (match?.id ?? index.representativeId(choice.key) ?? model.options.getRowId?.(representative));
    const row = id !== undefined ? (model.store.getRow(id) ?? representative) : representative;
    if (row !== undefined && id !== undefined) {
      const value = col.accessor(row),
        ctx = {
          row,
          rowId: id,
          column: col,
          value,
          isExpanded: rows.expandedRows().has(id),
          toggleExpanded: () => rows.toggleRow(row, id),
        };
      const formatted = col.editor
        ? (col.editor.format?.(value, ctx) ?? String(value ?? ''))
        : col.renderFilterValue?.(ctx, compact);
      const plain = cellText(
        col.dataType,
        value,
        model.options.locale ?? 'en',
        model.numbers,
        col.adaptiveDateTime,
      );
      const content = formatted ?? (compact ? plain.compact : undefined) ?? plain.full;
      return {
        ...choice,
        label:
          col.filterLabel?.(ctx) ??
          (typeof content === 'string' ? content : content.textContent) ??
          choice.label,
        content: content || choice.label,
      };
    }
    if (col.mountCell || col.editor || col.filterLabel) return choice;
    const value = Object.prototype.hasOwnProperty.call(choice, 'value')
      ? choice.value
      : col.dataType === 'number' && choice.label.trim() && Number.isFinite(Number(choice.label))
        ? Number(choice.label)
        : choice.label;
    const text = cellText(
      col.dataType,
      value,
      model.options.locale ?? 'en',
      model.numbers,
      col.adaptiveDateTime,
    );
    return { ...choice, label: (compact ? text.compact : undefined) ?? text.full ?? choice.label };
  });
}
