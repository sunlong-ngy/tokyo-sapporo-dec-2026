/* Offline support: the page opens from a saved copy; images/fonts/scripts are saved as you browse.
   Weather & Exchange keep their own last data in localStorage. Live keeps only a thumbnail. */
var VER = "v1", PAGES = "trip-pages-" + VER, ASSETS = "trip-assets-" + VER, THUMBS = "trip-live-thumbs-" + VER;
var KEEP = [PAGES, ASSETS, THUMBS];
var LIVE_THUMB = /^https:\/\/i\.ytimg\.com\//;
var API_HOSTS = /(open-meteo\.com|yahoo\.com|coinbase\.com|currency-api|er-api\.com|frankfurter\.dev|youtube\.com|translate\.googleapis|api\.github\.com|data\.jsdelivr\.com|wikipedia\.org)/;
var MAX_ASSETS = 400;

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(PAGES).then(function (c) {
    return c.add(new Request(self.registration.scope, { cache: "reload" })).catch(function () {});
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return KEEP.indexOf(k) < 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function trim(cache) {
  cache.keys().then(function (ks) { if (ks.length > MAX_ASSETS) cache.delete(ks[0]); });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);

  /* the page itself: network first (so updates arrive), saved copy when offline */
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(function (res) {
      var copy = res.clone(); caches.open(PAGES).then(function (c) { c.put(self.registration.scope, copy); });
      return res;
    }).catch(function () {
      return caches.match(self.registration.scope).then(function (r) { return r || caches.match(req); });
    }));
    return;
  }

  /* Live thumbnails: newest picture when online, last saved picture when offline */
  if (LIVE_THUMB.test(req.url)) {
    e.respondWith(fetch(req).then(function (res) {
      if (res && (res.ok || res.type === "opaque")) { var copy = res.clone(); caches.open(THUMBS).then(function (c) { c.put(req.url, copy); }); }
      return res;
    }).catch(function () { return caches.match(req.url, { cacheName: THUMBS }).then(function (r) { return r || Response.error(); }); }));
    return;
  }

  /* live data and video: never touched here */
  if (API_HOSTS.test(url.hostname)) return;

  /* images, fonts, scripts, styles, map tiles: saved copy first, then refreshed in the background */
  var kind = req.destination;
  if (kind === "image" || kind === "font" || kind === "script" || kind === "style" || url.hostname.indexOf("tile") > -1 || url.hostname.indexOf("arcgisonline") > -1) {
    e.respondWith(caches.open(ASSETS).then(function (c) {
      return c.match(req).then(function (hit) {
        var net = fetch(req).then(function (res) {
          if (res && (res.ok || res.type === "opaque")) { c.put(req, res.clone()); trim(c); }
          return res;
        }).catch(function () { return hit || Response.error(); });
        return hit || net;
      });
    }));
  }
});
