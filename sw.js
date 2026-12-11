const CACHE = 'booknook-v10';
const IMG_CACHE = 'booknook-img';   // book covers (any image), kept across versions
const EXT_CACHE = 'booknook-ext';   // Firebase SDK modules + Google Fonts, kept across versions
const IMG_MAX = 300;
const ICONS = ['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    // index.html bypasses the HTTP cache so a new build is never stale.
    const fresh = await fetch('index.html', { cache: 'reload' });
    if (!fresh.ok) throw new Error('index.html fetch failed: ' + fresh.status);
    await c.put('index.html', fresh.clone());
    await c.put('./', fresh);
    await c.addAll(['manifest.webmanifest'].concat(ICONS));
  }));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    // Only older app versions go; the cover and SDK/font caches stay.
    keys.filter((k) => k.startsWith('booknook-v') && k !== CACHE).map((k) => caches.delete(k))
  )).then(() => self.clients.claim()));
});

// The page asks for this when the user taps Reload on the "New version ready" banner.
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

const SCOPE = new URL(self.registration.scope);

// Firestore, Auth and other Google API traffic is never touched (fonts.googleapis.com is handled below).
function passThrough(url) {
  const h = url.hostname;
  if (h === 'fonts.googleapis.com') return false;
  return h.endsWith('.googleapis.com') || h.endsWith('.firebaseapp.com')
    || h.includes('firebaseinstallations') || h.includes('identitytoolkit') || h.includes('securetoken');
}
function isExt(url) {
  return url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com'
    || (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/'));
}
// The single-file app: the scope root or index.html (any query, e.g. ?db=off).
function isApp(url) {
  return url.origin === SCOPE.origin && (url.pathname === SCOPE.pathname || url.pathname === SCOPE.pathname + 'index.html');
}
const cacheable = (r) => r && (r.ok || r.type === 'opaque');

// Network-first, so a new build shows on the next launch; the cached copy when offline.
async function appShell() {
  try {
    const fresh = await fetch('index.html', { cache: 'reload' });
    if (fresh.ok) {
      const c = await caches.open(CACHE);
      await c.put('index.html', fresh.clone());
      return fresh;
    }
    throw new Error('status ' + fresh.status);
  } catch (err) {
    const hit = await caches.match('index.html', { ignoreSearch: true, cacheName: CACHE });
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req, name, max) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (cacheable(res)) {
    await c.put(req, res.clone());
    if (max) {
      const keys = await c.keys();   // insertion order: oldest first
      for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
    }
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (!/^https?:$/.test(url.protocol)) return;
  if (passThrough(url)) return;
  if (isApp(url)) { e.respondWith(appShell()); return; }
  if (isExt(url)) { e.respondWith(cacheFirst(req, EXT_CACHE)); return; }
  if (url.origin === SCOPE.origin) {
    // Precached files (manifest, icons) cache-first; anything else from the network.
    e.respondWith(caches.match(req, { cacheName: CACHE }).then((hit) => hit || fetch(req)));
    return;
  }
  // Images asked for with default=false ("this cover, or fail") go straight to the network: a cross-origin miss
  // comes back opaque, and caching it would keep a missing cover missing.
  if (req.destination === 'image' && !url.href.includes('default=false')) { e.respondWith(cacheFirst(req, IMG_CACHE, IMG_MAX)); return; }
  // Other cross-origin requests (book lookups etc.) go straight to the network.
});
