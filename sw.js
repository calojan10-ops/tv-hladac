// Najprv internet, bez neho posledná uložená verzia.
const SKLAD = 'tv-hladac';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const sklad = await caches.open(SKLAD);
    try {
      const r = await fetch(e.request, {cache: 'no-cache'});   // vždy over, či nie je novšia verzia
      if (r.ok) {
        await sklad.put(e.request, r.clone());
        if (e.request.url.endsWith('/data/index.json')) {
          const {dni} = await r.clone().json();
          for (const k of await sklad.keys()) {
            const m = k.url.match(/\/data\/(\d{4}-\d\d-\d\d)\.json$/);
            if (m && !dni.includes(m[1])) await sklad.delete(k);
          }
        }
      }
      return r;
    } catch (chyba) {
      const stare = await sklad.match(e.request);
      if (stare) return stare;
      throw chyba;
    }
  })());
});
