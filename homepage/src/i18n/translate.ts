/**
 * Server-side message lookup in any locale, for code that renders text outside
 * React or without a route, such as the Markdown versions of pages served to
 * agents (`src/lib/markdown/`) and page metadata. It imports every catalogue,
 * so keep it out of client components: those use `useTranslation()`.
 */

import { DEFAULT_LOCALE, type Locale } from './config'
import { createTranslator, type TranslateFn, type TranslateVars } from './format'
import { MESSAGES } from './messages'

export type { TranslateFn, TranslateVars }

/**
 * Translate a dot-path key (e.g. `nav.home`) into `locale`, falling back to the
 * default (English) catalogue and then to the key itself.
 */
export const translate = (locale: Locale, key: string, vars?: TranslateVars): string =>
  createTranslator(MESSAGES[locale], MESSAGES[DEFAULT_LOCALE])(key, vars)

/** `translate` bound to one locale. */
export const translatorFor =
  (locale: Locale): TranslateFn =>
  (key, vars) =>
    translate(locale, key, vars)
