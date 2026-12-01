import type { Metadata } from 'next'
import { SITE_CONFIG } from '@/constants/site'
import { getTool, toolHref, toolKeywords, toolOgImage } from '@/data/tools'
import { getLocale } from '@/i18n/server'
import { translatorFor } from '@/i18n/translate'
import { shareMetadata } from '@/lib/seo'

/**
 * `generateMetadata` for a tool page, in the page's language: a title with
 * what people search for (the page's heading stays short), the description,
 * keywords, and share cards with the tool's own image (src/app/og/).
 */
export const toolMetadata = (slug: string) => async (): Promise<Metadata> => {
  const tool = getTool(slug)
  if (!tool) return {}
  const locale = await getLocale()
  const t = translatorFor(locale)
  const title = t(`tools.${tool.key}.metaTitle`)
  const description = t(`tools.${tool.key}.description`)
  const path = toolHref(tool)
  return {
    title,
    description,
    keywords: toolKeywords(t(`tools.${tool.key}.keywords`)),
    authors: [{ name: SITE_CONFIG.author.name, url: SITE_CONFIG.url }],
    alternates: { canonical: path },
    ...shareMetadata({ title, description, path, locale, image: { url: toolOgImage(tool), width: 1200, height: 630 } }),
  }
}
