'use client'

import { Icon } from '@iconify/react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { useTranslation } from '@/i18n'
import { getTool } from '@/data/tools'
import { clsxm } from '@/lib/helper'

/**
 * Frame of a page under /projects/tools: a link back to the list, the tool's
 * icon, title and description, a note that nothing is uploaded, then the tool.
 */
export const ToolPage = ({
  slug,
  wide,
  children,
}: {
  slug: string
  /** Use the full content width (the RAW editor needs room for its panels). */
  wide?: boolean
  children: ReactNode
}) => {
  const t = useTranslation()
  const tool = getTool(slug)
  if (!tool) return null

  return (
    <div className={clsxm('mx-auto w-full pt-5', wide ? 'max-w-[110rem]' : 'max-w-5xl')}>
      <Link
        href="/projects#small-tools"
        className="mb-6 inline-flex items-center gap-1 text-sm text-gray-500 transition hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
      >
        <Icon icon="mingcute:left-line" aria-hidden />
        {t('tools.back')}
      </Link>
      <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <span
            className="flex size-12 shrink-0 items-center justify-center rounded-2xl text-2xl text-white shadow-sm"
            style={{ backgroundColor: tool.color }}
          >
            <Icon icon={tool.icon} aria-hidden />
          </span>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl dark:text-white">
              {t(`tools.${tool.key}.title`)}
            </h1>
            <p className="mt-1 max-w-2xl text-gray-600 dark:text-gray-400">{t(`tools.${tool.key}.description`)}</p>
          </div>
        </div>
        <p className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
          <Icon icon="mingcute:safe-lock-line" aria-hidden />
          {t('tools.private')}
        </p>
      </header>
      {children}
    </div>
  )
}
