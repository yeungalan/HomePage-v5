import Link from 'next/link'
import type { ReactNode } from 'react'
import { ServerIcon } from '@/components/ServerIcon'
import { MessagesScope } from '@/i18n'
import { toolMessages } from '@/i18n/messages'
import { getLocale } from '@/i18n/server'
import { translatorFor } from '@/i18n/translate'
import { getTool } from '@/data/tools'
import { clsxm } from '@/lib/helper'

/**
 * Frame of a page under /projects/tools: a link back to the list, the tool's
 * icon, title and description, then the tool. A Server Component, rendered in
 * the page's language. It hands the tool (a client component) only its own
 * messages in that language, so the browser never downloads the other tools'
 * text or other languages.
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

  return (
    <div className={clsxm('mx-auto w-full pt-5', wide ? 'max-w-[110rem]' : 'max-w-5xl')}>
      <Link
        href="/projects#small-tools"
        className="mb-6 inline-flex items-center gap-1 text-sm text-gray-500 transition hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
      >
        <ServerIcon icon="mingcute:left-line" aria-hidden />
        {t('tools.back')}
      </Link>
      <header className="mb-8 flex items-start gap-4">
        <span
          className="flex size-12 shrink-0 items-center justify-center rounded-2xl text-2xl text-white shadow-sm"
          style={{ backgroundColor: tool.color }}
        >
          <ServerIcon icon={tool.icon} aria-hidden />
        </span>
        <div>
          <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl dark:text-white">{t(`tools.${tool.key}.title`)}</h1>
          <p className="mt-1 max-w-2xl text-gray-600 dark:text-gray-400">{t(`tools.${tool.key}.description`)}</p>
        </div>
      </header>
      <MessagesScope messages={toolMessages(locale, tool.key)}>{children}</MessagesScope>
    </div>
  )
}
