import { notFound } from 'next/navigation'

/**
 * Any path no page matches. src/proxy.ts sends every path under a locale, so
 * this turns the leftovers into [locale]/not-found.tsx: the 404 page, in the
 * visitor's language and inside the site's layout.
 */
export default function Missing() {
  notFound()
}
