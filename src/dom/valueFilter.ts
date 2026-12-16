/** Manages scroll updates, keyboard navigation, and pointer gestures for value filter. */

import { themePixels } from '@fae-suite/core';
import {
  attachOverlayScope,
  containsOverlay,
  getViewportClampedDropdownPosition,
  overlayHost,
} from '@fae-suite/core/overlay';
import { attachScrollArea } from '@fae-suite/core/scroll';
import { createCheckbox } from '@fae-suite/ui/checkbox';
import { createModeToggle } from '@fae-suite/ui/mode-toggle';
import { createSearchInput } from '@fae-suite/ui/search-input';
import { attachTooltip } from '@fae-suite/ui/tooltip';
import type { Translator } from '@fae-suite/ui';
import { createHeaderMeasurer } from './columnLayout.js';
import { attachComparisonEditor, type ComparisonSettings } from './comparisonEditor.js';
import {
  createFilterOptionsSession,
  type DataGridRemoteFilterOptionsSource,
  type FilterOptionsPage,
} from '../data/filterOptions.js';
import type { DataGridRequestLimiter } from '../data/DataGridRequestLimiter.js';
import type { DataGridQueryState, DataGridValueFilter } from '../data/DataGrid.types.js';
import type { DataGridFilterOption } from '../data/filterIndex.js';
import { createVirtualRows } from './virtualRows.js';

type PresentedOption<T> = DataGridFilterOption<T> & { content?: string | Node };

export interface ValueFilterOptions<T> {
  t: Translator;
  locale?: string;
  query?: DataGridQueryState;
  remote?: DataGridRemoteFilterOptionsSource<T>;
  cache?: Map<string, FilterOptionsPage<T>>;
  limiter?: DataGridRequestLimiter;
  comparison?: () => ComparisonSettings;
  choices(): readonly DataGridFilterOption<T>[];
  present?(
    choices: readonly DataGridFilterOption<T>[],
  ): readonly PresentedOption<T>[];
  read(): DataGridValueFilter | undefined;
  change?(value: DataGridValueFilter | undefined): void;
  toggle?(key: string, value: boolean): void;
  toggleAll?(include: boolean): void;
  showCounts?: boolean;
  close(): void;
  anchorRect?: DOMRect;
  onPresented?(): void;
}
export function openValueFilter<T>(
  anchor: HTMLElement,
  columnId: string,
  title: string,
  initial: ValueFilterOptions<T>,
) {
  const doc = anchor.ownerDocument,
    win = doc.defaultView!,
    opener = doc.activeElement as HTMLElement | null;
  const div = (name: string) => {
    const el = doc.createElement('div');
    el.className = name;
    return el;
  };
  const backdrop = div('data-grid-filter-backdrop'),
    popup = div('data-grid-filter-popup data-grid-value-filter'),
    body = div('data-grid-filter-body');
  popup.tabIndex = -1;
  popup.setAttribute('role', 'dialog');
  const modes = div(''),
    searchHost = div(''),
    values = div('data-grid-filter-value-panel'),
    compare = div(''),
    frame = div('data-grid-filter-scroll'),
    viewport = div('data-grid-filter-viewport'),
    content = div('data-grid-filter-options'),
    status = div('data-grid-filter-state');
  values.append(searchHost, frame);
  viewport.append(content, status);
  frame.append(viewport);
  body.append(modes, values, compare);
  popup.append(body);
  overlayHost(anchor).append(backdrop, popup);
  const scroll = attachScrollArea(frame, viewport, { axis: 'y', observeContent: true }),
    scrollPopup = attachScrollArea(popup, body, { axis: 'y', observeContent: true }),
    scope = attachOverlayScope(anchor, popup),
    backdropScope = attachOverlayScope(anchor, backdrop),
    measureLabel = win.CanvasRenderingContext2D ? createHeaderMeasurer(doc) : undefined;
  const events = new win.AbortController(),
    { signal } = events;
  let settings = initial,
    tab = 'values',
    query = '',
    list: readonly PresentedOption<T>[] = [];
  let localOptions: readonly PresentedOption<T>[] | undefined;
  let shownOptions: readonly PresentedOption<T>[] | undefined;
  let shownSearch = '';
  let rowKeys: readonly string[] = [];
  let searchAvailable: boolean | undefined;
  let pointerInOptions = false;
  let browsing = false;
  let byKey = new Map<string, (typeof list)[number]>();
  let remote: ReturnType<typeof createFilterOptionsSession<T>> | undefined, stop: (() => void) | undefined;
  let activeSource: typeof initial.remote,
    activeCache: typeof initial.cache,
    activeLimiter: typeof initial.limiter;
  let tabs: ReturnType<typeof createModeToggle> | undefined,
    editor: ReturnType<typeof attachComparisonEditor> | undefined;
  let windowed = false,
    selection: DataGridValueFilter | undefined,
    keys = new Set<string>(),
    allIncluded = true;
  const search = createSearchInput(searchHost, searchSettings());

  function searchSettings() {
    const { t } = settings;
    return {
      value: query,
      className: 'data-grid-filter-search',
      placeholder: t('Search values'),
      ariaLabel: t('Search {column} values', { column: title }),
      onChange(value: string) {
        if (!remote && (!query.trim() || !value.trim())) localOptions = undefined;
        query = value;
        viewport.scrollTop = 0;
        remote?.search(value);
        draw();
      },
    };
  }
  const isIncluded = (key: string) => (selection?.mode === 'include' ? keys.has(key) : !keys.has(key));
  function toggle(key: string, checked: boolean) {
    if (settings.toggle) {
      settings.toggle(key, checked);
      return;
    }
    const mode = selection?.mode ?? 'exclude',
      next = new Set(keys);
    if ((mode === 'include') === checked) next.add(key);
    else next.delete(key);
    settings.change?.(next.size || mode === 'include' ? { mode, keys: [...next] } : undefined);
    draw();
  }
  const rows = createVirtualRows(viewport, content, (id) => {
    const el = div('data-grid-filter-virtual-option'),
      label = doc.createElement('span'),
      value = doc.createElement('span'),
      count = doc.createElement('span');
    label.className = 'data-grid-filter-option-label';
    value.className = 'data-grid-filter-presented-value';
    count.className = 'data-grid-filter-option-count';
    const space = doc.createTextNode(' ');
    label.append(value);
    let tooltipText = '';
    const tip = attachTooltip(label, () =>
      label.scrollWidth > label.clientWidth + 1 || label.scrollHeight > label.clientHeight + 1
        ? tooltipText
        : undefined,
    );
    const check = createCheckbox(el, { checked: false, onChange: () => {} });
    return {
      element: el,
      update(index) {
        el.dataset.filterOptionIndex = String(index);
        if (id === 'all') {
          check.update({
            className: 'data-grid-filter-option is-select-all',
            label: settings.t('Select all'),
            checked: allIncluded,
            onChange: (checked) => {
              if (settings.toggleAll) settings.toggleAll(checked);
              else settings.change?.(checked ? undefined : { mode: 'include', keys: [] });
              draw();
            },
          });
          return;
        }
        const entry = byKey.get(id.slice(2))!;
        const display = entry.content ?? entry.label;
        let valueElement: Node = value;
        if (typeof display === 'string') {
          if (value.textContent !== display || value.childElementCount) value.textContent = display;
        } else if (display instanceof win.HTMLElement && display.dataset.filterContentSlot !== undefined) {
          valueElement = display;
          display.className = 'data-grid-filter-presented-value';
        } else if (value.firstChild !== display) value.replaceChildren(display);
        if (label.firstChild !== valueElement) label.replaceChildren(valueElement);
        const hasCount = settings.showCounts !== false && entry.count !== undefined;
        count.textContent = hasCount ? '(' + entry.count!.toLocaleString(settings.locale) + ')' : '';
        if (hasCount && !count.parentNode) label.append(space, count);
        if (!hasCount) {
          space.remove();
          count.remove();
        }
        tooltipText = entry.label + (hasCount ? ' ' + count.textContent : '');
        check.update({
          className: 'data-grid-filter-option',
          label,
          checked: isIncluded(entry.key),
          onChange: (v) => toggle(entry.key, v),
        });
      },
      dispose() {
        check.dispose();
        tip.dispose();
      },
    };
  });
  function nearEnd() {
    const state = remote?.getSnapshot();
    if (
      state &&
      !state.error &&
      !state.loading &&
      state.nextCursor !== undefined &&
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 56
    )
      remote?.loadMore();
  }
  viewport.addEventListener('pointerenter', () => { pointerInOptions = true; }, { signal });
  viewport.addEventListener('pointerleave', () => { pointerInOptions = false; }, { signal });
  viewport.addEventListener('scroll', nearEnd, { signal, passive: true });
  viewport.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Tab' || !windowed) return;
      const item = (event.target as Element).closest<HTMLElement>('[data-filter-option-index]');
      if (!item) return;
      const next = Number(item.dataset.filterOptionIndex) + (event.shiftKey ? -1 : 1);
      if (next < 0 || next > list.length) return;
      event.preventDefault();
      const id = next ? 'v:' + list[next - 1].key : 'all';
      rows.reveal(id);
      content
        .querySelector<HTMLInputElement>('[data-filter-option-index="' + next + '"] input')
        ?.focus({ preventScroll: true });
    },
    { signal },
  );
  function updateSession() {
    if (activeSource === settings.remote && activeCache === settings.cache && activeLimiter === settings.limiter)
      return;
    stop?.();
    remote?.dispose();
    remote = undefined;
    stop = undefined;
    localOptions = undefined;
    viewport.scrollTop = 0;
    activeSource = settings.remote;
    activeCache = settings.cache;
    activeLimiter = settings.limiter;
    if (settings.remote && settings.query && settings.cache && settings.limiter) {
      remote = createFilterOptionsSession(
        columnId,
        settings.query,
        settings.remote,
        settings.cache,
        settings.limiter,
        query,
      );
      stop = remote.subscribe(draw);
      remote.start();
    }
  }
  function draw() {
    const { t, locale } = settings,
      comparison = settings.comparison?.(),
      state = remote?.getSnapshot();
    const modeOptions = {
      value: tab,
      className: 'data-grid-filter-tabs',
      options: [
        { value: 'values', label: t('Values') },
        { value: 'compare', label: t(comparison?.dataType === 'number' ? 'Compare' : 'Range') },
      ],
      onChange: (next: string) => {
        tab = next;
        draw();
      },
    };
    if (comparison && comparison.dataType !== 'text') {
      if (tabs) tabs.update(modeOptions);
      else tabs = createModeToggle(modes, modeOptions);
    } else {
      tabs?.dispose();
      tabs = undefined;
      tab = 'values';
    }
    values.hidden = tab !== 'values';
    compare.hidden = tab !== 'compare';
    popup.setAttribute('aria-label', t('Filter {column}', { column: title }));
    if (tab === 'compare' && comparison) {
      browsing = false;
      if (editor) editor.update(comparison);
      else editor = attachComparisonEditor(compare, comparison);
      positionPopup();
      settings.onPresented?.();
      return;
    }
    if (editor) {
      editor.dispose();
      editor = undefined;
    }
    const searchTerm = query.trim().toLocaleLowerCase(locale);
    const focused = doc.activeElement;
    const focusedRow = focused?.closest<HTMLElement>('[data-filter-option-index]');
    browsing = !state && (!!searchTerm || pointerInOptions ||
      (!searchHost.hidden && searchHost.contains(focused)) ||
      (!!focusedRow && content.contains(focusedRow) && focusedRow.dataset.filterOptionIndex !== '0'));
    let resolved = browsing ? localOptions : undefined;
    if (!resolved) {
      const raw = state?.options ?? settings.choices();
      resolved = settings.present?.(raw) ?? raw;
      if (!state) localOptions = resolved;
    }
    searchAvailable ??= resolved.length > 5;
    if (state) searchAvailable = true;
    searchHost.hidden = !searchAvailable;
    if (shownOptions !== resolved || shownSearch !== searchTerm) {
      if (shownOptions !== resolved) sizeForOptions(resolved);
      shownOptions = resolved;
      shownSearch = searchTerm;
      list = state || !searchTerm
        ? resolved
        : resolved.filter((entry) => entry.label.toLocaleLowerCase(locale).includes(searchTerm));
      byKey = new Map(list.map((item) => [item.key, item]));
      windowed = list.length > 100;
      rowKeys = ['all', ...list.map((entry) => 'v:' + entry.key)];
    }
    selection = settings.read();
    keys = new Set(selection?.keys);
    allIncluded = state
      ? !selection || (selection.mode === 'exclude' && !keys.size)
      : resolved.every((entry) => isIncluded(entry.key));
    const rowHeight = Math.max(1, themePixels(win.getComputedStyle(popup), '--ui-control-height-compact', 28));
    rows.set(rowKeys, rowHeight, windowed ? 6 : rowKeys.length, true);
    status.replaceChildren();
    status.removeAttribute('role');
    if (state?.error) {
      status.setAttribute('role', 'alert');
      const message = doc.createElement('span');
      message.textContent = t(list.length ? 'Could not load more values.' : 'Could not load values.');
      const retry = doc.createElement('button');
      retry.type = 'button';
      retry.className = 'data-grid-filter-retry';
      retry.textContent = t('Retry');
      retry.onclick = () => remote?.retry();
      status.append(message, retry);
    } else if (state?.loading) {
      status.setAttribute('role', 'status');
      status.textContent = t(list.length ? 'Loading more values…' : 'Loading…');
    } else if (state?.truncated) {
      status.setAttribute('role', 'status');
      status.textContent = t('Showing {count} values. Search to narrow the results.', {
        count: list.length.toLocaleString(locale),
      });
    } else if (!list.length) status.textContent = t('No matching values.');
    status.hidden = !status.childNodes.length;
    positionPopup();
    settings.onPresented?.();
    if (state?.nextCursor !== undefined && !state.loading && !state.error) nearEnd();
  }

  function sizeForOptions(options: readonly PresentedOption<T>[]) {
    const { t, locale } = settings;
    const style = win.getComputedStyle(popup);
    const fontSize = parseFloat(style.fontSize) || 13;
    const font = style.font;
    const maxWidth = themePixels(style, '--data-grid-filter-max-width', 520);
    const formatCount = new Intl.NumberFormat(locale);
    const labelWidth = (text: string) => {
      const sample = text.slice(0, Math.ceil(maxWidth));
      return measureLabel?.(sample, font) ?? sample.length * fontSize * 0.55;
    };
    let widestLabel = labelWidth(t('Select all'));
    for (const entry of options) {
      if (widestLabel >= maxWidth) break;
      const name = typeof entry.content === 'string' ? entry.content : (entry.content?.textContent || entry.label);
      const count = settings.showCounts !== false && entry.count !== undefined
        ? ' (' + formatCount.format(entry.count) + ')'
        : '';
      widestLabel = Math.max(widestLabel, labelWidth(name + count));
    }
    popup.style.setProperty('--_grid-filter-label-width', Math.ceil(widestLabel) + 'px');
  }

  function positionPopup() {
    const anchorRect = settings.anchorRect ?? anchor.getBoundingClientRect();
    const style = win.getComputedStyle(popup);
    if (!browsing && popup.style.width) popup.style.width = '';
    const bounds = popup.getBoundingClientRect();
    if (browsing && !popup.style.width && bounds.width) popup.style.width = bounds.width + 'px';
    const overflow = Math.max(0, body.scrollHeight - body.clientHeight) +
      (values.hidden ? 0 : Math.max(0, viewport.scrollHeight - viewport.clientHeight));
    const estimatedHeight = Math.min(themePixels(style, '--data-grid-filter-max-height', 330), bounds.height + overflow);
    const position = getViewportClampedDropdownPosition(anchorRect, bounds.width, {
      estimatedHeight,
      topOffset: themePixels(style, '--data-grid-filter-offset', 3),
      horizontalGap: themePixels(style, '--overlay-edge-gap', 8),
      viewport: win,
    });
    popup.style.left = position.left + 'px';
    popup.style.top = position.top + 'px';
    popup.style.setProperty('--_grid-filter-available-height', position.maxHeight + 'px');
  }
  const contentSize = win.ResizeObserver && new win.ResizeObserver(positionPopup);
  contentSize?.observe(content);
  function close() {
    settings.close();
  }
  backdrop.onpointerdown = close;
  doc.addEventListener(
    'pointerdown',
    (event) => {
      if (!containsOverlay(popup, event.target as Node) && !event.composedPath().includes(anchor)) close();
    },
    { capture: true, signal },
  );
  win.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) close();
    },
    { signal },
  );
  win.addEventListener('resize', close, { signal });
  win.addEventListener(
    'scroll',
    (event) => {
      if (event.target instanceof win.Node && containsOverlay(popup, event.target)) return;
      if (
        event.target instanceof win.Element &&
        event.target.closest('.data-grid-scroll,.grid-scroll-viewport')
      )
        return;
      close();
    },
    { capture: true, signal },
  );
  function update(next = settings) {
    const languageChanged = settings.locale !== next.locale || settings.t !== next.t;
    if (languageChanged || settings.showCounts !== next.showCounts) localOptions = undefined;
    settings = next;
    if (languageChanged) search.update(searchSettings());
    updateSession();
    draw();
  }
  update();
  (searchHost.hidden
    ? popup.querySelector<HTMLElement>('button:not(:disabled),input[type=checkbox]')
    : searchHost.querySelector('input')
  )?.focus({ preventScroll: true });
  return {
    update,
    dispose() {
      const restore = containsOverlay(popup, doc.activeElement ?? doc.body) || doc.activeElement === doc.body;
      events.abort();
      stop?.();
      remote?.dispose();
      contentSize?.disconnect();
      rows.dispose();
      search.dispose();
      tabs?.dispose();
      editor?.dispose();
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
