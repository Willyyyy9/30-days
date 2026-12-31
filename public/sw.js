/*
 * The Unwritten Atlas works offline: every world is generated in the browser,
 * so once the app's own files are cached nothing else is needed.
 *
 * - install: cache index.html, then follow it to every script and stylesheet,
 *   and follow those to every lazily loaded chunk and web worker, so all pages
 *   work offline after the first visit.
 * - navigations: network first (to pick up new releases), cached shell offline.
 * - hashed files and fonts: cache first, filled as they are fetched.
 */
const VERSION = 'atlas-v2';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'favicon.ico', 'icons/icon-192.png', 'icons/icon-512.png'];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

const scope = new URL(self.registration.scope);
const local = (path) => new URL(path, scope).href;

/** File names referenced from text: "./chunk-X.js", "main-X.js", "worker-X.js", "styles-X.css". */
function referencedFiles(text) {
  const found = new Set();
  for (const m of text.matchAll(/["'(`/]((?:chunk|main|worker|polyfills|styles)-[A-Za-z0-9_-]+\.(?:js|css))/g)) found.add(m[1]);
  return [...found];
}

async function precache() {
  const cache = await caches.open(VERSION);
  await cache.addAll(SHELL.map(local)).catch(() => undefined);
  const seen = new Set();
  const queue = [];
  const index = await cache.match(local('index.html'));
  if (index) queue.push(...referencedFiles(await index.clone().text()));
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    try {
      const res = await fetch(local(file));
      if (!res.ok) continue;
      await cache.put(local(file), res.clone());
      if (file.endsWith('.js')) queue.push(...referencedFiles(await res.text()));
    } catch {
      /* offline during install: the file will be cached when first fetched */
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (req.mode === 'navigate' && url.origin === scope.origin) {
    // Every route is the same single page: fresh when online, cached when not.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(VERSION).then((c) => c.put(local('index.html'), res.clone()));
          return res;
        })
        .catch(() => caches.match(local('index.html')).then((r) => r || Response.error())),
    );
    return;
  }

  if (url.origin === scope.origin || FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok || res.type === 'opaque') {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
