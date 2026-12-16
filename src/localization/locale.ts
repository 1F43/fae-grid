/** Resolves the grid language and supplies translated labels for grid controls. */

import { createTranslator, resolveLocale, type Language, type Messages, type Translator } from '@fae-suite/ui/locale';
import { createMessageFormatter } from '@fae-suite/core/locale';
import { gridMessages } from './gridMessages.js';

const languages: readonly Language[] = ['en', 'fr', 'es', 'de', 'zh'];
const catalogs = new Map(languages.map((language, index) => [
  language, new Map(Object.entries(gridMessages).map(([key, values]) => [
    key, index === 0 ? key : values[index - 1],
  ])),
]));

export function createGridTranslator(locale = 'en', overrides?: Messages, fallback: Translator = createTranslator(locale, overrides)): Translator {
  const catalog = catalogs.get(resolveLocale(locale).language)!;
  const format = createMessageFormatter(catalog, overrides);
  return (key, parameters) => catalog.has(key) ? format(key, parameters) : fallback(key, parameters);
}
