const CACHE_NAME = "daily15-v33";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=11",
  "./app.js?v=29",
  "./manifest.webmanifest",
  "./icons/daily15-192.png",
  "./icons/daily15-512.png",
  "./data/placement_questions.json",
];
const APP_SHELL_PATHS = new Set(
  APP_SHELL.map((path) => new URL(path, self.registration.scope).pathname)
);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  const isIndex = url.pathname.endsWith("/data/index.json");
  const isLessonAsset = url.pathname.includes("/data/lessons/");
  const isAppShell = event.request.mode === "navigate" || APP_SHELL_PATHS.has(url.pathname);

  if (isIndex) {
    event.respondWith(networkFirstWithTimeout(event.request, 3000));
    return;
  }

  if (isLessonAsset) {
    event.respondWith(cacheFirst(event.request));
    return;
  }

  if (isAppShell) {
    event.respondWith(staleWhileRevalidate(event.request, event));
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetchAndCache(event.request))
  );
});

async function fetchAndCache(request) {
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
  }
  return response;
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  return cached || fetchAndCache(request);
}

async function staleWhileRevalidate(request, event) {
  const cached = await caches.match(request);
  const update = fetchAndCache(request).catch((error) => {
    if (!cached) throw error;
    return cached;
  });
  if (cached) {
    event.waitUntil(update);
    return cached;
  }
  return update;
}

async function networkFirstWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(request, { signal: controller.signal });
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    throw new Error("Index unavailable: network and cache both failed");
  } finally {
    clearTimeout(timeoutId);
  }
}
