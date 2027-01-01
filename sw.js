const CACHE = 'booknook-v36';
const COVER_CACHE = 'booknook-covers';   // book covers (any image), kept across versions
// The covers of versions before 2.17. They were kept without the host's permission to read them, and Chrome counts about 6.4 MB for
// each of those, whatever its real size. Deleted below, and by the page when it starts.
const OLD_COVERS = 'booknook-img';
const EXT_CACHE = 'booknook-ext';   // Firebase SDK modules + Google Fonts, kept across versions
const IMG_MAX = 300;
const ICONS = ['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/badge-96.png'];

self.addEventListener('install', (e) => {
  // The old covers go first: a full phone needs their room for this version.
  e.waitUntil(dropOldCovers().then(() => caches.open(CACHE)).then(async (c) => {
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
    // Only older app versions and the old covers go; the cover and SDK/font caches stay. Other apps on this site have caches too.
    keys.filter((k) => (k.startsWith('booknook-v') && k !== CACHE) || k === OLD_COVERS).map((k) => caches.delete(k))
  )).then(() => self.clients.claim()));
});
async function dropOldCovers() { try { await caches.delete(OLD_COVERS); } catch (err) { /* tried again later */ } }

// From the page. SKIP_WAITING: the user tapped Reload on the "New version ready" banner. GO_DONE and GO_ANY: see openApp.
self.addEventListener('message', (e) => {
  const type = e.data && e.data.type;
  if (type === 'SKIP_WAITING') self.skipWaiting();
  if (type === 'GO_DONE' && tapped && tapped.at === e.data.at) tapped = null;
  if (type === 'GO_ANY' && tapped && Date.now() - tapped.at < 60000 && e.source) e.source.postMessage(tapped);
});

const SCOPE = new URL(self.registration.scope);

// Notifications (2.14), sent by reminder-worker as { kind }. go: what a tap opens, a Core.goValue in the page ('' = just the app).
const NOTICES = {
  read: { title: 'Time for a few pages?', body: 'Your book is waiting.', go: 'timer' },
  release: { title: 'A book you\'re waiting for is out today', body: 'Tap to see it in Coming soon.', go: 'soon' },
  test: { title: 'Notifications are working', body: 'This is what a Book Nook reminder looks like.', go: '' }
};
// Browsers insist that every message shows something, so an empty or odd one shows the reading text.
self.addEventListener('push', (e) => {
  let kind = '';
  try { kind = e.data.json().kind; } catch (err) { /* empty or odd */ }
  if (!Object.prototype.hasOwnProperty.call(NOTICES, kind)) kind = 'read';
  const n = NOTICES[kind];
  e.waitUntil(self.registration.showNotification(n.title, {
    body: n.body, data: { go: n.go }, icon: new URL('icons/icon-192.png', SCOPE).href, badge: new URL('icons/badge-96.png', SCOPE).href,
    tag: 'bn-' + kind, renotify: true   // a new one replaces yesterday's, and still makes itself heard
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(openApp((e.notification.data && e.notification.data.go) || ''));
});
// An open Book Nook comes to the front and is told where to go: it knows whether something unsaved is on screen. The page answers
// GO_DONE. A page that was only just loading may miss the message, so each page asks GO_ANY when it starts and gets it again.
let tapped = null;   // the last message no page has answered yet
async function openApp(go) {
  const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => isApp(new URL(c.url)));
  const win = open.find((c) => c.focused) || open.find((c) => c.visibilityState === 'visible') || open[0];
  if (win) {
    tapped = go ? { type: 'GO', go: go, at: Date.now() } : null;
    const msg = tapped;
    try {
      const front = await win.focus();
      if (msg) (front || win).postMessage(msg);
      return;
    } catch (err) { tapped = null; }   // it can't be brought to the front: a new one
  }
  await self.clients.openWindow(new URL(go ? './?go=' + go : './', SCOPE).href);
}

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

async function kept(name, req) {
  try { return await (await caches.open(name)).match(req); } catch (err) { return undefined; }
}
// Keeps a copy for next time. With no room left that fails, and the answer itself is still good: never throws.
async function keep(name, req, res, max) {
  try {
    const c = await caches.open(name);
    await c.put(req, res.clone());
    if (!max) return;
    const keys = await c.keys();   // insertion order: oldest first
    for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
  } catch (err) { /* the storage is full */ }
}

// Network-first, so a new build shows on the next launch; the cached copy when offline.
async function appShell() {
  try {
    const fresh = await fetch('index.html', { cache: 'reload' });
    if (fresh.ok) { await keep(CACHE, 'index.html', fresh); return fresh; }
    throw new Error('status ' + fresh.status);
  } catch (err) {
    const hit = await caches.match('index.html', { ignoreSearch: true, cacheName: CACHE });
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req, name) {
  const hit = await kept(name, req);
  if (hit) return hit;
  const res = await fetch(req);
  if (cacheable(res)) await keep(name, req, res);
  return res;
}

// A cover. Only one its host lets us read (CORS) is kept, as that one counts at its real size; any other is shown and not kept.
const noCors = new Set();   // hosts that don't let us, while this worker runs
async function cover(req) {
  const hit = await kept(COVER_CACHE, req);
  if (hit) return hit;
  const host = new URL(req.url).host;
  let refused = false;
  if (!noCors.has(host)) {
    try {
      const res = await fetch(req.url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (res.ok) { await keep(COVER_CACHE, req, res, IMG_MAX); return res; }
    } catch (err) { refused = true; }
  }
  const res = await fetch(req);   // offline this fails too, and then it says nothing about the host
  if (refused) noCors.add(host);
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
  // Images asked for with default=false ("this cover, or fail") go straight to the network: what
  // comes back may say that there is no cover, and that is never kept.
  if (req.destination === 'image' && !url.href.includes('default=false')) { e.respondWith(cover(req)); return; }
  // Other cross-origin requests (book lookups etc.) go straight to the network.
});
