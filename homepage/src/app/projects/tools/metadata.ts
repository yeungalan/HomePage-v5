import type { Metadata } from 'next'
import { getTool, toolHref } from '@/data/tools'
import { DEFAULT_LOCALE } from '@/i18n/config'
import { translate } from '@/i18n/translate'

/** Page metadata for a tool, in English like the rest of the pre-rendered HTML. */
export const toolMetadata = (slug: string): Metadata => {
  const tool = getTool(slug)
  if (!tool) return {}
  const title = translate(DEFAULT_LOCALE, `tools.${tool.key}.title`)
  const description = translate(DEFAULT_LOCALE, `tools.${tool.key}.description`)
  const url = toolHref(tool)
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url },
  }
}
