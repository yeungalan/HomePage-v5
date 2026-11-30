'use client'

import { useEffect, useState } from 'react'

const RELOAD_KEY = 'coi-reload'
let reloadScheduled = false

/**
 * For pages that next.config.ts serves with COOP/COEP headers (see
 * `ISOLATED_TOOL_PATHS` in src/data/tools.ts), so that threaded WebAssembly
 * can use SharedArrayBuffer.
 *
 * Headers only apply to a document load, so:
 *  - arriving through client-side navigation leaves the page without them; it
 *    reloads once to pick them up;
 *  - while isolated, the document also blocks cross-origin resources that
 *    don't opt in (`require-corp`), which other pages of the site may use, so
 *    in-site links and back/forward load a new document instead of navigating
 *    client-side.
 *
 * Returns true once the page can go ahead: isolated, or not isolated even after
 * a reload (an older browser; the caller works without it where it can).
 */
export const useCrossOriginIsolation = (): boolean => {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    // React may run this effect twice in development; reload only once.
    if (reloadScheduled) return
    const path = window.location.pathname
    let reloaded: string | null
    try {
      reloaded = sessionStorage.getItem(RELOAD_KEY)
    } catch {
      // Storage is blocked, so a reload couldn't be told from a first visit.
      reloaded = path
    }
    // Inside a frame, isolation also depends on the parent, so a reload can't help.
    const framed = window.self !== window.top
    if (window.crossOriginIsolated || framed || reloaded === path) {
      try {
        sessionStorage.removeItem(RELOAD_KEY)
      } catch {}
      setReady(true)
      return
    }
    try {
      sessionStorage.setItem(RELOAD_KEY, path)
      reloadScheduled = true
      window.location.reload()
    } catch {
      setReady(true)
    }
  }, [])

  useEffect(() => {
    if (!window.crossOriginIsolated) return

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const target = event.target instanceof Element ? event.target : null
      const link = target?.closest('a[href]')
      if (!(link instanceof HTMLAnchorElement)) return
      if ((link.target && link.target !== '_self') || link.hasAttribute('download')) return
      const url = new URL(link.href, window.location.href)
      if (url.origin !== window.location.origin) return
      if (url.pathname === window.location.pathname && url.search === window.location.search) return
      // Capture phase on document runs before React's handlers, so Next's
      // <Link> never sees this click.
      event.preventDefault()
      event.stopPropagation()
      window.location.assign(url.href)
    }
    // Next.js has already updated the URL for back/forward; load it afresh.
    const onPopState = () => window.location.reload()

    document.addEventListener('click', onClick, true)
    window.addEventListener('popstate', onPopState)
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('popstate', onPopState)
    }
  }, [])

  return ready
}
