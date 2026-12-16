/** Mounts property editors and connects validation and commits to the selected field. */

import { attachNativeNumberStepper, attachValidationTooltip, createCheckbox, createComboBox, type CheckboxSettings, type ComboBoxSettings } from '@fae-suite/ui/input';
import { numericValidationError } from '@fae-suite/ui/numeric-validation';
import type { LocaleScope } from '@fae-suite/core/locale';
import type { PropertyGridSchemaItem } from '../../data/propertySchema.js';

export interface PropertyEditorState {
  property: PropertyGridSchemaItem;
  value: unknown;
  locale: string;
  localeScope?: LocaleScope;
  errorId?: string;
  translate(key: string): string;
  commit(value: unknown): void;
}
export interface MountedEditor {
  update(state: PropertyEditorState): void;
  dispose(): void;
}
export type PropertyEditorMount = (host: HTMLElement, initial: PropertyEditorState) => MountedEditor;

export function editorKind({ property, value }: PropertyEditorState) {
  return (
    property.editor ?? (typeof value === 'boolean' ? 'boolean' : typeof value === 'number' ? 'number' : 'text')
  );
}

export function mountPropertyEditor(host: HTMLElement, initial: PropertyEditorState): MountedEditor {
  const doc = host.ownerDocument;
  const kind = editorKind(initial);
  if (kind === 'boolean') {
    const settings = (state: PropertyEditorState): CheckboxSettings => ({
      checked: !!state.value,
      className: 'property-grid-checkbox',
      ariaLabel: state.property.label,
      disabled: !!(state.property.disabled || state.property.readOnly),
      'aria-description': state.property.description,
      'aria-describedby': state.errorId,
      'aria-invalid': state.property.error ? 'true' : undefined,
      onChange: state.commit,
    });
    const checkbox = createCheckbox(host, settings(initial));
    return { update: (state) => checkbox.update(settings(state)), dispose: checkbox.dispose };
  }
  if (kind === 'select') {
    const options = (state: PropertyEditorState): ComboBoxSettings => ({
      options: state.property.options ?? [],
      value: String(state.value ?? ''),
      ariaLabel: state.property.label,
      disabled: !!(state.property.disabled || state.property.readOnly),
      onChange: state.commit,
      localeScope: state.localeScope,
      locale: state.locale,
      triggerHeight: 'min(var(--property-editor-height, var(--ui-control-height)), var(--property-grid-row-height))',
      'aria-invalid': state.property.error ? 'true' : undefined,
      'aria-description': state.property.description,
      'aria-describedby': state.errorId,
    });
    const combo = createComboBox(host, options(initial));
    return { update: (state) => combo.update(options(state)), dispose: combo.dispose };
  }
  function format(state: PropertyEditorState, localized = false) {
    if (state.value == null) return '';
    if (typeof state.value === 'object')
      return String((state.value as { displayName?: unknown }).displayName ?? state.translate('Configured'));
    return typeof state.value === 'number' && localized
      ? state.value.toLocaleString(state.locale, { maximumSignificantDigits: 21 })
      : String(state.value);
  }
  if (kind === 'readonly') {
    const label = doc.createElement('span');
    label.className = 'property-grid-readonly';
    host.append(label);
    const update = (state: PropertyEditorState) => {
      label.textContent = format(state, true);
    };
    update(initial);
    return { update, dispose: () => label.remove() };
  }
  const input = doc.createElement('input');
  input.type = kind === 'secret' ? 'password' : kind === 'number' ? 'number' : 'text';
  input.className = 'property-grid-input';
  host.append(input);
  const steps = kind === 'number' ? attachNativeNumberStepper(input, initial.locale) : undefined;
  const validation = attachValidationTooltip(input);
  let state = initial,
    emitted = initial.value;
  let draftError: string | undefined;
  let describedErrorId: string | undefined;
  function syncError() {
    const message = (draftError && state.translate(draftError)) || state.property.error;
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    if (state.errorId !== describedErrorId) {
      const ids = (input.getAttribute('aria-describedby') ?? '').split(/\s+/)
        .filter(id => id && id !== describedErrorId);
      if (state.errorId) ids.push(state.errorId);
      if (ids.length) input.setAttribute('aria-describedby', ids.join(' '));
      else input.removeAttribute('aria-describedby');
      describedErrorId = state.errorId;
    }
    input.setCustomValidity(message ?? '');
    validation.update();
    const description = [state.property.description, kind === 'number' ? message : undefined]
      .filter(Boolean)
      .join(' ');
    if (description) input.setAttribute('aria-description', description);
    else input.removeAttribute('aria-description');
  }
  function syncValue() {
    const value = format(state);
    if (input.value !== value) input.value = value;
  }
  function update(next: PropertyEditorState) {
    state = next;
    input.disabled = !!(next.property.disabled || next.property.readOnly);
    input.setAttribute('aria-label', next.property.label);
    input.placeholder = next.property.placeholder ?? '';
    if (kind === 'number') {
      input.min = String(next.property.min ?? '');
      input.max = String(next.property.max ?? '');
      input.step = String(next.property.step ?? 'any');
    }
    if (input.disabled || doc.activeElement !== input || !Object.is(emitted, next.value)) {
      draftError = undefined;
      syncValue();
    }
    syncError();
    steps?.update(next.locale);
  }
  function edit() {
    if (input.disabled) return;
    const next = kind === 'number' ? input.valueAsNumber : input.value;
    draftError = kind === 'number' ? numericValidationError(next, state.property) : undefined;
    syncError();
    if (draftError && doc.activeElement === input) validation.show();
    if (!draftError && !Object.is(next, state.value)) {
      emitted = next;
      state.commit(next);
    }
  }
  let lastInput: string | undefined;
  input.oninput = () => {
    edit();
    lastInput = input.value;
  };
  input.onchange = () => {
    if (lastInput !== input.value) edit();
    lastInput = undefined;
  };
  input.onfocus = () => {
    if (state.property.error) validation.show();
  };
  input.onblur = () => {
    draftError = undefined;
    syncValue();
    syncError();
    steps?.update();
  };
  input.onkeydown = (event) => {
    if (event.isComposing || (event.key !== 'Escape' && event.key !== 'Enter')) return;
    if (event.key === 'Escape') event.stopPropagation();
    draftError = undefined;
    syncValue();
    syncError();
    input.blur();
  };
  update(initial);
  return { update, dispose() { validation.dispose(); steps?.dispose(); input.remove(); } };
}
