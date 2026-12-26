// Brier Stats service worker: the whole app is cached so it opens in a gym with no signal.
// It lives in its own folder, so it only handles Brier Stats pages and leaves Mound Book's cache alone.
const CACHE = "brierstats-0.41.3-a1f4d6763c";
const FILES = ["./", "index.html", "fb.js", "manifest.webmanifest", "live.webmanifest", "live/index.html", "broadcast/index.html", "bug/index.html", "bobcat-head.png", "icon-180.png", "icon-192.png", "icon-512.png", "fonts/barlow-latin-400-normal.woff2", "fonts/barlow-latin-500-normal.woff2", "fonts/barlow-latin-600-normal.woff2", "fonts/barlow-latin-700-normal.woff2", "fonts/big-shoulders-display-latin-700-normal.woff2", "fonts/big-shoulders-display-latin-800-normal.woff2", "fonts/big-shoulders-display-latin-900-normal.woff2", "social/index.html", "social/social.js"];
// votclive.com answers this folder's address with a hop to index.html (since 2026-12-26). A browser won't open a page from a
// saved answer that came by way of a hop (it shows an error instead), so what gets saved is the file without the hop.
const plain = r => r.redirected ? r.blob().then(b => new Response(b, {status: r.status, statusText: r.statusText, headers: r.headers})) : r;
const folder = p => p.replace(/index\.html$/, "");
// Straight from the site, not the browser's own copy: GitHub Pages lets that be 10 minutes old, and a new version must not
// keep the last one's page under its new name.
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => fetch(new Request(f, {cache: "reload"})).then(r => { if (!r.ok) throw new Error(f + " " + r.status); return plain(r); }).then(r => c.put(f, r))))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k.startsWith("brierstats-")).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  // App files: cache first (works offline), refresh the cache in the background when there's signal.
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, {ignoreSearch: true}).then(hit => {
    // Kept under the page's own address, without the ?query: a fan opening ten game links (?live&g=...) keeps one copy
    // of the app, not ten (each is most of a megabyte, and they stayed until the next version).
    const keep = r => { if (r && r.ok) c.put(u.origin + u.pathname, r.clone()); return r; };
    // Opening a page stops at a hop by itself, so its saved copy would never be refreshed: ask again by address, which
    // follows the hop, and keep the answer only if it's still this same page.
    if (hit && e.request.mode === "navigate") {
      fetch(u.origin + u.pathname).then(r => folder(new URL(r.url).pathname) === folder(u.pathname) ? plain(r) : null).then(keep).catch(() => {});
      return hit;
    }
    const net = fetch(e.request).then(keep).catch(() => hit);
    return hit || net;
  })));
});
