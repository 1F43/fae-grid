/** Provides Angular components that mount and update grids. */

import { Component, DestroyRef, ElementRef, afterRenderEffect, inject, input } from '@angular/core';
import { createDataGrid, createPropertyGrid, type DataGridOptions, type PropertyGridOptions } from '../dom/index.js';

function attach<S>(mount: (host: HTMLElement, settings: S) => { update(settings: S): void; dispose(): void }, read: () => S) {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  let grid: ReturnType<typeof mount> | undefined;
  afterRenderEffect(() => {
    const settings = read();
    if (grid) grid.update(settings);
    else grid = mount(host, settings);
  });
  inject(DestroyRef).onDestroy(() => grid?.dispose());
}

@Component({ selector: 'ui-data-grid', standalone: true, template: '', styles: [':host {display:block;height:100%;min-height:0}'] })
export class DataGrid<T> {
  readonly settings = input.required<DataGridOptions<T>>();
  constructor() { attach(createDataGrid<T>, this.settings); }
}

@Component({ selector: 'ui-property-grid', standalone: true, template: '', styles: [':host {display:block;height:100%;min-height:0}'] })
export class PropertyGrid {
  readonly settings = input.required<PropertyGridOptions>();
  constructor() { attach(createPropertyGrid, this.settings); }
}
