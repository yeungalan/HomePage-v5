/**
 * Helpers for page metadata and structured data (JSON-LD) shared by pages
 * that build their own: the small tools and /projects.
 */

import type { Metadata } from 'next'
import { SITE_CONFIG } from '@/constants/site'
import type { Locale } from '@/i18n/config'

/** Open Graph `og:locale` of each interface language. */
export const OG_LOCALES: Record<Locale, string> = {
  'en-US': 'en_US',
  'zh-HK': 'zh_HK',
  'ja-JP': 'ja_JP',
}

/** `@id`s of the Person and WebSite the root layout's JSON-LD defines, for other pages to refer to. */
export const PERSON_ID = `${SITE_CONFIG.url}/#person`
export const WEBSITE_ID = `${SITE_CONFIG.url}/#website`

export const absoluteUrl = (path: string) => `${SITE_CONFIG.url}${path === '/' ? '' : path}`

/** JSON for a `<script type="application/ld+json">`, with `<` escaped so no text in it can close the tag. */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c')

/**
 * Open Graph and Twitter card metadata for a page. A page that sets
 * `openGraph` replaces the root layout's whole object (Next.js doesn't merge
 * them), so this repeats the site name, type and image.
 */
export const shareMetadata = ({
  title,
  description,
  path,
  locale,
  image = { url: SITE_CONFIG.ogImage, width: 1200, height: 630 },
}: {
  title: string
  description: string
  path: string
  locale: Locale
  image?: { url: string; width: number; height: number }
}): Pick<Metadata, 'openGraph' | 'twitter'> => ({
  openGraph: {
    type: 'website',
    siteName: SITE_CONFIG.name,
    locale: OG_LOCALES[locale],
    title,
    description,
    url: path,
    images: [{ ...image, alt: title }],
  },
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    creator: SITE_CONFIG.author.twitter,
    images: [image.url],
  },
})
