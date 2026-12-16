/** Reads the active grid locale so React grid controls can render translated labels. */

import { useMemo } from 'react';
import { useLocale } from '@fae-suite/ui/localization';
import { createGridTranslator } from '../localization/locale.js';

export function useGridLocale() {
  const context = useLocale();
  return useMemo(() => ({ ...context, t: createGridTranslator(context.locale, context.messages, context.t) }), [context]);
}
