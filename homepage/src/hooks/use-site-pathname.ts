'use client'

import { usePathname } from 'next/navigation'
import { LOCALES } from '@/i18n/config'

const LOCALE_PREFIX = new RegExp(`^/(?:${LOCALES.join('|')})(?=/|$)`)

/**
 * The page's path as the visitor sees it (`/posts`), without the locale the
 * page was pre-rendered under (`/zh-HK/posts`, see src/proxy.ts).
 *
 * Use this instead of `usePathname()`: while pre-rendering, `usePathname()`
 * returns the path with the locale, but in the browser the one without, so
 * anything rendered from it would not hydrate.
 */
export const useSitePathname = (): string => usePathname().replace(LOCALE_PREFIX, '') || '/'
