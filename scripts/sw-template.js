/* Formula V8: guarda o jogo no aparelho. Gerado no build (vite.config.ts) com o hash de cada arquivo:
   arquivo que não mudou entre versões continua no cache; o que mudou é baixado de novo uma vez. */
const MANIFEST = __MANIFEST__;
const CACHE = 'fv8-assets';
const scopePath = new URL(self.registration.scope).pathname;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    for (const req of await c.keys()) {
      const u = new URL(req.url); const path = u.pathname.slice(scopePath.length);
      if (MANIFEST[path] !== u.searchParams.get('__v')) await c.delete(req);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const u = new URL(req.url);
  if (u.origin !== location.origin || !u.pathname.startsWith(scopePath)) return;
  const path = u.pathname.slice(scopePath.length);
  const v = MANIFEST[path];
  if (!v || path.endsWith('.html') || path === '' || path === 'sw.js') return; // páginas: sempre da rede
  const key = new URL(u.pathname + '?__v=' + v, u.origin).href;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(key);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.status === 200 && res.type === 'basic') c.put(key, res.clone()).catch(() => undefined);
    return res;
  })());
});
