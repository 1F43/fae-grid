/** Checks that property grid virtualization scrolls a 5,000-property model, navigates to the end and keeps native editor keys. */

import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PropertyGrid } from '../PropertyGrid';

beforeEach(() => {
  vi.useFakeTimers();
  for (const property of ['offsetWidth', 'clientWidth'] as const) vi.spyOn(HTMLElement.prototype, property, 'get').mockReturnValue(600);
  for (const property of ['offsetHeight', 'clientHeight'] as const) vi.spyOn(HTMLElement.prototype, property, 'get').mockReturnValue(320);
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: function (options: ScrollToOptions) {
    this.scrollTop = options.top ?? this.scrollTop;
  } });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('PropertyGrid with real virtualization', () => {
  it('scrolls a 5,000-property model, navigates to the end and keeps native editor keys', () => {
    const schema = Array.from({ length: 5000 }, (_, index) => ({ id: `value-${index}`, label: `Value ${index}`, defaultValue: index }));
    const view = render(<PropertyGrid schema={schema} values={{}} onValueChange={vi.fn()} />);
    expect(screen.getByRole('grid')).toHaveAttribute('aria-rowcount', '5002');
    expect(view.container.querySelectorAll('[data-property-id]').length).toBeLessThan(40);
    const viewport = view.container.querySelector<HTMLElement>('.property-grid-viewport')!.parentElement!;
    fireEvent.scroll(viewport, { target: { scrollTop: 32000 } });
    expect(screen.getByLabelText('Value 1000')).toBeInTheDocument();
    const row = screen.getByLabelText('Value 1000').closest<HTMLElement>('[data-property-id]')!;
    act(() => row.focus());
    fireEvent.keyDown(row, { key: 'End' });
    expect(document.activeElement).toHaveAttribute('data-property-id', 'value-4999');
    expect(document.activeElement).toHaveAttribute('aria-rowindex', '5002');
    expect(view.container.querySelectorAll('[data-property-id]').length).toBeLessThan(40);
    const input = screen.getByLabelText('Value 4999');
    act(() => input.focus());
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(input);
    view.unmount();
    // Flush queued browser events; unmounted controls must not schedule more work.
    act(() => vi.runOnlyPendingTimers());
    expect(vi.getTimerCount()).toBe(0);
  });
});
