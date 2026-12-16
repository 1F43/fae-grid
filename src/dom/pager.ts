/** Manages value changes for pager. */

import { createComboBox } from '@fae-suite/ui/combo-box';
import type { ComboBoxSettings, Translator } from '@fae-suite/ui';
export interface PagerSettings {
  pageIndex: number;
  pageSize: number;
  totalRowCount: number;
  pageSizes?: readonly number[];
  locale: string;
  t: Translator;
  onChange(page: number, size?: number): void;
}
export function attachPager(root: HTMLElement, initial: PagerSettings) {
  const doc = root.ownerDocument,
    count = doc.createElement('span'),
    status = doc.createElement('span'),
    label = doc.createElement('div'),
    title = doc.createElement('span'),
    select = doc.createElement('div');
  const prev = doc.createElement('button'),
    next = doc.createElement('button');
  prev.type = next.type = 'button';
  root.className = 'data-grid-pager';
  label.className = 'data-grid-page-size';
  count.className = 'data-grid-pager-count';
  status.className = 'data-grid-page-status';
  label.append(title, select);
  root.append(count, label, prev, status, next);
  let settings = initial,
    lastOptions = '';
  prev.onclick = () => settings.onChange(settings.pageIndex - 1);
  next.onclick = () => settings.onChange(settings.pageIndex + 1);
  let picker: ReturnType<typeof createComboBox> | undefined;
  let options: ComboBoxSettings['options'] = [];
  function update(value: PagerSettings) {
    settings = value;
    const { t, locale, pageSize, pageIndex, totalRowCount } = settings,
      pages = Math.max(1, Math.ceil(totalRowCount / pageSize));
    root.setAttribute('aria-label', t('Pagination'));
    count.textContent = t('{count} rows', { count: totalRowCount.toLocaleString(locale) });
    title.textContent = t('Rows per page');
    const sizes = [...new Set([...(settings.pageSizes ?? [20, 50, 100]), pageSize])].sort((a, b) => a - b);
    const key = JSON.stringify([locale, sizes]);
    if (key !== lastOptions) {
      lastOptions = key;
      options = sizes.map(size => ({ value: String(size), label: size.toLocaleString(locale) }));
    }
    const choice = { options, locale, t, ariaLabel: title.textContent, value: String(pageSize),
      onChange: (size: string) => settings.onChange(0, Number(size)) };
    if (picker) picker.update(choice);
    else picker = createComboBox(select, choice);
    prev.textContent = t('Previous');
    next.textContent = t('Next');
    prev.disabled = pageIndex === 0;
    next.disabled = pageIndex >= pages - 1;
    status.textContent = t('Page {page} of {count}', {
      page: (pageIndex + 1).toLocaleString(locale),
      count: pages.toLocaleString(locale),
    });
  }
  update(initial);
  return { update, dispose() { picker?.dispose(); root.replaceChildren(); } };
}
