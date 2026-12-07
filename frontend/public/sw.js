// Minimal hand-rolled service worker for real (not just installable) offline
// support. No build-time precache manifest is generated - static assets and
// API GET responses are cached opportunistically as they are fetched
// (network-first, falling back to cache when offline). Non-GET requests are
// never intercepted, so writes fail naturally and surface through the app's
// existing error handling.
//
// Bump these version strings whenever the caching strategy changes, so old
// caches are cleaned up on activate.
const STATIC_CACHE_NAME = 'finance-static-v1'
const API_CACHE_NAME = 'finance-api-v2'
const CURRENT_CACHES = new Set([STATIC_CACHE_NAME, API_CACHE_NAME])

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !CURRENT_CACHES.has(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

function isApiRequest(url) {
  return url.pathname.startsWith('/api/')
}

function withCacheHeaders(response, values) {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(values)) headers.set(name, value)

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

async function networkFirstWithCacheFallback(request, cacheName) {
  const cache = await caches.open(cacheName)
  const isApi = cacheName === API_CACHE_NAME
  // Keep different authenticated sessions from sharing the same API response.
  // Cache keys contain a digest of the credential, with no raw credential stored.
  const authorization = isApi ? request.headers.get('Authorization') : null
  let cacheKey = request
  if (authorization) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(authorization))
    const keyUrl = new URL(request.url)
    keyUrl.searchParams.set('__vault_session', Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join(''))
    cacheKey = new Request(keyUrl, { headers: [...request.headers].filter(([name]) => name !== 'authorization') })
  }

  let response
  try {
    response = await fetch(request, isApi ? { cache: 'no-store' } : undefined)
  } catch (error) {
    const cached = await cache.match(cacheKey)
    if (!cached) throw error
    return isApi ? withCacheHeaders(cached, { 'X-Vault-Cached': '1' }) : cached
  }

  if (isApi && [502, 503, 504].includes(response.status)) {
    const cached = await cache.match(cacheKey)
    if (cached) return withCacheHeaders(cached, { 'X-Vault-Cached': '1' })
  }

  if (response.ok && response.type !== 'opaque') {
    const copy = response.clone()
    const entry = isApi ? withCacheHeaders(copy, { 'X-Vault-Loaded-At': String(Date.now()) }) : copy
    // A full, disabled or evicted cache should never hide a live response.
    await cache.put(cacheKey, entry).catch(() => undefined)
  }

  return response
}

self.addEventListener('fetch', (event) => {
  const request = event.request

  if (request.method !== 'GET') {
    return
  }

  const url = new URL(request.url)

  if (!url.protocol.startsWith('http')) {
    return
  }

  if (isApiRequest(url) && /\/(?:export|auth|health|ready)(?:\/|$)/.test(url.pathname)) return

  const cacheName = isApiRequest(url) ? API_CACHE_NAME : STATIC_CACHE_NAME

  event.respondWith(networkFirstWithCacheFallback(request, cacheName))
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'CLEAR_API_CACHE') {
    event.waitUntil(caches.delete(API_CACHE_NAME))
  }
})
