/** Renders property grid in React and forwards invalid and describedby events to the caller. */

import { useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import { createPortal } from 'react-dom';
import { createPropertyGrid, type PropertyGridItem } from '../../dom/propertyGrid.js';
import type { PropertyEditorMount, PropertyEditorState } from '../../dom/propertyEditor.js';
import { useGridLocale } from '../useGridLocale.js';
import type { PropertyGridDescriptor, PropertyGridProps } from './PropertyGrid.types.js';

export function PropertyGrid(props: PropertyGridProps) {
  const host = useRef<HTMLDivElement>(null);
  const grid = useRef<ReturnType<typeof createPropertyGrid> | null>(null);
  const custom = useRef(new Map<HTMLElement, PropertyEditorState>());
  const empty = useRef<HTMLElement | null>(null);
  const [, refresh] = useReducer((n) => n + 1, 0);
  const { locale, messages } = useGridLocale();
  const mount = useMemo<PropertyEditorMount>(
    () => (element, state) => {
      const update = (next: PropertyEditorState) => {
        custom.current.set(element, next);
        refresh();
      };
      update(state);
      return {
        update,
        dispose() {
          custom.current.delete(element);
          refresh();
        },
      };
    },
    [],
  );
  const schema = useMemo<readonly PropertyGridItem[]>(
    () => props.schema.map((item) => (item.renderEditor ? { ...item, mountEditor: mount } : item)),
    [props.schema, mount],
  );
  useLayoutEffect(
    () => () => {
      grid.current?.dispose();
      grid.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    const el = host.current!;
    if (!empty.current) empty.current = el.ownerDocument.createElement('span');
    const emptyContent =
      props.emptyContent === undefined || typeof props.emptyContent === 'string'
        ? props.emptyContent
        : empty.current;
    const options = { ...props, emptyContent, schema, locale, messages };
    if (grid.current) grid.current.update(options);
    else {
      grid.current = createPropertyGrid(el, options);
      if (emptyContent === empty.current) refresh();
    }
  }, [props, schema, locale, messages]);
  return (
    <>
      <div ref={host} style={{ display: 'contents' }} />
      {[...custom.current].map(([el, state]) => {
        const property = state.property as PropertyGridDescriptor;
        return createPortal(
          property.renderEditor?.({
            property,
            value: state.value,
            commit: state.commit,
            disabled: !!(property.readOnly || property.disabled),
            inputProps: {
              'aria-invalid': property.error ? true : undefined,
              'aria-describedby': state.errorId,
              'aria-description': property.description,
            },
          }),
          el,
          property.id,
        );
      })}
      {empty.current && typeof props.emptyContent !== 'string' && createPortal(props.emptyContent, empty.current)}
    </>
  );
}
