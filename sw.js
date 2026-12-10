const CACHE = 'booknook-v1';
const PRECACHE = ['./', 'index.html', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    // index.html bypasses the HTTP cache so a new build is never stale.
    const fresh = await fetch('index.html', { cache: 'reload' });
    if (!fresh.ok) throw new Error('index.html fetch failed: ' + fresh.status);
    await c.put('index.html', fresh.clone());
    await c.put('./', fresh);
    await c.add('manifest.webmanifest');
  }));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k.startsWith('booknook-') && k !== CACHE).map((k) => caches.delete(k))
  )));
});

self.addEventListener('fetch', (e) => {
  if (e.request.mode === 'navigate') {
    // Any page URL (e.g. ?db=off) is the single-file app: serve the cached index.html.
    e.respondWith(caches.match('index.html', { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
