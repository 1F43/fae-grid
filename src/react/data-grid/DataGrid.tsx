/** Connects use grid locale and react data grid for data grid. */

import { useLayoutEffect, useRef } from 'react';
import { createDataGrid, type DataGridOptions } from '../../dom/dataGrid.js';
import { useGridLocale } from '../useGridLocale.js';
import { ReactDataGrid } from './ReactDataGrid.js';
import type { DataGridProps } from './DataGrid.types.js';

export function DataGrid<T>(props: DataGridProps<T> | { settings: DataGridOptions<T> }) {
  if ('settings' in props) return <NativeDataGrid settings={props.settings} />;
  return <ReactDataGrid {...props} />;
}

function NativeDataGrid<T>({ settings }: { settings: DataGridOptions<T> }) {
  const host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof createDataGrid<T>> | null>(null);
  const { locale, messages } = useGridLocale();
  useLayoutEffect(
    () => () => {
      view.current?.dispose();
      view.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    const options = { ...settings, locale: settings.locale ?? locale, messages: settings.messages ?? messages };
    if (view.current) view.current.update(options);
    else view.current = createDataGrid(host.current!, options);
  }, [settings, locale, messages]);
  return <div ref={host} style={{ display: 'contents' }} />;
}
