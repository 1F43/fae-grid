/** Checks that property grid keeps a custom editor draft through updates, then disposes and remounts it when visibility changes. */

import React, { useEffect, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PropertyGrid } from '../PropertyGrid';
import type { PropertyGridDescriptor, PropertyGridProps } from '../PropertyGrid.types';


describe('PropertyGrid', () => {
  it('keeps a custom editor draft through updates, then disposes and remounts it when visibility changes', () => {
    const mounted = vi.fn();
    const disposed = vi.fn();
    const onValueChange = vi.fn();
    const onNextValueChange = vi.fn();

    function Editor({ value, commit }: { value: unknown; commit(value: string): void }) {
      const [draft, setDraft] = useState('');
      useEffect(() => {
        mounted();
        return () => { disposed(); };
      }, []);
      return <>
        <input aria-label="Editor draft" value={draft} onChange={event => setDraft(event.target.value)} />
        <output aria-label="Saved value">{String(value)}</output>
        <button onClick={() => commit(draft)}>Apply draft</button>
      </>;
    }

    const schema: PropertyGridDescriptor[] = [
      { id: 'enabled', label: 'Enabled', editor: 'boolean' },
      { id: 'custom', label: 'Custom', editor: 'custom', visibleWhen: { propertyId: 'enabled', equals: true },
        renderEditor: ({ value, commit }) => <Editor value={value} commit={commit} /> },
    ];
    const view = render(<PropertyGrid schema={schema} values={{ enabled: true, custom: 'first' }} onValueChange={onValueChange} />);
    const input = screen.getByRole('textbox', { name: 'Editor draft' });
    fireEvent.change(input, { target: { value: 'local draft' } });
    view.rerender(<PropertyGrid schema={schema} values={{ enabled: true, custom: 'updated' }} onValueChange={onNextValueChange} />);
    expect(screen.getByRole('textbox', { name: 'Editor draft' })).toBe(input);
    expect(input).toHaveValue('local draft');
    expect(screen.getByRole('status', { name: 'Saved value' })).toHaveTextContent('updated');
    fireEvent.click(screen.getByRole('button', { name: 'Apply draft' }));
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onNextValueChange).toHaveBeenCalledExactlyOnceWith('custom', 'local draft');

    view.rerender(<PropertyGrid schema={schema} values={{ enabled: false, custom: 'updated' }} onValueChange={onNextValueChange} />);
    expect(screen.queryByRole('textbox', { name: 'Editor draft' })).toBeNull();
    expect(disposed).toHaveBeenCalledTimes(1);
    view.rerender(<PropertyGrid schema={schema} values={{ enabled: true, custom: 'returned' }} onValueChange={onNextValueChange} />);
    expect(screen.getByRole('textbox', { name: 'Editor draft' })).toHaveValue('');
    expect(screen.getByRole('status', { name: 'Saved value' })).toHaveTextContent('returned');
    expect(mounted).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(disposed).toHaveBeenCalledTimes(2);
  });

  it('applies controlled sort and filter requests only after the caller accepts them', () => {
    const props: PropertyGridProps = {
      schema: [
        { id: 'large', label: 'Same', category: 'Limits', defaultValue: 12 },
        { id: 'small', label: 'Same', category: 'Limits', defaultValue: 2 },
        { id: 'first', label: 'First', category: 'Limits', defaultValue: 22 },
      ],
      values: {},
      onValueChange: vi.fn(),
      sorting: [{ id: 'property', desc: false }],
      onSortingChange: vi.fn(),
      valueFilters: {},
      onValueFiltersChange: vi.fn(),
    };
    const view = render(<PropertyGrid {...props} />);
    const visible = () => [...view.container.querySelectorAll<HTMLElement>('[data-property-id]')]
      .map((row) => row.dataset.propertyId);
    const value = screen.getByRole('button', { name: 'Value', exact: true });
    fireEvent.click(value, { shiftKey: true });
    const sorting = [{ id: 'property', desc: false }, { id: 'value', desc: false }] as const;
    expect(props.onSortingChange).toHaveBeenLastCalledWith(sorting);
    expect(visible()).toEqual(['first', 'large', 'small']);
    view.rerender(<PropertyGrid {...props} sorting={sorting} />);
    expect(visible()).toEqual(['first', 'small', 'large']);

    const valueFilters = { value: { mode: 'exclude', keys: ['number:2'] } } as const;
    view.rerender(<PropertyGrid {...props} sorting={sorting} valueFilters={valueFilters} />);
    expect(visible()).toEqual(['first', 'large']);
    fireEvent.contextMenu(value);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear all filters' }));
    expect(props.onValueFiltersChange).toHaveBeenLastCalledWith({});
    expect(visible()).toEqual(['first', 'large']);
    view.rerender(<PropertyGrid {...props} sorting={sorting} />);
    expect(visible()).toEqual(['first', 'small', 'large']);
  });

  it('virtualizes large property sets', () => {
    const schema: PropertyGridDescriptor[] = Array.from({ length: 5_000 }, (_, index) => ({
      id: `value-${index}`,
      label: `Value ${index}`,
      category: 'Large model',
      defaultValue: index,
      editor: 'number',
    }));
    render(<PropertyGrid schema={schema} values={{}} onValueChange={vi.fn()} ariaLabel="Large properties" />);
    expect(screen.getByRole('grid', { name: 'Large properties' }).querySelector<HTMLElement>('.property-grid-viewport')!.style.height).toBe(`${5_001 * 32}px`);
    expect(document.querySelectorAll('[data-property-id]').length).toBeLessThanOrEqual(23);
  });

  it('edits primitive and selected values', () => {
    const onAmount = vi.fn();
    const onEnabled = vi.fn();
    const onMode = vi.fn();
    render(<PropertyGrid schema={[
      { id: 'amount', label: 'Amount', editor: 'number' },
      { id: 'enabled', label: 'Enabled', editor: 'boolean' },
      { id: 'mode', label: 'Mode', editor: 'select', options: [{ value: 'both', label: 'Both' }, { value: 'long', label: 'Long' }] },
    ]} values={{ amount: 10, enabled: false, mode: 'both' }} onValueChange={(id, value) => {
      if (id === 'amount') onAmount(value);
      if (id === 'enabled') onEnabled(value);
      if (id === 'mode') onMode(value);
    }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Increment Amount' }));
    expect(onAmount).toHaveBeenCalledWith(11);
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '25', valueAsNumber: 25 } });
    fireEvent.click(screen.getByLabelText('Enabled'));
    fireEvent.click(screen.getByRole('button', { name: 'Mode' }));
    fireEvent.click(screen.getByRole('option', { name: 'Long' }));
    expect(onAmount).toHaveBeenCalledWith(25);
    expect(onEnabled).toHaveBeenCalledWith(true);
    expect(onMode).toHaveBeenCalledWith('long');
  });

  it('supports collapsible categories, filtering, and custom complex editors', () => {
    const renderMarket = vi.fn(() => <button type="button">Choose BTC market</button>);
    render(<PropertyGrid searchable schema={[
      { id: 'market', label: 'Market', category: 'Events', editor: 'custom', renderEditor: renderMarket },
      { id: 'title', label: 'Panel title', category: 'Display' },
      { id: 'hidden', label: 'Hidden', category: 'Display', visible: false },
    ]} values={{ market: null, title: 'Portfolio', hidden: 1 }} onValueChange={vi.fn()} />);
    expect(screen.getByText('Choose BTC market')).toBeInTheDocument();
    expect(renderMarket).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Events 1/ }));
    expect(screen.queryByText('Choose BTC market')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'panel title' } });
    expect(screen.getByText('Panel title')).toBeInTheDocument();
    expect(screen.queryByText('Market')).not.toBeInTheDocument();
    expect(screen.queryByText('Hidden')).not.toBeInTheDocument();
  });

  it('accepts an external filter and keeps the optional built-in input in sync', () => {
    const onGlobalFilterChange = vi.fn();
    const schema: PropertyGridDescriptor[] = [
      { id: 'title', label: 'Panel title', category: 'Display' },
      { id: 'market', label: 'Market', category: 'Events' },
    ];
    const base = { schema, values: {}, defaultExpanded: false, onValueChange: vi.fn(), onGlobalFilterChange };
    const view = render(<PropertyGrid {...base} globalFilter=" PANEL " />);
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Panel title')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Events 1' })).not.toBeInTheDocument();

    view.rerender(<PropertyGrid {...base} searchable globalFilter=" PANEL " />);
    const search = screen.getByRole('searchbox');
    expect(search).toHaveValue(' PANEL ');
    fireEvent.change(search, { target: { value: 'Market' } });
    expect(onGlobalFilterChange).toHaveBeenCalledWith('Market');
    expect(search).toHaveValue(' PANEL ');
    view.rerender(<PropertyGrid {...base} searchable globalFilter="Market" />);
    expect(screen.getByLabelText('Market')).toBeInTheDocument();
    view.rerender(<PropertyGrid {...base} globalFilter="" />);
    expect(screen.getByRole('button', { name: 'Events 1' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Market')).not.toBeInTheDocument();
  });

  it('derives conditional visibility from separately supplied values and descriptor defaults', () => {
    const schema: PropertyGridDescriptor[] = [
      { id: 'mode', label: 'Mode', defaultValue: 'basic' },
      { id: 'advanced', label: 'Advanced setting', visibleWhen: { propertyId: 'mode', equals: 'advanced' } },
    ];
    const { rerender } = render(<PropertyGrid schema={schema} values={{}} onValueChange={vi.fn()} />);
    expect(screen.queryByText('Advanced setting')).not.toBeInTheDocument();
    rerender(<PropertyGrid schema={schema} values={{ mode: 'advanced' }} onValueChange={vi.fn()} />);
    expect(screen.getByText('Advanced setting')).toBeInTheDocument();
  });

  it.each([true, false])('notifies while maintaining uncontrolled categories (defaultExpanded=%s)', defaultExpanded => {
    const onCategoryExpandedChange = vi.fn();
    render(<PropertyGrid schema={[{ id: 'title', label: 'Title', category: 'General' }]} values={{ title: 'Example' }}
      onValueChange={vi.fn()} defaultExpanded={defaultExpanded} onCategoryExpandedChange={onCategoryExpandedChange} />);
    const category = screen.getByRole('button', { name: 'General 1' });
    fireEvent.click(category);
    expect(category).toHaveAttribute('aria-expanded', String(!defaultExpanded));
    expect(onCategoryExpandedChange).toHaveBeenCalledWith('General', !defaultExpanded);
    fireEvent.click(category);
    expect(category).toHaveAttribute('aria-expanded', String(defaultExpanded));
  });

  it('waits for controlled category changes to be acknowledged', () => {
    const props = { schema: [{ id: 'title', label: 'Title' }], values: {}, onValueChange: vi.fn(), onCategoryExpandedChange: vi.fn() };
    const view = render(<PropertyGrid {...props} collapsedCategories={new Set()} />);
    fireEvent.click(screen.getByRole('button', { name: 'General 1' }));
    expect(props.onCategoryExpandedChange).toHaveBeenCalledWith('General', false);
    expect(screen.getByLabelText('Title')).toBeInTheDocument();
    view.rerender(<PropertyGrid {...props} collapsedCategories={new Set(['General'])} />);
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
  });

  it('retains incomplete numeric drafts without committing out-of-range or step-mismatched values', () => {
    const changed = vi.fn();
    function Controlled() {
      const [amount, setAmount] = useState(4);
      return <PropertyGrid schema={[{ id: 'amount', label: 'Amount', editor: 'number', min: 0, max: 10, step: 2 }]}
        values={{ amount }} onValueChange={(_, value) => { changed(value); setAmount(value as number); }} />;
    }
    render(<Controlled />);
    const input = screen.getByLabelText('Amount');
    fireEvent.focus(input);
    for (const value of ['99', '-1', '3', '']) {
      fireEvent.change(input, { target: { value } });
      expect(input).toHaveAttribute('aria-invalid', 'true');
    }
    expect(input).toHaveValue(null);
    expect(changed).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '6' } });
    expect(changed).toHaveBeenCalledExactlyOnceWith(6);
    expect(input).not.toHaveAttribute('aria-invalid');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(input).toHaveValue(6);
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('accepts fractional values without a step and uses min as the explicit step base', () => {
    const changed = vi.fn();
    const view = render(<PropertyGrid schema={[{ id: 'amount', label: 'Amount', editor: 'number' }]}
      values={{ amount: 1 }} onValueChange={changed} />);
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1.25' } });
    expect(changed).toHaveBeenLastCalledWith('amount', 1.25);
    view.rerender(<PropertyGrid schema={[{ id: 'amount', label: 'Amount', editor: 'number', min: 0.1, step: 0.2 }]}
      values={{ amount: 0.1 }} onValueChange={changed} />);
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '0.3' } });
    expect(changed).toHaveBeenLastCalledWith('amount', 0.3);
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '0.2' } });
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('restores authoritative numeric values after Escape, refusal or an external update', () => {
    const changed = vi.fn();
    const props = { schema: [{ id: 'amount', label: 'Amount', editor: 'number' as const }], onValueChange: changed };
    const view = render(<PropertyGrid {...props} values={{ amount: 4 }} />);
    const input = screen.getByLabelText('Amount');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveValue(4);
    expect(changed).not.toHaveBeenCalled();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.blur(input);
    expect(input).toHaveValue(4);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '' } });
    view.rerender(<PropertyGrid {...props} values={{ amount: 8 }} />);
    expect(input).toHaveValue(8);
  });

  it('connects editor errors and descriptions, including select and custom editors', () => {
    const changed = vi.fn();
    render(<PropertyGrid schema={[
      { id: 'title', label: 'Title', error: 'Required', description: 'Panel name' },
      { id: 'mode', label: 'Mode', editor: 'select', error: 'Choose a mode', options: [{ value: 'a', label: 'A' }] },
      { id: 'custom', label: 'Custom', disabled: true, error: 'Unavailable',
        renderEditor: ({ inputProps, commit }) => <button {...inputProps} onClick={() => commit('changed')}>Custom editor</button> },
    ]} values={{}} onValueChange={changed} />);
    for (const input of [screen.getByLabelText('Title'), screen.getByRole('button', { name: 'Mode' }), screen.getByText('Custom editor')]) {
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(document.getElementById(input.getAttribute('aria-describedby')!)).toBeInTheDocument();
    }
    expect(screen.getByLabelText('Title')).toHaveAttribute('aria-description', 'Panel name');
    fireEvent.click(screen.getByText('Custom editor'));
    expect(changed).not.toHaveBeenCalled();
    const grid = screen.getByRole('grid');
    expect(grid).toHaveAttribute('aria-colcount', '2');
    expect(grid).toHaveAttribute('aria-rowcount', '5');
    expect(grid.querySelectorAll('[role="columnheader"]')).toHaveLength(2);
  });
});
