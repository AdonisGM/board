// The service worker of a built app, written into dist/ by vite.config.ts with
// its version and the list of every file of the build filled in. It keeps those
// files so the app opens offline; pages come from the network when there is
// one, so a new release shows on the next visit, and from the cache when not.

const VERSION = '__VERSION__'
const FILES = __FILES__
const CACHE = `board-${VERSION}`

// A new release waits until the tabs of the old one are closed: an open tab may
// still ask for files of its own release that are no longer on the server.
// Visits meanwhile already get the new pages from the network.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)))
})

// The previous release's files go once this one is in charge.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('board-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('./', { cacheName: CACHE })))
    return
  }
  // Built files never change under one name; icons carry a ?v= that does not matter
  // here. Module scripts are asked for with an Origin header the cached copies were
  // not, and servers that answer with Vary: Origin would make them miss.
  event.respondWith(caches.match(request, { cacheName: CACHE, ignoreSearch: true, ignoreVary: true }).then((hit) => hit ?? fetch(request)))
})
