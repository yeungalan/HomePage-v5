/*
 * Service worker for the countdown timer (/projects/tools/timer), registered
 * with that page as its scope. Some browsers (Chrome on Android) only show
 * notifications through a service worker; this one shows them and brings the
 * timer page back when one is clicked. It has no fetch handler, so it never
 * caches or touches the site's requests.
 */

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const page = windows.find((client) => new URL(client.url).pathname.startsWith('/projects/tools/timer'))
      if (page) return page.focus()
      return self.clients.openWindow('/projects/tools/timer')
    })(),
  )
})
