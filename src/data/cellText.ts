/** Converts grid cell values into text for display. */

import { formatUserDate, formatUserDateTime, formatUserTime, parseNeutralDateTime } from '@fae-suite/ui/formatting';
import type { DataGridDataType } from './columns.js';
export function cellText(
  type: DataGridDataType | undefined,
  value: unknown,
  locale: string,
  numbers: Intl.NumberFormat,
  adaptive = true,
) {
  if (
    type === 'datetime' &&
    adaptive &&
    (value instanceof Date || typeof value === 'number' || typeof value === 'string')
  ) {
    const date = parseNeutralDateTime(value);
    if (date)
      return {
        full: formatUserDateTime(date, false, false, locale),
        compact: formatUserDateTime(date, true, false, locale),
      };
  }
  if ((type === 'date' || type === 'time') && (value instanceof Date || typeof value === 'number')) {
    const date = parseNeutralDateTime(value);
    if (date)
      return { full: type === 'date' ? formatUserDate(date, false, locale) : formatUserTime(date, true, locale) };
  }
  return { full: type === 'number' && typeof value === 'number' ? numbers.format(value) : String(value ?? '') };
}
