/** Defines custom elements for mounting grid controls. */

import { createDataGrid, createPropertyGrid, type DataGridOptions, type PropertyGridOptions } from '../dom/index.js';

export interface DataGridElement<T> extends HTMLElement { settings?: DataGridOptions<T> }
export interface PropertyGridElement extends HTMLElement { settings?: PropertyGridOptions }

function defineGrid<S>(name: string, mount: (host: HTMLElement, settings: S) => { update(settings: S): void; dispose(): void }) {
  if (customElements.get(name)) return;
  customElements.define(name, class extends HTMLElement {
    private current?: S;
    private grid?: ReturnType<typeof mount>;
    get settings() { return this.current; }
    set settings(value: S | undefined) {
      this.current = value;
      this.render();
    }
    connectedCallback() {
      if (Object.prototype.hasOwnProperty.call(this, 'settings')) {
        const settings = this.settings;
        Reflect.deleteProperty(this, 'settings');
        this.settings = settings;
      } else this.render();
    }
    disconnectedCallback() { this.grid?.dispose(); this.grid = undefined; }
    private render() {
      if (!this.isConnected || !this.current) { this.disconnectedCallback(); return; }
      if (this.grid) this.grid.update(this.current);
      else this.grid = mount(this, this.current);
    }
  });
}
export function defineDataGrid(name = 'ui-data-grid') { defineGrid<DataGridOptions<unknown>>(name, createDataGrid); }
export function definePropertyGrid(name = 'ui-property-grid') { defineGrid(name, createPropertyGrid); }
