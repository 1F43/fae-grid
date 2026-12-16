/** Connects cell text, inline editor, and grid types for cells. */

import { attachTooltip } from '@fae-suite/ui/tooltip';
import { cellText } from '../../data/cellText.js';
import { attachInlineEditor } from '../inlineEditor.js';
import type { GridCellState, GridColumn, MountedCell } from './gridTypes.js';
import type { GridWorkspace } from './workspace.js';

export class GridCells<T> {
  constructor(private readonly workspace: GridWorkspace<T>) {}

  mountEditor = (host: HTMLElement, state: GridCellState<T>): MountedCell<T> => {
    const { surface, model } = this.workspace;
    const field = surface.doc.createElement('input');
    host.append(field);
    const view = attachInlineEditor(field, { editor: state.column.editor!, context: state, t: model.translate, locale: model.options.locale });
    return {
      update(next) {
        view.update({ editor: next.column.editor!, context: next, t: model.translate, locale: model.options.locale });
      },
      dispose() {
        view.dispose();
        field.remove();
      },
    };
  };

  mountAdaptive = (host: HTMLElement, initial: GridCellState<T>): MountedCell<T> => {
    const { surface, model } = this.workspace;
    const box = surface.doc.createElement('div'),
      compact = surface.doc.createElement('div');
    box.className = 'data-grid-adaptive-date-time';
    compact.className = 'is-compact';
    box.append(compact);
    host.append(box);
    let text = '',
      full: HTMLDivElement | undefined,
      custom: MountedCell<T> | undefined,
      factory: GridColumn<T>['mountCell'];
    const tip = attachTooltip(box, () => text);
    function update(next: GridCellState<T>) {
      const formatted = cellText('datetime', next.value, model.options.locale ?? 'en', model.numbers);
      text = formatted.full;
      compact.textContent = formatted.compact ?? text;
      if (!full || factory !== next.column.mountCell) {
        custom?.dispose();
        // A framework renderer can finish unmounting after dispose. Leave its children intact.
        full?.remove();
        full = surface.doc.createElement('div');
        full.className = 'is-full';
        box.prepend(full);
        factory = next.column.mountCell;
        custom = factory?.(full, next);
      } else if (custom) custom.update(next);
      if (!custom) full.textContent = text;
    }
    update(initial);
    return {
      update,
      dispose() {
        tip.dispose();
        custom?.dispose();
        box.remove();
      },
    };
  };
}
