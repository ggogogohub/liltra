// FORCE-CLEAR (30 Dec): VERSION bumped from "liltra-v1" — it had stayed "v1"
// across every deploy, so real devices kept the first shell and chunk caches
// they ever downloaded while the app changed underneath them. Every bump of
// this string now means: on activate, delete EVERY cache this origin holds
// (old shell, old chunks, thumbnails — all of it), re-cache the fresh shell,
// and take control. The page side reloads itself once when the new worker
// takes over (see ServiceWorkerRegister), so a long-lived home-screen
// session restarts on the new code instead of running stale code forever.
const VERSION = "liltra-v2";
const THUMBS = "liltra-thumbs-v2";
const SHELL = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/favicon-32.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      // Delete ALL caches, including the one install just opened — nothing
      // cached by any older build survives an activate.
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      // Re-cache the fresh shell into the (recreated) current cache.
      .then(() => caches.open(VERSION))
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.clients.claim()),
  );
});

async function trimThumbs() {
  const cache = await caches.open(THUMBS);
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - 240))) await cache.delete(key);
}

// Thumbnails are content-addressed by video id and never change for a given URL, so cache-first is safe.
function thumbnailFetch(request) {
  return caches.open(THUMBS).then((cache) =>
    cache.match(request).then(
      (hit) =>
        hit ||
        fetch(request).then((response) => {
          if (response.ok || response.type === "opaque") {
            cache.put(request, response.clone()).then(trimThumbs);
          }
          return response;
        }),
    ),
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.hostname === "i.ytimg.com") {
    event.respondWith(thumbnailFetch(request));
    return;
  }
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then((response) => {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put("/", copy));
          return response;
        })
        .catch(() => caches.match("/")),
    );
    return;
  }

  const cacheable = url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest";
  if (!cacheable) return;
  event.respondWith(
    caches.match(request).then(
      (hit) =>
        hit ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
