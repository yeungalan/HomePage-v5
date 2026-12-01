/**
 * The page's language in Server Components. Every page lives under
 * `app/[locale]`, which `proxy.ts` picks for each request, so the locale is a
 * root parameter and any Server Component can read it without props.
 */

import { locale as localeParam } from 'next/root-params'
import { DEFAULT_LOCALE, isLocale, type Locale } from './config'
import { translatorFor } from './translate'

export const getLocale = async (): Promise<Locale> => {
  const locale = await localeParam()
  return isLocale(locale) ? locale : DEFAULT_LOCALE
}

/** `t()` for Server Components, in the page's language. */
export const getTranslator = async () => translatorFor(await getLocale())
