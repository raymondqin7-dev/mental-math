/*
 * sw.js (service worker)
 * Keeps a copy of the app in the browser so it opens without internet.
 *
 * When there is a connection, every file is fetched fresh, so an update to the
 * site shows up on the next visit. When there is none (or the connection is
 * very slow), the saved copy is used instead.
 *
 * If you add a file to the app, add it to FILES below.
 */
const CACHE = "mental-math-v1";
const FILES = [
  "./",
  "index.html",
  "style.css",
  "manifest.webmanifest",
  "js/util.js",
  "js/questions.js",
  "js/settings.js",
  "js/engine.js",
  "js/store.js",
  "js/draw.js",
  "js/app.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith("mental-math-") && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  // If the saved copies cannot be opened at all, carry on as a normal web page would.
  event.respondWith(freshThenSaved(request).catch(() => fetch(request)));
});

// Try the network first. Fall back to the saved copy if the network fails,
// or if it has not answered within 3 seconds.
function freshThenSaved(request) {
  return caches.open(CACHE).then((cache) => {
    const saved = () => cache.match(request, { ignoreSearch: true });
    return new Promise((resolve) => {
      let settled = false;
      const settle = (response) => {
        if (!settled && response) {
          settled = true;
          resolve(response);
        }
      };
      const timer = setTimeout(() => saved().then(settle), 3000);
      fetch(request)
        .then((response) => {
          clearTimeout(timer);
          if (response && response.ok) {
            cache.put(request, response.clone()).catch(() => {});
            settle(response);
          } else {
            // The server answered with an error page. Use the saved copy if there is one.
            saved().then((hit) => settle(hit || response));
          }
        })
        .catch(() => {
          clearTimeout(timer);
          saved().then((hit) => settle(hit || Response.error()));
        });
    });
  });
}
