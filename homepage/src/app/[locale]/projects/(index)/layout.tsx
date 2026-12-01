import type { Metadata } from 'next'
import type { PropsWithChildren } from 'react'

import { NormalContainer } from '@/components/NormalContainer'
import { RealFooter } from '@/components/FooterLinks'
import { getLocale } from '@/i18n/server'
import { translatorFor } from '@/i18n/translate'
import { shareMetadata } from '@/lib/seo'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const t = translatorFor(locale)
  const title = t('projects.title')
  const description = t('projects.metaDescription')
  return {
    title,
    description,
    alternates: { canonical: '/projects' },
    ...shareMetadata({ title, description, path: '/projects', locale }),
  }
}

export default async function ProjectsLayout(props: PropsWithChildren) {
  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex-1">
        <NormalContainer>{props.children}</NormalContainer>
      </div>
      <RealFooter />
    </div>
  )
}
