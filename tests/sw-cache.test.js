// 2.17: what the service worker keeps on the phone. Covers are kept at their real size or not at all, a full phone never costs her the
// page or a cover, and only Book Nook's own old caches are deleted. The real sw.js runs on made-up caches and a made-up network.
const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm');
const swText = fs.readFileSync('sw.js', 'utf8');
const SITE = 'https://reader.example', SCOPE = SITE + '/booknook/';
const NOW_ = swText.match(/const CACHE = '(booknook-v\d+)';/)[1], COVERS = 'booknook-covers', OLD = 'booknook-img', EXT = 'booknook-ext';
const OPEN = 'https://covers.example/', SHUT = 'https://nocors.example/';   // a host that lets other sites read its covers, and one that doesn't
const key = (r) => new URL(typeof r === 'string' ? r : r.url, SCOPE).href;
const full = () => Object.assign(new Error('Quota exceeded.'), { name: 'QuotaExceededError' });

// A response as the browser gives it; the body can be read or copied only once.
function answer(type, text, status) {
  const r = { type: type, status: type === 'opaque' ? 0 : status || 200, text: text, used: false, clone() { assert.equal(r.used, false, 'copied before it is used'); return answer(type, text, status); } };
  r.ok = r.status >= 200 && r.status < 300;
  return r;
}

// t.net(url, mode): the network; throws = it can't be reached or the browser refuses. t.full: nothing more fits ('put' or 'open').
function worker(names) {
  const t = { on: {}, log: [], asked: [], store: new Map(), full: '', offline: false, stuck: false };
  (names || []).forEach((n) => t.store.set(n, new Map([['https://x.example/' + n, answer('basic', n)]])));
  t.net = (url, mode) => {
    if (url.startsWith(SITE)) return answer('basic', 'new ' + url.slice(SCOPE.length));
    if (mode !== 'cors') return answer('opaque', 'cover');
    if (url.startsWith(SHUT)) throw new TypeError('Failed to fetch');
    return answer('cors', 'cover');
  };
  const fetch = async (r, init) => {
    const o = typeof r === 'string' ? Object.assign({ mode: 'cors', url: key(r) }, init) : r;
    t.asked.push({ url: o.url, mode: o.mode, credentials: o.credentials, referrerPolicy: o.referrerPolicy, same: r });
    if (t.offline) throw new TypeError('Failed to fetch');
    return t.net(o.url, o.mode);
  };
  const box = (name) => {
    if (!t.store.has(name)) t.store.set(name, new Map());
    const m = t.store.get(name);
    return {
      match: async (r) => m.get(key(r)), keys: async () => [...m.keys()].map((url) => ({ url: url })), delete: async (r) => m.delete(key(r)),
      put: async (r, res) => { if (t.full) throw full(); res.used = true; m.delete(key(r)); m.set(key(r), res); },
      addAll: async (list) => { for (const u of list) m.set(key(u), answer('basic', u)); }
    };
  };
  const caches = {
    open: async (n) => { t.log.push('open ' + n); if (t.full === 'open') throw full(); return box(n); }, keys: async () => [...t.store.keys()],
    delete: async (n) => { t.log.push('delete ' + n); if (t.stuck) throw new Error('stuck'); return t.store.delete(n); },
    match: async (r, o) => { const m = t.store.get(o.cacheName); return m && m.get(key(r)); }
  };
  const self = { registration: { scope: SCOPE }, addEventListener: (n, f) => { t.on[n] = f; }, skipWaiting() {}, clients: { claim: () => { t.log.push('claim'); } } };
  vm.runInNewContext(swText, { self: self, caches: caches, fetch: fetch, URL: URL, Promise: Promise, Set: Set, Date: Date });
  t.fire = async (n) => { let p = null; t.on[n]({ waitUntil: (x) => { p = x; } }); await p; };
  t.get = (url, o) => { const req = Object.assign({ method: 'GET', url: url, destination: 'image', mode: 'no-cors', referrerPolicy: 'no-referrer' }, o); let p; t.on.fetch({ request: req, respondWith: (x) => { p = x; } }); t.req = req; return p; };
  t.page = () => t.get(SCOPE, { destination: 'document', mode: 'navigate' });
  t.has = (name) => [...(t.store.get(name) || new Map()).keys()];
  t.modes = () => t.asked.splice(0).map((a) => a.mode);
  return t;
}

// ---- covers ----
test('a cover from a host that allows it is asked for in the open, and kept at its real size', async () => {
  const t = worker(), res = await t.get(OPEN + 'a.jpg');
  assert.equal(res.text, 'cover'); assert.equal(res.used, false, 'the page can still show it'); assert.equal(t.asked.length, 1);
  assert.deepEqual([t.asked[0].url, t.asked[0].mode, t.asked[0].credentials, t.asked[0].referrerPolicy], [OPEN + 'a.jpg', 'cors', 'omit', 'no-referrer']);
  assert.deepEqual(t.has(COVERS), [OPEN + 'a.jpg']); assert.equal(t.store.get(COVERS).get(OPEN + 'a.jpg').type, 'cors');
  t.offline = true; t.asked.length = 0; assert.equal((await t.get(OPEN + 'a.jpg')).text, 'cover'); assert.equal(t.asked.length, 0, 'from the phone');
});
test('a cover from any other host is shown but never kept, and that host is asked only once from then on', async () => {
  const t = worker(), res = await t.get(SHUT + 'a.jpg');
  assert.equal(res.type, 'opaque'); assert.equal(t.asked[1].same, t.req, 'the page\'s own request'); assert.deepEqual(t.modes(), ['cors', 'no-cors']);
  assert.equal((await t.get(SHUT + 'b.jpg')).type, 'opaque'); assert.deepEqual(t.modes(), ['no-cors']);
  await t.get(OPEN + 'a.jpg'); assert.deepEqual(t.modes(), ['cors'], 'other hosts are still tried');
  await t.get(SHUT + 'a.jpg'); assert.deepEqual(t.modes(), ['no-cors']); assert.deepEqual(t.has(COVERS), [OPEN + 'a.jpg']); assert.deepEqual([...t.store.keys()], [COVERS]);
});
test('offline says nothing about a host: it is tried again, and the cover is kept then', async () => {
  const t = worker(); t.offline = true;
  await assert.rejects(t.get(OPEN + 'a.jpg'), { message: 'Failed to fetch' }); await assert.rejects(t.get(OPEN + 'b.jpg')); t.modes();
  t.offline = false; assert.equal((await t.get(OPEN + 'a.jpg')).type, 'cors'); assert.deepEqual(t.modes(), ['cors']); assert.deepEqual(t.has(COVERS), [OPEN + 'a.jpg']);
});
test('an error answer is not kept and does not mark the host', async () => {
  const t = worker(), net = t.net; t.net = (url, mode) => (mode === 'cors' ? answer('cors', 'busy', 503) : net(url, mode));
  assert.equal((await t.get(OPEN + 'a.jpg')).type, 'opaque', 'the plain request has the last word'); assert.deepEqual(t.has(COVERS), []); t.modes();
  t.net = net; await t.get(OPEN + 'a.jpg'); assert.deepEqual(t.modes(), ['cors']); assert.deepEqual(t.has(COVERS), [OPEN + 'a.jpg']);
});
test('"this cover, or fail" still goes straight to the network; so does everything that is no image', () => {
  const t = worker();
  assert.equal(t.get(OPEN + 'a.jpg?default=false'), undefined); assert.equal(t.get(OPEN + 'search.json', { destination: '' }), undefined); assert.equal(t.get(OPEN + 'a.jpg', { method: 'POST' }), undefined);
  assert.equal(t.get('https://firestore.googleapis.com/x', { destination: '' }), undefined); assert.equal(t.asked.length, 0);
});
test('300 covers at most: the oldest goes first', async () => {
  const t = worker(); for (let i = 0; i < 302; i++) await t.get(OPEN + i + '.jpg');
  assert.equal(t.has(COVERS).length, 300); assert.equal(t.has(COVERS)[0], OPEN + '2.jpg');
});

// ---- a full phone ----
test('no room: the cover, the font and the new page are returned anyway', async () => {
  for (const what of ['put', 'open']) {
    const t = worker(); t.full = what;
    const res = await t.get(OPEN + 'a.jpg'); assert.equal(res.text, 'cover'); assert.equal(res.used, false); assert.deepEqual(t.modes(), ['cors'], 'asked once');
    assert.equal((await t.get(SHUT + 'a.jpg')).type, 'opaque');
    assert.equal((await t.get('https://fonts.gstatic.com/f.woff2', { destination: 'font', mode: 'cors' })).text, 'cover');
    assert.equal((await t.page()).text, 'new index.html'); assert.deepEqual(t.has(NOW_), []);
  }
});
test('no room: the new page wins over the one from last time', async () => {
  const t = worker(); await t.fire('install'); t.store.get(NOW_).set(SCOPE + 'index.html', answer('basic', 'last time')); t.full = 'put';
  assert.equal((await t.page()).text, 'new index.html');
});
test('the page: kept when there is room; offline or an error answer gives the kept one', async () => {
  const t = worker(); assert.equal((await t.page()).text, 'new index.html'); assert.deepEqual(t.has(NOW_), [SCOPE + 'index.html']);
  t.offline = true; assert.equal((await t.page()).text, 'new index.html'); assert.equal((await t.page()).used, true, 'the kept copy');
  t.offline = false; t.net = () => answer('basic', 'down', 503); assert.equal((await t.page()).text, 'new index.html');
  const none = worker(); none.offline = true; await assert.rejects(none.page(), { message: 'Failed to fetch' });
});
test('fonts and the Firebase files are kept as before', async () => {
  const t = worker();
  await t.get('https://fonts.googleapis.com/css2?family=X', { destination: 'style' }); await t.get('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js', { destination: 'script', mode: 'cors' });
  assert.equal(t.has(EXT).length, 2); assert.deepEqual(t.modes(), ['no-cors', 'cors'], 'one request each, as the page made it');
});

// ---- deleting ----
const OTHERS = ['basecamp-v29', 'daybreak-v34', 'booknook-img-other', 'my-booknook-img', 'booknook', 'img'];   // other apps share this address
test('install: the old covers go first, so a full phone has room for the update; nothing else does', async () => {
  const t = worker([OLD, 'booknook-v35', EXT].concat(OTHERS)); await t.fire('install');
  assert.deepEqual(t.log.slice(0, 2), ['delete ' + OLD, 'open ' + NOW_]); assert.deepEqual(t.log.filter((l) => /^delete/.test(l)), ['delete ' + OLD]);
  assert.deepEqual([...t.store.keys()].sort(), ['booknook-v35', EXT, NOW_].concat(OTHERS).sort());
  assert.deepEqual(t.has(NOW_).map((u) => u.slice(SCOPE.length)).sort(), ['', 'icons/badge-96.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'index.html', 'manifest.webmanifest']);
});
test('install goes on when the old covers can\'t be deleted', async () => {
  const t = worker([OLD]); t.stuck = true; await t.fire('install'); assert.equal(t.has(NOW_).length, 7);
});
test('activate: the old covers and older versions go; this version, the covers, the fonts and every other app stay', async () => {
  const keep = [NOW_, COVERS, EXT].concat(OTHERS), t = worker([OLD, 'booknook-v1', 'booknook-v35'].concat(keep)); await t.fire('activate');
  assert.deepEqual([...t.store.keys()].sort(), keep.slice().sort()); assert.equal(t.log.at(-1), 'claim');
});

// ---- the release ----
test('2.17: version and patch note', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.match(html, /const APP_VERSION = 36;/); assert.equal(NOW_, 'booknook-v36');
  assert.ok(html.includes("const PATCH_NOTES = [\n  {v:36, ver:'2.17', date:'2027-01-01', title:'Lighter on storage', notes:['Book covers now take up far less space on your phone.','If your library can\\'t load, Book Nook says so instead of showing zero books. Your books stay saved online.']},\n  {v:35, ver:'2.16',"));
});
