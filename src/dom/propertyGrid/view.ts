/** Mounts virtual property rows, category disclosure, and editable cells in the browser. */

import {
  attachColumnFilter, attachColumnGrip, attachColumnMenu, createColumnHeader, createHeaderRow,
  nextSortDirection, setColumnFilterActive,
} from '../grid/columnHeader.js';
import { createColumnResize } from '../columnResize.js';
import { createDomId, themePixels } from '@fae-suite/core';
import { attachScrollArea } from '@fae-suite/core/scroll';
import type { LocaleScope } from '@fae-suite/core/locale';
import { attachTooltip, createSearchInput, createDropdownChevron, setChevronOpen } from '@fae-suite/ui/input';
import { resolveLocale } from '@fae-suite/ui/locale';
import { indexPropertySchema, propertyCategory, propertyGroups } from '../../data/propertyGroups.js';
import { DataGridFilterIndex, isValueFilterActive } from '../../data/filterIndex.js';
import type { DataGridValueFilter } from '../../data/DataGrid.types.js';
import { normalizeGlobalFilter } from '../../data/filtering.js';
import { headerQueryCommands } from '../../data/menu.js';
import { changeGridSorting, createGridValueComparer } from '../../data/sorting.js';
import { createGridTranslator } from '../../localization/locale.js';
import { createGridCommandMenu } from '../menuCommands.js';
import {
  editorKind,
  mountPropertyEditor,
  type MountedEditor,
  type PropertyEditorMount,
  type PropertyEditorState,
} from './editor.js';
import { createVirtualRows, type VirtualRow } from '../virtualRows.js';
import { openValueFilter } from '../valueFilter.js';

import { propertyColumnIds, type PropertyGridColumnId, type PropertyGridSort, type PropertyGridValueFilters, type PropertyGridItem, type PropertyGridOptions } from './types.js';
import { queryPropertyGroups } from './query.js';

export function createPropertyGrid(host: HTMLElement, initial: PropertyGridOptions) {
  const doc = host.ownerDocument;
  function element(className: string, role?: string) {
    const el = doc.createElement('div');
    el.className = className;
    if (role) el.setAttribute('role', role);
    return el;
  }
  const root = element('property-grid data-grid-table', 'grid');
  let rowHeight: number;
  root.setAttribute('aria-colcount', '2');
  const searchRow = element('property-grid-search');
  let query = '';
  const header = createHeaderRow(doc);
  header.classList.add('property-grid-header');
  const property = createColumnHeader(doc, '', true);
  const value = createColumnHeader(doc, '', true);
  property.cell.classList.add('has-separator');
  property.cell.setAttribute('aria-colindex', '1');
  value.cell.setAttribute('aria-colindex', '2');
  header.append(property.cell, value.cell);
  const resize = createColumnResize();
  const columns = [{ id: 'property' }, { id: 'value' }];
  const resizeProperty = (width: number) => {
    const total = header.getBoundingClientRect().width;
    if (!total) return;
    const left = Math.max(0, Math.min(total, width));
    root.style.setProperty('--data-grid-template-columns', `minmax(0, ${left}fr) minmax(0, ${total - left}fr)`);
  };
  const grip = attachColumnGrip(property.cell, '', (delta) => resizeProperty(property.cell.getBoundingClientRect().width + delta), (handle, event) => {
    const widths = [property.cell, value.cell].map(cell => cell.getBoundingClientRect().width);
    resize.begin(handle, event, 'property', {
      visibleColumns: columns,
      widthsById: new Map(columns.map((column, i) => [column.id, widths[i]])),
      renderColumns: columns.map((column, i) => ({ key: column.id, column, width: widths[i] })),
      templateColumns: root.style.getPropertyValue('--data-grid-template-columns'),
      complete: sizes => { if (sizes) resizeProperty(sizes.property); },
    });
  });
  const frame = element('grid-scroll-frame'),
    viewport = element('grid-scroll-viewport');
  const body = element('property-grid-viewport', 'rowgroup'),
    empty = element('property-grid-empty');
  viewport.append(body, empty);
  frame.append(viewport);
  root.append(searchRow, header, frame);
  host.append(root);
  const detachScroll = attachScrollArea(frame, viewport);
  let options = initial,
    locale = '',
    compareValues = createGridValueComparer('en', true),
    t = createGridTranslator();
  let scope: LocaleScope | undefined, unsubscribe: (() => void) | undefined;
  let schema: readonly PropertyGridItem[] | undefined;
  let metadata = indexPropertySchema(initial.schema, 'en');
  let groups = new Map<string, PropertyGridItem[]>();
  let baseGroups = groups;
  let localSorting: readonly PropertyGridSort[] = [];
  let localValueFilters: PropertyGridValueFilters = {};
  const sorting = () => options.sorting ?? localSorting;
  const valueFilters = () => options.valueFilters ?? localValueFilters;
  const sortDirection = (id: PropertyGridColumnId) => sorting().find((sort) => sort.id === id)?.desc;
  const headerMenu = createGridCommandMenu();
  let filterPopup: { title: string; id: PropertyGridColumnId; update(): void; dispose(): void } | undefined;
  let previousExpansion = new Map<string, boolean>();
  const enteringCategories = new Set<string>();
  const toggled = new Set<string>();
  const valueOf = (id: string) =>
    Object.prototype.hasOwnProperty.call(options.values, id)
      ? options.values[id]
      : metadata.descriptors.get(id)?.defaultValue;
  function columnValue(id: PropertyGridColumnId, item: PropertyGridItem) {
    if (id === 'property') return item.label;
    if (item.editor === 'secret') return t('Configured');
    const current = valueOf(item.id);
    if (item.editor === 'boolean') return Boolean(current);
    if (item.editor === 'select') {
      const selected = String(current ?? '');
      return item.options?.find((choice) => choice.value === selected)?.label ?? selected;
    }
    if (current == null) return undefined;
    if (typeof current === 'object')
      return String((current as { displayName?: unknown }).displayName ?? t('Configured'));
    if (typeof current === 'boolean' || (typeof current === 'number' && Number.isFinite(current))) return current;
    return String(current);
  }
  const searchValue = () => options.globalFilter ?? query;
  function expanded(category: string) {
    if (searchValue().trim()) return true;
    if (options.collapsedCategories) return !options.collapsedCategories.has(category);
    return (options.defaultExpanded ?? true) !== toggled.has(category);
  }
  function categoryRow(category: string): VirtualRow {
    const wrapper = element('property-grid-virtual-row property-grid-category-row', 'row');
    const cell = element('', 'gridcell');
    cell.setAttribute('aria-colspan', '2');
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'property-grid-category';
    button.dataset.rowFocus = '';
    const arrow = createDropdownChevron(doc, 'right'),
      label = doc.createElement('strong'),
      count = doc.createElement('span');
    button.append(arrow, label, count);
    button.onclick = () => {
      const next = !expanded(category);
      if (!options.collapsedCategories) {
        if ((options.defaultExpanded ?? true) !== next) toggled.add(category);
        else toggled.delete(category);
      }
      options.onCategoryExpandedChange?.(category, next);
      refresh();
    };
    cell.append(button);
    wrapper.append(cell);
    return {
      element: wrapper,
      update(index) {
        const entries = groups.get(category)!;
        const open = expanded(category);
        wrapper.setAttribute('aria-rowindex', String(index + 2));
        button.style.height = 'var(--property-grid-row-height)';
        button.setAttribute('aria-expanded', String(open));
        setChevronOpen(arrow, open);
        label.textContent = entries[0].category?.trim() || t('General');
        count.textContent = entries.length.toLocaleString(locale);
        button.setAttribute('aria-label', label.textContent + ' ' + count.textContent);
      },
    };
  }
  function propertyRow(id: string): VirtualRow {
    const row = element('property-grid-virtual-row property-grid-row', 'row');
    if (enteringCategories.has(propertyCategory(metadata.descriptors.get(id)!))) {
      row.classList.add('ui-disclosure-enter');
    }
    row.tabIndex = 0;
    row.dataset.propertyId = id;
    const name = element('property-grid-name', 'gridcell'),
      value = element('property-grid-value', 'gridcell');
    const label = doc.createElement('span'),
      error = doc.createElement('span');
    name.setAttribute('aria-colindex', '1');
    value.setAttribute('aria-colindex', '2');
    error.id = createDomId('ui-property-error');
    error.className = 'property-grid-error';
    name.append(label, error);
    row.append(name, value);
    let tooltip: ReturnType<typeof attachTooltip> | undefined;
    let editor: MountedEditor | undefined, kind: string | undefined, factory: PropertyEditorMount | undefined;
    return {
      element: row,
      update(index) {
        const property = metadata.descriptors.get(id)!;
        const state: PropertyEditorState = {
          property,
          value: valueOf(id),
          translate: t,
          locale,
          localeScope: scope,
          errorId: property.error ? error.id : undefined,
          commit(value) {
            if (!property.disabled && !property.readOnly) options.onValueChange(id, value);
          },
        };
        row.setAttribute('aria-rowindex', String(index + 2));
        label.textContent = property.label;
        error.textContent = property.error ?? '';
        error.hidden = !property.error;
        if (property.description && !tooltip) {
          tooltip = attachTooltip(name, () => metadata.descriptors.get(id)?.description);
        }
        tooltip?.update();
        if (property.error) {
          error.setAttribute('aria-label', t('{property} error', { property: property.label }));
          value.setAttribute('aria-invalid', 'true');
          value.setAttribute('aria-describedby', error.id);
        } else {
          value.removeAttribute('aria-invalid');
          value.removeAttribute('aria-describedby');
        }
        row.classList.toggle('has-error', !!property.error);
        const nextKind = editorKind(state),
          nextFactory = property.mountEditor ?? mountPropertyEditor;
        if (editor && kind === nextKind && factory === nextFactory) editor.update(state);
        else {
          editor?.dispose();
          kind = nextKind;
          factory = nextFactory;
          editor = factory(value, state);
        }
      },
      dispose() {
        editor?.dispose();
        tooltip?.dispose();
      },
    };
  }
  const rows = createVirtualRows(viewport, body, (key) =>
    key.startsWith('category:') ? categoryRow(key.slice(9)) : propertyRow(key.slice(9)),
  );
  let groupedMetadata: typeof metadata | undefined,
    groupedSearch: string | undefined,
    previousVisibility: readonly unknown[] = [];
  function refresh() {
    const searchText = normalizeGlobalFilter(searchValue(), locale);
    if (groupedSearch !== searchText) viewport.scrollTop = 0;
    const visibility = metadata.dependencies.map(valueOf);
    if (
      groupedMetadata !== metadata ||
      groupedSearch !== searchText ||
      visibility.some((value, i) => !Object.is(value, previousVisibility[i]))
    ) {
      baseGroups = propertyGroups(options.schema, searchText, metadata, visibility);
      groupedMetadata = metadata;
      groupedSearch = searchText;
      previousVisibility = visibility;
    }
    groups = queryPropertyGroups(baseGroups, sorting(), valueFilters(), columnValue, compareValues);
    const keys: string[] = [];
    const expansion = new Map<string, boolean>();
    for (const [category, entries] of groups) {
      keys.push('category:' + category);
      const open = expanded(category);
      expansion.set(category, open);
      if (!open) continue;
      if (!searchText && previousExpansion.get(category) === false) enteringCategories.add(category);
      for (const item of entries) keys.push('property:' + item.id);
    }
    previousExpansion = expansion;
    rows.set(keys, rowHeight, options.overscan ?? 8);
    enteringCategories.clear();
    empty.hidden = !!keys.length;
    root.setAttribute('aria-rowcount', String(1 + keys.length));
  }
  function closeFilter() {
    filterPopup?.dispose();
    filterPopup = undefined;
  }
  function refreshQuery() {
    updateHeader();
    viewport.scrollTop = 0;
    refresh();
  }
  function setSort(id: PropertyGridColumnId, desc: boolean | undefined, multi = false) {
    const next = changeGridSorting(sorting(), desc === undefined ? undefined : { id, desc }, id, multi);
    if (options.sorting === undefined) {
      localSorting = next;
      refreshQuery();
    }
    options.onSortingChange?.(next);
  }
  function setValueFilters(next: PropertyGridValueFilters) {
    if (options.valueFilters === undefined) {
      localValueFilters = next;
      refreshQuery();
    }
    options.onValueFiltersChange?.(next);
  }
  function setFilter(id: PropertyGridColumnId, filter: DataGridValueFilter | undefined) {
    const next = { ...valueFilters() };
    if (filter) next[id] = filter;
    else delete next[id];
    setValueFilters(next);
  }
  function filterSettings(id: PropertyGridColumnId) {
    const index = new DataGridFilterIndex<PropertyGridItem>({ id, accessor: (item) => columnValue(id, item) }, locale, t);
    const choices = index.read([...baseGroups.values()].flat(), (item) => item.id);
    return {
      t,
      locale,
      choices: () => choices,
      read: () => valueFilters()[id],
      close: closeFilter,
      change: (next: DataGridValueFilter | undefined) => setFilter(id, next),
    };
  }
  const headings = { property, value };
  const headerLabels = { property: 'Property', value: 'Value' };
  const filterButtons = new Map<PropertyGridColumnId, HTMLButtonElement>();
  for (const id of propertyColumnIds) {
    const heading = headings[id];
    (heading.content as HTMLButtonElement).onclick = (event) => {
      setSort(id, nextSortDirection(sortDirection(id)), event.shiftKey);
    };
    const button = attachColumnFilter(heading.cell, '', (anchor) => {
      closeFilter();
      const title = t(headerLabels[id]);
      const view = openValueFilter(anchor, id, title, filterSettings(id));
      filterPopup = { title, id, update: () => view.update(filterSettings(id)), dispose: view.dispose };
    });
    filterButtons.set(id, button);
    attachColumnMenu(heading.cell, (event) => {
      closeFilter();
      headerMenu.open(event, () => {
        const desc = sortDirection(id);
        const filters = valueFilters();
        return {
          label: t(headerLabels[id]),
          t,
          commands: headerQueryCommands({
            t,
            sorted: desc === undefined ? false : desc ? 'desc' : 'asc',
            canSort: true,
            canFilter: true,
            filterActive: isValueFilterActive(filters[id]),
            hasAnyFilters: propertyColumnIds.some((column) => isValueFilterActive(filters[column])),
            actions: {
              sortAscending: () => setSort(id, false),
              sortDescending: () => setSort(id, true),
              clearSorting: () => setSort(id, undefined),
              openFilter: () => {
                headerMenu.close();
                button.focus({ preventScroll: true });
                button.click();
              },
              clearColumnFilters: () => setFilter(id, undefined),
              clearAllFilters: () => setValueFilters({}),
            },
          }),
        };
      });
    });
  }
  function updateHeader() {
    for (const [id, button] of filterButtons) {
      const title = t(headerLabels[id]);
      headings[id].setSort(sortDirection(id));
      if (headings[id].label.textContent !== title) headings[id].label.textContent = title;
      button.setAttribute('aria-label', t('Filter {column}', { column: title }));
      setColumnFilterActive(button, isValueFilterActive(valueFilters()[id]) ? t('Filter applied') : undefined);
    }
  }
  const onSearch = (value: string) => {
    if (options.globalFilter === undefined) {
      query = value;
      refresh();
    }
    options.onGlobalFilterChange?.(value);
    if (options.globalFilter !== undefined) search.update(searchSettings());
  };
  function searchSettings() {
    const placeholder = options.searchPlaceholder ?? t('Search properties');
    return { type: 'search', placeholder, ariaLabel: placeholder, value: searchValue(), onChange: onSearch };
  }
  const search = createSearchInput(searchRow, searchSettings());
  function update(next: PropertyGridOptions) {
    const messagesChanged = options.messages !== next.messages;
    const queryChanged = options.sorting !== next.sorting || options.valueFilters !== next.valueFilters;
    options = next;
    if (next.rowHeight === undefined) root.style.removeProperty('--property-grid-row-height');
    else root.style.setProperty('--property-grid-row-height', next.rowHeight + 'px');
    rowHeight = next.rowHeight ?? themePixels(root.ownerDocument.defaultView!.getComputedStyle(root), '--property-grid-row-height', 32);
    if (scope !== next.localeScope) {
      unsubscribe?.();
      scope = next.localeScope;
      unsubscribe = scope?.subscribe(() => update(options));
    }
    const language = resolveLocale(next.locale ?? scope?.locale).locale;
    const languageChanged = locale !== language;
    if (languageChanged) compareValues = createGridValueComparer(language, true);
    if (schema !== next.schema || locale !== language) {
      metadata = indexPropertySchema(next.schema, language);
      if (metadata.descriptors.size !== next.schema.length) throw new Error('Property IDs must be unique');
      schema = next.schema;
    }
    locale = language;
    t = createGridTranslator(locale, next.messages);
    searchRow.hidden = !options.searchable;
    search.update(searchSettings());
    updateHeader();
    grip.setAttribute('aria-label', t('Resize {column}', { column: t('Property') }));
    const message = next.emptyContent ?? t('No properties.');
    if (typeof message === 'string') empty.textContent = message;
    else if (empty.firstChild !== message) empty.replaceChildren(message);
    root.className = ('property-grid data-grid-table ' + (next.className ?? '')).trim();
    root.setAttribute('aria-label', options.ariaLabel ?? t('Property grid'));
    refresh();
    if (languageChanged || messagesChanged || queryChanged) headerMenu.update();
    if (filterPopup && filterPopup.title !== t(headerLabels[filterPopup.id])) closeFilter();
    else filterPopup?.update();
  }
  function dispose() {
    unsubscribe?.();
    headerMenu.close();
    closeFilter();
    resize.dispose();
    search.dispose();
    rows.dispose();
    detachScroll();
    root.remove();
  }
  try {
    update(initial);
  } catch (error) {
    dispose();
    throw error;
  }
  return { update, dispose };
}
