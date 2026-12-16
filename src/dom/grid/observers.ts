/** Manages scroll updates for observers. */

import type { GridWorkspace } from './workspace.js';

export class GridObservers<T> {
  constructor(private readonly workspace: GridWorkspace<T>) {
    this.horizontalOffset = workspace.surface.viewport.scrollLeft;
    this.fontKey = workspace.surface.win.getComputedStyle(workspace.surface.grid).fontSize;
  }

  horizontalOffset;
  horizontalFrame: number | undefined;

  readonly redrawColumns = () => {
    if (this.workspace.header.drawHeader()) {
      this.workspace.rows.paintRows();
      this.workspace.totals.drawTotals();
      this.workspace.model.options.onContentChange?.();
    }
  };

  columnObserver?: ResizeObserver;
  fontKey;

  fontObserver?: MutationObserver;

  connect() {
    this.workspace.surface.viewport.addEventListener(
      'scroll',
      () => {
        if (this.workspace.surface.viewport.scrollLeft !== this.horizontalOffset) {
          this.horizontalOffset = this.workspace.surface.viewport.scrollLeft;
          if (this.horizontalFrame === undefined)
            this.horizontalFrame = this.workspace.surface.win.requestAnimationFrame(() => {
              this.horizontalFrame = undefined;
              this.redrawColumns();
            });
        }
      },
      { passive: true, signal: this.workspace.pages.pageEvents.signal },
    );
    this.columnObserver =
      this.workspace.surface.win.ResizeObserver &&
      new this.workspace.surface.win.ResizeObserver(this.redrawColumns);
    this.columnObserver?.observe(this.workspace.surface.viewport);
    this.fontObserver =
      this.workspace.surface.win.MutationObserver &&
      new this.workspace.surface.win.MutationObserver(() => {
        const next = this.workspace.surface.win.getComputedStyle(this.workspace.surface.grid).fontSize;
        if (next !== this.fontKey) {
          this.fontKey = next;
          this.workspace.columns.sourceColumns = undefined;
          this.redrawColumns();
        }
      });
    for (let el: HTMLElement | null = this.workspace.surface.grid; el; el = el.parentElement)
      this.fontObserver?.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'data-font-size'] });
  }

  dispose() {
    this.fontObserver?.disconnect();
    this.columnObserver?.disconnect();
    if (this.horizontalFrame !== undefined) this.workspace.surface.win.cancelAnimationFrame(this.horizontalFrame);
  }
}
