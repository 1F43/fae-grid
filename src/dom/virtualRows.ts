/** Manages scroll updates and keyboard navigation for virtual rows. */

import { measureAutoDataGridRow } from './measureRow.js';
import { RowOffsets } from './rowOffsets.js';
export interface VirtualRow {
  element: HTMLElement;
  update(index: number): void;
  dispose?(): void;
}

export function createVirtualRows(
  viewport: HTMLElement,
  content: HTMLElement,
  mount: (key: string) => VirtualRow,
  initialHeight = 0,
  canMeasure: (key: string) => boolean = () => true,
  navigable: (key: string) => boolean = () => true,
  onWindowChange?: () => void,
) {
  const doc = viewport.ownerDocument;
  const mounted = new Map<string, VirtualRow>();
  let keys: readonly string[] = [];
  let indices = new Map<string, number>();
  let rowHeight = 32;
  let viewportHeight = viewport.clientHeight;
  let overscan = 8;
  const rendered = new Map<string, number>();
  let revision = 0;
  const heights = new Map<string, number>();
  let offsets: RowOffsets | undefined;
  let estimate: ((key: string) => number) | undefined;
  const estimated = (key: string) => estimate?.(key) ?? rowHeight;
  const offset = (i: number) => offsets ? offsets.top(i) : i * rowHeight;
  const at = (pixel: number) => offsets ? offsets.at(pixel) : Math.floor(pixel / rowHeight);
  let lastFirst = -1, lastEnd = -1;
  function renderWindow(reason: 'viewport' | 'measure' | 'set') {
    let changed = false;
    const top = Math.max(0, viewport.scrollTop);
    const start = at(top);
    const first = Math.max(0, start - overscan);
    const end = Math.min(
      keys.length,
      viewportHeight || !initialHeight
        ? at(top + viewportHeight) + 1 + overscan
        : start + 20,
    );
    if (reason === 'viewport' && first === lastFirst && end === lastEnd && mounted.size === end - first) return;
    lastFirst = first;
    lastEnd = end;
    const wanted = keys.slice(first, end);
    for (const [key, row] of mounted) {
      const index = indices.get(key);
      if (index !== undefined) {
        if (index >= first && index < end) continue;
        if (row.element.contains(doc.activeElement)) {
          if (index < first) wanted.unshift(key);
          else wanted.push(key);
          continue;
        }
      }
      sizes?.unobserve(row.element);
      row.dispose?.();
      row.element.remove();
      changed = true;
      mounted.delete(key);
      rendered.delete(key);
    }
    let position = 0;
    for (const key of wanted) {
      const index = indices.get(key)!;
      let row = mounted.get(key);
      if (!row) {
        changed = true;
        row = mount(key);
        mounted.set(key, row);
        content.append(row.element);
        if (offsets && canMeasure(key)) sizes?.observe(row.element);
      }
      const current = content.children[position++];
      if (current && current !== row.element && row.element.contains(doc.activeElement)) {
        // Move siblings around the focused editor to avoid blurring it during a sort.
        const after = row.element.nextSibling;
        let sibling = current;
        while (sibling !== row.element) {
          const next = sibling.nextElementSibling!;
          content.insertBefore(sibling, after);
          sibling = next;
        }
      } else if (current !== row.element) content.insertBefore(row.element, current ?? null);
      if (reason !== 'viewport' || !rendered.has(key))
        row.element.style.transform = 'translateY(' + offset(index) + 'px)';
      if (rendered.get(key) === revision) continue;
      rendered.set(key, revision);
      row.element.style.height = offsets && canMeasure(key) ? 'auto' : estimated(key) + 'px';
      row.element.style.minHeight = offsets
        ? (estimate ? Math.min(rowHeight, estimated(key)) : rowHeight) + 'px'
        : '';
      row.element.dataset.navigationKey = key;
      row.update(index);
    }
    if (changed && reason !== 'set') onWindowChange?.();
  }
  const render = () => renderWindow('viewport');
  function keydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    const row = target?.closest<HTMLElement>('[data-navigation-key]');
    if (!row || !target || (target !== row && !target.hasAttribute('data-row-focus'))) return;
    const index = indices.get(row.dataset.navigationKey!);
    if (index === undefined) return;
    const page = Math.max(1, Math.floor(viewport.clientHeight / rowHeight));
    const destinations: Record<string, number> = {
      Home: 0,
      End: keys.length - 1,
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      PageDown: index + page,
      PageUp: index - page,
    };
    if (!Object.prototype.hasOwnProperty.call(destinations, event.key)) return;
    event.preventDefault();
    let dest = Math.max(0, Math.min(keys.length - 1, destinations[event.key]));
    const step = event.key === 'Home' ? 1 : event.key === 'End' ? -1 : dest >= index ? 1 : -1;
    while (dest >= 0 && dest < keys.length && !navigable(keys[dest])) dest += step;
    if (dest < 0 || dest >= keys.length) return;
    const top = offset(dest),
      bottom = offset(dest + 1);
    if (top < viewport.scrollTop) viewport.scrollTop = top;
    else if (bottom > viewport.scrollTop + viewport.clientHeight)
      viewport.scrollTop = Math.max(0, bottom - viewport.clientHeight);
    render();
    const el = mounted.get(keys[dest])?.element;
    (el?.querySelector<HTMLElement>('[data-row-focus]') ?? el)?.focus({ preventScroll: true });
  }
  viewport.addEventListener('scroll', render, { passive: true });
  viewport.addEventListener('keydown', keydown);
  const Observer = doc.defaultView?.ResizeObserver;
  const sizes =
    Observer &&
    new Observer((entries) => {
      if (!offsets) return;
      const anchor = Math.min(at(viewport.scrollTop), keys.length);
      const previous = offset(anchor);
      let changed = false;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const key = el.dataset.navigationKey;
        if (key === undefined || !canMeasure(key) || mounted.get(key)?.element !== el) continue;
        const border = entry.borderBoxSize?.[0]?.blockSize || el.getBoundingClientRect().height;
        const height =
          el.classList.contains('data-grid-row-block') && !el.classList.contains('data-grid-detail-row')
            ? Math.max(border, measureAutoDataGridRow(el, rowHeight))
            : Math.max(1, border || estimated(key));
        const previousHeight = heights.get(key) ?? estimated(key);
        if (height !== previousHeight) {
          heights.set(key, height);
          offsets.adjust(indices.get(key)!, height - previousHeight);
          changed = true;
        }
      }
      if (changed) {
        content.style.height = offset(keys.length) + 'px';
        viewport.scrollTop += offset(anchor) - previous;
        renderWindow('measure');
      }
    });
  const observer =
    Observer &&
    new Observer(() => {
      viewportHeight = viewport.clientHeight;
      render();
    });
  observer?.observe(viewport);
  return {
    set(
      next: readonly string[],
      height: number,
      buffer: number,
      measure = false,
      anchorAtTop = false,
      nextEstimate?: typeof estimate,
    ) {
      if (!Number.isFinite(height) || height <= 0 || !Number.isFinite(buffer) || buffer < 0)
        throw new RangeError('Invalid grid row size or overscan');
      let geometryChanged = height !== rowHeight || measure !== !!offsets || nextEstimate !== estimate;
      const moved = keys !== next;
      const previousCount = keys.length;
      const top = viewport.scrollTop;
      const first = (top > 0 || anchorAtTop) && moved ? Math.min(keys.length, at(top)) : -1;
      const anchor = first >= 0 ? keys[first] : undefined;
      const within = anchor !== undefined ? top - offset(first) : 0;
      if (keys !== next) {
        indices = new Map(next.map((key, i) => [key, i]));
        for (const key of heights.keys()) if (!indices.has(key)) heights.delete(key);
        if (indices.size !== next.length) throw new Error('Grid row keys must be unique');
      }
      revision++;
      keys = next;
      for (const key of heights.keys()) if (!measure || !canMeasure(key)) {
        heights.delete(key);
        geometryChanged = true;
      }
      if (measure)
        for (const [key, row] of mounted) {
          if (canMeasure(key)) sizes?.observe(row.element);
          else sizes?.unobserve(row.element);
        }
      else if (offsets) sizes?.disconnect();
      estimate = nextEstimate;
      rowHeight = height;
      overscan = Math.floor(buffer);
      if (moved || geometryChanged) {
        offsets = measure ? new RowOffsets(keys, key => heights.get(key) ?? estimated(key)) : undefined;
        content.style.height = offset(keys.length) + 'px';
        const index = anchor !== undefined ? indices.get(anchor) : undefined;
        if (index !== undefined && offset(index) + within !== top) viewport.scrollTop = offset(index) + within;
        else if (index === undefined && top > 0 && keys.length < previousCount)
          viewport.scrollTop = Math.min(top, Math.max(0, offset(keys.length) - viewportHeight));
      }
      renderWindow('set');
    },
    visibleKeys(buffer = 0) {
      const first = Math.max(0, at(viewport.scrollTop) - buffer);
      return keys.slice(first, Math.min(keys.length, at(viewport.scrollTop + viewport.clientHeight) + 1 + buffer));
    },
    reveal(key: string) {
      const index = indices.get(key);
      if (index === undefined) return;
      const top = offset(index),
        bottom = offset(index + 1);
      if (top < viewport.scrollTop) viewport.scrollTop = top;
      else if (bottom > viewport.scrollTop + viewport.clientHeight)
        viewport.scrollTop = Math.max(0, bottom - viewport.clientHeight);
      render();
    },
    topOf(key: string) {
      const i = indices.get(key);
      return i === undefined ? undefined : offset(i);
    },
    dispose() {
      viewport.removeEventListener('scroll', render);
      viewport.removeEventListener('keydown', keydown);
      observer?.disconnect();
      sizes?.disconnect();
      for (const row of mounted.values()) {
        row.dispose?.();
        row.element.remove();
      }
      mounted.clear();
      rendered.clear();
    },
  };
}
