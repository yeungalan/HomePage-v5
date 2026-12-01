import type { Metadata } from 'next'
import { getTool, toolHref } from '@/data/tools'
import { getTranslator } from '@/i18n/server'

/** `generateMetadata` for a tool page: its title and description in the page's language. */
export const toolMetadata = (slug: string) => async (): Promise<Metadata> => {
  const tool = getTool(slug)
  if (!tool) return {}
  const t = await getTranslator()
  const title = t(`tools.${tool.key}.title`)
  const description = t(`tools.${tool.key}.description`)
  const url = toolHref(tool)
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url },
  }
}
