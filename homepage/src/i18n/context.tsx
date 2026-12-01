'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { LOCALE_COOKIE, LOCALE_STORAGE_KEY, isLocale, type Locale } from './config'
import { createTranslator, type TranslateFn } from './format'

interface I18nContextValue {
  locale: Locale
  /** Switch language: remembered in a cookie, then the page reloads in it. */
  setLocale: (locale: Locale) => void
  /** Translate a dot-path key (e.g. `nav.home`) with optional interpolation. */
  t: TranslateFn
  /** True once mounted, for the few things only the browser can tell (see PostList). */
  ready: boolean
  /** The catalogues `t` looks keys up in, innermost scope first. */
  catalogues: unknown[]
}

const I18nContext = createContext<I18nContextValue | null>(null)

const ONE_YEAR = 60 * 60 * 24 * 365

/** Whether the visitor picked a language in the footer (the cookie the server reads). Browser only. */
export const hasLocaleCookie = () => document.cookie.split('; ').some((entry) => entry.startsWith(`${LOCALE_COOKIE}=`))

/** Remember `locale` as the visitor's choice; returns whether the cookie stuck. */
const persistLocale = (locale: Locale): boolean => {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${ONE_YEAR}; samesite=lax`
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    // localStorage can throw (private mode, blocked storage); the cookie is what counts.
  }
  return hasLocaleCookie()
}

/**
 * The page's language and its messages. The server picked the locale (see
 * `src/proxy.ts`) and rendered the page in it, so the first client render
 * matches the HTML and nothing is re-rendered in another language. `messages`
 * is that one language's catalogue, passed in by `providers.tsx`.
 */
export const I18nProvider = ({
  locale,
  messages,
  children,
}: {
  locale: Locale
  messages: unknown
  children: ReactNode
}) => {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    // A language picked before the server could see the choice was kept only
    // in localStorage. Move it into the cookie once, and reload if the server
    // guessed a different language.
    if (!hasLocaleCookie()) {
      let stored: string | null = null
      try {
        stored = window.localStorage.getItem(LOCALE_STORAGE_KEY)
      } catch {
        // Storage is unavailable: there is nothing to carry over.
      }
      if (isLocale(stored) && persistLocale(stored) && stored !== locale) {
        window.location.reload()
        return
      }
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- `ready` marks the first client render.
    setReady(true)
  }, [locale])

  const setLocale = useCallback(
    (next: Locale) => {
      if (next === locale) return
      // The server renders each language separately, so load the page again in
      // the new one. Without cookies the choice can't reach the server.
      if (persistLocale(next)) window.location.reload()
    },
    [locale],
  )

  const value = useMemo<I18nContextValue>(
    () => ({ locale, setLocale, t: createTranslator(messages), ready, catalogues: [messages] }),
    [locale, setLocale, messages, ready],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

/**
 * Extra messages for part of a page, such as a tool's own text, which only its
 * page sends to the browser. Keys are looked up here first, then in the
 * surrounding provider.
 */
export const MessagesScope = ({ messages, children }: { messages: unknown; children: ReactNode }) => {
  const parent = useI18n()
  const value = useMemo<I18nContextValue>(() => {
    const catalogues = [messages, ...parent.catalogues]
    return { ...parent, catalogues, t: createTranslator(...catalogues) }
  }, [messages, parent])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export const useI18n = (): I18nContextValue => {
  const ctx = useContext(I18nContext)
  if (!ctx) {
    throw new Error('useI18n must be used within an <I18nProvider>')
  }
  return ctx
}

/** Convenience hook returning just the translate function. */
export const useTranslation = () => useI18n().t
