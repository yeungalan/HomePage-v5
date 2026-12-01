import { NextResponse, type NextRequest } from 'next/server'
import { LOCALE_COOKIE, detectLocale, isLocale, parseAcceptLanguage } from '@/i18n/config'
import { isMarkdownPage } from '@/lib/markdown/routes'

/**
 * Serves every page in the visitor's language. Pages are pre-rendered once per
 * locale under `app/[locale]`; this rewrites `/posts` to `/zh-HK/posts` (say)
 * without changing the URL, choosing the language the visitor picked in the
 * footer (a cookie), else the first one their browser asks for that the site
 * has, else English. So the HTML arrives in the right language and the page
 * never shows English first.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Files from public/ (a dot in the last segment); no page or tag slug has one.
  if (/\.[^/]+$/.test(pathname)) return NextResponse.next()
  // Markdown for agents: the rewrites in next.config.ts, which run after this
  // and match the original path, serve the pages that have a Markdown version;
  // any other path gets the Markdown 404.
  if (request.headers.get('accept')?.includes('text/markdown')) {
    return isMarkdownPage(pathname) ? NextResponse.next() : NextResponse.rewrite(new URL('/md/not-found', request.url))
  }

  const cookie = request.cookies.get(LOCALE_COOKIE)?.value
  const locale = isLocale(cookie) ? cookie : detectLocale(parseAcceptLanguage(request.headers.get('accept-language')))

  const url = request.nextUrl.clone()
  url.pathname = `/${locale}${pathname === '/' ? '' : pathname}`
  return NextResponse.rewrite(url)
}

export const config = {
  // Everything but Next.js's own files, the API and the Markdown route handlers.
  matcher: ['/((?!_next/|_vercel/|api/|md(?:/|$)).*)'],
}
