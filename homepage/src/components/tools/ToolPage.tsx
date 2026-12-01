import Link from 'next/link'
import type { ReactNode } from 'react'
import { ServerIcon } from '@/components/ServerIcon'
import { MessagesScope } from '@/i18n'
import { toolMessages } from '@/i18n/messages'
import { getLocale } from '@/i18n/server'
import { translatorFor } from '@/i18n/translate'
import { getTool, toolHref, toolKeywords, toolOgImage } from '@/data/tools'
import { clsxm } from '@/lib/helper'
import { PERSON_ID, WEBSITE_ID, absoluteUrl, jsonLd } from '@/lib/seo'

/**
 * Frame of a page under /projects/tools: a link back to the list, the tool's
 * icon, title and description, then the tool. A Server Component, rendered in
 * the page's language. It hands the tool (a client component) only its own
 * messages in that language, so the browser never downloads the other tools'
 * text or other languages.
 *
 * It also carries the page's structured data: the tool as a free
 * WebApplication, and the breadcrumb trail Home › Projects › tool.
 */
export const ToolPage = async ({
  slug,
  wide,
  children,
}: {
  slug: string
  /** Use the full content width (the RAW editor needs room for its panels). */
  wide?: boolean
  children: ReactNode
}) => {
  const tool = getTool(slug)
  if (!tool) return null
  const locale = await getLocale()
  const t = translatorFor(locale)
  const title = t(`tools.${tool.key}.title`)
  const url = absoluteUrl(toolHref(tool))
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        '@id': `${url}#app`,
        name: title,
        alternateName: t(`tools.${tool.key}.metaTitle`),
        description: t(`tools.${tool.key}.description`),
        url,
        image: absoluteUrl(toolOgImage(tool)),
        applicationCategory: tool.category,
        operatingSystem: 'Any',
        browserRequirements: tool.requirements,
        inLanguage: locale,
        keywords: toolKeywords(t(`tools.${tool.key}.keywords`)).join(', '),
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        author: { '@id': PERSON_ID },
        publisher: { '@id': PERSON_ID },
        isPartOf: { '@id': WEBSITE_ID },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: t('nav.home'), item: absoluteUrl('/') },
          { '@type': 'ListItem', position: 2, name: t('projects.title'), item: absoluteUrl('/projects') },
          { '@type': 'ListItem', position: 3, name: title, item: url },
        ],
      },
    ],
  }

  return (
    <div className={clsxm('mx-auto w-full pt-5', wide ? 'max-w-[110rem]' : 'max-w-5xl')}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structuredData) }} />
      <nav aria-label={t('tools.breadcrumb')} className="mb-6">
        <Link
          href="/projects#small-tools"
          className="inline-flex items-center gap-1 text-sm text-gray-500 transition hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
        >
          <ServerIcon icon="mingcute:left-line" aria-hidden />
          {t('tools.back')}
        </Link>
      </nav>
      <header className="mb-8 flex items-start gap-4">
        <span
          className="flex size-12 shrink-0 items-center justify-center rounded-2xl text-2xl text-white shadow-sm"
          style={{ backgroundColor: tool.color }}
        >
          <ServerIcon icon={tool.icon} aria-hidden />
        </span>
        <div>
          <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl dark:text-white">{title}</h1>
          <p className="mt-1 max-w-2xl text-gray-600 dark:text-gray-400">{t(`tools.${tool.key}.description`)}</p>
        </div>
      </header>
      <MessagesScope messages={toolMessages(locale, tool.key)}>{children}</MessagesScope>
    </div>
  )
}
