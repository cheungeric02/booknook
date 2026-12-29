// 2.14: the "Start reading" shortcut (?go=read) and the pages a tapped notification opens (?go=timer, ?go=soon).
// The whole page runs, boot included, on a tiny DOM with a made-up clock, address and library. Every book here is made up.
const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm');
const { loadCore } = require('./load-core');
const tinyDom = require('./tiny-dom');
const C = loadCore();
const html = fs.readFileSync('index.html', 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));   // vm objects have their own prototypes
const block = (id) => html.match(new RegExp('<script id="' + id + '">([\\s\\S]*?)</script>'))[1];
const SCRIPTS = ['config', 'core', 'art', 'store', 'ui'].map((id) => new vm.Script(block(id), { filename: 'index.html#' + id }));
const BOOT = new vm.Script(block('boot'), { filename: 'index.html#boot' });
const VER = /const PATCH_NOTES = \[\s*\{v:\d+, ver:'([^']+)'/.exec(html)[1];
const S1 = 1000, M = 60 * S1, H = 60 * M, D = 24 * H, NOW = Date.UTC(2026, 5, 15, 12);

const bk = (id, o) => Object.assign({ id: id, title: 'Book ' + id, authors: ['Rowan Ash'], formats: ['kindle'], pageCount: 300, status: 'reading', currentPos: 40,
  createdAt: NOW - 90 * D, updatedAt: NOW - 9 * D, lastReadAt: NOW - 5 * D, reads: [{ readId: 'r' + id, start: NOW - 20 * D, status: 'reading' }] }, o || {});
const want = (id, o) => bk(id, Object.assign({ status: 'want', reads: [], currentPos: 0, lastReadAt: 0 }, o));
const run = (id, start, o) => Object.assign({ bookId: id, readId: 'r' + id, start: start, pauses: [], running: true }, o || {});
const halted = (id, start, from) => run(id, start, { pauses: [{ from: from, to: null }], running: false });   // paused at `from`

// o: search (the address), books, opens, settings, wide, offline, seen (the last What's New shown), signin (not signed in yet).
// o.server: the server hasn't answered yet; t.answer({ books, opens }) lets it, with changes from another device.
async function launch(o) {
  const dom = tinyDom(), t = { now: NOW, timers: [], errors: [], writes: [], urls: [], disk: {} };
  const El = Object.getPrototypeOf(dom.root), one = El.querySelectorAll;
  El.querySelectorAll = function (sel) { const out = new Set(); sel.split(/,(?![^[]*\])/).forEach((s) => one.call(this, s.trim()).forEach((e) => out.add(e))); return [...out]; };
  El.closest = function (sel) { const hits = new Set(dom.root.querySelectorAll(sel)); for (let n = this; n; n = n.parent) if (hits.has(n)) return n; return null; };
  Object.assign(El, { addEventListener() {}, matches() { return false; }, getClientRects() { return [1]; }, removeAttribute(k) { delete this.attrs[k]; }, hasAttribute(k) { return k in this.attrs; } });
  Object.defineProperty(El, 'style', { get() { return { setProperty() {}, removeProperty() {} }; } });
  dom.root.innerHTML = '<nav id="nav"></nav><main id="app"></main><div id="sheet"></div><div id="toast" class="toast"></div>';
  const put = (k, v) => { t.disk['booknook-test:' + k] = JSON.stringify(v); };
  const byId = (list, k) => Object.fromEntries((list || []).map((d) => [d[k], d]));
  put('books', byId(o.books, 'id')); put('openSessions', byId(o.opens, 'bookId')); put('settings', o.settings || {});
  t.disk['booknook:lastSeenVer'] = o.seen || VER;
  t.disk['booknook:lastSnapshotDay'] = '2026-06-15';   // today's backup is made already
  const on = { win: {}, doc: {} }, past = { list: [null], at: 0 };
  const listen = (map) => (n, f) => { (map[n] = map[n] || []).push(f); };
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(t.now); } static now() { return t.now; } }
  const doc = Object.assign(dom.document, { addEventListener: listen(on.doc), removeEventListener() {}, documentElement: { setAttribute() {}, removeAttribute() {}, clientWidth: 400, style: { setProperty() {} } }, visibilityState: 'visible', hasFocus: () => true, createElement: () => { throw new Error('not here'); } });
  const late = (f, ms) => { const q = { f: f, at: t.now + (ms || 0) }; t.timers.push(q); return q; };
  const every = (f, ms) => { const q = { f: f, at: t.now + ms, every: ms }; t.timers.push(q); return q; };
  const drop = (q) => { t.timers = t.timers.filter((x) => x !== q); };
  const ctx = vm.createContext({
    console: { error: (...a) => { t.errors.push(a); }, warn() {}, log() {} }, document: doc, URLSearchParams, URL, AbortController, Date: FakeDate, CSS: { escape: (v) => v }, Node: {}, Event: class {},
    location: { search: '?db=off' + (o.search || ''), pathname: '/booknook/', hash: '', protocol: 'https:', origin: 'https://reader.example' }, navigator: { onLine: !o.offline }, innerHeight: 800, innerWidth: 400, scrollY: 0, scrollTo() {},
    getComputedStyle: () => ({ getPropertyValue: () => '0ms' }), matchMedia: (q) => ({ matches: q === '(min-width:700px)' && !!o.wide, addEventListener() {} }), fetch: () => Promise.reject(new Error('no network in a test')),
    localStorage: { getItem: (k) => (k in t.disk ? t.disk[k] : null), setItem: (k, v) => { t.disk[k] = String(v); }, removeItem: (k) => { delete t.disk[k]; } },
    setTimeout: late, clearTimeout: drop, setInterval: every, clearInterval: drop, addEventListener: listen(on.win), removeEventListener: (n, f) => { on.win[n] = (on.win[n] || []).filter((x) => x !== f); },
    history: {
      get state() { return past.list[past.at]; },
      pushState: (s) => { past.list = past.list.slice(0, past.at + 1).concat(plain(s)); past.at++; }, replaceState: (s, _, url) => { past.list[past.at] = s && plain(s); if (url) t.urls.push(url); },
      back: () => { late(() => { if (past.at) { past.at--; (on.win.popstate || []).slice().forEach((f) => f({ state: past.list[past.at] })); } }); }
    }
  });
  ctx.window = ctx;
  SCRIPTS.forEach((s) => s.runInContext(ctx));
  t.js = (code) => vm.runInContext(code, ctx);
  const store = t.js('Store'), fresh = [], real = Object.assign({}, store);
  if (o.server) store.watch = (col, cb, bad, onFresh) => { if (onFresh) fresh.push(onFresh); return real.watch(col, cb); };
  ['set', 'update', 'remove'].forEach((k) => { store[k] = (col, id, d) => { t.writes.push(k + ' ' + col + ' ' + id); return t.refuse ? Promise.reject(new Error('refused')) : real[k](col, id, d); }; });
  if (o.signin) { t.js("GATE.mode = 'loading'"); store.init = () => Promise.resolve(null); }
  t.answer = async (now) => {   // another device's changes arrive with the server's answer, books last
    for (const d of (now || {}).opens || []) await real.set('openSessions', d.bookId, d);
    for (const id of (now || {}).stopped || []) await real.remove('openSessions', id);
    for (const b of (now || {}).books || []) await real.set('books', b.id, b);
    fresh.splice(0).forEach((f) => f()); await t.tick(0);
  };
  // Lets this much time pass, running what falls due in order.
  t.tick = async (ms) => {
    const end = t.now + ms, settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
    await settle();
    for (let n = 0; n < 5000; n++) {
      const q = t.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!q) break;
      t.now = Math.max(t.now, q.at);
      if (q.every) q.at += q.every; else drop(q);
      q.f(); await settle();
    }
    t.now = end;
  };
  t.tap = async (sel) => { const el = doc.querySelector(sel); assert.ok(el, 'something to tap: ' + sel); on.doc.click.slice().forEach((f) => f({ target: el })); await t.tick(0); };
  t.back = async () => { ctx.history.back(); await t.tick(0); };
  t.at = () => t.js("route.name + (route.id ? ' ' + route.id : '')");
  t.open = (id) => { const v = JSON.parse(t.disk['booknook-test:openSessions'])[id]; return v || null; };
  t.book = (id) => JSON.parse(t.disk['booknook-test:books'])[id];
  t.toast = () => { const n = doc.querySelector('#toast'); return n.classList.contains('show') ? n.textContent : ''; };
  t.sheet = () => (doc.querySelector('#sheet').classList.contains('open') ? doc.querySelector('#sheet').textContent : '');
  t.text = () => doc.querySelector('#app').textContent;
  t.depth = () => past.at;
  t.go = async (v) => { const r = t.js('handleGo(' + JSON.stringify(v) + ')'); await t.tick(0); return r; };
  BOOT.runInContext(ctx);
  await t.tick(0);
  assert.deepEqual(t.errors, []);
  return t;
}
const read = (o) => launch(Object.assign({ search: '&go=read' }, o));
const UNDO = '#toast .toast-act';

// ---- which book ----
const pick = (books, opens) => { const b = C.resumeBook(books, opens); return b && b.id; };
test('resumeBook: the running timer\'s book, whatever its status', () => {
  assert.equal(pick([bk('a', { lastReadAt: NOW }), bk('b', { status: 'paused' })], [run('b', NOW - H), halted('a', NOW - 2 * H, NOW - H)]), 'b');
  assert.equal(pick([bk('a')], [run('gone', NOW - H)]), 'a', 'a timer of a deleted book does not count');
});
test('resumeBook: else the reading book read last; a paused timer counts from its last pause', () => {
  const books = [bk('a', { lastReadAt: NOW - 3 * D }), bk('b', { lastReadAt: NOW - 2 * D }), bk('c', { status: 'paused', lastReadAt: NOW }), bk('d', { status: 'read', lastReadAt: NOW }), want('e', { lastReadAt: NOW })];
  assert.equal(pick(books, []), 'b');
  assert.equal(pick(books, [halted('a', NOW - 4 * D, NOW - D)]), 'a');
  assert.equal(pick(books, [halted('a', NOW - 4 * D, NOW - 3 * D)]), 'b');
  assert.equal(pick(books, [halted('c', NOW - H, NOW)]), 'b', 'a paused book is not picked');
  assert.equal(pick(books, [run('a', NOW - 4 * D, { pauses: [{ from: NOW - 3 * D, to: NOW - 2.5 * D }, { from: NOW - D, to: null }], running: false })]), 'a');
});
test('resumeBook: ties are settled the same way every time; nothing being read gives null', () => {
  const x = bk('x', { lastReadAt: 0, updatedAt: 5 }), y = bk('y', { lastReadAt: 0, updatedAt: 9 }), z = bk('z', { lastReadAt: 0, updatedAt: 9 });
  assert.equal(pick([x, z, y], []), 'y'); assert.equal(pick([y, z, x], []), 'y');
  assert.equal(pick([want('e'), bk('p', { status: 'paused' })], []), null); assert.equal(pick(null, undefined), null);
});
test('goValue: only read, timer and soon', () => {
  assert.deepEqual(['read', 'timer', 'soon', 'READ', '', 'home', null, undefined, 'constructor'].map(C.goValue), ['read', 'timer', 'soon', '', '', '', '', '', '']);
});

// ---- what Undo puts back ----
test('undoStart: a new timer is removed; only fields nobody changed since are put back', () => {
  const was = bk('a'), did = { bookId: 'a', start: NOW, open: null, book: was, patch: { lastReadAt: NOW } };
  assert.deepEqual(plain(C.undoStart(did, bk('a', { lastReadAt: NOW }), run('a', NOW))), { open: null, book: { lastReadAt: NOW - 5 * D } });
  assert.deepEqual(plain(C.undoStart(did, bk('a', { lastReadAt: NOW + 9, currentPos: 77 }), run('a', NOW))), { open: null, book: null });
  assert.equal(C.undoStart(did, was, null), null, 'stopped meanwhile'); assert.equal(C.undoStart(did, was, run('a', NOW + 5)), null, 'another timer by now');
});
test('undoStart: a paused timer gets its pause back, so the seconds since never count', () => {
  const had = halted('a', NOW - 2 * H, NOW - H), did = { bookId: 'a', start: had.start, open: had, book: bk('a'), patch: { lastReadAt: NOW } };
  const now = C.startOrResume([had], 'a', 'ra', NOW)[0], u = C.undoStart(did, bk('a', { lastReadAt: NOW }), now);
  assert.deepEqual(plain(u.open), had); assert.equal(C.elapsedMs(u.open, NOW + 4 * S1), H);
  assert.deepEqual(plain(C.undoStart(did, bk('a'), C.pause([now], 'a', NOW + 3 * S1)[0]).open), had, 'paused by hand in between');
});
test('undoStart: status and reads come back when the start changed them', () => {
  const was = bk('a', { status: 'paused', reads: [{ readId: 'ra', start: 5, status: 'paused' }] }), patch = C.startReading(was, NOW);
  const u = C.undoStart({ start: NOW, open: null, book: was, patch: patch }, Object.assign({}, was, patch), run('a', NOW));
  assert.equal(u.book.status, 'paused'); assert.equal(u.book.reads[0].status, 'paused'); assert.equal(u.book.lastReadAt, was.lastReadAt); assert.ok(!('currentPos' in u.book));
});

// ---- go=read ----
test('go=read opens and starts the timer of the book read last, says so, and leaves the address clean', async () => {
  const t = await read({ books: [bk('a'), bk('b', { lastReadAt: NOW - D, title: 'A <b>bold</b> & long title' })] });
  assert.equal(t.at(), 'timer b'); assert.match(t.text(), /This session/);
  assert.deepEqual([t.open('b').start, t.open('b').running, t.open('b').readId], [NOW, true, 'rb']); assert.equal(t.book('b').lastReadAt, NOW);
  assert.equal(t.toast(), 'Started · A <b>bold</b> & long title Undo');
  assert.deepEqual(t.urls, ['/booknook/?db=off']);
  await t.tick(4900); assert.match(t.toast(), /Undo/); await t.tick(200); assert.equal(t.toast(), '');
  await t.back(); assert.equal(t.at(), 'home'); assert.equal(t.open('b').running, true);
});
test('go=read with a timer running opens it and writes nothing', async () => {
  const t = await read({ books: [bk('a', { lastReadAt: NOW }), bk('b')], opens: [run('b', NOW - H)] });
  assert.equal(t.at(), 'timer b'); assert.deepEqual(t.writes, []); assert.equal(t.toast(), '');
});
test('go=read resumes a paused timer and keeps its time', async () => {
  const t = await read({ books: [bk('a')], opens: [halted('a', NOW - 2 * H, NOW - H)] });
  assert.equal(t.at(), 'timer a'); assert.equal(t.open('a').start, NOW - 2 * H); assert.equal(t.open('a').running, true); assert.equal(C.elapsedMs(t.open('a'), NOW), H);
});
test('go=read with nothing being read stays on Home and writes nothing', async () => {
  const t = await read({ books: [want('w'), bk('p', { status: 'paused' })] });
  assert.equal(t.at(), 'home'); assert.deepEqual(t.writes, []); assert.equal(t.toast(), '');
});
test('go=read on a wide screen starts it on the book page', async () => {
  const t = await read({ books: [bk('a')], wide: true });
  assert.equal(t.at(), 'book a'); assert.equal(t.open('a').running, true); assert.match(t.toast(), /Undo/);
  await t.tap(UNDO); assert.equal(t.at(), 'book a'); assert.equal(t.open('a'), null);
});
test('a start that can\'t be saved says so and offers no Undo', async () => {
  const t = await read({ books: [bk('a')], server: true });
  t.refuse = true; await t.answer();
  assert.equal(t.at(), 'home'); assert.equal(t.toast(), 'Couldn\'t start the timer. Try again.'); assert.equal(t.open('a'), null);
});

// ---- waiting for the server ----
test('go=read waits for the server: a timer running on another device is opened, not paused', async () => {
  const t = await read({ books: [bk('a'), bk('b', { lastReadAt: NOW - 9 * D })], server: true });
  await t.tick(1000); assert.equal(t.at(), 'home'); assert.deepEqual(t.writes, []);
  await t.answer({ opens: [run('b', NOW - H)] });
  assert.equal(t.at(), 'timer b'); assert.deepEqual(t.writes, []); assert.equal(t.open('b').running, true);
  await t.tick(5000); assert.equal(t.open('a'), null, 'the end of the wait does nothing more');
});
test('go=read: no answer in 2.5 s, or no connection: what is loaded is used', async () => {
  const t = await read({ books: [bk('a')], server: true });
  await t.tick(2400); assert.equal(t.at(), 'home'); await t.tick(200); assert.equal(t.at(), 'timer a'); assert.equal(t.open('a').running, true);
  await t.answer(); assert.equal(t.writes.length, 2, 'started once');
  const off = await read({ books: [bk('a')], server: true, offline: true });
  assert.equal(off.at(), 'timer a');
});
test('go=read: what she does meanwhile wins', async () => {
  const drops = {
    nav: (t) => t.tap('#nav [data-nav="library"]'),
    'nav, the same tab': (t) => t.tap('#nav [data-nav="home"]'),
    sheet: async (t) => { t.js("sheet('<p>Menu</p>')"); await t.tick(10); t.js('closeSheet()'); await t.tick(10); },
    action: (t) => t.tap('#app [data-act="home-tick"]')
  };
  for (const k of Object.keys(drops)) {
    const t = await read({ books: [bk('a')], server: true });
    await drops[k](t); await t.answer(); await t.tick(4000);
    assert.equal(t.open('a'), null, k); assert.notEqual(t.at(), 'timer a', k);
  }
});
test('go=timer and go=soon don\'t wait, and start nothing', async () => {
  const t = await launch({ search: '&go=timer', books: [bk('a')], server: true });
  assert.equal(t.at(), 'timer a'); assert.match(t.text(), /No timer is running for this book\.Start reading/); assert.deepEqual(t.writes, []);
  await t.tap('#app [data-act="timer-resume"]'); assert.equal(t.open('a').running, true); assert.equal(t.toast(), '', 'started by hand: no message');
  const w = await launch({ search: '&go=timer', books: [bk('a')], wide: true }); assert.equal(w.at(), 'book a');
  const none = await launch({ search: '&go=timer', books: [want('w')] }); assert.equal(none.at(), 'home');
  const s = await launch({ search: '&go=soon', books: [want('w', { publishedDate: '2026-09-01' })], server: true });
  assert.equal(s.at(), 'soon'); assert.match(s.text(), /Book w/); await s.back(); assert.equal(s.at(), 'home');
});

// ---- the address ----
test('an unknown go value is cleaned away and ignored; a reload starts nothing', async () => {
  for (const v of ['&go=stats', '&go=', '&go=READ']) {
    const t = await launch({ search: v, books: [bk('a')] });
    assert.equal(t.at(), 'home', v); assert.deepEqual(t.urls, ['/booknook/?db=off']); assert.deepEqual(t.writes, []);
  }
  const t = await launch({ books: [bk('a')] }); await t.tick(5000);
  assert.deepEqual([t.at(), t.urls.length, t.writes.length], ['home', 0, 0]);
});
test('a share wins over go', async () => {
  const t = await read({ search: '&go=read&share_title=Piranesi', books: [bk('a')] });
  assert.equal(t.at(), 'add'); await t.tick(4000); assert.equal(t.at(), 'add'); assert.equal(t.open('a'), null); assert.deepEqual(t.urls, ['/booknook/?db=off']);
});
test('go waits on the sign-in screen; a sign-out drops it', async () => {
  const t = await read({ books: [bk('a')], signin: true });
  t.js("leaveLibrary('signin')");   // what onUser(null) does outside test mode
  assert.equal(t.js('GATE.mode'), 'signin'); assert.equal(t.js('PENDING_GO'), 'read');
  await t.tap('[data-act="gate-signin"]');
  assert.equal(t.js("GATE.mode || (S.user && 'in')"), 'in'); assert.equal(t.at(), 'timer a'); assert.equal(t.open('a').running, true);
  const u = await read({ books: [bk('a')], server: true });
  u.js("leaveLibrary('signin')"); assert.equal(u.js('PENDING_GO'), '');
});

// ---- forgotten timers, What's New, the recap ----
test('a forgotten timer comes first: its question, or its stop, cancels the start', async () => {
  const t = await read({ books: [bk('a'), bk('b')], opens: [run('b', NOW - 7 * H)] });
  assert.match(t.sheet(), /Still reading\?/); await t.tick(4000); assert.equal(t.at(), 'home'); assert.deepEqual(t.writes, []);
  const u = await read({ books: [bk('a'), bk('b')], opens: [run('b', NOW - 9 * H)] });
  await u.tick(4000); assert.equal(u.at(), 'home'); assert.equal(u.open('b'), null); assert.equal(u.open('a'), null); assert.deepEqual(u.writes, ['set sessions b_' + (NOW - 9 * H), 'remove openSessions b']);
});
test('a forgotten timer the server tells about counts too', async () => {
  const t = await read({ books: [bk('a'), bk('b')], server: true });
  await t.answer({ opens: [run('b', NOW - 7 * H)] });
  assert.match(t.sheet(), /Still reading\?/); assert.equal(t.at(), 'home'); assert.deepEqual(t.writes, []);
});
test('What\'s New waits for the shortcut, and until she leaves the page it opened', async () => {
  const t = await read({ books: [bk('a')], seen: '1.0', server: true });
  await t.tick(1000); assert.equal(t.sheet(), ''); await t.answer(); assert.equal(t.at(), 'timer a');
  await t.tick(6000); assert.equal(t.sheet(), ''); assert.equal(t.disk['booknook:lastSeenVer'], '1.0');
  await t.back(); await t.tick(2100); assert.match(t.sheet(), /What's new/); assert.equal(t.disk['booknook:lastSeenVer'], VER);
  const q = await read({ books: [bk('a')], seen: '1.0' });   // back on Home at once: not while Undo is offered
  await q.back(); await q.tick(4800); assert.equal(q.sheet(), ''); assert.match(q.toast(), /Undo/); await q.tick(2500); assert.match(q.sheet(), /What's new/);
  for (const o of [{ wide: true }, { search: '&go=soon' }]) {
    const w = await read(Object.assign({ books: [bk('a')], seen: '1.0' }, o)); await w.tick(100 * S1);
    assert.equal(w.sheet(), ''); assert.equal(w.disk['booknook:lastSeenVer'], '1.0', 'next time then');
  }
  const h = await read({ books: [want('w')], seen: '1.0' }); await h.tick(1000); assert.match(h.sheet(), /What's new/, 'Home as usual');
});
test('the yearly recap never opens during the wait or over the timer', async () => {
  const t = await read({ books: [bk('a')], server: true });
  t.js('Core.recapDue = function () { return 2025; }; openRecap = function (y) { RECAPS.push(y); return true; }; var RECAPS = [];');
  await t.tick(1900); assert.equal(t.js('RECAPS.length'), 0); await t.tick(8000); assert.equal(t.at(), 'timer a'); assert.equal(t.js('RECAPS.length'), 0);
  await t.back(); await t.tick(2100); assert.equal(t.js('RECAPS.length'), 1);
});

// ---- Undo ----
test('Undo of a new timer removes it, puts the book back and returns to Home', async () => {
  const t = await read({ books: [bk('a')] }), was = bk('a');
  await t.tick(3000); await t.tap(UNDO); await t.tick(10);
  assert.equal(t.open('a'), null); assert.deepEqual([t.book('a').lastReadAt, t.book('a').currentPos, t.book('a').status], [was.lastReadAt, 40, 'reading']);
  assert.equal(t.at(), 'home'); assert.equal(t.depth(), 0); assert.equal(t.toast(), 'Timer removed');
});
test('Undo of a resumed timer pauses it with the time it had', async () => {
  const had = halted('a', NOW - 2 * H, NOW - H), t = await read({ books: [bk('a')], opens: [had] });
  await t.tick(4000); await t.tap(UNDO);
  assert.deepEqual([t.open('a').start, t.open('a').running, t.open('a').pauses], [had.start, false, had.pauses]); assert.equal(C.elapsedMs(t.open('a'), t.now + D), H);
  assert.equal(t.book('a').lastReadAt, NOW - 5 * D); assert.equal(t.toast(), 'Timer paused again');
});
test('Undo still works from Home; it is tapped once', async () => {
  const t = await read({ books: [bk('a')] });
  await t.back(); assert.equal(t.at(), 'home'); assert.match(t.toast(), /Undo/);
  const n = t.writes.length; await Promise.all([t.tap(UNDO), t.js("ACTIONS['go-undo']()")]);
  assert.equal(t.open('a'), null); assert.equal(t.at(), 'home'); assert.equal(t.writes.length, n + 2);
});
test('Undo keeps what changed since: a new page number, a note, a stopped timer', async () => {
  const t = await read({ books: [bk('a')] }); await t.tick(1000);
  await t.js("Store.update('books', 'a', Core.setPos(S.booksById.a, 55, Date.now()))"); await t.js("Store.set('notes', 'n1', Core.newNote({ bookId: 'a', type: 'note', text: 'Hm' }, Date.now()))");
  await t.tap(UNDO); assert.deepEqual([t.open('a'), t.book('a').currentPos, t.book('a').lastReadAt], [null, 55, NOW + 1000]); assert.match(t.disk['booknook-test:notes'], /Hm/);
  const s = await read({ books: [bk('a')] }); await s.tick(1000);
  await s.js("(async function () { await Store.set('sessions', 'x', Core.closeSession(openFor('a'), S.booksById.a, 60, Date.now())); await Store.update('books', 'a', Core.setPos(S.booksById.a, 60, Date.now())); await Store.remove('openSessions', 'a'); })()");
  const n = s.writes.length; await s.tap(UNDO); assert.equal(s.writes.length, n); assert.equal(s.book('a').currentPos, 60); assert.equal(s.toast(), 'This timer was already stopped');
});
test('Undo does nothing from under an open sheet; if it can\'t be saved it can be tried again', async () => {
  const t = await read({ books: [bk('a')] });
  await t.tap('#app [data-act="timer-stop"]'); assert.match(t.sheet(), /Where did you stop\?/);
  await t.tap(UNDO); assert.equal(t.open('a').running, true); assert.match(t.sheet(), /Where did you stop\?/);
  assert.match(html, /body:has\(#sheet\.open\) \.toast-act\{display:none\}/);
  t.js('closeSheet()'); await t.tick(10);
  t.refuse = true; await t.tap(UNDO); assert.equal(t.toast(), 'Couldn\'t undo. Try again'); assert.equal(t.open('a').running, true); t.errors.length = 0;
  t.refuse = false; await t.tap(UNDO); assert.equal(t.open('a'), null);
});
test('toast: the button goes with its message; plain messages are as before', async () => {
  const t = await launch({ books: [] });
  t.js("toast('One', { label: 'Undo', act: 'go-undo' }); toast('Two <i>')"); assert.equal(t.js("$('#toast').innerHTML"), 'Two &lt;i&gt;');
  await t.tick(2399); assert.equal(t.toast(), 'Two <i>'); await t.tick(1); assert.equal(t.toast(), '');
});

// ---- while the app is open ----
test('handleGo: opens the page, over a menu too; unknown values do nothing', async () => {
  const t = await launch({ books: [bk('a'), want('w', { publishedDate: '2026-09-01' })] });
  assert.equal(await t.go('timer'), true); assert.equal(t.at(), 'timer a'); assert.equal(t.open('a'), null);
  assert.equal(await t.go('timer'), true); assert.equal(t.depth(), 1, 'already there');
  t.js("sheet('<h3>Menu</h3><button type=\"button\" class=\"btn\">Change it</button>')"); assert.equal(await t.go('soon'), true); assert.equal(t.at(), 'soon'); assert.equal(t.sheet(), '');
  t.js('RECAP = { year: 2025 }'); assert.equal(await t.go('timer'), true); assert.equal(t.js('RECAP'), null); await t.go('soon');
  assert.equal(await t.go('nope'), false); assert.equal(t.at(), 'soon');
  assert.equal(await t.go('read'), true); assert.equal(t.at(), 'timer a'); assert.equal(t.open('a').running, true);
});
test('handleGo: unsaved changes stay on screen', async () => {
  const forms = {
    'edit a': ["EDIT = initEdit(S.booksById.a); go({ name: 'edit', id: 'a' })", "EDIT.f.title = 'New'"],
    add: ["ADD.tab = 'manual'; go({ name: 'add' })", "ADD.manual.title = 'New'"],
    chedit: ["CH_FORM = chForm(''); go({ name: 'chedit' })", "CH_FORM.name = 'New'"],
    settings: ["go({ name: 'settings' })", "SET.d.goal = '30'"]
  };
  for (const at of Object.keys(forms)) {
    const t = await launch({ books: [bk('a')] });
    t.js(forms[at][0]); await t.tick(0); assert.equal(t.at(), at);
    t.js(forms[at][1]); assert.equal(await t.go('timer'), false, at); assert.equal(t.at(), at); assert.equal(t.js('PENDING_GO'), '');
    const u = await launch({ books: [bk('a')] });
    u.js(forms[at][0]); await u.tick(0); assert.equal(await u.go('timer'), true, at + ', untouched'); assert.equal(u.at(), 'timer a');
  }
  const s = await launch({ books: [bk('a')] });
  s.js("openNoteSheet('a', null)"); assert.equal(await s.go('timer'), false); assert.notEqual(s.sheet(), ''); assert.equal(s.at(), 'home');
  const c = await launch({ books: [bk('a')] });
  c.js("confirmSheet('Delete it?', 'Delete')"); assert.equal(await c.go('soon'), false); assert.match(c.sheet(), /Delete it/);
});

// ---- the store: when the server has confirmed a list ----
function cloud() {
  const t = { subs: [], calls: [] };
  const mods = {
    app: { initializeApp: () => ({}) }, auth: { getAuth: () => ({}), getRedirectResult: () => Promise.resolve(null), onAuthStateChanged: (a, cb) => cb({ uid: 'u1' }) },
    firestore: { initializeFirestore: () => 'db', persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}), collection: (db, ...p) => p.join('/'),
      onSnapshot: (ref, ...a) => { const opt = typeof a[0] === 'object' ? a.shift() : null; t.subs.push({ ref, opt, send: a[0], fail: a[1] }); return () => {}; } }
  };
  const ctx = { Core: C, TEST_MODE: false, BN_FB_CONFIG: {}, navigator: {}, toast() {}, console: { error() {} }, window: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} }, setTimeout, clearTimeout,
    fakeImport: (url) => Promise.resolve(mods[url.match(/firebase-(\w+)\.js$/)[1]]) };
  vm.runInNewContext(block('store').replace(/\bimport\(/g, 'fakeImport(') + '\n;globalThis.stores = { LocalStore, FireStore };', ctx);
  return Object.assign(t, ctx.stores);
}
const snap = (ids, fromCache, changes) => ({ forEach: (f) => ids.forEach((id) => f({ id: id, data: () => ({ title: id }) })), docChanges: () => Array(changes === undefined ? ids.length : changes), metadata: { fromCache: fromCache } });
test('FireStore.watch: onFresh comes once, after the list the server confirmed; nothing extra reaches the callback', async () => {
  const t = cloud(); await t.FireStore.init();
  t.FireStore.watch('books', (l) => t.calls.push(l.length), null, () => t.calls.push('fresh'));
  const s = t.subs[0]; assert.deepEqual(plain(s.opt), { includeMetadataChanges: true });
  s.send(snap(['a'], true)); s.send(snap(['a'], false, 0)); s.send(snap(['a'], true, 0)); s.send(snap(['a', 'b'], false, 1)); s.send(snap(['a', 'b'], false, 0));
  assert.deepEqual(t.calls, [1, 'fresh', 2]);
  t.FireStore.watch('books', (l) => t.calls.push(l.length), null, () => t.calls.push('fresh')); t.calls.length = 0;
  t.subs[1].send(snap([], true)); t.subs[1].send(snap(['a'], false)); assert.deepEqual(t.calls, [0, 1, 'fresh']);
});
test('FireStore.watch without onFresh is as before', async () => {
  const t = cloud(); await t.FireStore.init();
  t.FireStore.watch('notes', (l, info) => t.calls.push([l.length, info]), (e) => t.calls.push(e.code));
  assert.equal(t.subs[0].opt, null); t.subs[0].send(snap(['a'], true)); t.subs[0].fail({ code: 'permission-denied' }); assert.deepEqual(t.calls, [[1, undefined], 'permission-denied']);
});
test('LocalStore.watch: onFresh once, right after the first list', async () => {
  const t = cloud(); t.LocalStore.watch('books', (l) => t.calls.push(l.length), null, () => t.calls.push('fresh'));
  await t.LocalStore.set('books', 'a', { title: 'A' }); await new Promise((r) => setImmediate(r));
  assert.equal(t.calls.filter((c) => c === 'fresh').length, 1); assert.notEqual(t.calls[0], 'fresh');
});

// ---- manifest ----
test('manifest: one shortcut, Start reading, with a 192 px icon that exists', () => {
  const m = JSON.parse(fs.readFileSync('manifest.webmanifest', 'utf8'));
  assert.deepEqual(m.shortcuts, [{ name: 'Start reading', url: './?go=read', icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }] }]);
  assert.ok(fs.existsSync(m.shortcuts[0].icons[0].src)); assert.ok(m.share_target);
});
