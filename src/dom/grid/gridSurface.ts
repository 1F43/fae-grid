/** Provides viewport for grid surface. */

import { createHeaderRow } from './columnHeader.js';
import { attachScrollArea } from '@fae-suite/core/scroll';

export function createGridSurface(host: HTMLElement, retryPage: () => void) {
  const doc = host.ownerDocument;
  function element(className: string, role: string) {
    const el = doc.createElement('div');
    el.className = className;
    el.setAttribute('role', role);
    return el;
  }
  const grid = element('data-grid data-grid-table', 'grid');
  const frame = element('grid-scroll-frame data-grid-scroll-shell', 'presentation');
  const viewport = element('grid-scroll-viewport data-grid-scroll', 'presentation');
  const header = createHeaderRow(doc);
  const body = element('data-grid-body', 'rowgroup');
  const footer = element('data-grid-summary-row', 'row');
  viewport.append(header, body);
  frame.append(viewport);
  grid.append(frame);
  host.append(grid);
  const detachScroll = attachScrollArea(frame, viewport);
  const status = element('data-grid-state', 'status');
  const retry = doc.createElement('button');
  retry.type = 'button';
  retry.onclick = retryPage;
  return {
    doc,
    win: doc.defaultView!,
    element,
    grid,
    frame,
    viewport,
    header,
    body,
    footer,
    status,
    retry,
    detachScroll,
  };
}
