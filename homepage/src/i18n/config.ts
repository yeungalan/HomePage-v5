/**
 * Site-wide internationalization (i18n) configuration.
 *
 * Every page is pre-rendered once per locale under `app/[locale]`, and
 * `src/proxy.ts` serves each visitor the copy in their language without
 * changing the URL: the language they picked in the footer (a cookie), else
 * their browser's (`Accept-Language`), else English. The HTML therefore
 * arrives already translated.
 *
 * Note: this is distinct from the per-post language system used by the blog
 * (see `src/components/LanguageSwitcher.tsx`), which swaps Markdown documents.
 */

export const LOCALES = ['en-US', 'zh-HK', 'ja-JP'] as const

export type Locale = (typeof LOCALES)[number]

export const DEFAULT_LOCALE: Locale = 'en-US'

/**
 * Key of the visitor's explicit choice in localStorage. The cookie is what the
 * server reads; this copy restores it when the cookie is gone (expired or
 * cleared) and carried over choices made before the cookie existed (see
 * `context.tsx`).
 */
export const LOCALE_STORAGE_KEY = 'locale'

/** Cookie carrying the visitor's explicit choice to `src/proxy.ts`. */
export const LOCALE_COOKIE = 'locale'

/** The language tags of an `Accept-Language` header, most preferred first. */
export const parseAcceptLanguage = (header: string | null | undefined): string[] =>
  (header ?? '')
    .split(',')
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(';')
      const q = params.map((param) => param.trim()).find((param) => param.startsWith('q='))
      return { tag: tag.trim(), q: q ? Number(q.slice(2)) : 1, index }
    })
    .filter(({ tag, q }) => tag && tag !== '*' && q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index)
    .map(({ tag }) => tag)

/** Human-readable labels shown in the language switcher (in their own script). */
export const LOCALE_LABELS: Record<Locale, string> = {
  'en-US': 'English',
  'zh-HK': '繁體中文',
  'ja-JP': '日本語',
}

/** Short label used in compact UI (e.g. the switcher trigger). */
export const LOCALE_SHORT_LABELS: Record<Locale, string> = {
  'en-US': 'EN',
  'zh-HK': '繁',
  'ja-JP': 'JA',
}

export const isLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && (LOCALES as readonly string[]).includes(value)

/**
 * Map an arbitrary BCP-47 language tag (e.g. `zh-Hant-HK`, `ja`, `en-GB`) onto
 * one of the supported locales. Returns `null` when there is no match so that
 * detection can fall through to the next candidate.
 */
export const normalizeLocale = (raw: string | undefined | null): Locale | null => {
  if (!raw) return null
  const lower = raw.toLowerCase()
  if (lower.startsWith('zh')) return 'zh-HK'
  if (lower.startsWith('ja')) return 'ja-JP'
  if (lower.startsWith('en')) return 'en-US'
  return null
}

/**
 * Pick the best supported locale from an ordered list of browser preferences
 * (`navigator.languages`). Falls back to {@link DEFAULT_LOCALE}.
 */
export const detectLocale = (
  preferences: readonly string[] | undefined,
): Locale => {
  if (preferences) {
    for (const pref of preferences) {
      const match = normalizeLocale(pref)
      if (match) return match
    }
  }
  return DEFAULT_LOCALE
}
