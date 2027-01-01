/* Elinkaari service worker
   - Sovelluksen omat tiedostot: verkko ensin (ohittaa GitHub Pagesin 10 min välimuistin),
     varalla viimeksi tallennettu versio, jos verkkoa ei ole.
   Lehden sarjakuvafontti (Google Fonts) tallennetaan välimuistiin, jotta se toimii ilman verkkoa.
   Päivitä VERSION samalla kun index.html:n APP_VERSION muuttuu. */
const VERSION = '2027.01.01-5';
const CACHE = 'elinkaari-' + VERSION;
const CORE = [
  './',
  'manifest.webmanifest',
  'icons/elinkaari.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
  'icons/favicon-48.png'
];
const LIBS = [];
const NET_WAIT = 6000;

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    for (const u of CORE) {
      try {
        const r = await fetch(new Request(u, { cache: 'no-cache' }));
        if (r.ok) await c.put(u, r);
      } catch (err) { /* puuttuva tiedosto ei estä asennusta */ }
    }
    for (const u of LIBS) {
      try {
        const r = await fetch(u, { mode: 'cors' });
        if (r.ok) await c.put(u, r);
      } catch (err) {}
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('elinkaari-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
    const cs = await self.clients.matchAll({ type: 'window' });
    cs.forEach(cl => cl.postMessage({ type: 'elinkaari-version', version: VERSION }));
  })());
});

self.addEventListener('message', e => {
  if (e.data === 'elinkaari-version?' && e.source) e.source.postMessage({ type: 'elinkaari-version', version: VERSION });
});

function timeout(ms) { return new Promise(r => setTimeout(() => r(null), ms)); }

// Uudelleenohjattua vastausta ei saa antaa sivulataukselle sellaisenaan.
async function clean(r) {
  if (!r || !r.redirected) return r;
  return new Response(await r.blob(), { status: r.status, statusText: r.statusText, headers: r.headers });
}

async function networkFirst(req, key) {
  const c = await caches.open(CACHE);
  const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    .then(clean)
    .then(r => { if (r && r.ok) c.put(key, r.clone()); return r; })
    .catch(() => null);
  const hit = await c.match(key);
  // Jos tallennettu versio on olemassa, odotetaan verkkoa vain hetki.
  const r = hit ? await Promise.race([net, timeout(NET_WAIT)]) : await net;
  if (r && (r.ok || !hit)) return r;
  if (hit) return hit;
  return r || new Response('Ei verkkoyhteyttä, eikä Elinkaarta ole vielä tallennettu tähän laitteeseen.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

async function staleWhileRevalidate(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req.url);
  const net = fetch(req.url, { mode: 'cors' }).then(r => { if (r && r.ok) c.put(req.url, r.clone()); return r; }).catch(() => null);
  return hit || (await net) || Response.error();
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (LIBS.includes(url.origin + url.pathname)) { e.respondWith(staleWhileRevalidate(req)); return; }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') { e.respondWith(staleWhileRevalidate(req)); return; }
  if (url.origin !== self.location.origin) return;
  const scope = new URL(self.registration.scope);
  if (!url.pathname.startsWith(scope.pathname)) return;
  const rel = url.pathname.slice(scope.pathname.length);
  if (rel === 'sw.js') return;
  if (req.mode === 'navigate' || rel === '' || rel === 'index.html') { e.respondWith(networkFirst(req, './')); return; }
  if (CORE.includes(rel)) { e.respondWith(networkFirst(req, rel)); return; }
});
