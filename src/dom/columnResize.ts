/** Manages pointer movement for column resize. */

import type { RenderColumn } from './columnLayout.js';
interface ResizeColumn {
  id: string;
  resizable?: boolean;
  size?: number;
  minSize?: number;
  maxSize?: number;
}
interface ResizeOptions<C extends ResizeColumn> {
  visibleColumns: readonly C[];
  widthsById: ReadonlyMap<string, number>;
  renderColumns: readonly RenderColumn<C>[];
  templateColumns: string;
  onPreview?(delta: number | undefined): void;
  complete(widths: Record<string, number> | undefined): void;
}

function resizePair<C extends ResizeColumn>(
  visibleColumns: readonly C[], widthsById: ReadonlyMap<string, number>, columnId: string,
) {
  const columnIndex = visibleColumns.findIndex((column) => column.id === columnId);
  const left = visibleColumns[columnIndex];
  const right = visibleColumns[columnIndex + 1];
  if (!left || !right || left.resizable === false || right.resizable === false) return;
  const startingWidths = Object.fromEntries(
    visibleColumns.map((column) => [column.id, widthsById.get(column.id) ?? column.size ?? 140]),
  );
  const leftStart = startingWidths[left.id];
  const rightStart = startingWidths[right.id];
  const minimumLeft = Math.min(leftStart, Math.max(0, left.minSize ?? 0));
  const minimumRight = Math.min(rightStart, Math.max(0, right.minSize ?? 0));
  const maximumLeft = Math.max(leftStart, left.maxSize ?? Infinity);
  const maximumRight = Math.max(rightStart, right.maxSize ?? Infinity);
  const minDelta = Math.max(minimumLeft - leftStart, rightStart - maximumRight);
  const maxDelta = Math.min(maximumLeft - leftStart, rightStart - minimumRight);
  return {
    clamp: (delta: number) => Math.max(minDelta, Math.min(maxDelta, delta)),
    widths: (delta: number) => ({
      ...startingWidths,
      [left.id]: leftStart + delta,
      [right.id]: rightStart - delta,
    }),
  };
}

export function createColumnResize() {
  let cancel: (() => void) | undefined;
  function begin<C extends ResizeColumn>(
    handle: HTMLElement,
    event: PointerEvent,
    columnId: string,
    { visibleColumns, widthsById, renderColumns, templateColumns, onPreview, complete }: ResizeOptions<C>,
  ) {
    if (cancel || (event.button ?? 0) !== 0 || (event.pointerType && event.isPrimary === false)) return;
    const pair = resizePair(visibleColumns, widthsById, columnId);
    const document = handle.ownerDocument,
      window = document.defaultView!;
    const grid = handle.closest<HTMLElement>('.data-grid-table');
    if (!pair || !grid) return;
    event.preventDefault();
    event.stopPropagation();
    handle.classList.add('is-resizing');
    const startX = event.clientX;
    const pointerId = event.pointerId;
    let previewFrame: number | null = null;
    let latestDelta = 0;
    let drawnDelta = 0;
    let finished = false;

    try {
      handle.setPointerCapture?.(pointerId);
    } catch {
      // Document listeners below remain a fallback when capture is unavailable.
    }

    const previewWidths = () => {
      previewFrame = null;
      if (latestDelta === drawnDelta) return;
      drawnDelta = latestDelta;
      const widths = pair.widths(latestDelta);
      grid.style.setProperty(
        '--data-grid-template-columns',
        renderColumns
          .map(
            (item) =>
              `${
                item.column
                  ? widths[item.column.id]
                  : (item.spacerColumnIds?.reduce((total, id) => total + widths[id], 0) ?? item.width)
              }px`,
          )
          .join(' '),
      );
      onPreview?.(latestDelta);
    };
    const handleMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      latestDelta = pair.clamp(moveEvent.clientX - startX);
      if (latestDelta !== drawnDelta && previewFrame === null) previewFrame = window.requestAnimationFrame(previewWidths);
    };
    const cleanup = () => {
      if (previewFrame !== null) window.cancelAnimationFrame(previewFrame);
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
      document.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('blur', handleWindowBlur);
      handle.removeEventListener('lostpointercapture', handleLostPointerCapture);
      try {
        if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
      } catch {
        // Capture is already released after pointerup in some browsers.
      }
      cancel = undefined;
      handle.classList.remove('is-resizing');
      onPreview?.(undefined);
    };
    const finishResize = (clientX?: number) => {
      if (finished) return;
      finished = true;
      if (clientX !== undefined) latestDelta = pair.clamp(clientX - startX);
      if (!latestDelta && drawnDelta) grid.style.setProperty('--data-grid-template-columns', templateColumns);
      cleanup();
      complete(latestDelta ? pair.widths(latestDelta) : undefined);
    };
    function handleUp(upEvent: PointerEvent) {
      if (upEvent.pointerId !== pointerId) return;
      finishResize(upEvent.clientX);
    }
    function handleCancel(cancelEvent: PointerEvent) {
      if (cancelEvent.pointerId !== pointerId) return;
      finishResize();
    }
    function handleWindowBlur() {
      finishResize();
    }
    function handleLostPointerCapture(lostEvent: PointerEvent) {
      if (lostEvent.pointerId !== pointerId) return;
      finishResize();
    }
    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp);
    document.addEventListener('pointercancel', handleCancel);
    window.addEventListener('blur', handleWindowBlur);
    handle.addEventListener('lostpointercapture', handleLostPointerCapture);
    cancel = () => {
      if (finished) return;
      finished = true;
      grid.style.setProperty('--data-grid-template-columns', templateColumns);
      cleanup();
    };
  }
  return {
    begin,
    get active() { return !!cancel; },
    nudge<C extends ResizeColumn>(visibleColumns: readonly C[], widthsById: ReadonlyMap<string, number>, id: string, delta: number) {
      if (cancel) return;
      const pair = resizePair(visibleColumns, widthsById, id);
      if (!pair) return;
      const change = pair.clamp(delta);
      return change ? pair.widths(change) : undefined;
    },
    dispose: () => cancel?.(),
  };
}
