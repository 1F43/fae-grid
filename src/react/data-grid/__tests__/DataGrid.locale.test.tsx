/** Checks that data grid locale refreshes cached enum text when messages change within the same locale. */

import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocaleProvider, useLocale, createTranslator, type Messages } from '@fae-suite/ui/localization';
import { PropertyGrid } from '../../property-grid/PropertyGrid';
import { formatUserDateTime } from '@fae-suite/ui/formatting';
import { DataGrid } from '../DataGrid';
import { DataGridFilterPopup } from '../DataGridFilterPopup';
import type { DataGridColumn } from '../DataGrid.types';


const occurredAt = new Date(2026, 8, 4, 13, 45);
const rows = [{ id: 'one', occurredAt, amount: 1.23456789, blank: '' }];
const columns: DataGridColumn<(typeof rows)[number]>[] = [
  { id: 'occurredAt', header: 'App date', accessor: row => row.occurredAt, dataType: 'datetime' },
  { id: 'amount', header: 'App amount', accessor: row => row.amount, dataType: 'number' },
  { id: 'blank', header: 'App blank', accessor: row => row.blank },
];

const enumMessages: Record<string, Messages> = {
  en: { Draft: 'Draft', Active: 'Active', Paused: 'Paused', Closed: 'Closed', Archived: 'Archived', Unset: 'Not set' },
  fr: { Draft: 'Brouillon', Active: 'Actif', Paused: 'En pause', Closed: 'Fermé', Archived: 'Archivé', Unset: 'Non défini' },
  es: { Draft: 'Borrador', Active: 'Activo', Paused: 'En pausa', Closed: 'Cerrado', Archived: 'Archivado', Unset: 'Sin definir' },
  de: { Draft: 'Entwurf', Active: 'Aktiv', Paused: 'Pausiert', Closed: 'Geschlossen', Archived: 'Archiviert', Unset: 'Nicht festgelegt' },
};
const enumRows = [0, 1, 2, 3, 4, 99, null].map((status, id) => ({ id: String(id), status }));
type EnumRow = (typeof enumRows)[number];
const enumId = (row: EnumRow) => row.id;
const enumKey = (value: unknown) => value == null ? 'Unset' : ['Draft', 'Active', 'Paused', 'Closed', 'Archived'][Number(value)] ?? String(value);
function EnumBadge({ value }: { value: unknown }) {
  const { t } = useLocale();
  return <span className="enum-badge">{t(enumKey(value))}</span>;
}

describe('grid locale integration', () => {
  it.each([
    { remote: false, badge: false }, { remote: true, badge: false },
    { remote: false, badge: true }, { remote: true, badge: true },
  ])('keeps enum labels, search and selection localized (remote=$remote, badge=$badge)', async ({ remote, badge }) => {
    const onLayoutStateChange = vi.fn();
    const load = vi.fn(async () => ({ items: enumRows.map(row => ({ key: `enum:${row.id}`, label: String(row.status), row })) }));
    const source = { load, debounceMs: 0 };
    function Grid() {
      const { t } = useLocale();
      const enumColumns = React.useMemo<DataGridColumn<EnumRow>[]>(() => [{
        id: 'status', header: 'Status', accessor: row => row.status,
        cell: ({ value }) => badge ? <EnumBadge value={value} /> : t(enumKey(value)),
        filterLabel: badge ? ({ value }) => t(enumKey(value)) : undefined,
      }], [t]);
      return <DataGrid rows={enumRows} getRowId={enumId} columns={enumColumns} remoteOperations={{ filtering: true }}
        onLayoutStateChange={onLayoutStateChange} filterOptionsSource={remote ? source : undefined} requestLimit={false} />;
    }
    const grid = (locale: string) => <LocaleProvider locale={locale} messages={enumMessages[locale]}><Grid /></LocaleProvider>;
    const view = render(grid('en'));
    fireEvent.click(screen.getByRole('button', { name: 'Filter Status' }));
    await within(screen.getByRole('dialog')).findByRole('checkbox', { name: 'Active' });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('checkbox', { name: 'Active' }));
    await waitFor(() => expect(onLayoutStateChange).toHaveBeenCalled());
    const selectedKey = remote ? 'enum:1' : 'number:1';
    expect(onLayoutStateChange.mock.lastCall![0].valueFilters.status).toEqual({ mode: 'exclude', keys: [selectedKey] });
    for (const locale of ['en', 'fr', 'es', 'de']) {
      view.rerender(grid(locale));
      const popup = within(screen.getByRole('dialog'));
      const t = createTranslator(locale, enumMessages[locale]);
      const tableLabels = Array.from(view.container.querySelectorAll('[role="cell"][data-column-id="status"]'), cell => cell.textContent);
      for (const row of enumRows) {
        const label = t(enumKey(row.status));
        expect(tableLabels).toContain(label);
        const option = popup.getByRole('checkbox', { name: label });
        expect((option as HTMLInputElement).checked).toBe(row.status !== 1);
      }
      expect(load).toHaveBeenCalledTimes(remote ? 1 : 0);
    }
    const popup = within(screen.getByRole('dialog'));
    const search = popup.getByRole('textbox');
    fireEvent.change(search, { target: { value: 'GESCHLOSSEN' } });
    if (remote) {
      await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
      expect(load.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ search: 'GESCHLOSSEN' }));
    } else {
      expect(popup.getAllByRole('checkbox')).toHaveLength(2);
      expect(popup.getByRole('checkbox', { name: 'Geschlossen' })).toBeInTheDocument();
    }
  });

  it('refreshes cached enum text when messages change within the same locale', async () => {
    const translator = { current: createTranslator('en', enumMessages.en) };
    const stableColumns: DataGridColumn<EnumRow>[] = [{ id: 'status', header: 'Status', accessor: row => row.status,
      cell: ({ value }) => translator.current(enumKey(value)) }];
    const load = vi.fn(async () => ({ items: enumRows.map(row => ({ key: `enum:${row.id}`, label: String(row.status), row })) }));
    const grid = (messages: Messages) => <LocaleProvider locale="en" messages={messages}>
      <DataGrid columns={stableColumns} rows={enumRows} getRowId={enumId} filterOptionsSource={{ load }} requestLimit={false} />
    </LocaleProvider>;
    const view = render(grid(enumMessages.en));
    fireEvent.click(screen.getByRole('button', { name: 'Filter Status' }));
    await within(screen.getByRole('dialog')).findByRole('checkbox', { name: 'Closed' });
    const overrides = { ...enumMessages.en, Closed: 'Finished' };
    translator.current = createTranslator('en', overrides);
    view.rerender(grid(overrides));
    expect(view.container.querySelectorAll('[role="cell"]')[3]).toHaveTextContent('Finished');
    expect(within(screen.getByRole('dialog')).getByRole('checkbox', { name: 'Finished' })).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).queryByRole('checkbox', { name: 'Closed' })).not.toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('localizes unloaded server enums and keeps identically translated values independently selectable', async () => {
    const onLayoutStateChange = vi.fn();
    const sourceRows = enumRows.slice(0, 2);
    const load = vi.fn(async () => ({ items: sourceRows.map(row => ({ key: `enum:${row.id}`, label: String(row.status), row })) }));
    function Grid({ loaded }: { loaded: boolean }) {
      const { t } = useLocale();
      const definition: DataGridColumn<EnumRow>[] = [{ id: 'status', header: 'Status', accessor: row => row.status,
        cell: ({ value }) => <EnumBadge value={value} />, filterLabel: ({ value }) => t(enumKey(value)) }];
      return <DataGrid columns={definition} rows={loaded ? sourceRows : []} getRowId={enumId} filterOptionsSource={{ load }}
        onLayoutStateChange={onLayoutStateChange} requestLimit={false} />;
    }
    const messages = { ...enumMessages.fr, Draft: 'En cours', Active: 'En cours' };
    const grid = (loaded: boolean) => <LocaleProvider locale="fr" messages={messages}><Grid loaded={loaded} /></LocaleProvider>;
    const view = render(grid(true));
    expect(within(view.container).getAllByText('En cours')).toHaveLength(2);
    view.rerender(grid(false));
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer Status' }));
    const choices = await within(screen.getByRole('dialog')).findAllByRole('checkbox', { name: 'En cours' });
    expect(choices).toHaveLength(2);
    fireEvent.click(choices[0]);
    expect(choices[0]).not.toBeChecked();
    expect(choices[1]).toBeChecked();
    await waitFor(() => expect(onLayoutStateChange).toHaveBeenCalled());
    expect(onLayoutStateChange.mock.lastCall![0].valueFilters.status).toEqual({ mode: 'exclude', keys: ['enum:0'] });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: 'number', value: 1234.56789, dataType: 'number' as const },
    { name: 'numeric string', value: '1234.56789', dataType: 'number' as const },
    { name: 'datetime', value: '2026-04-09 13:38:04.864545-07', dataType: 'datetime' as const },
    { name: 'raw datetime', value: '2026-04-09 13:38:04.864545-07', dataType: 'datetime' as const, adaptiveDateTime: false },
  ])('matches server $name options to table cells and reformats cached options on locale changes', async ({ value, dataType, adaptiveDateTime }) => {
    const data = [{ id: 'sample', value }];
    const load = vi.fn(async () => ({ items: [{ key: 'opaque', label: String(value), value }] }));
    const grid = (locale: string) => <LocaleProvider locale={locale}><DataGrid rows={data} getRowId={row => row.id}
      columns={[{ id: 'value', header: 'Value', accessor: row => row.value, dataType, adaptiveDateTime }]}
      filterOptionsSource={{ load }} requestLimit={false} /></LocaleProvider>;
    const view = render(grid('fr-CA'));
    const tableText = () => {
      const cell = view.container.querySelector('[role="cell"][data-column-id="value"]')!;
      return (cell.querySelector('.is-full') ?? cell).textContent!;
    };
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer Value' }));
    expect(await within(screen.getByRole('dialog')).findByRole('checkbox', { name: tableText() })).toBeInTheDocument();
    view.rerender(grid('de-DE'));
    expect(within(screen.getByRole('dialog')).getByRole('checkbox', { name: tableText() })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Value filtern' }));
    expect(await within(screen.getByRole('dialog')).findByRole('checkbox', { name: tableText() })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reuses custom cells and editor formats for remote values outside loaded pages', async () => {
    type RecordRow = { id: string; amount: number; currency: string };
    const sample = { id: 'sample', amount: 23.45, currency: 'EUR' };
    const other = { id: 'other', amount: 4.5, currency: 'USD' };
    const customColumns: DataGridColumn<RecordRow>[] = [
      { id: 'cell', header: 'Cell', accessor: row => row.amount,
        cell: ({ value, row }) => <strong className="currency-value">{row.currency} {Number(value).toFixed(2)}</strong> },
      { id: 'editor', header: 'Editor', accessor: row => row.amount, editor: {
        ariaLabel: 'Currency editor', format: (value, { row }) => `${row.currency} ${Number(value).toFixed(3)}`, onCommit: vi.fn(),
      } },
    ];
    const load = vi.fn(async () => ({ items: [{ key: 'opaque', label: 'raw server label', row: sample }] }));
    const grid = (data: RecordRow[]) => <DataGrid columns={customColumns} rows={data} getRowId={row => row.id}
      filterOptionsSource={{ load }} requestLimit={false} />;
    const view = render(grid([sample]));
    const cellMarkup = view.container.querySelector('[data-column-id="cell"][role="cell"]')!.innerHTML;
    const editorText = (screen.getByRole('textbox', { name: 'Currency editor' }) as HTMLInputElement).value;
    view.rerender(grid([other]));
    fireEvent.click(screen.getByRole('button', { name: 'Filter Cell' }));
    await within(screen.getByRole('dialog')).findByRole('checkbox', { name: 'EUR 23.45' });
    expect(document.querySelector('.data-grid-filter-presented-value')!.innerHTML).toBe(cellMarkup);
    view.rerender(grid([{ ...sample, currency: 'GBP' }]));
    expect(within(screen.getByRole('dialog')).getByRole('checkbox', { name: 'GBP 23.45' })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
    view.rerender(grid([other]));
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Filter Editor' }));
    expect(await within(screen.getByRole('dialog')).findByRole('checkbox', { name: editorText })).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).queryByRole('textbox', { name: 'Currency editor' })).not.toBeInTheDocument();
  });

  it('reuses a loaded custom cell for legacy server labels and indexes Date objects', async () => {
    const dateRows = [{ id: 'one', value: occurredAt }];
    const dateColumns: DataGridColumn<(typeof dateRows)[number]>[] = [{ id: 'date', header: 'Date',
      accessor: row => row.value, dataType: 'datetime', adaptiveDateTime: false,
      cell: ({ value }) => <strong>{(value as Date).toLocaleDateString('de-DE')}</strong> }];
    const view = render(<DataGrid rows={dateRows} getRowId={row => row.id} columns={dateColumns} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter Date' }));
    expect(within(screen.getByRole('dialog')).getByRole('checkbox', { name: '4.9.2026 (1)' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    const load = vi.fn(async () => ({ items: [{ key: 'opaque', label: occurredAt.toISOString() }] }));
    view.rerender(<DataGrid rows={dateRows} getRowId={row => row.id} columns={dateColumns} filterOptionsSource={{ load }} requestLimit={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter Date' }));
    expect(await within(screen.getByRole('dialog')).findByRole('checkbox', { name: '4.9.2026' })).toBeInTheDocument();
  });

  it('matches table datetime formatting and keeps precise filter keys', async () => {
    const timestamps = [
      '2026-04-09 13:38:04.864545-07',
      '2026-04-09 13:38:04.864495-07',
      '2026-05-09 13:38:04.864495-07',
      '2026-06-09 13:38:04.579165-07',
      '2026-06-10 13:38:04.642658-07',
      '2026-06-11 13:38:04.680662-07',
    ];
    const dateRows = timestamps.map((value, id) => ({ id: String(id), value }));
    const onLayoutStateChange = vi.fn();
    const view = render(<LocaleProvider locale="fr">
      <DataGrid rows={dateRows} getRowId={row => row.id} onLayoutStateChange={onLayoutStateChange}
        columns={[{ id: 'date', header: 'Date', accessor: row => row.value, dataType: 'datetime' }]} />
    </LocaleProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer Date' }));
    const popup = within(screen.getByRole('dialog'));
    const expected = formatUserDateTime(new Date('2026-04-09T13:38:04.864-07:00'), false, false, 'fr');
    expect(view.container.querySelector('[data-column-id="date"] .is-full')).toHaveTextContent(expected);
    expect(popup.getAllByText(expected)).toHaveLength(2);
    expect(popup.queryByText(timestamps[0])).not.toBeInTheDocument();
    fireEvent.change(popup.getByRole('textbox'), { target: { value: expected } });
    const choices = popup.getAllByRole('checkbox');
    expect(choices).toHaveLength(3); // Select all and two distinct timestamps with the same table presentation.
    fireEvent.click(choices[1]);
    await waitFor(() => expect(onLayoutStateChange).toHaveBeenCalled());
    const filter = onLayoutStateChange.mock.lastCall![0].valueFilters.date;
    expect(filter).toEqual({ mode: 'exclude', keys: [`string:${timestamps[1]}`] });
    expect(choices[2]).toBeChecked();
  });

  it.each([
    ['date', '2026-04-09'],
    ['time', '13:38:04'],
  ] as const)('preserves supplied %s presentation without applying a second formatter', (dataType, raw) => {
    render(<DataGridFilterPopup anchorRect={new DOMRect(0, 0, 100, 30)} columnId="date" columnLabel="Date"
      dataType={dataType} options={[
        { key: 'raw', label: raw },
        { key: 'invalid', label: '2026-02-31' },
        { key: 'blank:', label: '(Blank)' },
        { key: 'custom', label: raw, content: <strong>Application date</strong> },
      ]} onToggle={vi.fn()} onToggleAll={vi.fn()} onComparisonChange={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(raw)).toBeInTheDocument();
    expect(screen.getByText('2026-02-31')).toBeInTheDocument();
    expect(screen.getByText('(Blank)')).toBeInTheDocument();
    expect(screen.getByText('Application date')).toBeInTheDocument();
  });

  it('formats remote timestamp labels without changing opaque server keys', async () => {
    const onLayoutStateChange = vi.fn();
    render(<DataGrid rows={[{ id: 'one', value: '2026-04-09' }]} getRowId={row => row.id}
      columns={[{ id: 'date', header: 'Date', accessor: row => row.value, dataType: 'datetime' }]}
      requestLimit={false} onLayoutStateChange={onLayoutStateChange}
      filterOptionsSource={{ load: async () => ({ items: [
        { key: 'server:opaque', label: '2026-04-09 13:38:04.864545-07' },
      ] }) }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter Date' }));
    const expected = formatUserDateTime(new Date('2026-04-09T13:38:04.864-07:00'));
    const option = await within(screen.getByRole('dialog')).findByRole('checkbox', { name: expected });
    fireEvent.click(option);
    await waitFor(() => expect(onLayoutStateChange).toHaveBeenCalled());
    expect(onLayoutStateChange.mock.lastCall![0].valueFilters.date).toEqual({ mode: 'exclude', keys: ['server:opaque'] });
  });

  it('refreshes memoized dates and an open menu without translating app labels', () => {
    const customItems = vi.fn(() => [{ label: 'App action', action: vi.fn() }]);
    const grid = (locale: string) => <LocaleProvider locale={locale}>
      <DataGrid columns={columns} rows={rows} getRowId={row => row.id} paging
        getHeaderContextMenuItems={customItems} />
    </LocaleProvider>;
    const view = render(grid('fr-CA'));
    expect(screen.getByRole('table', { name: 'Grille de données' })).toBeInTheDocument();
    expect(view.container.querySelector('.is-full')).toHaveTextContent(formatUserDateTime(occurredAt, false, false, 'fr-CA'));
    fireEvent.contextMenu(screen.getByRole('columnheader', { name: /App amount/ }));
    expect(screen.getByText('Trier par ordre croissant')).toBeInTheDocument();
    view.rerender(grid('de-DE'));
    expect(screen.getByText('Aufsteigend sortieren')).toBeInTheDocument();
    expect(screen.getByText('App action')).toBeInTheDocument();
    expect(customItems).toHaveBeenCalledTimes(1);
    expect(view.container.querySelector('.is-full')).toHaveTextContent(formatUserDateTime(occurredAt, false, false, 'de-DE'));
    expect(screen.getByText('Seite 1 von 1')).toBeInTheDocument();
  });

  it('refreshes blank filter labels in an open portal when locale changes', () => {
    const grid = (locale: string) => <LocaleProvider locale={locale}>
      <DataGrid columns={columns} rows={rows} getRowId={row => row.id} />
    </LocaleProvider>;
    const view = render(grid('fr'));
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer App blank' }));
    expect(screen.getByText('(Vide)')).toBeInTheDocument();
    view.rerender(grid('es'));
    expect(screen.getByRole('dialog', { name: 'Filtrar App blank' })).toBeInTheDocument();
    expect(screen.getByText('(Vacío)')).toBeInTheDocument();
    expect(screen.getByText('Seleccionar todo')).toBeInTheDocument();
  });

  it('preserves numeric precision and explicit property content', () => {
    render(<LocaleProvider locale="de-DE" messages={{ Property: 'App property heading' }}>
      <DataGrid columns={columns} rows={rows} getRowId={row => row.id}
        summaries={{ totalItems: [{ columnId: 'amount', summaryType: 'sum' }] }} />
      <PropertyGrid searchable searchPlaceholder="App search" ariaLabel="App properties"
        schema={[{ id: 'amount', label: 'App value', editor: 'readonly' }]}
        values={{ amount: 1.23456789 }} onValueChange={vi.fn()} />
    </LocaleProvider>);
    expect(screen.getAllByText('1,23456789')).toHaveLength(3);
    const heading = screen.getByRole('columnheader', { name: /^App property heading/ });
    expect(within(heading).getByRole('button', { name: 'App property heading' })).toBeInTheDocument();
    expect(screen.getByRole('grid', { name: 'App properties' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('App search')).toBeInTheDocument();
    expect(screen.getByText('Allgemein')).toBeInTheDocument();
  });

  it('updates explicit numeric fallback cells while preserving custom cells, editors, and raw values', () => {
    const numericColumns: DataGridColumn<(typeof rows)[number]>[] = [
      columns[1],
      { ...columns[1], id: 'custom', cell: ({ value }) => `App ${value}` },
      { ...columns[1], id: 'editor', editor: { type: 'number', ariaLabel: 'App editor', onCommit: vi.fn() } },
      { id: 'raw', header: 'Raw', accessor: row => row.amount },
      { ...columns[1], id: 'string', accessor: row => String(row.amount) },
    ];
    const grid = (locale: string) => <LocaleProvider locale={locale}>
      <DataGrid columns={numericColumns} rows={rows} getRowId={row => row.id} columnVirtualization={false} />
    </LocaleProvider>;
    const view = render(grid('en'));
    const cell = (id: string) => view.container.querySelector(`[role="cell"][data-column-id="${id}"]`);
    expect(cell('amount')).toHaveTextContent('1.23456789');
    view.rerender(grid('de-DE'));
    expect(cell('amount')).toHaveTextContent('1,23456789');
    expect(cell('custom')).toHaveTextContent('App 1.23456789');
    expect(screen.getByRole('spinbutton', { name: 'App editor' })).toHaveValue(1.23456789);
    expect(cell('raw')).toHaveTextContent('1.23456789');
    expect(cell('string')).toHaveTextContent('1.23456789');
    view.rerender(grid('en'));
    expect(cell('amount')).toHaveTextContent('1.23456789');
  });
});
