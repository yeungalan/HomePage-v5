import type { ReactNode } from 'react'
import type { Locale } from './config'
import { I18nProvider } from './context'
import { BASE_MESSAGES } from './messages'

/**
 * The i18n context for a page in `locale`. A Server Component: it hands the
 * browser only that language's messages, as a prop, so no catalogue is part
 * of the JavaScript bundle. The root layout renders it, and a root layout is
 * sent once per page load: navigating within the site doesn't send it again.
 */
export const LocaleProvider = ({ locale, children }: { locale: Locale; children: ReactNode }) => (
  <I18nProvider locale={locale} messages={BASE_MESSAGES[locale]}>
    {children}
  </I18nProvider>
)
