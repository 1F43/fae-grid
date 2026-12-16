/** Manages keyboard navigation, resize updates, and scroll updates for column chooser. */

import { themePixels } from '@fae-suite/core';
import { attachOverlayScope, overlayHost, getViewportClampedDropdownPosition } from '@fae-suite/core/overlay';
import { attachScrollArea } from '@fae-suite/core/scroll';
import { createCheckbox } from '@fae-suite/ui/checkbox';
import { createSearchInput } from '@fae-suite/ui/search-input';
import { attachTooltip } from '@fae-suite/ui/tooltip';
import type { Translator } from '@fae-suite/ui';

export interface ChooserColumn {
  id: string;
  label: string;
  content?: Node;
  hideable?: boolean;
}
export interface ChooserSettings {
  columns: readonly ChooserColumn[];
  visible: ReadonlySet<string>;
  locale?: string;
  t: Translator;
  anchorRect: DOMRect;
  onToggle(id: string, visible: boolean): void;
  onClose(): void;
}
export function openColumnChooser(anchor: HTMLElement, initial: ChooserSettings) {
  const doc = anchor.ownerDocument,
    win = doc.defaultView!,
    opener = doc.activeElement as HTMLElement | null;
  const backdrop = doc.createElement('div'),
    popup = doc.createElement('div'),
    body = doc.createElement('div'),
    search = doc.createElement('div');
  const frame = doc.createElement('div'),
    viewport = doc.createElement('div'),
    empty = doc.createElement('div');
  backdrop.className = 'data-grid-filter-backdrop';
  popup.className = 'data-grid-filter-popup';
  popup.tabIndex = -1;
  popup.setAttribute('role', 'dialog');
  body.className = 'data-grid-filter-body';
  frame.className = 'data-grid-filter-scroll';
  frame.style.position = 'relative';
  frame.style.minHeight = '0';
  viewport.className = 'data-grid-filter-options';
  viewport.style.cssText = 'overflow:auto;max-height:100%;';
  empty.className = 'data-grid-filter-empty';
  frame.append(viewport);
  body.append(search, frame);
  popup.append(body);
  overlayHost(anchor).append(backdrop, popup);
  const scope = attachOverlayScope(anchor, popup),
    backdropScope = attachOverlayScope(anchor, backdrop),
    scroll = attachScrollArea(frame, viewport),
    scrollPopup = attachScrollArea(popup, body, { axis: 'y', observeContent: true });
  let settings = initial,
    query = '';
  const boxes = new Map<
    string,
    {
      host: HTMLElement;
      label: HTMLElement;
      box: ReturnType<typeof createCheckbox>;
      tip: ReturnType<typeof attachTooltip>;
    }
  >();
  const field = createSearchInput(search, {});
  function draw() {
    const { t, locale, columns, visible } = settings,
      normalized = query.trim().toLocaleLowerCase(locale);
    const matching = columns.filter((col) =>
      (col.label + ' ' + col.id).toLocaleLowerCase(locale).includes(normalized),
    );
    const seen = new Set(matching.map((c) => c.id)),
      count = columns.filter((c) => visible.has(c.id)).length;
    for (const [id, item] of boxes)
      if (!seen.has(id)) {
        item.tip.dispose();
        item.box.dispose();
        item.host.remove();
        boxes.delete(id);
      }
    popup.setAttribute('aria-label', t('Change columns'));
    search.hidden = columns.length <= 5;
    field.update({
      value: query,
      className: 'data-grid-filter-search',
      ariaLabel: t('Search columns'),
      placeholder: t('Search columns'),
      onChange: (value) => {
        query = value;
        draw();
      },
    });
    matching.forEach((col, index) => {
      let item = boxes.get(col.id);
      if (!item) {
        const host = doc.createElement('div'),
          label = doc.createElement('span');
        host.style.display = 'contents';
        label.className = 'data-grid-filter-option-label';
        const tip = attachTooltip(label, () =>
          label.scrollWidth > label.clientWidth + 1 || label.scrollHeight > label.clientHeight + 1
            ? (label.textContent ?? undefined)
            : undefined,
        );
        item = { host, label, tip, box: createCheckbox(host, { checked: false, onChange: () => {} }) };
        boxes.set(col.id, item);
      }
      if (col.content) {
        if (item.label.firstChild !== col.content) item.label.replaceChildren(col.content);
      } else if (item.label.textContent !== col.label) item.label.textContent = col.label;
      item.box.update({
        label: item.label,
        checked: visible.has(col.id),
        disabled: col.hideable === false || (visible.has(col.id) && count === 1),
        onChange: (checked) => settings.onToggle(col.id, checked),
        className: 'data-grid-filter-option',
      });
      if (viewport.children[index] !== item.host)
        viewport.insertBefore(item.host, viewport.children[index] ?? null);
    });
    if (!matching.length) {
      empty.textContent = t('No matching columns.');
      viewport.append(empty);
    } else empty.remove();
    const style = win.getComputedStyle(popup);
    const width = themePixels(style, '--data-grid-chooser-width', 250);
    const rowHeight = themePixels(style, '--control-height', 28);
    const maxHeight = themePixels(style, '--data-grid-chooser-height', 260);
    frame.style.height = Math.min(maxHeight, Math.max(1, matching.length) * rowHeight) + 'px';
    const position = getViewportClampedDropdownPosition(settings.anchorRect, width, {
      minWidth: width,
      estimatedHeight: themePixels(style, '--data-grid-filter-max-height', 330),
      horizontalGap: themePixels(style, '--overlay-edge-gap', 8),
      topOffset: themePixels(style, '--data-grid-filter-offset', 3),
      viewport: win,
    });
    Object.assign(popup.style, {
      left: position.left + 'px',
      top: position.top + 'px',
      width: position.width + 'px',
      maxHeight: position.maxHeight + 'px',
    });
  }
  const events = new win.AbortController(),
    { signal } = events;
  backdrop.onpointerdown = () => settings.onClose();
  win.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) settings.onClose();
    },
    { signal },
  );
  win.addEventListener('resize', () => settings.onClose(), { signal });
  win.addEventListener(
    'scroll',
    (event) => {
      const path = event.composedPath();
      if (!path.includes(popup) && !(anchor.matches('[role="grid"]') && path.includes(anchor))) settings.onClose();
    },
    { capture: true, signal },
  );
  draw();
  (search.hidden
    ? viewport.querySelector<HTMLInputElement>('input:not(:disabled)')
    : search.querySelector('input')
  )?.focus({ preventScroll: true });
  return {
    update(next: ChooserSettings) {
      settings = next;
      draw();
    },
    dispose() {
      const restore = popup.contains(doc.activeElement) || doc.activeElement === doc.body;
      events.abort();
      field.dispose();
      for (const item of boxes.values()) {
        item.tip.dispose();
        item.box.dispose();
      }
      scroll();
      scrollPopup();
      scope();
      backdropScope();
      popup.remove();
      backdrop.remove();
      if (restore && opener?.isConnected) opener.focus({ preventScroll: true });
    },
  };
}
