/* Offline support: the page opens from a saved copy; images/fonts/scripts are saved as you browse.
   Weather & Exchange keep their own last data in localStorage. Live keeps only a thumbnail. */
var VER = "v3", PAGES = "trip-pages-" + VER, ASSETS = "trip-assets-" + VER, THUMBS = "trip-live-thumbs-" + VER;
var TILES = "trip-tiles-" + VER;
var KEEP = [PAGES, ASSETS, THUMBS, TILES];
var LIVE_THUMB = /^https:\/\/i\.ytimg\.com\//;
var API_HOSTS = /(open-meteo\.com|yahoo\.com|coinbase\.com|currency-api|er-api\.com|frankfurter\.dev|youtube\.com|translate\.googleapis|api\.github\.com|data\.jsdelivr\.com|wikipedia\.org)/;
var MAX_ASSETS = 2000, MAX_TILES = 300;   /* map tiles have their own small cache so they can never push photos out */

var FONT_CSS = "https://fonts.googleapis.com/css2?family=Kantumruy+Pro:wght@300;400;500;600;700&family=Space+Grotesk:wght@500;700&display=swap";
/* save the Google Fonts stylesheet AND every font file in it, so the Khmer font still shows offline */
function cacheFonts() {
  return caches.open(ASSETS).then(function (c) {
    return fetch(FONT_CSS, { mode: "cors" }).then(function (r) { return r.ok ? r.text() : Promise.reject(); }).then(function (css) {
      var urls = (css.match(/url\((https:[^)]+)\)/g) || []).map(function (u) { return u.slice(4, -1).replace(/["']/g, ""); });
      return c.put(FONT_CSS, new Response(css, { headers: { "Content-Type": "text/css" } })).then(function () {
        return Promise.all(urls.map(function (u) {
          return fetch(u, { mode: "cors" }).then(function (r) { if (r.ok) return c.put(u, r); }).catch(function () {});
        }));
      });
    });
  }).catch(function () {});
}
self.addEventListener("install", function (e) {
  e.waitUntil(Promise.all([
    caches.open(PAGES).then(function (c) { return c.add(new Request(self.registration.scope, { cache: "reload" })).catch(function () {}); }),
    cacheFonts()
  ]).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return KEEP.indexOf(k) < 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function trim(cache, max) {
  cache.keys().then(function (ks) { for (var i = 0; i < ks.length - max; i++) cache.delete(ks[i]); });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);

  /* the page itself: network first (so updates arrive), saved copy when offline */
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(function (res) {
      if (res.ok) { var copy = res.clone(); caches.open(PAGES).then(function (c) { c.put(self.registration.scope, copy); }); }
      return res;
    }).catch(function () {
      return caches.match(self.registration.scope).then(function (r) { return r || caches.match(req); });
    }));
    return;
  }

  /* Live thumbnails: newest picture when online, last saved picture when offline (the "?t=" part is ignored when saving) */
  if (LIVE_THUMB.test(req.url)) {
    var key = url.origin + url.pathname;
    e.respondWith(fetch(new Request(req.url, { mode: "cors" })).catch(function () { return fetch(req); }).then(function (res) {
      if (res && res.ok) { var c1 = res.clone(); caches.open(THUMBS).then(function (c) { c.put(key, c1); }); return res; }
      return caches.match(key, { cacheName: THUMBS }).then(function (hit) {
        if (hit) return hit;
        if (res && res.type === "opaque") { var c2 = res.clone(); caches.open(THUMBS).then(function (c) { c.put(key, c2); }); }
        return res;
      });
    }).catch(function () { return caches.match(key, { cacheName: THUMBS }).then(function (r) { return r || Response.error(); }); }));
    return;
  }

  /* live data and video: never touched here */
  if (API_HOSTS.test(url.hostname)) return;

  /* images, fonts, scripts, styles, map tiles: saved copy first, then refreshed in the background */
  var kind = req.destination, isTile = url.hostname.indexOf("tile") > -1 || url.hostname.indexOf("arcgisonline") > -1;
  if (isTile || kind === "image" || kind === "font" || kind === "script" || kind === "style") {
    e.respondWith(caches.open(isTile ? TILES : ASSETS).then(function (c) {
      return c.match(req, { ignoreVary: true }).then(function (hit) {
        if (hit && !isTile) return hit;      /* photos: use the saved copy, no re-download on every launch */
        var net = fetch(req).then(function (res) {
          if (res && (res.ok || res.type === "opaque")) { c.put(req, res.clone()); trim(c, isTile ? MAX_TILES : MAX_ASSETS); }
          return res;
        }).catch(function () { return hit || Response.error(); });
        return hit || net;
      });
    }));
  }
});
