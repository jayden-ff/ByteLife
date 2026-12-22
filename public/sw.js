// Offline-Cache für NextLife. Beim Build trägt vite.config.ts die Build-Kennung und alle Dateien ein.
const VERSION = '__BUILD_VERSION__';
const PRECACHE = [/* __PRECACHE_FILES__ */];
const PREFIX = 'nextlife-';
const CACHE = PREFIX + VERSION;
// Ältere Caches, die beim Aktivieren gelöscht werden.
const LEGACY = /^(boltdrive|bytelife)-/;
// Wie lange eine Seitenanfrage aufs Netz wartet, bevor die gespeicherte Seite kommt.
const NAVIGATION_TIMEOUT_MS = 2500;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['./', './manifest.webmanifest', ...PRECACHE]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => (k.startsWith(PREFIX) && k !== CACHE) || LEGACY.test(k)).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function fromNetwork(request, cacheKey) {
  return fetch(request).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(cacheKey ?? request, copy));
    }
    return response;
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Seite: bevorzugt frisch aus dem Netz, bei Funkloch oder langsamer Verbindung aus dem Cache.
  // Nur die App selbst: Andere Seiten (datenschutz.html) dürfen ihren Cache-Eintrag nicht überschreiben.
  const isApp = url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  if (request.mode === 'navigate' && isApp) {
    event.respondWith(
      new Promise((resolve) => {
        let done = false;
        const finish = (response) => {
          if (!done && response) {
            done = true;
            resolve(response);
          }
        };
        const cached = () => caches.match('./', { cacheName: CACHE }).then((r) => r ?? caches.match('./'));
        const timer = setTimeout(() => cached().then(finish), NAVIGATION_TIMEOUT_MS);
        fromNetwork(request, './')
          .then((response) => {
            clearTimeout(timer);
            if (response.ok) return finish(response);
            // Adresse weg (z. B. Repo umbenannt): gespeicherte App zeigen, damit der Spielstand exportierbar bleibt.
            return cached().then((r) => finish(r ?? response));
          })
          .catch(() => {
            clearTimeout(timer);
            cached().then((r) => finish(r ?? Response.error()));
          });
      }),
    );
    return;
  }

  // Gehashte Build-Dateien ändern sich nie: Cache zuerst, ohne erneute Anfrage.
  if (url.pathname.includes('/assets/')) {
    event.respondWith(caches.match(request).then((cached) => cached ?? fromNetwork(request)));
    return;
  }

  // Übrige Dateien (Icons, Manifest): sofort aus dem Cache, im Hintergrund aktualisieren.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fromNetwork(request).catch(() => cached);
      return cached ?? network;
    }),
  );
});
