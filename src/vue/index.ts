/** Provides Vue components that mount and update grids. */

import { defineComponent, h, onBeforeUnmount, shallowRef, watchEffect, type PropType } from 'vue';
import {
  createDataGrid,
  createPropertyGrid,
  type DataGridOptions,
  type PropertyGridOptions,
} from '../dom/index.js';

function component<S extends object>(
  name: string,
  mount: (host: HTMLElement, settings: S) => { update(settings: S): void; dispose(): void },
) {
  return defineComponent({
    name,
    props: { settings: { type: Object as PropType<S>, required: true } },
    setup(props) {
      const host = shallowRef<HTMLElement>();
      let grid: ReturnType<typeof mount> | undefined;
      watchEffect(
        () => {
          if (!host.value) return;
          const settings = props.settings as S;
          if (grid) grid.update(settings);
          else grid = mount(host.value, settings);
        },
        { flush: 'post' },
      );
      onBeforeUnmount(() => grid?.dispose());
      return () => h('div', { ref: host, style: { height: '100%', minHeight: 0 } });
    },
  });
}
const NativeDataGrid = component<DataGridOptions<unknown>>('DataGrid', createDataGrid);
type GridInstance = Omit<InstanceType<typeof NativeDataGrid>, '$props'>;
export const DataGrid = NativeDataGrid as unknown as {
  new <T>(): GridInstance & {
    $props: Omit<InstanceType<typeof NativeDataGrid>['$props'], 'settings'> & { settings: DataGridOptions<T> };
  };
};
export const PropertyGrid = component<PropertyGridOptions>('PropertyGrid', createPropertyGrid);
