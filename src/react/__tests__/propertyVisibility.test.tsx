/** Verifies that the implementation does not re-evaluate property visibility for unrelated editor changes. */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PropertyGrid } from '../property-grid/PropertyGrid';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('component performance and compatibility', () => {
  it('does not re-evaluate property visibility for unrelated editor changes', () => {
    const visible = vi.fn(() => true);
    const schema = [{ id: 'name', label: 'Name', get visible() { return visible(); } },
      { id: 'extra', label: 'Extra', visibleWhen: { propertyId: 'enabled', equals: true } }];
    const onValueChange = vi.fn();
    const view = render(<PropertyGrid schema={schema} values={{ name: 'first', enabled: false }} onValueChange={onValueChange} />);
    const initialCalls = visible.mock.calls.length;
    view.rerender(<PropertyGrid schema={schema} values={{ name: 'second', enabled: false }} onValueChange={onValueChange} />);
    expect(visible).toHaveBeenCalledTimes(initialCalls);
    view.rerender(<PropertyGrid schema={schema} values={{ name: 'second', enabled: true }} onValueChange={onValueChange} />);
    expect(visible.mock.calls.length).toBeGreaterThan(initialCalls);
  });
});
