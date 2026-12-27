/* nasan offline support v5
   - the start page comes fresh from the internet every time the phone is online, so a new release shows at once.
     The copy saved on the phone is used only when there is no internet, or when nothing arrives within 8 s
   - a fresh start page is saved only once its a.js is on the phone too, so the saved copy always works offline
   - a.js?v=NN stays on the phone: a new number in the start page downloads the new one once, and the older
     copies are removed. From release 88 on, a.js starts with its own number; a download that carries a different
     number (an older release handed back by a web cache for a few minutes after an update) is never kept
   - React / Firebase / fonts (fixed versions) stay on the phone after the first open
   - pictures open from the phone at once and refresh in the background
   - push notifications (order ready, price, payment, back in stock, offers) are shown and open their screen
   - only runs on app.nasan.company; anywhere else it removes itself */
const C = 'nasan-v5';
const HOST = 'app.nasan.company';
const HOME = new URL('./', location).href;
const WAIT = 8000;
const LIBS = [
  'https://unpkg.com/react@18.3.1/umd/react.production.min.js',
  'https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-database-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check-compat.js',
];
const HTML = { 'Content-Type': 'text/html; charset=utf-8' };
const JS = { 'Content-Type': 'text/javascript; charset=utf-8' };

const box = () => caches.open(C);
const isApp = u => u.pathname === '/' || u.pathname === '/index.html';
const isJs = u => /\/a\.js$/.test(u.pathname) && u.searchParams.has('v');
const fixed = u => (u.hostname === 'unpkg.com' && /@\d+\.\d+\.\d+\//.test(u.pathname)) || (u.hostname === 'www.gstatic.com' && /^\/firebasejs\/\d+\.\d+\.\d+\//.test(u.pathname)) || u.hostname === 'fonts.gstatic.com';
/* the a.js address a start page loads */
const jsIn = (html, base) => { const m = /<script[^>]*\ssrc=["']?([^"'\s>]*a\.js\?v=\d+)/i.exec(html); return m ? new URL(m[1], base).href : ''; };
/* from release 88 on, a.js must start with its own number */
const jsOk = (url, text) => { const v = Number(new URL(url).searchParams.get('v')); return !(v >= 88) || text.startsWith('/*nasan-build:' + v + '*/'); };
/* keep a copy for later (not waited for) */
const keep = (key, r) => { if (r && (r.ok || r.type === 'opaque')) { const cp = r.clone(); box().then(c => c.put(key, cp)).catch(() => {}); } return r; };

/* make sure a.js?v=NN is on the phone: this box, an older box (before it is removed), or the internet once.
   Resolves true when it is. Two requests for the same file share one download. */
const busy = {};
function needJs(url) {
  if (busy[url]) return busy[url];
  /* keep a copy only when it carries the right number - also a copy found in an older box */
  const store = (c, t) => jsOk(url, t) ? c.put(url, new Response(t, { headers: JS })).then(() => true) : false;
  const get = c => fetch(url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => !r.ok ? false : r.text().then(t => store(c, t)));
  const p = box().then(c => c.match(url).then(hit => hit ? true :
    caches.match(url).then(old => !old ? get(c) : old.text().then(t => store(c, t) || get(c)))))
    .catch(() => false);
  busy[url] = p;
  p.then(() => { delete busy[url]; });
  return p;
}

/* save a start page as the phone's copy, but only together with its a.js; then remove the other a.js copies */
function savePage(key, html) {
  const js = jsIn(html, key);
  return (js ? needJs(js) : Promise.resolve(true)).then(ok => {
    if (!ok) return;   /* its a.js isn't on the phone: keep the older pair, which still works offline */
    return box().then(c => c.put(key, new Response(html, { headers: HTML })).then(() => !js ? 0 :
      c.keys().then(ks => Promise.all(ks.filter(k => isJs(new URL(k.url)) && k.url !== js).map(k => c.delete(k))))))
      /* a working pair is saved here now: the older boxes (kept until now for offline opens) can go */
      .then(() => key === HOME && caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))));
  }).catch(() => {});
}

self.addEventListener('install', e => {
  if (location.hostname !== HOST) { self.skipWaiting(); return; }
  e.waitUntil(Promise.all([
    /* the newest start page (with its a.js); without internet, carry the old saved pair over */
    fetch(HOME, { cache: 'no-cache', credentials: 'same-origin' })
      .then(r => r.ok ? r.text() : Promise.reject(new Error('start page ' + r.status)))
      .catch(() => caches.match(HOME).then(r => r ? r.text() : ''))
      .then(html => html && savePage(HOME, html))
      .catch(() => {}),
    ...['nasan-logo.png', 'manifest.json'].map(p => {
      const url = new URL(p, HOME).href;
      return fetch(url, { cache: 'no-cache' }).then(r => r.ok ? r : caches.match(url))
        .catch(() => caches.match(url)).then(r => r && box().then(c => c.put(url, r))).catch(() => {});
    }),
    ...LIBS.map(u => caches.match(u).then(hit => hit || fetch(u, { mode: 'cors' }))
      .then(r => r && (r.ok || r.type === 'opaque') && box().then(c => c.put(u, r))).catch(() => {})),
  ]).then(() => self.skipWaiting(), () => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => {
    if (location.hostname !== HOST) return Promise.all(ks.map(k => caches.delete(k))).then(() => self.registration.unregister());
    /* older boxes go only once this box holds a start page with its a.js (install could not save one when the
       internet was off or a.js was not ready yet): until then they still open the app offline */
    return box().then(c => c.match(HOME)).catch(() => null)
      .then(have => Promise.all(ks.filter(k => k !== C && have).map(k => caches.delete(k))))
      .then(() => self.clients.claim());
  }));
});

/* opening a page: from the internet; the saved copy only when the internet fails or nothing comes for 8 s */
function page(e, u) {
  const key = isApp(u) ? HOME : u.origin + u.pathname;
  let release;
  e.waitUntil(new Promise(r => { release = r; }));
  const net = fetch(u.href, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' }).then(r => {
    if (r.ok && /text\/html/i.test(r.headers.get('Content-Type') || '')) r.clone().text().then(html => savePage(key, html)).then(release, release);
    else release();
    return r;
  }, err => { release(); throw err; });
  const saved = () => box().then(c => c.match(key).then(r => r || c.match(HOME))).then(r => r || caches.match(HOME)).catch(() => undefined);
  return new Promise(resolve => {
    let done = false;
    const give = r => { if (!done && r) { done = true; resolve(r); } };
    const t = setTimeout(() => saved().then(give), WAIT);
    net.then(r => {
      clearTimeout(t);
      /* a broken site (server error, or the start page missing) shows the saved copy */
      if (r.status >= 500 || (r.status === 404 && isApp(u))) saved().then(s => give(s || r)); else give(r);
    }, () => {
      clearTimeout(t);
      saved().then(s => { if (s) give(s); else if (!done) { done = true; resolve(Response.error()); } });
    });
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || location.hostname !== HOST) return;
  const u = new URL(req.url);
  if (fixed(u)) { e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => keep(req.url, r)))); return; }
  if (u.origin !== location.origin) return;
  if (req.mode === 'navigate') { e.respondWith(page(e, u)); return; }
  /* the app's own release check reads the start page: always straight from the internet, never saved here */
  if (isApp(u)) return;
  if (isJs(u)) {
    e.respondWith(box().then(c => c.match(req.url)).then(hit => hit ||
      needJs(req.url).then(ok => ok ? box().then(c => c.match(req.url)) : null)).then(r => r || fetch(req)).catch(() => fetch(req))
      /* no internet and no checked copy: an older box's copy (not checked, never kept here) still opens the app */
      .catch(() => caches.match(req.url).then(r => r || Response.error())));
    return;
  }
  if (/\.(png|jpe?g|webp|gif|svg|ico)$/i.test(u.pathname)) {
    e.respondWith(box().then(c => c.match(req.url)).then(hit => {
      const net = fetch(req).then(r => keep(req.url, r)).catch(() => hit || Response.error());
      return hit || net;
    }));
    return;
  }
  e.respondWith(fetch(req).then(r => keep(req.url, r)).catch(() => box().then(c => c.match(req.url)).then(r => r || Response.error())));
});

/* push notifications: data messages from Firebase Cloud Messaging, sent by the nasan-app-api Worker
   (order ready, price sent, payment received, back in stock, offers). Tapping one opens that screen. */
self.addEventListener('push', e => {
  let d = {};
  try { const j = e.data ? e.data.json() : {}; d = (j && (j.data || j.notification)) || j || {}; } catch (x) { try { d = { body: e.data ? e.data.text() : '' }; } catch (y) {} }
  const link = /^https:\/\/app\.nasan\.company\//.test(String(d.link || '')) ? String(d.link) : 'https://app.nasan.company/';
  const tag = String(d.tag || 'nasan').slice(0, 60);
  e.waitUntil(self.registration.showNotification(String(d.title || 'nasan').slice(0, 120), {
    body: String(d.body || '').slice(0, 400), icon: 'icon-192.png', badge: 'icon-192.png', tag, renotify: true, data: { link },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const link = (e.notification.data && e.notification.data.link) || 'https://app.nasan.company/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const w = list.find(c => { try { return new URL(c.url).origin === location.origin; } catch (x) { return false; } });
    if (!w) return self.clients.openWindow(link);
    return w.focus().then(f => (f || w).navigate(link)).catch(() => self.clients.openWindow(link));
  }));
});
