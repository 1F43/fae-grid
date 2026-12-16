/** Manages visibility for row surface. */

import { createAccordionToggle } from '@fae-suite/ui/accordion-toggle';
import { attachTooltip } from '@fae-suite/ui/tooltip';
import type { Translator } from '@fae-suite/ui';
export interface RowCell<C> {
  key: string;
  id?: string;
  ariaIndex?: number;
  track?: number;
  fixed?: 'left' | 'right';
  offset?: string;
  className?: string;
  wrap?: number;
  overflowTooltip?: boolean;
  text?: string;
  context?: C;
  mount?: (host: HTMLElement, context: C) => { update(context: C): void; dispose(): void };
  first?: boolean;
}
export interface RowSurfaceOptions<C> {
  cells: readonly RowCell<C>[];
  selected: boolean;
  clickable: boolean;
  className?: string;
  role: 'cell' | 'gridcell';
  fixedHeight?: number;
  minimum?: number;
  simple?: boolean;
  canExpand: boolean;
  expanded: boolean;
  toggle(): void;
  t: Translator;
  nativeTooltips?: boolean;
}
export function createRowSurface<C>(root: HTMLElement) {
  const doc = root.ownerDocument;
  type Cell = {
    el: HTMLElement;
    factory: RowCell<C>['mount'];
    view?: ReturnType<NonNullable<RowCell<C>['mount']>>;
    text?: Text;
    tip?: ReturnType<typeof attachTooltip>;
  };
  const cells = new Map<string, Cell>();
  const expander = doc.createElement('span');
  expander.style.display = 'contents';
  let toggle: ReturnType<typeof createAccordionToggle> | undefined;
  function remove(cell: Cell) {
    cell.view?.dispose();
    cell.tip?.dispose();
    cell.el.remove();
  }
  function update(settings: RowSurfaceOptions<C>) {
    root.className = [
      'data-grid-row',
      settings.clickable && 'is-clickable',
      settings.selected && 'is-selected',
      settings.className,
    ]
      .filter(Boolean)
      .join(' ');
    root.style.height = settings.fixedHeight !== undefined ? settings.fixedHeight + 'px' : '';
    root.style.minHeight = settings.minimum !== undefined ? settings.minimum + 'px' : '';
    if (settings.simple) root.dataset.autoMeasure = 'row';
    else delete root.dataset.autoMeasure;
    const keep = new Set<string>();
    settings.cells.forEach((spec, index) => {
      keep.add(spec.key);
      let cell = cells.get(spec.key);
      if (cell && cell.factory !== spec.mount) {
        remove(cell);
        cells.delete(spec.key);
        cell = undefined;
      }
      if (!cell) {
        cell = { el: doc.createElement('div'), factory: spec.mount };
        cells.set(spec.key, cell);
      }
      const el = cell.el;
      if (root.children[index] !== el) root.insertBefore(el, root.children[index] ?? null);
      if (!spec.id) {
        el.className = 'data-grid-column-spacer';
        el.setAttribute('aria-hidden', 'true');
        return;
      }
      el.dataset.columnId = spec.id;
      el.setAttribute('role', settings.role);
      if (spec.ariaIndex !== undefined) el.setAttribute('aria-colindex', String(spec.ariaIndex));
      else el.removeAttribute('aria-colindex');
      const wrapLines = spec.wrap ?? 1;
      el.className = [
        'data-grid-cell',
        spec.className,
        wrapLines > 1 && 'is-wrapped',
        spec.fixed && 'is-fixed-' + spec.fixed,
      ]
        .filter(Boolean)
        .join(' ');
      el.style.gridColumnStart = spec.track !== undefined ? String(spec.track) : '';
      if (spec.fixed) el.style.setProperty('--data-grid-fixed-offset', spec.offset ?? '0px');
      else el.style.removeProperty('--data-grid-fixed-offset');
      if (wrapLines > 1) el.style.setProperty('--data-grid-wrap-lines', String(wrapLines));
      else el.style.removeProperty('--data-grid-wrap-lines');
      if (spec.overflowTooltip) el.dataset.tooltipOverflow = 'true';
      else delete el.dataset.tooltipOverflow;
      if (settings.nativeTooltips && spec.overflowTooltip) {
        cell.tip ??= attachTooltip(el, () =>
          el.scrollWidth > el.clientWidth + 1 ||
          el.scrollHeight > el.clientHeight + 1 ||
          Array.from(el.children).some(
            (child) => child.scrollWidth > child.clientWidth + 1 || child.scrollHeight > child.clientHeight + 1,
          )
            ? (el.textContent ?? undefined)
            : undefined,
        );
      } else {
        cell.tip?.dispose();
        cell.tip = undefined;
      }
      if (spec.mount) {
        if (cell.view) cell.view.update(spec.context!);
        else cell.view = spec.mount(el, spec.context!);
      } else {
        const text = spec.text ?? '';
        cell.text ??= doc.createTextNode(text);
        if (cell.text.data !== text) cell.text.data = text;
        const parent = cell.text.parentElement;
        if (wrapLines > 1 && (!parent || parent === el)) {
          const label = doc.createElement('span');
          label.append(cell.text);
          el.append(label);
        } else if (wrapLines <= 1 && parent !== el) {
          el.append(cell.text);
          parent?.remove();
        }
      }
      if (spec.first && settings.canExpand) {
        if (expander.parentNode !== el) el.prepend(expander);
        const options = {
          className: 'data-grid-master-expand',
          active: settings.expanded,
          label: settings.t(settings.expanded ? 'Collapse details' : 'Expand details'),
          onClick: (event: MouseEvent) => {
            event.stopPropagation();
            settings.toggle();
          },
        };
        if (toggle) toggle.update(options);
        else toggle = createAccordionToggle(expander, options);
      }
    });
    if (!settings.canExpand || !settings.cells.some((c) => c.first)) {
      toggle?.dispose();
      toggle = undefined;
      expander.remove();
    }
    for (const [key, cell] of cells)
      if (!keep.has(key)) {
        remove(cell);
        cells.delete(key);
      }
  }
  return {
    update,
    dispose() {
      toggle?.dispose();
      expander.remove();
      for (const cell of cells.values()) remove(cell);
      cells.clear();
    },
  };
}
