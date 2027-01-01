// 2.17: a library that hasn't loaded is never shown as an empty one, and nothing acts on it. Also what the page does for the phone's storage.
// The whole page runs, boot included, on a tiny DOM with a made-up clock and a made-up Firebase: nothing here reaches the internet. All data is made up.
const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm');
const tinyDom = require('./tiny-dom');
const html = fs.readFileSync('index.html', 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));   // vm objects have their own prototypes
const block = (id) => html.match(new RegExp('<script id="' + id + '">([\\s\\S]*?)</script>'))[1];
const SCRIPTS = ['config', 'core', 'art', 'store', 'ui', 'boot'].map((id) => new vm.Script(block(id).replace(/\bimport\(/g, 'fakeImport('), { filename: 'index.html#' + id }));
const VER = /const PATCH_NOTES = \[\s*\{v:\d+, ver:'([^']+)'/.exec(html)[1];
const S1 = 1000, M = 60 * S1, H = 60 * M, D = 24 * H, NOW = Date.UTC(2026, 5, 15, 12);
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const OPENING = 'Opening your library…', HEAD = 'Couldn\'t load your library.', SAFE = 'Your books are saved online. Nothing has been deleted.';
const OFFLINE = 'You\'re offline. Connect to the internet, then try again.';
const CACHE_TIP = 'If this keeps happening, clear Chrome\'s cache: phone Settings → Apps → Chrome → Storage → Clear cache. Don\'t tap Clear data.';
const RETRY = '[data-act="lib-retry"]', ALL = ['books', 'sessions', 'openSessions', 'notes', 'feedback', 'settings'];
const EMPTY = Object.fromEntries(ALL.map((k) => [k, k === 'settings' ? null : []]));

const bk = (id, o) => Object.assign({ id: id, title: 'Book ' + id, authors: ['Rowan Ash'], formats: ['kindle'], pageCount: 300, status: 'reading', currentPos: 40,
  createdAt: NOW - 90 * D, updatedAt: NOW - 9 * D, lastReadAt: NOW - 5 * D, reads: [{ readId: 'r' + id, start: NOW - 20 * D, status: 'reading' }] }, o || {});

const ses = (id, start) => ({ id: id, bookId: 'a', readId: 'ra', start: start, end: start + 30 * M, durationMs: 30 * M, source: 'timer' });

// o: dead (Firestore throws), ua, offline, search (the address), user (null: signed out), disk (this device's storage), caches ('none', or a function for caches.delete).
// t.send({ books: [...], settings: {...} }, cache): what Firestore says; cache: from this device, the server hasn't answered.
async function launch(o) {
  o = o || {};
  const dom = tinyDom(), t = { now: NOW, timers: [], errors: [], writes: [], calls: [], docs: {}, subs: [], steps: [], persists: 0, reloads: 0, disk: Object.assign({ 'booknook:lastSeenVer': VER }, o.disk) };
  const El = Object.getPrototypeOf(dom.root), on = { win: {}, doc: {} }, past = { list: [null], at: 0 };
  Object.assign(El, { addEventListener() {}, matches() { return false; }, getClientRects() { return [1]; } });
  Object.defineProperty(El, 'style', { get() { return { setProperty() {}, removeProperty() {} }; } });
  dom.root.innerHTML = '<nav id="nav"></nav><main id="app"></main><div id="sheet"></div><div id="toast" class="toast"></div>';
  const listen = (map) => (n, f) => { (map[n] = map[n] || []).push(f); };
  const doc = t.doc = Object.assign(dom.document, { addEventListener: listen(on.doc), removeEventListener() {}, visibilityState: 'visible', hasFocus: () => true,
    documentElement: { setAttribute() {}, removeAttribute() {}, clientWidth: 400, style: { setProperty() {} } } });
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(t.now); } static now() { return t.now; } }
  const late = (f, ms) => { const q = { f: f, at: t.now + (ms || 0) }; t.timers.push(q); return q; };
  const every = (f, ms) => { const q = { f: f, at: t.now + ms, every: ms }; t.timers.push(q); return q; };
  const drop = (q) => { t.timers = t.timers.filter((x) => x !== q); };
  const wrote = (k) => (ref, d) => { const at = ref.split('/').slice(2).join('/'); t.writes.push(k + ' ' + at); t.docs[at] = d; return Promise.resolve(); };
  const shot = (sub, v, cache, changes) => (sub.col === 'settings'
    ? { exists: () => !!v, data: () => v, metadata: { fromCache: cache } }
    : { forEach: (f) => v.forEach((d) => f({ id: d.id || d.bookId, data: () => d })), docChanges: () => changes, metadata: { fromCache: cache } });
  const mods = {
    app: { initializeApp: () => ({}) },
    auth: { getAuth: () => 'auth', getRedirectResult: () => Promise.resolve(null), GoogleAuthProvider: class {}, signOut: () => Promise.resolve(),
      onAuthStateChanged: (a, cb) => { t.auth = async (u) => { cb(u); await t.tick(0); }; cb(o.user === null ? null : { uid: 'u1', displayName: '' }); }, signInWithPopup: () => Promise.resolve({ user: { uid: 'u1', displayName: '' } }) },
    firestore: { initializeFirestore: () => { t.steps.push('firestore at ' + (t.now - NOW)); return 'db'; }, persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}),
      collection: (db, ...p) => p.join('/'), doc: (db, ...p) => p.join('/'), setDoc: wrote('set'), updateDoc: wrote('update'), deleteDoc: wrote('delete'),
      writeBatch: () => ({ delete: wrote('delete'), commit: () => Promise.resolve() }), getDoc: () => Promise.resolve({ exists: () => false }), getDocFromServer: () => Promise.reject(new Error('offline')), waitForPendingWrites: () => Promise.resolve(),
      onSnapshot: (ref, ...a) => {
        if (o.dead) throw new Error('The client has already been terminated.');
        const meta = typeof a[0] === 'object' && !!a.shift().includeMetadataChanges, col = ref.endsWith('/meta/settings') ? 'settings' : ref.split('/').pop();
        const sub = { col: col, meta: meta, next: a[0], fail: a[1], had: null, live: true };
        t.subs.push(sub);
        if (col === 'backups') Promise.resolve().then(() => sub.live && sub.next(shot(sub, [], false, [])));
        return () => { sub.live = false; };
      } }
  };
  const navigator = t.nav = { onLine: !o.offline, userAgent: o.ua || ANDROID, storage: { persist: () => { t.persists++; return o.persist ? o.persist() : Promise.resolve(true); } } };
  const ctx = vm.createContext({
    console: { error: (...a) => { t.errors.push(a.map(String).join(' ')); }, warn() {}, log() {} }, document: doc, URLSearchParams, URL, AbortController, Date: FakeDate, CSS: { escape: (v) => v }, Node: {}, Event: class {}, navigator,
    location: { search: o.search || '', pathname: '/booknook/', hash: '', protocol: 'https:', origin: 'https://reader.example', reload: () => { t.reloads++; } }, innerHeight: 800, innerWidth: 400, scrollY: 0, scrollTo() {},
    getComputedStyle: () => ({ getPropertyValue: () => '0ms' }), matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: (url, init) => { t.calls.push((init && init.method || 'GET') + ' ' + url); return Promise.reject(new Error('no network in a test')); }, fakeImport: (url) => Promise.resolve(mods[url.match(/firebase-(\w+)\.js$/)[1]]),
    localStorage: { getItem: (k) => (k in t.disk ? t.disk[k] : null), setItem: (k, v) => { t.disk[k] = String(v); }, removeItem: (k) => { delete t.disk[k]; } },
    setTimeout: late, clearTimeout: drop, setInterval: every, clearInterval: drop, addEventListener: listen(on.win), removeEventListener() {},
    history: { get state() { return past.list[past.at]; }, pushState: (s) => { past.list = past.list.slice(0, past.at + 1).concat(plain(s)); past.at++; }, replaceState: (s) => { past.list[past.at] = s && plain(s); }, back() {} }
  });
  if (o.caches !== 'none') ctx.caches = { delete: (n) => { t.steps.push('delete ' + n); return o.caches ? o.caches() : Promise.resolve(true); } };
  ctx.window = ctx;
  SCRIPTS.forEach((s) => s.runInContext(ctx));
  t.js = (code) => vm.runInContext(code, ctx);
  const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
  // Lets this much time pass, running what falls due in order.
  t.tick = async (ms) => {
    const end = t.now + ms; await settle();
    for (let n = 0; n < 5000; n++) {
      const q = t.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!q) break;
      t.now = Math.max(t.now, q.at);
      if (q.every) q.at += q.every; else drop(q);
      q.f(); await settle();
    }
    t.now = end;
  };
  t.send = async (what, cache) => {
    Object.keys(what).forEach((col) => t.subs.filter((s) => s.live && s.col === col).forEach((s) => {
      const now = JSON.stringify(what[col]), changed = now !== s.had, first = s.had === null;
      s.had = now;
      if (first || changed || s.meta) s.next(shot(s, what[col], !!cache, changed && what[col] ? [].concat(what[col]) : []));
    }));
    await t.tick(0);
  };
  t.fail = async (col, code) => { t.subs.filter((s) => s.live && s.col === col).forEach((s) => { s.live = false; s.fail(Object.assign(new Error(code), { code })); }); await t.tick(0); };
  t.tap = async (sel) => { const el = doc.querySelector(sel); assert.ok(el, 'something to tap: ' + sel); on.doc.click.slice().forEach((f) => f({ target: el })); await t.tick(0); };
  t.online = async (yes) => { navigator.onLine = yes; (on.win[yes ? 'online' : 'offline'] || []).slice().forEach((f) => f({})); await t.tick(0); };
  t.$ = (sel) => doc.querySelector(sel);
  t.text = () => t.$('#app').textContent;
  t.toast = () => (t.$('#toast').classList.contains('show') ? t.$('#toast').textContent : '');
  t.sheet = () => (t.$('#sheet').classList.contains('open') ? t.$('#sheet').textContent : '');
  // What stands in the library's place: every line under the name, or null when a screen is shown.
  t.panel = () => {
    if (!t.$('#app .gate')) return null;
    assert.equal(t.$('#app').children.length, 1); assert.equal(t.$('#nav').hidden, true); assert.ok(!t.$('#app .topbar') && !t.$('[data-go="add"]')); assert.doesNotMatch(t.text(), /empty/i);
    assert.ok(t.$('.gate-pip .pip') && t.$('.gate-plank')); assert.equal(t.$('.gate h1').textContent, 'Book Nook');
    return doc.querySelectorAll('.gate h2, .gate p').map((e) => e.textContent);
  };
  t.home = () => { assert.equal(t.$('#app .gate'), null); assert.equal(t.$('#nav').hidden, false); assert.ok(t.$('#app .topbar') && t.$('[data-go="add"]')); return t.text(); };
  await t.tick(0);
  if (!o.odd) assert.deepEqual(t.errors, []);
  return t;
}
const LATE = [HEAD, SAFE, CACHE_TIP];

// ---- what is shown ----
test('an empty answer from this device alone: the panel, never an empty library', async () => {
  const t = await launch(); assert.deepEqual(t.panel(), []);
  await t.send(EMPTY, true); assert.deepEqual(t.panel(), [], 'no words in the first moment');
  await t.tick(500); assert.deepEqual(t.panel(), []); await t.tick(150); assert.deepEqual(t.panel(), [OPENING]); assert.equal(t.$('.gate [role="status"]').textContent, OPENING); assert.equal(t.$(RETRY), null);
  await t.tick(9 * S1); assert.deepEqual(t.panel(), [OPENING]); await t.tick(S1); assert.deepEqual(t.panel(), LATE); assert.equal(t.$('.gate [role="status"]'), null);
  const box = t.$('.gate [role="alert"]'); assert.equal(box.querySelector('h2').textContent, HEAD); assert.ok(!box.querySelector(RETRY)); assert.equal(t.$('.gate .btn' + RETRY).textContent, 'Try again');
  await t.tick(H); assert.deepEqual(t.panel(), LATE); assert.deepEqual(t.errors, []);
});
test('the server says there are no books: the normal empty app, at once', async () => {
  const t = await launch(); await t.send(EMPTY, false); assert.match(t.home(), /Your shelves are empty/); assert.deepEqual(plain(t.js('[dataReady, allLoaded]')), [true, true]);
  const u = await launch(); await u.send(EMPTY, true); await u.tick(2 * S1); assert.deepEqual(u.panel(), [OPENING]); assert.deepEqual(plain(u.js('[dataReady, allLoaded]')), [false, false]);
  await u.send(EMPTY, false); assert.match(u.home(), /Your shelves are empty/); assert.deepEqual(plain(u.js('[dataReady, allLoaded]')), [true, true], 'only "the server agrees" came, no new list');
  await u.tick(H); assert.equal(u.panel(), null);
});
test('offline with the whole library on this device: it opens at once', async () => {
  const t = await launch({ offline: true }); await t.send(Object.assign({}, EMPTY, { books: [bk('a')] }), true);
  assert.match(t.home(), /Book a/); assert.equal(t.now, NOW); assert.deepEqual(plain(t.js('[dataReady, allLoaded]')), [true, true]); await t.tick(H); assert.equal(t.panel(), null);
});
test('no answer at all: the message after 10 seconds, with the advice that fits the device', async () => {
  for (const [o, want] of [[{}, LATE], [{ ua: IPHONE }, [HEAD, SAFE]], [{ ua: WINDOWS }, [HEAD, SAFE]], [{ offline: true }, [HEAD, SAFE, OFFLINE]], [{ ua: IPHONE, offline: true }, [HEAD, SAFE, OFFLINE]]]) {
    const t = await launch(o); await t.tick(10 * S1 - 1); assert.deepEqual(t.panel(), [OPENING]); await t.tick(1); assert.deepEqual(t.panel(), want, JSON.stringify(o));
  }
});
test('the books can\'t be read: the message at once, and it stays', async () => {
  for (const code of ['unavailable', 'failed-precondition', 'internal']) {
    const t = await launch({ odd: true }); await t.fail('books', code); assert.deepEqual(t.panel(), LATE); assert.equal(t.toast(), '', 'one message, not two');
    await t.send({ sessions: [], openSessions: [], notes: [], settings: null }, true); await t.tick(M); assert.deepEqual(t.panel(), LATE);
  }
  const u = await launch({ odd: true, dead: true }); assert.deepEqual(u.panel(), LATE); assert.equal(u.toast(), '');
});
test('books that arrive late open the library by themselves', async () => {
  for (const cache of [true, false]) for (const wait of [3 * S1, 40 * S1]) {
    const t = await launch(); await t.send(EMPTY, true); await t.tick(wait); assert.ok(t.panel());
    await t.send({ books: [bk('a')] }, cache); assert.match(t.home(), /Book a/); assert.equal(t.js('dataReady'), true); await t.tick(M); assert.equal(t.panel(), null);
  }
});
test('the day\'s backup waits for the other lists too, when they were empty before the books came', async () => {
  const t = await launch(); await t.send(EMPTY, true); await t.tick(12 * S1); await t.send({ books: [bk('a')] }); await t.tick(M); assert.equal(t.js('allLoaded'), false); assert.deepEqual(t.writes, []);
  await t.send({ sessions: [ses('s1', NOW - H)], openSessions: [], settings: null }); assert.deepEqual(t.writes, []); await t.send({ notes: [{ id: 'n1', bookId: 'a', text: 'A made-up line', createdAt: NOW - D }] }); await t.tick(S1);
  const c = t.docs['backups/2026-06-15'].counts; assert.deepEqual([c.books, c.sessions, c.notes], [1, 1, 1]);
  const u = await launch(); await u.send(EMPTY, true); await u.send({ books: [bk('a')] }); await u.send({ sessions: [], openSessions: [], notes: [], settings: null }); await u.tick(S1); assert.equal(u.docs['backups/2026-06-15'].counts.books, 1, 'empty for real');
  const off = await launch({ offline: true }); await off.send({ books: [bk('a')] }, true); await off.send({ sessions: [], openSessions: [], notes: [], settings: null }, true); await off.tick(S1); assert.ok(off.docs['backups/2026-06-15'], 'offline with a library on this device: as before');
});
test('this account may not open the library: the same screen as before, whenever the answer comes', async () => {
  for (const wait of [0, 2 * S1, 20 * S1]) for (const col of ['books', 'sessions']) {
    const t = await launch(); await t.send({ books: [] }, true); await t.tick(wait); await t.fail(col, 'permission-denied');
    assert.deepEqual(t.panel(), ['This Google account can\'t open this library.']); await t.tick(M); assert.deepEqual(t.panel(), ['This Google account can\'t open this library.']); assert.equal(t.js('GATE.load'), '');
  }
});
test('another list fails: the toast as before, and the library stays', async () => {
  const t = await launch({ odd: true }); await t.send({ books: [bk('a')] }); await t.fail('notes', 'unavailable'); assert.equal(t.toast(), 'Could not open your library'); assert.match(t.home(), /Book a/);
  await t.fail('books', 'unavailable'); assert.match(t.home(), /Book a/, 'also when the books stop arriving later');
  const u = await launch({ odd: true }); await u.fail('notes', 'unavailable'); assert.deepEqual(u.panel(), []); assert.equal(u.toast(), 'Could not open your library');
});
test('Try again loads the page again', async () => { const t = await launch(); await t.tick(10 * S1); await t.tap(RETRY); assert.equal(t.reloads, 1); });
test('the message stays as it is while other lists arrive, and follows the connection', async () => {
  const t = await launch(); await t.tick(10 * S1); t.$(RETRY).focus(); const el = t.$(RETRY);
  await t.send({ sessions: [{ id: 's1', bookId: 'a', start: NOW, durationMs: M }], notes: [], settings: {} }, true); assert.equal(t.$(RETRY), el, 'not drawn again'); assert.equal(t.doc.activeElement, el);
  await t.online(false); assert.deepEqual(t.panel(), [HEAD, SAFE, OFFLINE]); await t.online(true); assert.deepEqual(t.panel(), LATE);
});
test('test mode never waits', async () => { const t = await launch({ search: '?db=off' }); assert.match(t.home(), /Your shelves are empty/); assert.deepEqual([t.js('GATE.load'), t.js('allLoaded')], ['', true]); assert.equal(t.js('startWatchers(); GATE.load'), '', 'not even for a moment'); });

// ---- nothing acts on a library that isn't there ----
const NOTE_BOX = JSON.stringify([{ id: 'f1', kind: 'idea', text: 'A made-up note', where: 'Home', ver: 'x', at: NOW - D, sent: false }]);
const FULL = { sessions: [ses('s1', NOW - H)], openSessions: [{ bookId: 'a', readId: 'ra', start: NOW - 30 * H, pauses: [], running: true }],
  notes: [{ id: 'n1', bookId: 'a', text: 'A made-up line', createdAt: NOW - D }], feedback: [], settings: { notify: { read: true, time: '20:00', release: true, code: 'made-up-code' } } };
const OLD_DISK = { 'booknook:lastSeenVer': '1.0', 'booknook:feedback': NOTE_BOX };
test('nothing is written, sent or opened while the books are missing; all of it happens once they are here', async () => {
  for (const books of [null, []]) {
    const t = await launch({ disk: OLD_DISK }), disk = plain(t.disk); await t.send(Object.assign({}, FULL, books && { books }), true);
    await t.online(true); t.js("handleGo('soon')"); await t.tick(5 * M); t.js('maybeSnapshot(); maybeWhatsNew(); maybeRecap(); checkForgotten(); pushTouch(0); fbSync(); goReady()'); await t.tick(M);
    assert.deepEqual(t.writes, []); assert.deepEqual(t.calls, []); assert.equal(t.sheet(), ''); assert.equal(t.toast(), ''); assert.deepEqual(t.panel(), LATE); assert.equal(t.js('route.name'), 'home'); assert.deepEqual(t.disk, disk);
    t.js("PENDING_GO = ''"); await t.send({ books: [bk('a')] }); await t.tick(M);
    for (const w of [/^set sessions\//, /^delete openSessions\/a$/, /^set backups\/2026-06-15$/, /^set feedback\/f1$/]) assert.ok(t.writes.some((x) => w.test(x)), String(w));
    assert.ok(t.calls.some((c) => /^PUT .*\/state$/.test(c))); assert.match(t.sheet(), /What's new/); assert.equal(t.disk['booknook:lastSnapshotDay'], '2026-06-15'); assert.equal(t.disk['booknook:lastSeenVer'], VER);
  }
});
test('a shortcut and a shared book wait for the library', async () => {
  const go = await launch({ search: '?go=soon' }); await go.send(EMPTY, true); await go.tick(20 * S1); assert.equal(go.js('route.name'), 'home'); await go.send({ books: [bk('a')] }); assert.equal(go.js('route.name'), 'soon'); assert.equal(go.panel(), null);
  const t = await launch({ search: '?share_text=A%20Made%20Up%20Book' }); await t.send(EMPTY, true); await t.tick(20 * S1); assert.equal(t.js('route.name'), 'home'); assert.deepEqual(t.calls, []); assert.deepEqual(t.panel(), LATE);
  await t.send({ books: [bk('a')] }); assert.equal(t.js('route.name'), 'add'); assert.equal(t.panel(), null); assert.equal(t.js('ADD.q'), 'A Made Up Book'); assert.ok(t.calls.length > 0);
  const test_ = await launch({ search: '?db=off&share_text=A%20Made%20Up%20Book' }); assert.equal(test_.js('route.name'), 'add');
});
test('a shared book is gone after a sign-out', async () => {
  const t = await launch({ search: '?share_text=A%20Made%20Up%20Book' }); await t.auth(null); await t.auth({ uid: 'u2', displayName: '' }); await t.send({ books: [bk('b')] }); assert.equal(t.js('route.name'), 'home');
  const u = await launch({ user: null, search: '?share_text=A%20Made%20Up%20Book' }); await u.auth({ uid: 'u1', displayName: '' }); await u.send({ books: [bk('a')] }); assert.equal(u.js('route.name'), 'add', 'on the sign-in screen it waits');
});

// ---- signing out and in ----
test('signing out ends the wait, and the next sign-in starts a new one', async () => {
  for (const wait of [0, 5 * S1, 20 * S1]) {
    const t = await launch(); await t.tick(wait); await t.auth(null); assert.ok(t.$('[data-act="gate-signin"]')); await t.tick(M); assert.ok(t.$('[data-act="gate-signin"]')); assert.equal(t.$('.gate [role="alert"]'), null);
    await t.auth({ uid: 'u1', displayName: '' }); assert.deepEqual(t.panel(), []); await t.tick(9 * S1); assert.deepEqual(t.panel(), [OPENING]); await t.tick(S1); assert.deepEqual(t.panel(), LATE);
    await t.send({ books: [bk('a')] }); assert.match(t.home(), /Book a/);
  }
});
test('a library that was open is not known any more after a sign-out or another account', async () => {
  const t = await launch(); await t.send(Object.assign({}, EMPTY, { books: [bk('a')] })); t.home();
  await t.auth({ uid: 'u2', displayName: '' }); assert.deepEqual(t.panel(), []); await t.send(EMPTY, true); assert.deepEqual(plain(t.js('[dataReady, allLoaded]')), [false, false]); await t.tick(S1); assert.deepEqual(t.panel(), [OPENING]);
  await t.send({ books: [] }, false); assert.match(t.home(), /Your shelves are empty/); await t.auth(null); await t.auth({ uid: 'u2', displayName: '' }); assert.deepEqual(t.panel(), []);
});

// ---- the phone's storage ----
test('start: the covers of older versions are deleted before Firestore opens', async () => {
  const t = await launch(); assert.deepEqual(t.steps, ['delete booknook-img', 'firestore at 0']);
  assert.equal((html.match(/caches\.delete\(/g) || []).length, 1); assert.match(html, /caches\.delete\('booknook-img'\)/);
  assert.deepEqual((await launch({ search: '?db=off' })).steps, [], 'not in test mode');
});
test('start: it waits 2 seconds at most, and a browser that refuses or has no such storage changes nothing', async () => {
  const t = await launch({ caches: () => new Promise(() => {}) }); await t.tick(1999); assert.deepEqual(t.steps, ['delete booknook-img']); await t.tick(1); assert.deepEqual(t.steps.slice(1), ['firestore at 2000']); assert.deepEqual(t.panel(), []);
  for (const caches of [() => Promise.reject(new Error('no')), () => { throw new Error('no'); }, 'none']) { const u = await launch({ caches }); assert.equal(u.steps.at(-1), 'firestore at 0'); await u.send({ books: [bk('a')] }); u.home(); }
});
test('after signing in the browser is asked once to keep the storage; its answer never matters', async () => {
  const t = await launch({ user: null }); assert.equal(t.persists, 0); await t.auth({ uid: 'u1', displayName: '' }); assert.equal(t.persists, 1); await t.auth(null); await t.auth({ uid: 'u2', displayName: '' }); assert.equal(t.persists, 1);
  for (const persist of [() => Promise.reject(new Error('no')), () => { throw new Error('no'); }, () => new Promise(() => {})]) { const u = await launch({ persist }); await u.send({ books: [bk('a')] }); u.home(); assert.equal(u.persists, 1); assert.deepEqual(u.errors, []); }
  assert.equal((await launch({ search: '?db=off' })).persists, 0);
});
