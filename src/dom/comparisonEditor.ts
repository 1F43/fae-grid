/** Manages value changes for comparison editor. */

import { createComboBox } from '@fae-suite/ui/combo-box';
import { createNumberInput } from '@fae-suite/ui/number-input';
import { createTemporalPicker } from '@fae-suite/ui/temporal-picker';
import type { Translator, TemporalRange, NumberInputSettings } from '@fae-suite/ui';
import type { DataGridComparisonFilter, DataGridComparisonOperator } from '../data/DataGrid.types.js';
import type { DataGridDataType } from '../data/columns.js';

export interface ComparisonSettings {
  dataType: DataGridDataType;
  value?: DataGridComparisonFilter;
  step?: number;
  locale?: string;
  t: Translator;
  onChange(value: DataGridComparisonFilter | undefined): void;
}
const NUMBER_OPERATORS: Array<{ value: DataGridComparisonOperator; label: string }> = [
  { value: 'eq', label: 'Equals' },
  { value: 'neq', label: 'Does not equal' },
  { value: 'gt', label: 'Greater than' },
  { value: 'gte', label: 'Greater than or equal' },
  { value: 'lt', label: 'Less than' },
  { value: 'lte', label: 'Less than or equal' },
  { value: 'between', label: 'Between' },
];

export function attachComparisonEditor(root: HTMLElement, initial: ComparisonSettings) {
  root.className = 'data-grid-comparison-editor';
  const doc = root.ownerDocument;
  const operatorHost = doc.createElement('div'),
    start = doc.createElement('div'),
    end = doc.createElement('div');
  start.style.display = end.style.display = 'contents';
  operatorHost.className = 'data-grid-comparison-operator';
  const clear = doc.createElement('button');
  clear.type = 'button';
  clear.className = 'data-grid-filter-clear';
  root.append(operatorHost, start, end, clear);
  let settings = initial;
  let operatorOptions = NUMBER_OPERATORS;
  let operators: ReturnType<typeof createComboBox> | undefined,
    lower: ReturnType<typeof createNumberInput> | undefined,
    upper: typeof lower;
  let picker: ReturnType<typeof createTemporalPicker> | undefined;
  const operator = () => settings.value?.operator ?? (settings.dataType === 'number' ? 'gte' : 'between');
  function change(part: Partial<DataGridComparisonFilter>) {
    settings.onChange({ operator: operator(), value: '', ...settings.value, ...part });
  }
  clear.onclick = () => settings.onChange(undefined);
  function numberOptions(key: 'value' | 'valueTo'): NumberInputSettings {
    const { locale, t } = settings;
    return {
      locale,
      t,
      className: 'data-grid-comparison-input',
      value: settings.value?.[key] ?? '',
      step: settings.step ?? 1,
      placeholder: key === 'value' ? t('Value') : t('To: {value}', { value: t('Value') }),
      ariaLabel: t(key === 'value' ? 'Filter value' : 'Filter value to'),
      onChange: (value) => change({ [key]: String(value) }),
      onTextChange: (value) => change({ [key]: value }),
    };
  }
  function update(next: ComparisonSettings) {
    settings = next;
    const { dataType, t, locale, value } = next;
    clear.textContent = t('Clear comparison');
    clear.disabled = !value;
    operatorHost.hidden = dataType !== 'number';
    if (dataType === 'number') {
      picker?.dispose();
      picker = undefined;
      const translatedOperators = NUMBER_OPERATORS.map((item) => ({ ...item, label: t(item.label) }));
      if (operatorOptions.some((item, index) => item.label !== translatedOperators[index].label)) {
        operatorOptions = translatedOperators;
      }
      const menu = {
        locale,
        t,
        options: operatorOptions,
        value: operator(),
        onChange: (value: string) => change({ operator: value as DataGridComparisonOperator }),
        ariaLabel: t('Comparison operator'),
        showSearch: false,
        triggerWidth: '100%',
        overlayZIndex: 2000003,
        showBackdrop: false,
      };
      if (operators) operators.update(menu);
      else operators = createComboBox(operatorHost, menu);
      if (lower) lower.update(numberOptions('value'));
      else lower = createNumberInput(start, numberOptions('value'));
      if (operator() === 'between') {
        if (upper) upper.update(numberOptions('valueTo'));
        else upper = createNumberInput(end, numberOptions('valueTo'));
      } else {
        upper?.dispose();
        upper = undefined;
      }
    } else {
      operators?.dispose();
      operators = undefined;
      lower?.dispose();
      lower = undefined;
      upper?.dispose();
      upper = undefined;
      if (dataType === 'text') {
        picker?.dispose();
        picker = undefined;
        return;
      }
      const options = {
        locale,
        t,
        kind: dataType,
        mode: 'range' as const,
        value: { start: value?.value, end: value?.valueTo },
        ariaLabel: t(
          dataType === 'date'
            ? 'Choose date range'
            : dataType === 'time'
              ? 'Choose time range'
              : 'Choose datetime range',
        ),
        onChange: (next: string | string[] | TemporalRange) => {
          const range = next as TemporalRange;
          change({ operator: 'between', value: range.start ?? '', valueTo: range.end });
        },
      };
      if (picker) picker.update(options);
      else picker = createTemporalPicker(start, options);
    }
  }
  update(initial);
  return {
    update,
    dispose() {
      operators?.dispose();
      lower?.dispose();
      upper?.dispose();
      picker?.dispose();
      root.replaceChildren();
    },
  };
}
