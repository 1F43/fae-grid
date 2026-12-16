# Grid

`@fae-suite/grid` provides two components for working with structured data. Use Data Grid to browse many records and Property Grid to edit the fields of one object.

![A data table and property editor shown side by side](readme-assets/grid.jpg)

| Component | Use it for |
| --- | --- |
| Data Grid | Virtualized rows, sorting, filters, column controls, and paged data. |
| Property Grid | Schema-driven fields, custom editors, and settings for a selected record. |

## Get started

| npm | pnpm | Yarn | Bun |
| --- | --- | --- | --- |
| `npm install @fae-suite/grid @fae-suite/ui` | `pnpm add @fae-suite/grid @fae-suite/ui` | `yarn add @fae-suite/grid @fae-suite/ui` | `bun add @fae-suite/grid @fae-suite/ui` |

[Grid manual](https://github.com/1F43/fae-suite-showcase/blob/main/grid/docs/index.md) · [Showcase](https://github.com/1F43/fae-suite-showcase/blob/main/README.md)

## Sort two rows

Click **Files** to put Research first.

<details>
<summary>TypeScript</summary>

```html
<div id="records" style="height: 22rem"></div>
<script type="module" src="./main.ts"></script>
```

```ts
import { createDataGrid } from '@fae-suite/grid';
import '@fae-suite/ui/dom.css';
import '@fae-suite/grid/dom.css';
import type { DataGridOptions } from '@fae-suite/grid';

type Collection = { id: string; name: string; files: number };
const settings: DataGridOptions<Collection> = {
  rows: [{ id: 'a', name: 'Design', files: 12 }, { id: 'b', name: 'Research', files: 4 }],
  getRowId: row => row.id, ariaLabel: 'Collections',
  fitColumnsToWidth: true,
  columns: [
    { id: 'name', header: 'Collection', accessor: row => row.name, sortable: true, grow: 1 },
    { id: 'files', header: 'Files', accessor: row => row.files, dataType: 'number', sortable: true },
  ],
};

const host = document.querySelector<HTMLElement>('#records')!;
const grid = createDataGrid(host, settings);

export const dispose = () => grid.dispose();
```

</details>

<details>
<summary>React</summary>

```tsx
import { DataGrid } from '@fae-suite/grid/react';
import '@fae-suite/ui/dom.css';
import '@fae-suite/grid/dom.css';
import type { DataGridOptions } from '@fae-suite/grid';

type Collection = { id: string; name: string; files: number };
const settings: DataGridOptions<Collection> = {
  rows: [{ id: 'a', name: 'Design', files: 12 }, { id: 'b', name: 'Research', files: 4 }],
  getRowId: row => row.id, ariaLabel: 'Collections',
  fitColumnsToWidth: true,
  columns: [
    { id: 'name', header: 'Collection', accessor: row => row.name, sortable: true, grow: 1 },
    { id: 'files', header: 'Files', accessor: row => row.files, dataType: 'number', sortable: true },
  ],
};

export default function Collections() {
  return <div style={{ height: '22rem' }}>
    <DataGrid settings={settings} />
  </div>;
}
```

</details>

<details>
<summary>Vue</summary>

```vue
<script setup lang="ts">
import { DataGrid } from '@fae-suite/grid/vue';
import '@fae-suite/ui/dom.css';
import '@fae-suite/grid/dom.css';
import type { DataGridOptions } from '@fae-suite/grid';

type Collection = { id: string; name: string; files: number };
const settings: DataGridOptions<Collection> = {
  rows: [{ id: 'a', name: 'Design', files: 12 }, { id: 'b', name: 'Research', files: 4 }],
  getRowId: row => row.id, ariaLabel: 'Collections',
  fitColumnsToWidth: true,
  columns: [
    { id: 'name', header: 'Collection', accessor: row => row.name, sortable: true, grow: 1 },
    { id: 'files', header: 'Files', accessor: row => row.files, dataType: 'number', sortable: true },
  ],
};

</script>

<template>
  <div style="height: 22rem"><DataGrid :settings="settings" /></div>
</template>
```

</details>

<details>
<summary>Angular</summary>

```ts
import { Component } from '@angular/core';
import { DataGrid } from '@fae-suite/grid/angular';
import '@fae-suite/ui/dom.css';
import '@fae-suite/grid/dom.css';
import type { DataGridOptions } from '@fae-suite/grid';

type Collection = { id: string; name: string; files: number };
const settings: DataGridOptions<Collection> = {
  rows: [{ id: 'a', name: 'Design', files: 12 }, { id: 'b', name: 'Research', files: 4 }],
  getRowId: row => row.id, ariaLabel: 'Collections',
  fitColumnsToWidth: true,
  columns: [
    { id: 'name', header: 'Collection', accessor: row => row.name, sortable: true, grow: 1 },
    { id: 'files', header: 'Files', accessor: row => row.files, dataType: 'number', sortable: true },
  ],
};

@Component({
  selector: 'app-collections',
  standalone: true,
  imports: [DataGrid],
  template: '<div style="height: 22rem"><ui-data-grid [settings]="options" /></div>',
})
export class Collections {
  readonly options = settings;
}
```

</details>

<details>
<summary>Web Components</summary>

```html
<div id="records" style="height: 22rem"></div>
<script type="module" src="./main.ts"></script>
```

```ts
import { defineDataGrid, type DataGridElement } from '@fae-suite/grid/element';
import '@fae-suite/ui/dom.css';
import '@fae-suite/grid/dom.css';
import type { DataGridOptions } from '@fae-suite/grid';

type Collection = { id: string; name: string; files: number };
const settings: DataGridOptions<Collection> = {
  rows: [{ id: 'a', name: 'Design', files: 12 }, { id: 'b', name: 'Research', files: 4 }],
  getRowId: row => row.id, ariaLabel: 'Collections',
  fitColumnsToWidth: true,
  columns: [
    { id: 'name', header: 'Collection', accessor: row => row.name, sortable: true, grow: 1 },
    { id: 'files', header: 'Files', accessor: row => row.files, dataType: 'number', sortable: true },
  ],
};

defineDataGrid();
const grid = document.createElement('ui-data-grid') as DataGridElement<Collection>;
grid.style.cssText = 'display: block; height: 100%';
grid.settings = settings;
document.getElementById('records')!.append(grid);
```

</details>

## Build from source

Node.js 22.18+

| npm | pnpm | Yarn | Bun |
| --- | --- | --- | --- |
| `npm ci` | `pnpm install` | `yarn install` | `bun install` |
| `npm run build` | `pnpm run build` | `yarn run build` | `bun run build` |
| `npm test` | `pnpm test` | `yarn test` | `bun run test` |
| `npm run check:package` | `pnpm run check:package` | `yarn run check:package` | `bun run check:package` |

## License

[MIT](LICENSE)
