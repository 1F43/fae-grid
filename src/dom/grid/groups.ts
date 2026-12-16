/** Connects data grid, grouping, and menu for groups. */

import { createDropdownChevron, setChevronOpen } from '@fae-suite/ui/dropdown-chevron';
import type { DataGridStore } from '../../data/DataGrid.types.js';
import { groupGridRows, type GridGroup } from '../../data/grouping.js';
import { groupCommands } from '../../data/menu.js';
import { formatDataGridSummary, resolveDataGridSummaries } from '../../data/summary.js';
import type { VirtualRow } from '../virtualRows.js';
import type { DataGridOptions, GridGroupContext } from './gridTypes.js';
import type { GridWorkspace } from './workspace.js';

export class GridGroups<T> {
  constructor(private readonly workspace: GridWorkspace<T>) {}

  groupRevision = 0;

  treeCache:
    | {
        rows: readonly string[];
        revision: number;
        path: NonNullable<DataGridOptions<T>['grouping']>['getPath'];
        tree: ReturnType<typeof groupGridRows<string, string | Node>>;
      }
    | undefined;
  byId = new Map<string, GridGroup<string, string | Node>>();
  private readonly groupOverrides = new Map<string, boolean>();

  releaseControl(collapsed: ReadonlySet<string>) {
    this.groupOverrides.clear();
    for (const id of this.byId.keys()) this.groupOverrides.set(id, !collapsed.has(id));
  }

  readonly groupData = (id: string) => {
    const group = this.byId.get(id)!;
    return {
      id,
      label: group.label,
      depth: group.depth,
      rows: group.rows.map((key) => this.workspace.model.store.getRow(key)!),
    };
  };

  expanded = (id: string) => {
    const { model } = this.workspace;
    if (model.options.collapsedGroupIds) return !model.options.collapsedGroupIds.has(id);
    const override = this.groupOverrides.get(id);
    if (override !== undefined) return override;
    const initial = model.options.grouping?.defaultExpanded;
    return typeof initial === 'function' ? initial(this.groupData(id)) : initial !== false;
  };

  readonly groupContext = (id: string): GridGroupContext<T> => ({
    ...this.groupData(id),
    expanded: this.expanded(id),
    toggleExpanded: () => this.setGroups([id], !this.expanded(id)),
  });

  setGroups = (ids: readonly string[], next: boolean) => {
    const { model, query } = this.workspace;
    if (!model.options.collapsedGroupIds) {
      for (const id of ids) this.groupOverrides.set(id, next);
      query.refresh();
    }
    for (const id of ids) model.options.onGroupExpandedChange?.(id, next);
  };

  mountGroup = (id: string): VirtualRow => {
    const owner = this;
    const { surface, model, menus, pages, columns } = this.workspace;
    const el = surface.element('data-grid-row-block', 'row');
    const button = surface.doc.createElement('button');
    button.className = 'data-grid-group-row';
    button.type = 'button';
    button.dataset.rowFocus = '';
    const chevron = createDropdownChevron(surface.doc, 'right');
    el.dataset.gridNavigationKey = 'group:' + id;
    const groupCell = surface.element(
      'data-grid-group-cell',
      model.options.semanticRole === 'table' ? 'cell' : 'gridcell',
    );
    groupCell.append(button);
    el.append(groupCell);
    button.onclick = () => this.setGroups([id], !this.expanded(id));
    function open(event: MouseEvent | KeyboardEvent) {
      const group = owner.byId.get(id)!;
      const actions = {
        expand: () => owner.setGroups([id], true),
        collapse: () => owner.setGroups([id], false),
        expandAll: () => owner.setGroups([...owner.byId.keys()], true),
        collapseAll: () => owner.setGroups([...owner.byId.keys()], false),
      };
      const custom = model.options.getGroupContextMenuItems?.(owner.groupContext(id), actions);
      menus.showCommands(
        event,
        typeof group.label === 'string' ? group.label : (group.label.textContent ?? id),
        (t) => groupCommands({ t, actions, expanded: owner.expanded(id) }),
        custom,
      );
    }
    button.oncontextmenu = open;
    button.onkeydown = (event) => {
      if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
        open(event);
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const rtl = button.matches(':dir(rtl)');
        const expand = (event.key === 'ArrowRight') !== rtl;
        event.preventDefault();
        if (expand !== owner.expanded(id)) owner.setGroups([id], expand);
      }
    };
    return {
      element: el,
      update(index) {
        const group = owner.byId.get(id)!;
        button.style.setProperty('--data-grid-group-depth', String(group.depth));
        const expanded = owner.expanded(id);
        button.setAttribute('aria-expanded', String(expanded));
        setChevronOpen(chevron, expanded);
        groupCell.setAttribute('aria-colspan', String(columns.displayColumns.length));
        el.setAttribute(
          'aria-rowindex',
          String(
            index +
              (model.options.showHeader === false ? 1 : 2) +
              (pages.paging && pages.paging.mode !== 'infinite' && !model.options.grouping
                ? pages.effectiveIndex * pages.effectiveSize
                : 0),
          ),
        );
        const label = surface.doc.createElement('span');
        label.className = 'data-grid-group-label';
        label.append(model.options.grouping?.renderGroup?.(owner.groupContext(id)) ?? group.label);
        button.replaceChildren(chevron, label);
        if (model.options.summaries?.groupItems?.length) {
          const records = group.rows.map((key) => model.store.getRow(key)!);
          for (const summary of resolveDataGridSummaries(
            model.options.summaries.groupItems,
            records,
            columns.columnById,
            model.options.summaries.remoteGroupValues?.[id],
            id,
            model.options.locale,
          )) {
            const item = surface.doc.createElement('span');
            item.className = 'data-grid-group-summary';
            const label = summary.item.renderLabel?.(id) ?? summary.item.label;
            if (label) {
              const title = surface.doc.createElement('span');
              title.className = 'data-grid-group-summary-label';
              title.append(label);
              item.append(title, ' ');
            }
            item.append(formatDataGridSummary(summary, records, id, model.options.locale) ?? '');
            button.append(item);
          }
        }
        const count = surface.doc.createElement('span');
        count.className = 'data-grid-group-count';
        count.textContent = String(group.rows.length);
        if (!model.options.grouping?.renderGroup) button.append(' ', count);
      },
    };
  };

  mountDetail = (id: string): VirtualRow => {
    const { surface, model, columns } = this.workspace;
    const el = surface.element('data-grid-row-block data-grid-detail data-grid-detail-row', 'row'),
      content = surface.element('data-grid-detail-scroll', 'gridcell');
    if (this.workspace.rows.enteringDetails.has(id)) content.classList.add('ui-disclosure-enter');
    el.append(content);
    el.tabIndex = 0;
    el.dataset.gridNavigationKey = 'detail:' + id;
    let source: DataGridStore<T> | undefined,
      stop: (() => void) | undefined,
      factory: typeof model.options.mountDetail,
      view: ReturnType<NonNullable<typeof factory>> | undefined;
    function paint() {
      const row = model.store.getRow(id);
      if (row === undefined) return;
      const next = { row, rowId: id };
      if (factory !== model.options.mountDetail) {
        view?.dispose();
        content.replaceChildren();
        factory = model.options.mountDetail;
        view = factory?.(content, next);
      } else view?.update(next);
    }
    return {
      element: el,
      update(index) {
        if (source !== model.store) {
          stop?.();
          source = model.store;
          stop = model.store.subscribeRow(id, paint);
        }
        el.setAttribute('aria-rowindex', String(index + (model.options.showHeader === false ? 1 : 2)));
        content.setAttribute('aria-colspan', String(columns.displayColumns.length));
        paint();
      },
      dispose() {
        stop?.();
        view?.dispose();
      },
    };
  };
}
