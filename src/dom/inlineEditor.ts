/** Manages value changes and keyboard navigation for inline editor. */

import { attachNativeNumberStepper } from '@fae-suite/ui/native-number-stepper';
import { attachTooltip } from '@fae-suite/ui/tooltip';
import { numericValidationError } from '@fae-suite/ui/numeric-validation';

interface Cell {
  row: unknown;
  rowId: string;
  value: unknown;
  column: { header: unknown };
}
export interface GridInlineEditor<C extends Cell> {
  type?: 'text' | 'number';
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean | ((context: C) => boolean);
  ariaLabel?: string | ((context: C) => string);
  format?(value: unknown, context: C): string;
  parse?(draft: string, context: C): unknown;
  onCommit(row: C['row'], value: unknown): void | boolean | Promise<void | boolean>;
  onError?(error: unknown, context: C): void;
}
export function formatEditorValue<C extends Cell>(editor: GridInlineEditor<C>, context: C) {
  return editor.format ? editor.format(context.value, context) : String(context.value ?? '');
}
export interface GridInlineEditorSettings<C extends Cell> {
  editor: GridInlineEditor<C>;
  context: C;
  t(key: string): string;
  locale?: string;
}

export function attachInlineEditor<C extends Cell>(input: HTMLInputElement, initial: GridInlineEditorSettings<C>) {
  let settings = initial;
  let steps: ReturnType<typeof attachNativeNumberStepper> | undefined;
  const tooltip = attachTooltip(input, () => input.getAttribute('aria-description') ?? undefined, 'validation');
  let focused = false,
    pending = false,
    dirty = false,
    version = 0;
  let startValue = initial.context.value,
    startDraft = '';
  const formatted = () => formatEditorValue(settings.editor, settings.context);
  const disabled = () =>
    typeof settings.editor.disabled === 'function'
      ? settings.editor.disabled(settings.context)
      : !!settings.editor.disabled;
  function attr(name: string, value?: string | number) {
    if (value === undefined) input.removeAttribute(name);
    else input.setAttribute(name, String(value));
  }
  function error(message?: string) {
    attr('aria-invalid', message ? 'true' : undefined);
    attr('aria-description', message);
    tooltip.update();
  }
  function update(next: GridInlineEditorSettings<C>) {
    if (settings.context.rowId !== next.context.rowId) {
      version++;
      focused = false;
      pending = false;
      dirty = false;
      error();
    }
    settings = next;
    const { context, editor } = next;
    input.className = 'data-grid-inline-editor';
    input.type = editor.type ?? 'text';
    input.disabled = pending || disabled();
    attr('aria-busy', pending ? 'true' : undefined);
    attr('min', editor.min);
    attr('max', editor.max);
    attr('step', editor.step ?? 'any');
    attr(
      'aria-label',
      typeof editor.ariaLabel === 'function'
        ? editor.ariaLabel(context)
        : (editor.ariaLabel ?? (typeof context.column.header === 'string' ? context.column.header : undefined)),
    );
    if (!focused && !pending && !dirty) {
      const value = formatted();
      if (input.value !== value) input.value = value;
      startValue = context.value;
      startDraft = value;
    }
    if (editor.type === 'number') {
      if (steps) steps.update(next.locale);
      else steps = attachNativeNumberStepper(input, next.locale);
    } else if (steps) {
      steps.dispose();
      steps = undefined;
    }
  }
  function commit() {
    if (pending) return;
    const changed = dirty && input.value !== startDraft;
    dirty = false;
    const { context, editor, t } = settings;
    if (!changed || disabled()) {
      input.value = formatted();
      steps?.update();
      return;
    }
    const ticket = ++version;
    function finish(failure?: { reason: unknown }) {
      if (ticket !== version) return;
      pending = false;
      input.disabled = disabled();
      attr('aria-busy');
      if (failure) {
        input.value = formatted();
        error(failure.reason instanceof Error ? failure.reason.message : t('Edit rejected.'));
        tooltip.show();
        settings.editor.onError?.(failure.reason, settings.context);
      } else if (!Object.is(settings.context.value, context.value)) input.value = formatted();
      steps?.update();
    }
    let result: ReturnType<typeof editor.onCommit>;
    try {
      if (!Object.is(startValue, context.value))
        throw new Error(t('Value changed while editing. Review the current value and try again.'));
      const draft = input.value;
      const parsed = editor.parse
        ? editor.parse(draft, context)
        : editor.type === 'number'
          ? Number(draft)
          : draft;
      if (editor.type === 'number') {
        const invalid = numericValidationError(draft.trim() === '' ? undefined : parsed, editor);
        if (invalid) throw new Error(t(invalid));
      }
      if (Object.is(parsed, context.value)) {
        input.value = formatted();
        return;
      }
      result = editor.onCommit(context.row, parsed);
    } catch (reason) {
      finish({ reason });
      return;
    }
    const settled = (accepted: boolean | void) =>
      finish(accepted === false ? { reason: new Error(t('Edit rejected.')) } : undefined);
    if (result && typeof result !== 'boolean') {
      pending = true;
      input.disabled = true;
      steps?.update();
      attr('aria-busy', 'true');
      void Promise.resolve(result).then(settled, (reason) => finish({ reason }));
    } else settled(result);
  }
  const events = new input.ownerDocument.defaultView!.AbortController();
  const { signal } = events;
  const edit = () => {
    dirty = true;
    error();
  };
  input.addEventListener('input', edit, { signal });
  input.addEventListener('change', edit, { signal });
  input.addEventListener(
    'focus',
    () => {
      focused = true;
      dirty = false;
      error();
      startValue = settings.context.value;
      startDraft = input.value;
      input.select();
    },
    { signal },
  );
  input.addEventListener(
    'blur',
    () => {
      focused = false;
      commit();
    },
    { signal },
  );
  for (const name of ['click', 'dblclick'])
    input.addEventListener(name, (event) => event.stopPropagation(), { signal });
  input.addEventListener(
    'keydown',
    (event) => {
      event.stopPropagation();
      if (event.isComposing || event.keyCode === 229 || !['Enter', 'Escape'].includes(event.key)) return;
      if (event.key === 'Escape') {
        dirty = false;
        input.value = formatted();
        error();
      }
      const row = input.closest<HTMLElement>('[data-grid-navigation-key], [data-navigation-key]');
      if (row && row.tabIndex >= 0) row.focus({ preventScroll: true });
      else input.blur();
    },
    { signal },
  );
  update(initial);
  return {
    update,
    dispose() {
      version++;
      events.abort();
      tooltip.dispose();
      steps?.dispose();
    },
  };
}
