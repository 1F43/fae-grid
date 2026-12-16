/** Exercises grid in a real browser using click, keyboard, pointer, and form input interactions. */

import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import path from 'node:path';

const bundle = await build({
  stdin: {
    contents:
      "export {createComboBox,createApplicationTabs} from '@fae-suite/ui'; export * from '@fae-suite/grid'; export {defineDataGrid} from '@fae-suite/grid/element'; import '@fae-suite/grid/dom.css';",
    resolveDir: process.cwd(),
  },
  outdir: 'site',
  format: 'iife',
  globalName: 'gridKit',
  loader: { '.woff2': 'dataurl' },
  bundle: true,
  write: false,
});
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
);
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent(
    '<section id="combo"></section><section id="props" style="height:220px"></section><section id="grid" style="height:240px"></section>',
  );
  await page.addStyleTag({ content: bundle.outputFiles.find((file) => file.path.endsWith('.css')).text });
  await page.addScriptTag({ content: bundle.outputFiles.find((file) => file.path.endsWith('.js')).text });
  await page.evaluate(() => {
    const options = Array.from({ length: 2000 }, (_, i) => ({ label: 'Entry ' + i, value: String(i) }));
    gridKit.createComboBox(document.querySelector('#combo'), {
      options,
      value: '0',
      ariaLabel: 'Entries',
      onChange: (v) => {
        window.selected = v;
      },
    });
    const schema = [
      { id: 'title', label: 'Title' },
      { id: 'choice', label: 'Choice', editor: 'select', options: options.slice(0, 3) },
    ];
    const settings = {
      schema,
      values: { title: 'Inventory', choice: '1' },
      onValueChange(id, v) {
        settings.values = { ...settings.values, [id]: v };
        properties.update(settings);
      },
    };
    const properties = gridKit.createPropertyGrid(document.querySelector('#props'), settings);
    window.store = gridKit.createDataGridStore({ initialRows: options, getRowId: (row) => row.value });
    const gridOptions = () => ({
      store,
      columns: [{ id: 'label', header: 'Item', accessor: (row) => row.label, sortable: true }],
    });
    const grid = gridKit.createDataGrid(document.querySelector('#grid'), gridOptions());
    window.refreshGrid = () => grid.update(gridOptions());
  });
  await page.getByRole('button', { name: 'Entries' }).click();
  await page.getByRole('searchbox').press('ArrowDown');
  const focusedOption = page.getByRole('option').and(page.locator(':focus'));
  await focusedOption.press('End');
  assert.ok((await page.getByRole('option').count()) < 80);
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => window.selected), '1999');
  await page.getByRole('textbox', { name: 'Title' }).fill('Changed');
  await page.getByRole('button', { name: 'Choice' }).click();
  await page.getByRole('option', { name: 'Entry 2', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Choice' }).textContent(), 'Entry 2');
  assert.ok(await page.getByRole('gridcell', { name: 'Entry 0', exact: true }).isVisible());
  const gridThumb = page.locator('#grid .ui-overlay-thumb[data-axis="y"]:not([hidden])');
  await gridThumb.waitFor({ state: 'attached' });
  assert.deepEqual(await gridThumb.evaluate(thumb => {
    const style = getComputedStyle(thumb);
    const viewport = thumb.parentElement.querySelector('.grid-scroll-viewport');
    return [getComputedStyle(viewport).scrollbarWidth, style.width, style.borderTopLeftRadius];
  }), ['none', '3px', '1.5px']);
  await page.evaluate(() => store.applyTransaction({ update: [{ id: '0', changes: { label: 'Updated' } }] }));
  assert.ok(await page.getByRole('gridcell', { name: 'Updated', exact: true }).isVisible());
  const liveHeader = page.locator('#grid').getByRole('columnheader');
  const liveFilter = liveHeader.getByRole('button', { name: 'Filter Item' });
  const filterAnchor = await liveFilter.elementHandle();
  const anchorBounds = await liveFilter.boundingBox();
  await page.evaluate(() => refreshGrid());
  assert(await liveFilter.evaluate((button, anchor) => button === anchor, filterAnchor));
  assert.deepEqual(await liveFilter.boundingBox(), anchorBounds);
  await liveFilter.click();
  const liveFilterPanel = page.getByRole('dialog', { name: 'Filter Item' });
  const filterViewport = liveFilterPanel.locator('.data-grid-filter-viewport');
  const scrollTop = await filterViewport.evaluate(async (viewport) => {
    viewport.scrollTop = 400;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return viewport.scrollTop;
  });
  assert(scrollTop > 0);
  const filterBounds = await liveFilterPanel.boundingBox();
  assert(filterBounds);
  await page.evaluate(() => {
    store.applyTransaction({ update: [{ id: '1', changes: { label: 'Latest' } }] });
    refreshGrid();
  });
  assert(await page.getByRole('gridcell', { name: 'Latest', exact: true }).isVisible());
  assert.deepEqual(await liveFilterPanel.boundingBox(), filterBounds);
  assert.equal(await filterViewport.evaluate((viewport) => viewport.scrollTop), scrollTop);
  const filterSearch = liveFilterPanel.getByPlaceholder('Search values');
  await filterSearch.fill('Latest');
  await page.waitForFunction(() => {
    const popup = document.querySelector('[role="dialog"][aria-label="Filter Item"]');
    const viewport = popup.querySelector('.data-grid-filter-viewport');
    const [all, option] = viewport.querySelectorAll('label');
    return option?.textContent.includes('Latest') && popup.clientWidth < 360 &&
      viewport.scrollWidth === viewport.clientWidth && viewport.scrollHeight === viewport.clientHeight &&
      Math.abs(all.getBoundingClientRect().bottom - option.getBoundingClientRect().top) <= 1 &&
      Math.abs(option.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom) <= 1;
  });
  const searchingBounds = await liveFilterPanel.boundingBox();
  await page.evaluate(() => {
    store.replaceRows(Array.from({ length: 4 }, (_, index) => ({ value: String(index), label: 'Fresh ' + index })));
    refreshGrid();
  });
  assert(await page.getByRole('gridcell', { name: 'Fresh 0', exact: true }).isVisible());
  assert(await filterSearch.evaluate((input) => input === document.activeElement && input.value === 'Latest'));
  assert(await liveFilterPanel.getByRole('checkbox', { name: 'Latest (1)' }).isVisible());
  assert.deepEqual(await liveFilterPanel.boundingBox(), searchingBounds);
  await filterSearch.fill('');
  assert(await liveFilterPanel.getByRole('checkbox', { name: 'Fresh 0 (1)' }).isVisible());
  assert(await filterSearch.isVisible());
  await page.keyboard.press('Escape');
  assert(await filterAnchor.evaluate((button) => button === document.activeElement));
  await liveFilter.click();
  assert(await liveFilterPanel.getByRole('checkbox', { name: 'Fresh 0 (1)' }).isVisible());
  assert.equal(await filterSearch.isVisible(), false);
  await page.keyboard.press('Escape');
  const liveSort = liveHeader.getByRole('button', { name: 'Item', exact: true });
  const sortButton = await liveSort.elementHandle();
  await liveSort.press('Enter');
  assert.equal(await liveHeader.getAttribute('aria-sort'), 'ascending');
  assert(await sortButton.evaluate((button) => button === document.activeElement));
  await page.evaluate(() => {
    const container = document.body.appendChild(document.createElement('section'));
    const panel = document.createElement('textarea');
    const tabs = {
      tabs: [
        { id: 'notes', label: 'Notes' },
        { id: 'work', label: 'Work' },
      ],
      activeTabId: 'notes',
      keepPanelsMounted: true,
      renderPanel: (tab) => (tab.id === 'notes' ? panel : 'Work panel'),
      onActivate(tab) {
        tabs.activeTabId = tab.id;
        view.update(tabs);
      },
      onRename(tab, label) {
        tabs.tabs = tabs.tabs.map((item) => (item.id === tab.id ? { ...item, label } : item));
        view.update(tabs);
      },
    };
    const view = gridKit.createApplicationTabs(container, tabs);
    panel.value = 'Unsaved work';
    window.originalPanel = panel;
    gridKit.defineDataGrid();
    const grid = document.createElement('ui-data-grid');
    grid.style.cssText = 'height:220px;width:420px';
    document.body.append(grid);
    const records = [
      { id: 'a', desk: 'North', amount: 12 },
      { id: 'b', desk: 'North', amount: 30 },
    ];
    const store = gridKit.createDataGridStore({ initialRows: records, getRowId: (row) => row.id });
    grid.settings = {
      store,
      ariaLabel: 'Ledger',
      selectionMode: 'multiple',
      rowHeightMode: 'auto',
      columns: [
        { id: 'desk', header: 'Desk', accessor: (row) => row.desk, fixedPosition: 'left' },
        {
          id: 'amount',
          header: 'Amount',
          dataType: 'number',
          accessor: (row) => row.amount,
          filterable: true,
          editor: {
            type: 'number',
            ariaLabel: (state) => 'Amount ' + state.rowId,
            onCommit: (row, amount) => store.applyTransaction({ update: [{ id: row.id, changes: { amount } }] }),
          },
        },
        ...Array.from({ length: 32 }, (_, i) => ({
          id: 'col' + i,
          header: 'Column ' + i,
          accessor: () => i,
          size: 100,
        })),
      ],
      grouping: { getPath: (row) => [{ id: row.desk, label: row.desk }] },
      summaries: { totalItems: [{ columnId: 'amount', summaryType: 'sum', label: 'Total' }] },
    };
  });
  await page.getByRole('tab', { name: 'Work', exact: true }).click();
  await page.getByRole('tab', { name: 'Notes', exact: true }).click();
  assert.equal(
    await page.evaluate(
      () => document.querySelector('textarea') === window.originalPanel && window.originalPanel.value,
    ),
    'Unsaved work',
  );
  const ledger = page.getByRole('grid', { name: 'Ledger' });
  assert.equal(await ledger.locator('.data-grid-summary-cell[data-column-id="amount"]').innerText(), 'Total 42');
  const amount = ledger.getByRole('spinbutton', { name: 'Amount a' });
  await amount.fill('18');
  await amount.press('Enter');
  await page.waitForFunction(
    () =>
      document.querySelector('ui-data-grid .data-grid-summary-cell[data-column-id="amount"]')?.textContent ===
      'Total 48',
  );
  await ledger.getByRole('button', { name: /North/ }).click();
  assert.equal(await ledger.getByRole('spinbutton').count(), 0);
  await ledger.getByRole('button', { name: /North/ }).click();
  await ledger.getByRole('button', { name: 'Filter Amount' }).click();
  const filter = page.getByRole('dialog', { name: 'Filter Amount' });
  await filter.getByRole('button', { name: 'Compare', exact: true }).click();
  await filter.getByRole('spinbutton', { name: 'Filter value', exact: true }).fill('20');
  const operator = filter.getByRole('button', { name: 'Comparison operator' });
  await operator.click();
  const lessThan = page.getByRole('option', { name: 'Less than', exact: true });
  await lessThan.hover();
  await page.mouse.down();
  await page.locator('ui-data-grid').evaluate((grid) => { grid.settings = { ...grid.settings }; });
  await page.mouse.up();
  assert.equal(await operator.textContent(), 'Less than');
  assert.equal(await ledger.getByRole('spinbutton', { name: 'Amount a' }).inputValue(), '18');
  await page.mouse.move(0, 0);
  await operator.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.getByRole('option').and(page.locator(':focus')).textContent(), 'Greater than or equal');
  await page.keyboard.press('Enter');
  assert.equal(await operator.textContent(), 'Greater than or equal');
  await page.keyboard.press('Escape');
  assert.equal(await ledger.getByRole('spinbutton').count(), 1);
  assert.equal(await ledger.getByRole('spinbutton', { name: 'Amount b' }).inputValue(), '30');
  await ledger.locator('.grid-scroll-viewport').evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await ledger.getByRole('columnheader', { name: 'Column 31' }).waitFor();
  assert.ok((await ledger.getByRole('columnheader').count()) < 15);
  const pin = await ledger.getByRole('columnheader', { name: 'Desk' }).boundingBox();
  const bounds = await ledger.boundingBox();
  assert.ok(Math.abs(pin.x - bounds.x) < 4);
  await ledger.getByRole('columnheader', { name: 'Desk' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Change columns…' }).click();
  const column = page.getByRole('checkbox', { name: 'Column 0', exact: true });
  await column.press('Space');
  await column.press('Space');
  const revealed = ledger.locator('[data-ui-highlight] > [data-chooser-reveal]');
  await revealed.waitFor();
  assert.equal(await revealed.getAttribute('data-column-id'), 'col0');
  const shown = await revealed.boundingBox();
  assert.ok(shown.x >= pin.x + pin.width - 1 && shown.x + shown.width <= bounds.x + bounds.width + 1);
  await revealed.waitFor({ state: 'detached' });
  await page.keyboard.press('Escape');
  const adapters = await build({
    stdin: {
      contents: `
      import '@angular/compiler';
      import {createComponent,provideZonelessChangeDetection} from '@angular/core';
      import {createApplication} from '@angular/platform-browser';
      import {DataGrid as AngularGrid} from '@fae-suite/grid/angular';
      import {createApp,h} from 'vue';
      import {DataGrid as VueGrid} from '@fae-suite/grid/vue';
      import {createRoot} from 'react-dom/client';
      import {createElement} from 'react';
      import {DataGrid as ReactGrid} from '@fae-suite/grid/react';
      export async function mount(settings){
        const host=()=>{const el=document.body.appendChild(document.createElement('section'));el.style.height='180px';return el;};
        const react=createRoot(host());
        react.render(createElement(ReactGrid,{settings:{...settings,ariaLabel:'React ledger'}}));
        const vue=createApp({render:()=>h(VueGrid,{settings:{...settings,ariaLabel:'Vue ledger'}})});
        vue.mount(host());
        const app=await createApplication({providers:[provideZonelessChangeDetection()]});
        const component=createComponent(AngularGrid,{hostElement:host(),environmentInjector:app.injector});
        component.setInput('settings',{...settings,ariaLabel:'Angular ledger'});
        app.attachView(component.hostView);app.tick();
        return ()=>{component.destroy();app.destroy();vue.unmount();react.unmount();};
      }
    `,
      resolveDir: process.cwd(),
    },
    alias: Object.fromEntries(['react', 'react-dom'].map((name) => [name, path.resolve('node_modules', name)])),
    define: {
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    outdir: 'site',
    loader: { '.woff2': 'dataurl' },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'Adapters',
  });
  await page.addScriptTag({ content: adapters.outputFiles.find((file) => file.path.endsWith('.js')).text });
  await page.evaluate(async () => {
    const store = gridKit.createDataGridStore({ getRowId: (row) => row.id, initialRows: [{ id: 'a', amount: 2 }] });
    window.unmountAdapters = await Adapters.mount({
      store,
      columns: [
        {
          id: 'amount',
          header: 'Amount',
          accessor: (row) => row.amount,
          editor: {
            type: 'number',
            ariaLabel: 'Amount',
            onCommit: (row, amount) => store.applyTransaction({ update: [{ id: row.id, changes: { amount } }] }),
          },
        },
      ],
      summaries: { totalItems: [{ columnId: 'amount', summaryType: 'sum', label: 'Total' }] },
    });
  });
  const editor = page.getByRole('grid', { name: 'Vue ledger' }).getByRole('spinbutton');
  await editor.fill('35');
  await editor.press('Enter');
  for (const framework of ['React', 'Vue', 'Angular']) {
    await page
      .getByRole('grid', { name: framework + ' ledger' })
      .getByText('35', { exact: true })
      .waitFor();
  }
  await page
    .getByRole('grid', { name: 'Angular ledger' })
    .getByRole('columnheader', { name: 'Amount' })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Freeze column' }).press('ArrowRight');
  await page.getByRole('menuitemcheckbox', { name: 'Freeze to right' }).click();
  assert.ok(
    await page
      .getByRole('grid', { name: 'Angular ledger' })
      .locator('.data-grid-header .is-fixed-right')
      .isVisible(),
  );
  await page.evaluate(() => window.unmountAdapters());
  assert.equal(await page.getByRole('grid', { name: /^(Vue|React|Angular) ledger$/ }).count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'Keyboard selection, preserved tab content, property and grid editing, filtering, summaries, grouping and pinned column virtualization passed. React, Vue and Angular shared a live edit and disposed their grids.',
  );
} finally {
  await browser.close();
}
