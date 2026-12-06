/* PocketFlow service worker.
 *
 * Strategy is deliberately conservative for a finance app:
 *  - the app routes are precached so a cold, offline launch still renders
 *  - navigations and route payloads are network-first but never open-ended:
 *    a slow network falls back to cache rather than leaving a tap unanswered
 *  - static assets are cache-first (they are content-hashed by Next)
 *  - API calls are NEVER cached; showing a stale balance is worse than an error
 */
const VERSION = "pf-v8";
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const ROUTES = `${VERSION}-routes`;

// Every route is statically prerendered, so precaching them all is cheap and
// means a cold offline launch lands on the page that was asked for rather than
// the offline notice. Without this, only pages visited while online worked.
const SHELL_URLS = [
  "/",
  "/transactions", "/dashboard",
  "/accounts",
  "/categories",
  "/budgets",
  "/reports",
  "/recurring",
  "/investments",
  "/calculators",
  "/import",
  "/household",
  "/settings",
  // A signed-out cold start offline has to reach the sign-in screen; without
  // these it redirects there and lands on the browser's own error page.
  "/sign-in",
  "/sign-up",
  "/offline",
];

/**
 * How long a navigation or route payload may wait on the network before the
 * cached copy is served instead.
 *
 * On a good connection the network answers well inside this and nothing is
 * ever stale. On a bad one, waiting is indistinguishable from being broken --
 * which is exactly what a tap that does nothing for twenty seconds feels like.
 */
const NETWORK_BUDGET_MS = 2500;

/**
 * Moving between pages in this app is not a document request.
 *
 * Next's client router fetches a React Server Component payload for the target
 * route: same path, an `RSC: 1` header and an `_rsc` cache-buster on the query
 * string. It is not `mode: "navigate"` and it does not live under
 * `/_next/static/`, so it used to fall through every branch here and go
 * straight to the network. With no connection it never resolved, and tapping a
 * tab did nothing at all.
 */
function isRoutePayload(request, url) {
  return request.headers.get("RSC") === "1" || url.searchParams.has("_rsc");
}

function isApi(url) {
  return url.pathname.startsWith("/api/");
}

/**
 * The cache key for a route payload, which is its path and nothing else.
 *
 * The `_rsc` value changes between builds and router states, so keeping it
 * would mean never getting a hit. Vary is ignored on lookup for the same
 * reason: Next varies these on router-state headers that differ per tap.
 */
function routeKey(url) {
  return new Request(url.origin + url.pathname);
}

function fetchWithBudget(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("network too slow")), ms);
    fetch(request).then(
      (response) => {
        clearTimeout(timer);
        resolve(response);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Next answers every RSC request with a 307 to a canonical `?_rsc` URL, so a
 * payload fetched here has always been through a redirect. The response that
 * comes back carries a `redirected` flag, and replaying one of those out of a
 * cache is refused by the browser -- copying the body into a fresh response
 * drops the flag and keeps the payload.
 */
async function withoutRedirect(response) {
  const body = await response.arrayBuffer();
  return new Response(body, { status: 200, statusText: "OK", headers: response.headers });
}

async function cachePut(cacheName, key, response) {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(key, response);
  } catch {
    /* quota, or an opaque response: not worth failing the navigation over */
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL);
      const routes = await caches.open(ROUTES);
      await Promise.all(
        // Individually, so one route failing does not abandon the rest.
        SHELL_URLS.map(async (url) => {
          await shell.add(url).catch(() => {});
          // The document alone is not enough. Arriving at a page by tapping a
          // tab needs its route payload, and a page never opened in-app while
          // online would otherwise have no cached copy of one.
          try {
            const response = await fetch(url, { headers: { RSC: "1" } });
            if (response.ok) {
              await routes.put(
                routeKey(new URL(url, self.location.origin)),
                await withoutRedirect(response),
              );
            }
          } catch {
            /* offline at install time; it will be filled in on first use */
          }
        }),
      );
      await self.skipWaiting();
    })().catch(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
});

async function handleRoutePayload(request, url) {
  const key = routeKey(url);
  const cached = await caches.match(key, { ignoreVary: true, cacheName: ROUTES });

  // With no connection there is nothing to wait for, so answer immediately.
  if (!self.navigator.onLine) {
    if (cached) return cached;
    // Failing fast lets the client router fall back to a full navigation,
    // which this worker can still satisfy from the shell cache.
    return new Response("", { status: 503, statusText: "Offline" });
  }

  try {
    const response = await fetchWithBudget(request, NETWORK_BUDGET_MS);
    if (response.ok) {
      const copy = response.clone();
      void withoutRedirect(copy).then((clean) => cachePut(ROUTES, key, clean));
    }
    return response;
  } catch {
    if (cached) {
      // Refresh in the background so the next tap is current.
      void fetch(request)
        .then(async (fresh) =>
          fresh.ok ? cachePut(ROUTES, key, await withoutRedirect(fresh)) : null,
        )
        .catch(() => {});
      return cached;
    }
    return new Response("", { status: 503, statusText: "Offline" });
  }
}

async function handleNavigation(request) {
  const cached = await caches.match(request, { ignoreSearch: true, cacheName: SHELL });

  if (!self.navigator.onLine && cached) return cached;

  try {
    const response = await fetchWithBudget(request, NETWORK_BUDGET_MS);
    if (response.ok) void cachePut(SHELL, request, response.clone());
    return response;
  } catch {
    if (cached) return cached;

    // A detail page is rendered on demand and so is never precached. Its
    // parent list is, and is a far better place to arrive than the dashboard.
    const url = new URL(request.url);
    const parent = url.pathname.replace(/\/[^/]+$/, "");
    if (parent) {
      const parentCopy = await caches.match(parent, { ignoreSearch: true });
      if (parentCopy) return parentCopy;
    }

    // Never answer with a different screen's document: the app hydrates as
    // whatever document it receives, so serving "/" for "/dashboard" made a
    // tapped tab snap back to Activity. The offline notice is honest and keeps
    // the bottom bar, so it is the right last resort.
    return (await caches.match("/offline")) || Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never serve money from cache.
  if (isApi(url)) return;

  if (isRoutePayload(request, url)) {
    event.respondWith(handleRoutePayload(request, url));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            const copy = response.clone();
            void cachePut(ASSETS, request, copy);
            return response;
          }),
      ),
    );
  }
});
