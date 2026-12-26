/* Bibiliya Yera service worker.
 *
 * Lets the app (and the website) OPEN without internet, so chapters the person
 * has downloaded can be read and heard offline.
 *
 *  - Pages (index.html, privacy.html): the saved copy opens instantly (good on weak
 *    connections) and is refreshed quietly in the background for the next launch.
 *  - Small files (images, verse list): saved on first use and served
 *    from the saved copy next time, refreshed quietly in the background.
 *  - Audio is NOT handled here. Online it streams normally; downloaded audio is
 *    kept by the page itself (Cache Storage) and played from there.
 */
var SHELL = 'bibiliya-shell-v13';
var SHELL_FILES = [
  'index.html',
  'data/daily-verses.json',
  'data/encourage.json',
  'data/fr/daily-verses.json',
  'data/en/daily-verses.json',
  'images/bible-cover.jpg',
  'images/now-playing.jpg',
  'images/daily/1-sunrise-ridge.jpg',
  'images/daily/2-mountain-lake.jpg',
  'images/daily/3-cross-sunset.jpg',
  'images/daily/4-beach-sunrise.jpg',
  'images/daily/5-misty-valley.jpg',
  'images/daily/6-waterfall.jpg',
  'images/daily/7-purple-dusk.jpg',
  'images/daily/8-mountain-trail.jpg',
  'images/daily/9-lake-dock.jpg'
];
var PAGE_TIMEOUT_MS = 4000;

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(SHELL).then(function (c) {
      return Promise.all(SHELL_FILES.map(function (u) { return c.add(u).catch(function () {}); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf('bibiliya-shell-') === 0 && k !== SHELL;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function pageKey(url) {
  var u = new URL(url);
  var p = u.pathname;
  if (/\/$/.test(p)) p += 'index.html';
  return u.origin + p;                         // ignore ?query and #hash
}

function withTimeout(promise, ms) {
  return new Promise(function (resolve, reject) {
    var t = setTimeout(function () { reject(new Error('timeout')); }, ms);
    promise.then(function (v) { clearTimeout(t); resolve(v); }, function (err) { clearTimeout(t); reject(err); });
  });
}

// The Android app carries its own copy of the pages and small files. "?bundled=1" asks for that copy.
// On the website there is no bundled.json, so nothing changes there.
var bundledCheck = null;
function isBundled() {
  if (!bundledCheck) {
    bundledCheck = fetch(new URL('bundled.json?bundled=1', self.registration.scope).href)
      .then(function (r) { return !!(r && r.ok); }, function () { return false; });
  }
  return bundledCheck;
}
function fromApp(url) {
  return isBundled().then(function (yes) {
    if (!yes) throw new Error('not bundled');
    return fetch(url.split('#')[0].split('?')[0] + '?bundled=1');
  }).then(function (r) {
    if (!r || !r.ok) throw new Error('not in the app');
    return r;
  });
}

function noInternetPage() {
  return new Response('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<style>:root{color-scheme:light dark}body{font:17px/1.5 system-ui,sans-serif;padding:24px}</style>' +
    '<p>No internet. Open this page again when you are connected.</p>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

function cachedFirstPage(req) {
  // Weak connections: waiting for the network before showing the saved page made every
  // launch slow. Now the saved page opens at once and is refreshed quietly for next time.
  var key = pageKey(req.url);
  return caches.match(key).then(function (hit) {
    var net = fetch(req).then(function (resp) {
      if (resp && resp.ok) {
        var copy = resp.clone();
        caches.open(SHELL).then(function (c) { c.put(key, copy); });
      }
      return resp;
    });
    if (hit) { net.catch(function () {}); return hit; }
    net.catch(function () {});
    return fromApp(key).catch(function () { return net; }).catch(function () {
      var homeKey = new URL('index.html', self.registration.scope).href;
      // Another page (for example approve.html) that is not saved: say so. Showing Home there put the app inside itself.
      if (key !== homeKey) return noInternetPage();
      return caches.match(homeKey).then(function (home) {
        return home || Response.error();
      });
    });
  });
}

function staleWhileRevalidate(req) {
  return caches.match(req).then(function (cached) {
    var net = fetch(req).then(function (resp) {
      if (resp && resp.ok && resp.status === 200) {
        var copy = resp.clone();
        caches.open(SHELL).then(function (c) { c.put(req, copy); });
      }
      return resp;
    }).catch(function () { return cached; });
    if (cached) return cached;
    return fromApp(req.url).catch(function () { return net; });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/\/audio\//.test(url.pathname)) return;     // audio: never touched here
  // The Bible text, the book list and the search index are saved and read by the page
  // itself (so it also works on iPhone, where this worker may be unavailable).
  if (/\/data\/(?:[a-z]{2}\/)?(books\/|index\.json|search-index\.json)/.test(url.pathname)) return;
  if (req.headers.has('range')) return;
  if (req.mode === 'navigate') { e.respondWith(cachedFirstPage(req)); return; }
  e.respondWith(staleWhileRevalidate(req));
});
