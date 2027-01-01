// 2.14: notifications in the app: the setting, what is told to the reminder service and when, the card on Settings, sw.js.
// The whole page runs on a tiny DOM with a made-up clock, phone and library, and its requests go through the real service code
// (reminder-worker/worker.js) with a made-up store, so both sides are proven to agree. Nothing here calls a real service.
const { test, before } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm'); const nodeCrypto = require('node:crypto');
const { loadCore } = require('./load-core');
const tinyDom = require('./tiny-dom');
const C = loadCore();
const html = fs.readFileSync('index.html', 'utf8'), swText = fs.readFileSync('sw.js', 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));   // vm objects have their own prototypes
const block = (id) => html.match(new RegExp('<script id="' + id + '">([\\s\\S]*?)</script>'))[1];
const script = (id, text) => new vm.Script(text || block(id), { filename: 'index.html#' + id });
const SCRIPTS = ['config', 'core', 'art', 'store', 'ui'].map((id) => script(id)), BOOT = script('boot');
const VER = /const PATCH_NOTES = \[\s*\{v:\d+, ver:'([^']+)'/.exec(html)[1];
const S1 = 1000, M = 60 * S1, H = 60 * M, D = 24 * H, NOW = Date.UTC(2026, 5, 15, 12), DAY = '2026-06-15';
const CODE = 'made-up-code-for-tests', URL_ = 'https://reminders.example', APP = 'https://cheungeric02.github.io';
let W;
before(async () => { W = await import('../reminder-worker/worker.js'); });

const bk = (id, o) => Object.assign({ id: id, title: 'Book ' + id, authors: ['Rowan Ash'], formats: ['kindle'], pageCount: 300, status: 'reading', currentPos: 40,
  createdAt: NOW - 90 * D, updatedAt: NOW - 9 * D, lastReadAt: NOW - 5 * D, reads: [{ readId: 'r' + id, start: NOW - 20 * D, status: 'reading' }] }, o || {});
const want = (id, date, o) => bk(id, Object.assign({ status: 'want', reads: [], currentPos: 0, lastReadAt: 0, publishedDate: date }, o));
const ses = (id, start, o) => Object.assign({ id: id, bookId: 'a', readId: 'ra', start: start, end: start + 20 * M, durationMs: 20 * M, source: 'timer' }, o || {});
const run = (id, start, o) => Object.assign({ bookId: id, readId: 'r' + id, start: start, pauses: [], running: true }, o || {});
const ON = { read: true, time: '20:00', release: false, code: CODE };

// The service: its real code, a made-up store and push service. now: a function giving the time.
async function service(now) {
  const kv = new Map(), s = { kv: kv, code: CODE, pushes: [], answer: 201, memory: { testAt: 0 } };
  const env = { get SETUP_CODE() { return s.code; }, KV: {
    get: async (k) => (kv.has(k) ? kv.get(k) : null), put: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); },
    list: async (o) => ({ keys: [...kv.keys()].filter((k) => k.startsWith(o.prefix)).sort().map((name) => ({ name })) }) } };
  const deps = (at) => ({ now: at, sleep: async () => {}, memory: s.memory, fetch: async (url) => { s.pushes.push(url); return new Response(null, { status: s.answer }); } });
  await W.tick(env, deps(() => now() - H));   // the first run makes the key
  s.tick = () => W.tick(env, deps(now));
  s.handle = (req) => W.handle(req, env, deps(now));
  s.json = (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null);
  s.subs = () => [...kv.keys()].filter((k) => k.startsWith('sub:')).map((k) => k.slice(4));
  return s;
}

// o: books, sessions, opens, notify (the setting), settings, offline, answer (to "allow notifications?"), may (allowed already?), disk (more
// of this device's storage), sub (this device has an address: true, or 'old' = made for another key), svc (share a service with another
// device), url '' (as shipped), slide (how long a sheet takes to slide away), none (a browser without notifications), computer, server (the server has confirmed nothing yet).
async function launch(o) {
  o = o || {};
  const dom = tinyDom(), t = { now: NOW, timers: [], logs: [], errors: [], disk: o.disk || {}, calls: [], asked: 0, open: 0, tapAt: -Infinity, down: false, sure: true, confirms: 0, gone: 0, posted: [] };
  const El = Object.getPrototypeOf(dom.root), one = El.querySelectorAll;
  El.querySelectorAll = function (sel) { const out = new Set(); sel.split(/,(?![^[]*\])/).forEach((s) => one.call(this, s.trim()).forEach((e) => out.add(e))); return [...out]; };
  El.closest = function (sel) { const hits = new Set(dom.root.querySelectorAll(sel)); for (let n = this; n; n = n.parent) if (hits.has(n)) return n; return null; };
  Object.assign(El, { addEventListener() {}, matches() { return false; }, getClientRects() { return [1]; }, removeAttribute(k) { delete this.attrs[k]; }, hasAttribute(k) { return k in this.attrs; } });
  Object.defineProperty(El, 'style', { get() { return { setProperty() {}, removeProperty() {} }; } });
  dom.root.innerHTML = '<nav id="nav"></nav><main id="app"></main><div id="sheet"></div><div id="toast" class="toast"></div>';
  const put = (k, v) => { if (!(('booknook-test:' + k) in t.disk)) t.disk['booknook-test:' + k] = JSON.stringify(v); };
  const byId = (list, k) => Object.fromEntries((list || []).map((d) => [d[k], d]));
  put('books', byId(o.books, 'id')); put('sessions', byId(o.sessions, 'id')); put('openSessions', byId(o.opens, 'bookId'));
  put('settings', Object.assign({}, o.settings, o.notify ? { notify: o.notify } : null));
  t.disk['booknook:lastSeenVer'] = VER; t.disk['booknook:lastSnapshotDay'] = DAY;
  const on = { win: {}, doc: {}, sw: {} }, past = { list: [null], at: 0 };
  const listen = (map) => (n, f) => { (map[n] = map[n] || []).push(f); };
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(t.now); } static now() { return t.now; } }
  const doc = t.doc = Object.assign(dom.document, { addEventListener: listen(on.doc), removeEventListener() {}, documentElement: { setAttribute() {}, removeAttribute() {}, clientWidth: 400, style: { setProperty() {} } }, visibilityState: 'visible', hasFocus: () => true, createElement: () => { throw new Error('not here'); } });
  const late = (f, ms) => { const q = { f: f, at: t.now + (ms || 0) }; t.timers.push(q); return q; };
  const every = (f, ms) => { const q = { f: f, at: t.now + ms, every: ms }; t.timers.push(q); return q; };
  const drop = (q) => { t.timers = t.timers.filter((x) => x !== q); };
  const svc = t.svc = o.svc || await service(() => t.now);
  // the phone: an address is a real key pair, as the service checks it
  let n = 0;
  const address = (key) => {
    const ecdh = nodeCrypto.createECDH('prime256v1'); ecdh.generateKeys();
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/made-up-' + nodeCrypto.randomUUID(), options: { applicationServerKey: Uint8Array.from(key).buffer },
      toJSON: () => ({ endpoint: sub.endpoint, expirationTime: null, keys: { p256dh: ecdh.getPublicKey('base64url'), auth: nodeCrypto.randomBytes(16).toString('base64url') } }),
      unsubscribe: async () => { if (t.stuck) throw new Error('stuck'); if (t.sub === sub) t.sub = null; t.gone++; return true; } };
    return sub;
  };
  const serverKey = Buffer.from(svc.json('vapid').pub, 'base64url');
  t.sub = !o.sub ? null : address(o.sub === 'old' ? nodeCrypto.randomBytes(65) : serverKey);
  if (o.sub && !t.disk['booknook-test:push']) t.disk['booknook-test:push'] = JSON.stringify({ id: 'this-phone', on: true, ok: true, ep: t.sub.endpoint });
  const box = { getSubscription: async () => t.sub, subscribe: async (x) => { assert.equal(x.userVisibleOnly, true); if (t.noAddress) throw new Error('push service error'); if (t.onSubscribe) t.onSubscribe(); n++; t.sub = address(x.applicationServerKey); return t.sub; } };
  t.made = () => n;
  const reg = { pushManager: box, addEventListener() {}, waiting: null };
  const Notice = t.notice = { permission: o.may || 'default', requestPermission: () => {
    t.asked++; assert.ok(t.now - t.tapAt < 5 * S1, 'asked in a tap');
    return o.answer === 'never' ? new Promise((r) => { t.allow = (v) => { Notice.permission = v; r(v); }; }) : Promise.resolve(Notice.permission = o.answer || 'granted');
  } };
  const nav = { onLine: !o.offline, userAgent: o.computer ? 'Mozilla/5.0 (Windows NT 10.0)' : 'Mozilla/5.0 (Linux; Android 15) Mobile', userActivation: { get isActive() { return t.now - t.tapAt < 5 * S1; } },
    serviceWorker: { ready: Promise.resolve(reg), register: async () => reg, controller: { postMessage: (m) => t.posted.push(plain(m)) }, addEventListener: listen(on.sw) } };
  // Requests go to the real service. t.down: it can't be reached; t.reply: another answer; t.slow: how long it takes.
  const net = async (url, init) => {
    const call = { m: init.method, path: url.replace(URL_, ''), body: init.body ? JSON.parse(init.body) : null, auth: (init.headers || {}).Authorization, init: init, at: t.now };
    t.calls.push(call); assert.ok(url.startsWith(URL_ + '/'), url);
    if (t.slow) await new Promise((r) => late(r, t.slow));
    t.open++;
    try {
      if (!nav.onLine || t.down) throw new TypeError('Failed to fetch ' + url + ' ' + call.auth);   // a browser's own error may say too much
      const other = t.reply && t.reply(call); if (other) return new Response(JSON.stringify(other[1]), { status: other[0] });
      const res = await svc.handle(new Request(url, { method: init.method, headers: Object.assign({ Origin: APP }, init.headers), body: init.body }));
      call.status = res.status; return res;
    } finally { t.open--; }
  };
  const log = (...a) => { t.logs.push(a.map((x) => (x && x.stack) || String(x)).join(' ')); };
  const ctx = vm.createContext({
    console: { error: (...a) => { t.errors.push(a); log(...a); }, warn: log, log: log }, document: doc, URLSearchParams, URL, AbortController, Date: FakeDate, CSS: { escape: (v) => v }, Node: {}, Event: class {}, atob, crypto: globalThis.crypto,
    location: { search: '?db=off' + (o.search || ''), pathname: '/booknook/', hash: '', protocol: 'https:', origin: APP }, navigator: nav, innerHeight: 800, innerWidth: 400, scrollY: 0, scrollTo() {},
    getComputedStyle: () => ({ getPropertyValue: () => o.slide || '0ms' }), matchMedia: () => ({ matches: false, addEventListener() {} }), fetch: net,
    localStorage: { getItem: (k) => (k in t.disk ? t.disk[k] : null), setItem: (k, v) => { if (t.full && k === t.full) throw new Error('full'); t.disk[k] = String(v); }, removeItem: (k) => { delete t.disk[k]; } },
    setTimeout: late, clearTimeout: drop, setInterval: every, clearInterval: drop, addEventListener: listen(on.win), removeEventListener: (k, f) => { on.win[k] = (on.win[k] || []).filter((x) => x !== f); },
    history: {
      get state() { return past.list[past.at]; },
      pushState: (s) => { past.list = past.list.slice(0, past.at + 1).concat(plain(s)); past.at++; }, replaceState: (s) => { past.list[past.at] = s && plain(s); },
      back: () => { late(() => { if (past.at) { past.at--; (on.win.popstate || []).slice().forEach((f) => f({ state: past.list[past.at] })); } }); }
    }
  });
  if (!o.none) { ctx.Notification = Notice; ctx.PushManager = function () {}; }
  ctx.window = ctx;
  (o.config ? [script('config', o.config(block('config')))].concat(SCRIPTS.slice(1)) : SCRIPTS).forEach((s) => s.runInContext(ctx));
  t.js = (code) => vm.runInContext(code, ctx);
  if (o.url !== '') t.js('pushUrl = function () { return ' + JSON.stringify(URL_) + '; }');
  const store = t.js('Store'), fresh = [], real = Object.assign({}, store);
  if (o.server) {
    store.watch = (col, cb, bad, onFresh) => { if (onFresh) fresh.push(onFresh); return real.watch(col, cb); };
    store.watchSettings = (cb, onFresh) => { fresh.push(onFresh); return real.watchSettings(cb); };
  }
  store.confirmed = async () => { t.confirms++; if (t.onAsk) await t.onAsk(); return t.sure; };
  t.store = real;
  t.answer = async (skip) => { const f = skip ? fresh.splice(0, fresh.length - skip) : fresh.splice(0); f.forEach((g) => g()); await t.tick(2 * S1); };
  t.settle = async () => { for (let i = 0; i < 6 || t.open; i++) await new Promise((r) => setImmediate(r)); };
  // Lets this much time pass, running what falls due in order.
  t.tick = async (ms) => {
    const end = t.now + ms;
    await t.settle();
    for (let i = 0; i < 20000; i++) {
      const q = t.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!q) break;
      t.now = Math.max(t.now, q.at);
      if (q.every) q.at += q.every; else drop(q);
      q.f(); await t.settle();
    }
    t.now = end;
  };
  t.fire = async (where, name, e) => { (on[where][name] || []).slice().forEach((f) => f(e || {})); await t.tick(0); };
  t.tapNow = (sel) => { const el = doc.querySelector(sel); assert.ok(el, 'something to tap: ' + sel); t.tapAt = t.now; el.focus(); on.doc.click.slice().forEach((f) => f({ target: el })); };
  t.tap = async (sel) => { t.tapNow(sel); await t.tick(0); };
  t.show = async (state) => { doc.visibilityState = state; await t.fire('doc', 'visibilitychange'); };
  t.online = async (yes) => { nav.onLine = yes; await t.fire('win', yes ? 'online' : 'offline'); };
  t.settings = async () => { t.js("go({ name: 'settings' })"); await t.tick(0); };
  t.type = (v) => { doc.querySelector('#push-code').value = v; };
  t.code = async (v) => { t.type(v); await t.tap('#push-code-go'); };
  t.card = () => { const c = doc.querySelectorAll('#app .card').find((x) => /^Notifications/.test(x.textContent)); return c ? c.textContent : ''; };
  t.line = () => { const l = doc.querySelector('#push-line'); return l ? l.textContent : null; };
  t.btns = () => doc.querySelectorAll('#app .card').filter((x) => /^Notifications/.test(x.textContent))[0].querySelectorAll('.btn').map((b) => b.textContent);
  t.on = (k) => doc.querySelector('[data-focus-key="set-notify-' + k + '"]').getAttribute('aria-checked') === 'true';
  t.toast = () => { const x = doc.querySelector('#toast'); return x.classList.contains('show') ? x.textContent : ''; };
  t.sheet = () => (doc.querySelector('#sheet').classList.contains('open') ? doc.querySelector('#sheet').textContent : '');
  t.saved = () => plain(C.normalizeSettings(JSON.parse(t.disk['booknook-test:settings'])).notify);
  t.dev = () => JSON.parse(t.disk['booknook-test:push'] || 'null');
  t.sent = () => t.calls.map((c) => c.m + ' ' + c.path);
  t.states = () => t.calls.filter((c) => c.path === '/state').map((c) => c.body);
  t.clear = () => { t.calls.length = 0; t.logs.length = 0; };
  t.quiet = () => {   // the code and the addresses are in no log, message or web address
    const said = t.logs.join('\n') + t.toast() + t.doc.querySelector('#app').innerHTML + t.calls.map((c) => c.path).join(' ');
    assert.doesNotMatch(said, new RegExp(CODE + '|fcm\\.googleapis|Bearer')); assert.ok(t.calls.every((c) => (c.path === '/key' ? !c.auth : /^Bearer ./.test(c.auth))));
  };
  BOOT.runInContext(ctx);
  await t.tick(o.wait === undefined ? 3 * S1 : o.wait);
  assert.deepEqual(t.errors, []);
  return t;
}
const TOGGLE = '[data-focus-key="set-notify-read"]', RELEASE = '[data-focus-key="set-notify-release"]';
const act = (a) => '#app [data-act="' + a + '"]';

// ---- the setting ----
test('settings.notify: off at 20:00 to start with; odd values fall back', () => {
  assert.deepEqual(plain(C.normalizeSettings({}).notify), { read: false, time: '20:00', release: false, code: '' });
  assert.deepEqual(plain(C.normalizeSettings({ notify: { read: true, time: '07:05', release: true, code: 'x', more: 1 } }).notify), { read: true, time: '07:05', release: true, code: 'x' });
  for (const time of ['24:00', '7:05', '20:60', '20:00:00', 5, null]) assert.equal(C.normalizeSettings({ notify: { time: time } }).notify.time, '20:00');
  assert.equal(C.normalizeSettings({ notify: { read: 'yes', code: 7 } }).notify.read, false); assert.equal(C.normalizeSettings({ notify: [] }).notify.code, '');
});
test('the setup code is in no download and no backup; a restore keeps notifications as they are', () => {
  const state = { books: [bk('a')], settings: { notify: { read: true, time: '21:00', release: true, code: CODE } } }, text = C.exportJSON(state, NOW);
  assert.ok(!text.includes(CODE)); assert.ok(!('code' in JSON.parse(text).settings.notify)); assert.equal(state.settings.notify.code, CODE);
  assert.ok(C.makeBackup(DAY, state, NOW).parts.every((p) => !p.doc.part.includes(CODE)));
  const now = { read: false, time: '19:30', release: true, code: 'the-new-one' };
  const old = C.importJSON(text); assert.equal(old.settings.notify.code, '');
  assert.deepEqual(plain(C.restorePlan({ settings: { notify: now } }, old).settings.notify), now);
});

// ---- what the service is told ----
const tell = (o, now) => plain(C.notifyState(o, now === undefined ? NOW : now));
test('notifyState: what counts as reading today', () => {
  const read = (o, now) => { const s = tell(o, now); return [s.readToday, s.certain]; };
  assert.deepEqual(tell({}), { day: DAY, readToday: false, certain: false, releases: [] });
  assert.deepEqual(read({ sessions: [ses('s', NOW - H)] }), [true, true]);
  assert.deepEqual(read({ sessions: [ses('s', NOW - H, { source: 'tick', durationMs: 0 })] }), [true, true], '"I read today"');
  assert.deepEqual(read({ sessions: [ses('s', NOW - D), ses('t', NOW - H, { needsReview: true })] }), [false, false]);
  assert.deepEqual(read({ opens: [run('a', NOW - H)] }), [true, true]);
  assert.deepEqual(read({ opens: [run('a', NOW - 30 * H)] }), [true, false], 'a timer from yesterday may have been stopped elsewhere');
  assert.deepEqual(read({ opens: [run('a', NOW - H, { running: false, pauses: [{ from: NOW - M, to: null }] })] }), [false, false], 'a paused timer');
});
test('notifyState: the reading day follows dayEndsHour, release dates the calendar', () => {
  const late = Date.UTC(2026, 5, 16, 1, 30), o = { settings: { dayEndsHour: 3 }, sessions: [ses('s', NOW)], books: [want('w', DAY), want('x', '2026-06-16')] };
  assert.deepEqual(tell(o, late), { day: DAY, readToday: true, certain: true, releases: ['2026-06-16'] });
  assert.deepEqual(tell(o, late + 2 * H), { day: '2026-06-16', readToday: false, certain: false, releases: ['2026-06-16'] });
});
test('notifyState: exact dates of want books from today on, each once, in order, at most 100', () => {
  const books = [want('a', '2026-09-01'), want('b', 'Jun 15, 2026'), want('c', '2026-09-01', { pinned: true }), want('d', '2026-06-14'), want('e', '2026-10'), want('f', '2027'), want('g', ''), want('h', 'soon'), bk('i', { publishedDate: '2026-08-01' })];
  assert.deepEqual(tell({ books: books }).releases, [DAY, '2026-09-01']);
  const many = Array.from({ length: 130 }, (_, i) => want('m' + i, new Date(NOW + (130 - i) * D).toISOString().slice(0, 10)));
  const r = tell({ books: many }).releases; assert.equal(r.length, 100); assert.equal(r[0], '2026-06-16'); assert.deepEqual(r, r.slice().sort());
});

// ---- when there are no notifications ----
test('as shipped there is no service: no card, no request, no timer', async () => {
  assert.ok(html.includes("const BN_PUSH_URL = 'https://booknook-reminders.cheungeric02.workers.dev';")); assert.match(html, /const BN_PUSH_TRIAL = false;/);
  const t = await launch({ url: '', notify: ON, books: [bk('a')], sub: true, may: 'granted' });
  await t.settings(); assert.equal(t.card(), ''); await t.show('hidden'); await t.show('visible'); await t.tick(2 * D);
  assert.deepEqual(t.calls, []); assert.equal(t.js('PUSH.timer'), null); assert.equal(t.js('PUSH.clock'), null);
});
test('pushUrl: needs an address, and in test mode the trial switch too', async () => {
  const at = async (url, trial, db) => (await launch({ url: '', config: (c) => {
    c = c.replace("const BN_PUSH_URL = 'https://booknook-reminders.cheungeric02.workers.dev';", "const BN_PUSH_URL = '" + url + "';").replace('const BN_PUSH_TRIAL = false;', 'const BN_PUSH_TRIAL = ' + trial + ';');
    return db ? c.replace(/const TEST_MODE = [^\n]*/, 'const TEST_MODE = false;') : c;
  }, wait: 0 }).catch((e) => ({ js: () => { throw e; } }))).js('pushUrl()');
  assert.equal(await at(URL_ + '/', 'true'), URL_); assert.equal(await at(URL_, 'false'), ''); assert.equal(await at('', 'true'), '');
  const live = vm.createContext({}); vm.runInContext("const BN_PUSH_URL = 'https://x.example', BN_PUSH_TRIAL = false, TEST_MODE = false;" + /function pushUrl\(\) \{[^\n]*/.exec(html)[0], live);
  assert.equal(vm.runInContext('pushUrl()', live), 'https://x.example');
});

// ---- the card ----
test('the card comes right after Reading, with both switches off', async () => {
  const t = await launch({ books: [bk('a')] }); await t.settings();
  assert.deepEqual(t.doc.querySelectorAll('#app h3').map((h) => h.textContent).slice(0, 3), ['Reading', 'Notifications', 'Your library']);
  assert.equal(t.card(), 'NotificationsRemind me to readOnly on days you haven\'t read yet.Tell me when a book comes outAt 9 a.m. on release day, for books in Coming soon with an exact date.');
  assert.deepEqual([t.on('read'), t.on('release'), t.line()], [false, false, null]); assert.equal(t.doc.querySelector('#set-ntime'), null);
  const sw = t.doc.querySelector(TOGGLE); assert.equal(t.doc.getElementById(sw.getAttribute('aria-labelledby')).textContent, 'Remind me to read');
  await t.tick(D); assert.deepEqual(t.calls, [], 'nobody is told anything');
});
test('turning it on the first time: the code, then the question, then everything is in place', async () => {
  const t = await launch({ books: [bk('a'), want('w', '2026-09-01')] }); await t.settings();
  await t.tap(TOGGLE);
  assert.match(t.sheet(), /^Setup codeEric has this code\. You only enter it once\.CancelSave$/); assert.equal(t.on('read'), true, 'on while she types'); assert.equal(t.saved().read, false);
  const box = t.doc.querySelector('#push-code');
  assert.deepEqual(['type', 'autocomplete', 'autocapitalize', 'spellcheck', 'aria-label'].map((k) => box.getAttribute(k)), ['text', 'off', 'off', 'false', 'Setup code']); assert.equal(t.doc.activeElement, box);
  await t.code('  '); assert.match(t.sheet(), /Type the code first\./); assert.deepEqual(t.calls, []);
  await t.code('not-the-code'); assert.match(t.sheet(), /That code isn't right\. Check it and try again\./); assert.equal(t.asked, 0); assert.equal(t.saved().code, ''); assert.equal(t.dev(), null);
  await t.store.set('books', 'z', want('z', '2026-10-01')); await t.tick(S1);
  assert.equal(t.doc.querySelector('#push-code').value, 'not-the-code', 'a sync leaves the sheet alone'); assert.match(t.sheet(), /isn't right/);
  await t.code(' ' + CODE + ' ');
  assert.equal(t.sheet(), ''); assert.equal(t.asked, 1); assert.deepEqual(t.saved(), ON);
  assert.equal(t.line(), 'Getting notifications.'); assert.deepEqual(t.btns(), ['Send a test', 'Turn off here']); assert.equal(t.doc.querySelector('#set-ntime').getAttribute('value'), '20:00');
  await t.tick(3 * S1);
  assert.deepEqual(t.svc.subs(), [t.dev().id]); assert.equal(t.svc.json('sub:' + t.dev().id).endpoint, t.sub.endpoint);
  assert.deepEqual(t.svc.json('prefs'), { read: true, time: '20:00', release: false, tz: 'UTC', dayEndsHour: 0 });
  assert.deepEqual([t.svc.json('read').day, t.svc.json('read').done, t.svc.json('releases')], [DAY, false, ['2026-09-01', '2026-10-01']]);
  assert.ok(t.calls.every((c) => c.status === 200 || c.auth === 'Bearer not-the-code')); assert.doesNotMatch(JSON.stringify(t.calls.map((c) => c.body)), /Book |Rowan|title/);
  t.quiet(); assert.deepEqual(t.errors, []);
});
test('Cancel, or Back, puts the switch back off and tells nobody', async () => {
  for (const close of [(t) => t.tap('#sheet [data-act="confirm-no"]'), async (t) => { t.js('history.back()'); await t.tick(0); }]) {
    const t = await launch(); await t.settings(); await t.tap(RELEASE); assert.equal(t.on('release'), true);
    await close(t); await t.tick(3 * S1);
    assert.deepEqual([t.sheet(), t.on('release'), t.saved().release, t.saved().code, t.asked], ['', false, false, '', 0]); assert.deepEqual(t.calls, []);
    await t.tap(RELEASE); assert.match(t.sheet(), /Setup code/, 'and it can be tapped again');
  }
});
test('closing the sheet while the code is being checked changes nothing', async () => {
  const t = await launch(); await t.settings(); await t.tap(TOGGLE);
  t.slow = 2 * S1; t.type(CODE); t.tapNow('#push-code-go'); t.tapNow('#push-code-go'); await t.tick(S1); assert.equal(t.calls.length, 1, 'two taps, one check');
  await t.tap('#sheet [data-act="confirm-no"]'); await t.tick(5 * S1);
  assert.deepEqual([t.on('read'), t.saved().code, t.asked, t.calls.length], [false, '', 0, 1]); assert.deepEqual(t.svc.subs(), []);
});
test('a slow answer about the code: the tap is too long ago, so the card\'s button asks', async () => {
  const t = await launch(); await t.settings(); await t.tap(TOGGLE);
  t.slow = 7 * S1; t.type(CODE); t.tapNow('#push-code-go'); await t.tick(8 * S1); t.slow = 0;
  assert.deepEqual([t.asked, t.on('read'), t.line()], [0, true, 'Not getting notifications here.']); assert.deepEqual(t.btns(), ['Turn on here']);
  await t.tap(act('push-on')); assert.equal(t.asked, 1); assert.equal(t.line(), 'Getting notifications.');
  assert.equal(t.doc.activeElement.getAttribute('data-act'), 'push-test', 'the focus goes to what took its place');
});
test('the code can\'t be checked: a plain message, and the typed code stays', async () => {
  const t = await launch(); await t.settings(); await t.tap(TOGGLE);
  t.down = true; await t.code(CODE); assert.match(t.sheet(), /That didn't work\. Try again in a few minutes\./);
  await t.online(false); await t.code(CODE); assert.match(t.sheet(), /No connection\. Try again when you're online\./);
  t.down = false; await t.online(true); t.svc.code = ''; await t.code(CODE); assert.match(t.sheet(), /Notifications aren't ready yet\. Try again in a few minutes\./);
  assert.equal(t.doc.querySelector('#push-code').value, CODE); t.svc.code = CODE; await t.tap('#push-code-go'); assert.equal(t.line(), 'Getting notifications.'); t.quiet();
});
test('a code that can\'t go into a request is just wrong; nothing is sent', async () => {
  const t = await launch(); await t.settings(); await t.tap(TOGGLE); await t.code('käse–😀'); assert.match(t.sheet(), /isn't right/); assert.deepEqual(t.calls, []);
});
test('turning it on again later needs no code; the second switch changes nothing on this device', async () => {
  const t = await launch({ notify: Object.assign({}, ON, { read: false }) }); await t.settings();
  await t.tap(TOGGLE); assert.equal(t.sheet(), ''); assert.equal(t.asked, 1); assert.equal(t.line(), 'Getting notifications.');
  await t.tap(act('push-off')); assert.equal(t.line(), 'Not getting notifications here.'); assert.deepEqual([t.on('read'), t.saved().read], [true, true], 'the switches stay');
  await t.tap(RELEASE); assert.equal(t.line(), 'Not getting notifications here.'); assert.equal(t.saved().release, true); assert.equal(t.asked, 1);
});
test('she says no, or nothing', async () => {
  const no = await launch({ notify: Object.assign({}, ON, { read: false }), answer: 'denied' }); await no.settings(); await no.tap(TOGGLE);
  assert.equal(no.line(), 'Blocked for Book Nook. Allow notifications in your phone\'s settings: Apps → Book Nook → Notifications, then come back.'); assert.deepEqual(no.btns(), []); assert.equal(no.on('read'), true);
  no.notice.permission = 'granted'; await no.show('visible'); await no.tick(S1);
  assert.equal(no.line(), 'Getting notifications.', 'allowed in the phone\'s settings: enough'); assert.equal(no.asked, 1); assert.equal(no.svc.subs().length, 1);
  const pc = await launch({ notify: ON, may: 'denied', computer: true }); await pc.settings();
  assert.equal(pc.line(), 'Blocked in this browser. Allow notifications for this site in the browser\'s site settings, then come back.');
  pc.notice.permission = 'granted'; await pc.fire('win', 'focus'); assert.equal(pc.line(), 'Not getting notifications here.', 'she never asked for them on this one');
  const shut = await launch({ notify: Object.assign({}, ON, { read: false }), answer: 'default' }); await shut.settings(); await shut.tap(TOGGLE);
  assert.equal(shut.line(), 'Not getting notifications here.'); await shut.tick(D); assert.equal(shut.asked, 1);
});
test('a browser that refuses to ask at all: the buttons come back', async () => {
  const t = await launch({ notify: ON }); await t.settings(); t.notice.requestPermission = () => { throw new TypeError('no'); };
  await t.tap(act('push-on')); await t.tick(S1); assert.equal(t.line(), 'Not getting notifications here.'); assert.ok(!t.doc.querySelector(act('push-on')).disabled);
  t.notice.permission = 'granted'; await t.tap(act('push-on')); assert.equal(t.line(), 'Getting notifications.');
});
test('a question left open doesn\'t hold up the card; a late yes still counts', async () => {
  const t = await launch({ notify: Object.assign({}, ON, { read: false }), answer: 'never' }); await t.settings(); await t.tap(TOGGLE);
  assert.ok(t.doc.querySelector(act('push-on')).disabled); await t.tick(30 * S1); assert.ok(!t.doc.querySelector(act('push-on')).disabled);
  t.allow('granted'); await t.tick(S1); assert.equal(t.line(), 'Getting notifications.');
});
test('a browser without notifications says so, and still reports reading', async () => {
  const t = await launch({ notify: ON, none: true, sessions: [ses('s', NOW - H)] }); await t.settings();
  assert.equal(t.line(), 'This browser can\'t show notifications.'); assert.deepEqual(t.btns(), []); assert.equal(t.svc.json('read').done, true);
  const odd = await launch({ notify: ON }); await odd.settings(); odd.reply = (c) => (c.path === '/sub' ? [400, { error: 'bad-address' }] : null);
  await odd.tap(act('push-on')); assert.equal(odd.line(), 'This browser can\'t show notifications.', 'its push service is one that isn\'t used');
});
test('the service isn\'t ready, or there is no connection: [Try again], and later it comes right by itself', async () => {
  const t = await launch({ notify: ON }); await t.settings();
  t.reply = (c) => (c.path === '/key' ? [503, { error: 'getting-ready' }] : null); await t.tap(act('push-on'));
  assert.equal(t.line(), 'Notifications aren\'t ready yet. Try again in a few minutes.'); assert.deepEqual(t.btns(), ['Try again']);
  t.reply = null; t.down = true; await t.tap(act('push-on')); assert.equal(t.line(), 'That didn\'t work. Try again in a few minutes.');
  await t.online(false); await t.tap(act('push-on')); assert.equal(t.line(), 'No connection. Try again when you\'re online.');
  t.down = false; await t.online(true); await t.tick(S1); assert.equal(t.line(), 'Getting notifications.'); assert.equal(t.asked, 1); assert.equal(t.toast(), '');
  const many = await launch({ notify: ON }); await many.settings(); many.reply = (c) => (c.path === '/sub' ? [409, { error: 'too-many-devices' }] : null);
  await many.tap(act('push-on')); assert.match(many.line(), /^Too many devices/); assert.deepEqual(many.btns(), ['Try again']);
  const none = await launch({ notify: ON }); await none.settings(); none.noAddress = true; await none.tap(act('push-on')); assert.deepEqual(none.btns(), ['Try again']); assert.deepEqual(none.svc.subs(), []);
});
test('the wrong code: said on the card, not tried again until it changes', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted' }); await t.settings(); assert.equal(t.line(), 'Getting notifications.');
  t.svc.code = 'a-newer-made-up-code'; await t.store.set('sessions', 's', ses('s', NOW - H)); await t.tick(3 * S1);
  assert.equal(t.line(), 'The setup code isn\'t right.'); assert.deepEqual(t.btns(), ['Enter code']); assert.equal(t.toast(), '');
  t.clear(); await t.store.remove('sessions', 's'); await t.show('visible'); await t.tick(D); assert.deepEqual(t.calls, []);
  await t.tap(act('push-code')); assert.match(t.sheet(), /Setup code/); await t.code('a-newer-made-up-code');
  assert.deepEqual([t.line(), t.saved().code, t.saved().read], ['Getting notifications.', 'a-newer-made-up-code', true]); await t.tick(3 * S1); assert.equal(t.svc.json('read').done, false);
  const other = await launch({ notify: ON }); other.svc.code = 'changed-too'; await other.store.set('sessions', 's', ses('s', NOW - H)); await other.tick(3 * S1); await other.settings();
  assert.deepEqual(other.btns(), ['Enter code']); await other.store.mergeSetting('notify', 'code', 'changed-too'); await other.tick(3 * S1);
  assert.equal(other.line(), 'Not getting notifications here.', 'typed on another device'); assert.equal(other.svc.json('read').done, true);
});
test('switches on but no code: it asks for one', async () => {
  const t = await launch({ notify: Object.assign({}, ON, { code: '' }) }); await t.settings(); assert.equal(t.line(), 'The setup code is missing.'); assert.deepEqual(t.btns(), ['Enter code']); assert.deepEqual(t.calls, []);
  await t.tap(act('push-code')); await t.code(CODE); assert.equal(t.line(), 'Not getting notifications here.'); assert.equal(t.asked, 0);
});
test('Send a test', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted' }); await t.settings();
  t.tapNow(act('push-test')); t.tapNow(act('push-test')); await t.tick(0);
  assert.equal(t.svc.pushes.length, 1); assert.equal(t.svc.pushes[0], t.sub.endpoint); assert.equal(t.toast(), 'Sent. It should show up in a moment.'); assert.equal(t.doc.activeElement.getAttribute('data-act'), 'push-test');
  await t.tap(act('push-test')); assert.equal(t.toast(), 'Wait a few seconds, then try again.');
  await t.tick(11 * S1); t.svc.answer = 500; await t.tap(act('push-test')); assert.equal(t.toast(), 'That didn\'t work. Try again in a few minutes.');
  await t.tick(11 * S1); t.svc.answer = 410; const old = t.sub.endpoint; await t.tap(act('push-test'));   // the address is dead: a new one
  assert.equal(t.toast(), 'It\'s set up again here. Send another test in a few seconds.'); assert.notEqual(t.sub.endpoint, old); assert.equal(t.svc.json('sub:this-phone').endpoint, t.sub.endpoint);
  await t.tick(11 * S1); t.svc.answer = 201; await t.tap(act('push-test')); assert.equal(t.svc.pushes.at(-1), t.sub.endpoint); assert.equal(t.asked, 0); t.quiet();
});
test('Turn off here: this device only, offline too', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted' }); await t.settings(); assert.deepEqual(t.svc.subs(), ['this-phone']);
  await t.tap(act('push-off')); assert.deepEqual([t.svc.subs(), t.sub, t.line(), t.on('read')], [[], null, 'Not getting notifications here.', true]); assert.equal(t.doc.activeElement.getAttribute('data-act'), 'push-on');
  await t.tick(D); assert.equal(t.made(), 0, 'it isn\'t turned on again by itself');
  const off = await launch({ notify: ON, sub: true, may: 'granted' }); await off.settings(); await off.online(false); await off.tap(act('push-off')); assert.equal(off.line(), 'Not getting notifications here.'); assert.equal(off.sub, null);
  const bad = await launch({ notify: ON, sub: true, may: 'granted' }); await bad.settings(); bad.stuck = true; bad.down = true; await bad.tap(act('push-off')); assert.equal(bad.toast(), 'Couldn\'t turn them off here. Try again.'); assert.equal(bad.line(), 'Getting notifications.');
});
test('the time: saved when picked; an emptied one is ignored; no redraw while she is in the field', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted' }); await t.settings();
  const pick = async (v) => { const el = t.doc.querySelector('#set-ntime'); el.type = 'time'; el.value = v; el.focus(); await t.fire('doc', 'change', { target: el }); return el; };
  const el = await pick('21:15'); assert.equal(t.saved().time, '21:15'); assert.equal(t.doc.querySelector('#set-ntime'), el, 'the same field'); await t.tick(3 * S1);
  assert.deepEqual(t.states().at(-1), { prefs: { read: true, time: '21:15', release: false, tz: 'UTC', dayEndsHour: 0 } });
  await pick(''); assert.equal(t.saved().time, '21:15'); el.blur(); await t.fire('doc', 'focusout', { target: el }); await t.tick(0); assert.equal(t.doc.querySelector('#set-ntime').getAttribute('value'), '21:15');
  t.full = 'booknook-test:settings'; await pick('22:00'); await t.tick(0); assert.equal(t.toast(), 'Couldn\'t save. Try again.'); assert.equal(t.js('S.settings.notify.time'), '21:15'); assert.ok(!t.logs.join().includes(CODE));
});
test('a switch that can\'t be saved goes back', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted' }); await t.settings(); t.full = 'booknook-test:settings';
  await t.tap(TOGGLE); assert.equal(t.toast(), 'Couldn\'t save. Try again.'); assert.equal(t.on('read'), true); assert.equal(t.saved().read, true);
});

test('taps while something is going on: the switches work, the buttons wait', async () => {
  const t = await launch({ notify: Object.assign({}, ON, { read: false }) }); await t.settings(); t.slow = 2 * S1;
  t.tapNow(TOGGLE); await t.tick(S1); assert.ok(t.doc.querySelector(act('push-on')).disabled); await t.tap(RELEASE); assert.deepEqual([t.on('read'), t.on('release'), t.saved().release], [true, true, true]);
  await t.tick(10 * S1); assert.equal(t.line(), 'Getting notifications.'); assert.deepEqual([t.asked, t.made(), t.sent().filter((c) => c === 'PUT /sub').length], [1, 1, 1]);
  t.clear(); t.tapNow(act('push-test')); t.js("ACTIONS['push-off']()"); await t.tick(S1); assert.equal(t.doc.querySelector(act('push-test')).getAttribute('aria-busy'), 'true'); assert.ok(t.doc.querySelector(act('push-off')).disabled);
  await t.tick(5 * S1); assert.deepEqual(t.sent(), ['POST /test']); assert.equal(t.line(), 'Getting notifications.');
});
test('the focus stays on the switch while the card is drawn again', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted' }); await t.settings(); const key = () => t.doc.activeElement.getAttribute('data-focus-key');
  await t.tap(RELEASE); assert.equal(key(), 'set-notify-release'); t.js('requestRender()'); await t.tick(100); assert.equal(key(), 'set-notify-release', 'what was saved comes back from the store');
  const u = await launch(); await u.settings(); await u.tap(TOGGLE); await u.code(CODE); await u.tick(S1); assert.equal(u.doc.activeElement.getAttribute('data-focus-key'), 'set-notify-read', 'after the sheet too');
  // as on a real phone: the sheet slides away, the service takes a moment
  const v = await launch({ slide: '250ms' }); await v.settings(); await v.tick(S1); await v.tap(TOGGLE); v.slow = S1; v.type(CODE); v.tapNow('#push-code-go'); await v.tick(1400);
  assert.equal(v.sheet(), ''); assert.ok(v.doc.querySelector(act('push-on')).disabled); assert.equal(v.doc.activeElement.getAttribute('data-focus-key'), 'set-notify-read', 'while it is being set up');
  await v.tick(10 * S1); assert.equal(v.line(), 'Getting notifications.'); assert.equal(v.doc.activeElement.getAttribute('data-focus-key'), 'set-notify-read', 'and after');
  const w = await launch({ slide: '250ms', notify: Object.assign({}, ON, { code: '' }) }); await w.settings(); await w.tick(S1); await w.tap(act('push-code')); w.slow = S1; w.type(CODE); w.tapNow('#push-code-go'); await w.tick(5 * S1);
  assert.equal(w.doc.activeElement.getAttribute('data-act'), 'push-on', 'what took the place of [Enter code]');
});

// ---- what is sent, and when ----
test('reading is reported 2 s after it is saved, and undone when it is undone; nothing else is sent twice', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted', books: [bk('a')] });
  assert.deepEqual(t.states(), [{ read: { day: DAY, done: false }, releases: [], prefs: { read: true, time: '20:00', release: false, tz: 'UTC', dayEndsHour: 0 } }]); t.clear();
  await t.store.set('sessions', 's', ses('s', NOW)); await t.tick(1900); assert.deepEqual(t.calls, []); await t.tick(200); assert.deepEqual(t.states(), [{ read: { day: DAY, done: true } }]);
  await t.store.set('sessions', 's2', ses('s2', NOW)); await t.store.set('books', 'b', bk('b')); await t.show('visible'); await t.tick(H); assert.equal(t.calls.length, 1);
  await t.store.remove('sessions', 's'); await t.store.remove('sessions', 's2'); await t.tick(3 * S1); assert.deepEqual(t.states().at(-1), { read: { day: DAY, done: false } });
  await t.store.set('openSessions', 'a', run('a', t.now)); await t.tick(3 * S1); assert.equal(t.svc.json('read').done, true, 'a running timer counts');
  await t.store.set('books', 'w', want('w', '2026-07-01')); await t.tick(3 * S1); assert.deepEqual(t.states().at(-1), { releases: ['2026-07-01'] });
});
test('leaving the app right after reading: it is sent at once', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted' }); t.clear();
  await t.store.set('sessions', 's', ses('s', NOW)); await t.settle(); await t.show('hidden');
  assert.deepEqual(t.states(), [{ read: { day: DAY, done: true } }]); assert.equal(t.calls[0].init.keepalive, true); await t.show('hidden'); assert.equal(t.calls.length, 1);
});
test('old lists: "read today" goes at once, everything else waits for the server', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted', server: true, books: [want('w', '2026-07-01')] });
  await t.tick(M); assert.deepEqual(t.states(), []); assert.equal(t.confirms, 0);
  await t.answer(1); assert.deepEqual(t.states(), [], 'three of the four lists are not enough');
  await t.store.set('sessions', 's', ses('s', NOW - H)); await t.tick(3 * S1); assert.deepEqual(t.states(), [{ read: { day: DAY, done: true } }]);
  await t.answer(); assert.deepEqual(Object.keys(t.states()[1]).sort(), ['prefs', 'read', 'releases']); assert.equal(t.states()[1].read.done, true);
});
test('an old "not read yet" never covers another device\'s "read"', async () => {
  const phone = await launch({ notify: ON, sub: true, may: 'granted', sessions: [ses('s', NOW - H)] }); assert.equal(phone.svc.json('read').done, true);
  const pc = await launch({ notify: ON, computer: true, server: true, svc: phone.svc }); await pc.tick(M); assert.equal(pc.svc.json('read').done, true);
  // its lists were confirmed once, but it slept since: the server is asked again first, and what comes back counts
  pc.sure = false; await pc.answer(); await pc.tick(M); assert.ok(pc.confirms > 0); assert.equal(pc.svc.json('read').done, true); assert.deepEqual(pc.states(), []);
  pc.sure = true; pc.onAsk = () => pc.store.set('sessions', 's', ses('s', NOW - H)); await pc.show('visible'); await pc.tick(3 * S1);
  assert.equal(pc.states()[0].read.done, true); assert.equal(pc.svc.json('read').done, true);
});
test('a timer still running from an earlier day has to be checked first', async () => {
  const t = await launch({ notify: ON, server: true, books: [bk('a')], opens: [run('a', NOW - 5 * H)], settings: { timerAskHours: 23, timerAutoStopHours: 24 } }); assert.equal(t.states().length, 1);
  const u = await launch({ notify: ON, server: true, books: [bk('a')], opens: [run('a', NOW - 13 * H)], settings: { timerAskHours: 23, timerAutoStopHours: 24 } }); await u.tick(M); assert.deepEqual(u.states(), []);
  await u.store.remove('openSessions', 'a'); await u.answer(); assert.equal(u.states()[0].read.done, false);
});
test('offline: nothing is tried; back online it is sent once', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted' }); t.clear(); await t.online(false);
  await t.store.set('sessions', 's', ses('s', NOW)); await t.tick(H); await t.show('visible'); await t.tick(H); assert.deepEqual(t.calls, []);
  await t.online(true); assert.deepEqual(t.states(), [{ read: { day: DAY, done: true } }]); assert.equal(t.toast(), '');
});
test('a failed send is tried again on the next occasion only, without a message', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted' }); t.clear(); t.down = true;
  await t.store.set('sessions', 's', ses('s', NOW)); await t.tick(H); const n = t.calls.length; assert.equal(n, 1);
  await t.show('visible'); assert.equal(t.calls.length, n + 1); assert.equal(t.toast(), ''); assert.deepEqual(t.logs, ['Reminders: unreachable', 'Reminders: unreachable']);
  t.down = false; t.reply = () => [503, { error: 'busy' }]; await t.show('visible'); t.reply = null; await t.show('visible'); assert.equal(t.svc.json('read').done, true); t.quiet();
});
test('the reading day ends while the app stays open', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted', settings: { dayEndsHour: 3 }, sessions: [ses('s', NOW - H)] });
  assert.equal(t.states()[0].read.done, true); t.clear();
  await t.tick(14 * H + 30 * M); assert.deepEqual(t.states(), [], '2:30 at night is still today');
  await t.tick(H); assert.equal(t.states().length, 1); assert.deepEqual(t.states()[0].read, { day: '2026-06-16', done: false });
});
test('once a day everything is sent again', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted' }); t.svc.kv.delete('prefs'); t.clear();
  await t.tick(11 * H); assert.deepEqual(t.calls, []); await t.tick(2 * H); assert.deepEqual(t.states().map((b) => Object.keys(b).sort()), [['prefs', 'read', 'releases']]); assert.ok(t.svc.json('prefs').read);
  const again = await launch({ disk: Object.assign({}, t.disk) }); assert.deepEqual(again.states().map((b) => b.read.day), [DAY], 'and an unchanged launch sends nothing more');
  const same = await launch({ disk: Object.assign({}, again.disk), svc: again.svc, may: 'granted' }); assert.deepEqual(same.states(), []);
});
test('both switches off: said once, then silence', async () => {
  const t = await launch({ notify: Object.assign({}, ON, { release: true }), sub: true, may: 'granted' }); await t.settings(); t.clear();
  await t.tap(TOGGLE); await t.tap(RELEASE); await t.tick(3 * S1); assert.deepEqual(t.states(), [{ prefs: { read: false, time: '20:00', release: false, tz: 'UTC', dayEndsHour: 0 } }]); assert.equal(t.line(), null);
  await t.store.set('sessions', 's', ses('s', NOW)); await t.show('visible'); await t.tick(3 * D); assert.equal(t.calls.length, 1);
  const next = await launch({ disk: Object.assign({}, t.disk), svc: t.svc, may: 'granted' }); assert.deepEqual(next.calls, []);
  await t.tap(TOGGLE); await t.tick(3 * S1); assert.ok(t.svc.json('prefs').read); assert.equal(t.svc.json('read').day, '2026-06-18'); assert.equal(t.asked, 0);
});
test('a device without notifications reports reading and dates; the choices only if she changed them there', async () => {
  const t = await launch({ notify: ON, computer: true, books: [bk('a')], sessions: [ses('s', NOW - H)] });
  assert.deepEqual(t.states().at(-1), { read: { day: DAY, done: true }, releases: [] }); assert.equal(t.asked, 0); assert.ok(!t.sent().some((c) => /key|sub/.test(c)));
  await t.store.mergeSetting('notify', 'time', '19:00'); await t.tick(3 * S1); assert.equal(t.svc.json('prefs'), null, 'changed on another device: that one says so');
  await t.settings(); await t.tap(RELEASE); await t.tick(3 * S1); assert.deepEqual(t.states().at(-1), { prefs: { read: true, time: '19:00', release: true, tz: 'UTC', dayEndsHour: 0 } });
  await t.tick(D); assert.ok(!t.states().at(-1).prefs);
});

// ---- this device, when the app opens ----
test('a lost address, or one for another key, is replaced quietly', async () => {
  const lost = await launch({ notify: ON, may: 'granted', disk: { 'booknook-test:push': JSON.stringify({ id: 'this-phone', on: true, ok: true, ep: 'https://fcm.googleapis.com/gone' }) } });
  assert.equal(lost.made(), 1); assert.equal(lost.svc.json('sub:this-phone').endpoint, lost.sub.endpoint); assert.deepEqual([lost.asked, lost.toast()], [0, '']);
  const old = await launch({ notify: ON, may: 'granted', sub: 'old' }); assert.deepEqual([old.made(), old.gone], [1, 1]); assert.equal(old.svc.json('sub:this-phone').endpoint, old.sub.endpoint);
  const fine = await launch({ notify: ON, may: 'granted', sub: true }); assert.deepEqual([fine.made(), fine.gone], [0, 0]); assert.deepEqual(fine.sent().filter((c) => c !== 'PUT /state'), ['GET /key', 'PUT /sub']);
  fine.clear(); await fine.show('visible'); await fine.tick(H); assert.deepEqual(fine.calls, [], 'once per opening');
  const next = await launch({ disk: Object.assign({}, fine.disk), svc: fine.svc, may: 'granted' }); assert.equal(next.made(), 1);
});
test('nothing is asked or renewed without her: not allowed any more, never turned on, or both switches off', async () => {
  const no = await launch({ notify: ON, sub: true, may: 'default' }); await no.settings(); await no.tick(D); assert.deepEqual([no.asked, no.made(), no.line()], [0, 0, 'Not getting notifications here.']);
  const never = await launch({ notify: ON, may: 'granted' }); await never.tick(D); assert.equal(never.made(), 0);
  const off = await launch({ notify: Object.assign({}, ON, { read: false }), may: 'granted', sub: 'old' }); assert.ok(!off.sent().includes('GET /key')); assert.equal(off.gone, 0);
});
test('a full or blocked storage still works for as long as the app is open', async () => {
  const t = await launch({ notify: Object.assign({}, ON, { read: false }) }); t.full = 'booknook-test:push'; await t.settings(); await t.tap(TOGGLE); assert.equal(t.line(), 'Getting notifications.');
  await t.tick(3 * S1); t.clear(); await t.show('visible'); await t.tick(H); assert.deepEqual(t.calls, []);
});

// ---- signing out ----
test('signing out takes this device off, without waiting', async () => {
  const t = await launch({ notify: ON, sub: true, may: 'granted' }); assert.deepEqual(t.svc.subs(), ['this-phone']); t.clear();
  t.slow = 5 * S1; t.js("leaveLibrary('signin')"); assert.equal(t.js('S.user'), null); assert.equal(t.dev(), null); assert.equal(t.js('S.settings.notify.code'), '');
  t.slow = 0; await t.tick(10 * S1); assert.deepEqual(t.svc.subs(), []); assert.equal(t.sub, null); assert.deepEqual(t.sent(), ['DELETE /sub']);
  await t.tick(3 * D); assert.equal(t.calls.length, 1); t.quiet();
  const off = await launch({ notify: ON, sub: true, may: 'granted' }); await off.online(false); off.js("leaveLibrary('signin')"); await off.tick(S1); assert.deepEqual([off.sub, off.dev(), off.errors.length], [null, null, 0]);
  const never = await launch({ notify: ON }); never.clear(); never.js("leaveLibrary('signin')"); await never.tick(S1); assert.deepEqual(never.calls, []);
  const refused = await launch({ notify: ON, sub: true, may: 'granted' }); refused.js("leaveLibrary('denied')"); await refused.tick(S1); assert.deepEqual(refused.svc.subs(), ['this-phone'], 'refused by the library is not a sign-out');
});
test('signing out while it is being turned on leaves nothing behind', async () => {
  const t = await launch({ notify: Object.assign({}, ON, { read: false }) }); await t.settings(); t.slow = 3 * S1; t.tapNow(TOGGLE); await t.tick(S1);
  t.js("leaveLibrary('signin')"); t.slow = 0; await t.tick(20 * S1); assert.deepEqual([t.sub, t.dev(), t.svc.subs().length], [null, null, 0]); assert.equal(t.toast(), '');
  const u = await launch({ notify: Object.assign({}, ON, { read: false }) }); await u.settings(); u.onSubscribe = () => u.js("leaveLibrary('signin')"); await u.tap(TOGGLE); await u.tick(20 * S1);
  assert.deepEqual([u.sub, u.dev(), u.svc.subs().length, u.gone], [null, null, 0, 1], 'the address it was just given goes too');
});

// ---- both sides together ----
test('the whole way: every request is one the real service takes, and the reminder comes only without reading', async () => {
  const t = await launch({ books: [bk('a'), want('w', '2026-06-16')] }); await t.settings(); await t.tap(TOGGLE); await t.code(CODE); await t.tap(RELEASE); await t.tick(3 * S1);
  await t.tick(8 * H); await t.svc.tick(); assert.equal(t.svc.pushes.length, 1, '20:00, not read yet'); await t.tick(5 * M); await t.svc.tick(); assert.equal(t.svc.pushes.length, 1);
  await t.tick(13 * H); await t.svc.tick(); assert.equal(t.svc.json('sent:release').day, '2026-06-16'); assert.equal(t.svc.pushes.length, 2, '9:05 on release day');
  await t.store.set('sessions', 's', ses('s', t.now)); await t.tick(11 * H); await t.svc.tick(); assert.equal(t.svc.pushes.length, 2, 'she has read');
  await t.tick(D); await t.svc.tick(); assert.equal(t.svc.pushes.length, 3, 'the day after');
  await t.tap(act('push-test')); await t.tap(act('push-off')); await t.tap(TOGGLE); await t.tap(RELEASE); await t.tick(3 * S1);
  assert.deepEqual([...new Set(t.sent())].sort(), ['DELETE /sub', 'GET /key', 'POST /test', 'PUT /state', 'PUT /sub']); assert.deepEqual(t.calls.filter((c) => c.status !== 200).map((c) => c.path), []);
  assert.ok(t.calls.every((c) => c.init.cache === 'no-store' && c.init.credentials === 'omit' && c.init.redirect === 'error')); t.quiet();
});

// ---- a tapped notification while the app is open ----
test('the page listens while it loads, asks for a tap it missed, answers, and does each tap once', async () => {
  const t = await launch({ books: [bk('a'), want('w', '2026-09-01')] }); assert.deepEqual(t.posted, [{ type: 'GO_ANY' }]);
  const back = [], tap = (go, at) => t.fire('sw', 'message', { data: { type: 'GO', go: go, at: at }, source: { postMessage: (m) => back.push(plain(m)) } });
  await tap('timer', 1); assert.equal(t.js('route.name'), 'timer'); assert.equal(t.js('S.opens.length'), 0, 'opened, not started'); assert.deepEqual(back, [{ type: 'GO_DONE', at: 1 }]);
  t.js("go({ name: 'home' })"); await tap('timer', 1); assert.equal(t.js('route.name'), 'home'); await tap('soon', 2); assert.equal(t.js('route.name'), 'soon');
  await t.settings(); t.js("SET.d.goal = '30'"); await tap('timer', 3); assert.equal(t.js('route.name'), 'settings', 'unsaved: stays'); assert.equal(back.length, 4);
  await t.fire('sw', 'message', { data: null }); await t.fire('sw', 'message', { data: { type: 'OTHER' } }); assert.equal(back.length, 4);
});

// ---- sw.js ----
function worker(scope) {
  const w = { on: {}, shown: [], opened: [], clients: [], cached: [] };
  const self = { registration: { scope: scope || APP + '/booknook/', showNotification: async (title, o) => { w.shown.push(Object.assign({ title: title }, plain(o))); } }, addEventListener: (n, f) => { w.on[n] = f; }, skipWaiting: () => { w.skipped = true; },
    clients: { claim() {}, matchAll: async (o) => { assert.deepEqual(plain(o), { type: 'window', includeUncontrolled: true }); return w.clients; }, openWindow: async (u) => { w.opened.push(u); } } };
  vm.runInNewContext(swText, { self: self, URL, Date: { now: () => w.now }, Promise, fetch: async () => ({ ok: true, clone() { return this; } }), caches: { open: async () => ({ put: async () => {}, addAll: async (l) => { w.cached = plain(l); } }), keys: async () => [], match: async () => null } });
  w.now = NOW;
  w.fire = async (n, e) => { let p = null; w.on[n](Object.assign({ waitUntil: (x) => { p = x; } }, e)); await p; return p; };
  w.push = (data) => w.fire('push', { data: data });
  w.click = async (go) => { let closed = false; await w.fire('notificationclick', { notification: { data: go === undefined ? null : { go: go }, close: () => { closed = true; } } }); assert.ok(closed); };
  w.win = (url, o) => { const c = Object.assign({ url: url, focused: false, visibilityState: 'hidden', got: [], focus: async () => { c.up = (c.up || 0) + 1; return c; }, postMessage: (m) => c.got.push(plain(m)) }, o); w.clients.push(c); return c; };
  return w;
}
test('sw push: the three texts, and something is always shown', async () => {
  const w = worker(), says = (kind) => ({ json: () => ({ kind: kind }) });
  await w.push(says('read')); await w.push(says('release')); await w.push(says('test'));
  assert.deepEqual(w.shown.map((n) => [n.title, n.body, n.tag, n.data.go]), [['Time for a few pages?', 'Your book is waiting.', 'bn-read', 'timer'], ['A book you\'re waiting for is out today', 'Tap to see it in Coming soon.', 'bn-release', 'soon'],
    ['Notifications are working', 'This is what a Book Nook reminder looks like.', 'bn-test', '']]);
  assert.deepEqual([w.shown[0].icon, w.shown[0].badge, w.shown[0].renotify], [APP + '/booknook/icons/icon-192.png', APP + '/booknook/icons/badge-96.png', true]);
  for (const odd of [null, says('constructor'), says(undefined), { json: () => { throw new SyntaxError('no'); } }, { json: () => null }]) { await w.push(odd); assert.equal(w.shown.at(-1).title, 'Time for a few pages?'); assert.equal(w.shown.at(-1).tag, 'bn-read'); }
});
test('sw tap: an open Book Nook comes to the front and is told; otherwise one is opened', async () => {
  const w = worker(); await w.click('timer'); await w.click('soon'); await w.click(''); await w.click(); assert.deepEqual(w.opened, ['?go=timer', '?go=soon', '', ''].map((q) => APP + '/booknook/' + q));
  w.opened.length = 0; w.win(APP + '/basecamp/'); w.win(APP + '/booknook-trial/'); w.win('about:blank'); await w.click('timer'); assert.equal(w.opened.length, 1, 'other apps on the same site don\'t count');
  const a = w.win(APP + '/booknook/?db=off'), b = w.win(APP + '/booknook/index.html', { visibilityState: 'visible' }); w.opened.length = 0;
  await w.click('timer'); assert.deepEqual([w.opened.length, a.up, b.up, b.got], [0, undefined, 1, [{ type: 'GO', go: 'timer', at: NOW }]]);
  await w.click(''); assert.deepEqual([b.up, b.got.length], [2, 1], 'a test only brings it to the front');
  b.focus = async () => { throw new Error('no'); }; await w.click('soon'); assert.deepEqual(w.opened, [APP + '/booknook/?go=soon']); assert.equal(b.got.length, 1);
});
test('sw tap: a page that was only just starting gets it again when it asks', async () => {
  const w = worker(), page = w.win(APP + '/booknook/'), got = [], ask = (data) => w.fire('message', { data: data, source: { postMessage: (m) => got.push(plain(m)) } });
  await ask({ type: 'GO_ANY' }); assert.deepEqual(got, []);
  await w.click('soon'); await ask({ type: 'GO_ANY' }); assert.deepEqual(got, page.got); assert.equal(got.length, 1);
  await ask({ type: 'GO_DONE', at: 5 }); await ask({ type: 'GO_ANY' }); assert.equal(got.length, 2, 'that was another one');
  await ask({ type: 'GO_DONE', at: NOW }); await ask({ type: 'GO_ANY' }); assert.equal(got.length, 2);
  await w.click('timer'); w.now += 61 * S1; await ask({ type: 'GO_ANY' }); assert.equal(got.length, 2, 'too long ago');
  await ask({ type: 'SKIP_WAITING' }); assert.ok(w.skipped); await ask(null);
});
test('sw: works from any folder, keeps the badge for offline, and stays out of the service\'s requests', async () => {
  const w = worker('https://reader.example/trial/'); await w.push(null); assert.equal(w.shown[0].icon, 'https://reader.example/trial/icons/icon-192.png'); await w.click('timer'); assert.deepEqual(w.opened, ['https://reader.example/trial/?go=timer']);
  await w.fire('install', {}); assert.ok(w.cached.includes('icons/badge-96.png'));
  let took = false; w.on.fetch({ request: { method: 'GET', url: URL_ + '/key', destination: '' }, respondWith: () => { took = true; } }); assert.equal(took, false);
  const png = fs.readFileSync('icons/badge-96.png'); assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[25]], [96, 96, 6], '96 px, with transparency');
  assert.doesNotMatch(swText, /\/booknook\//);
});

// ---- the stores: is what we have what the server has? ----
function cloud(o) {
  const t = { subs: [], calls: [], asked: [] };
  const mods = {
    app: { initializeApp: () => ({}) }, auth: { getAuth: () => ({}), getRedirectResult: () => Promise.resolve(null), onAuthStateChanged: (a, cb) => cb({ uid: 'u1' }) },
    firestore: { initializeFirestore: () => 'db', persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}), doc: (db, ...p) => p.join('/'), getDocFromServer: (ref) => { t.asked.push(ref); return o.server(); },
      onSnapshot: (ref, ...a) => { const opt = typeof a[0] === 'object' ? a.shift() : null, s = { ref, opt, send: a[0], off: false }; t.subs.push(s); return () => { s.off = true; }; } }
  };
  const ctx = { Core: C, TEST_MODE: false, BN_FB_CONFIG: {}, navigator: {}, toast() {}, console: { error() {} }, window: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} }, setTimeout, clearTimeout,
    fakeImport: (url) => Promise.resolve(mods[url.match(/firebase-(\w+)\.js$/)[1]]) };
  vm.runInNewContext(block('store').replace(/\bimport\(/g, 'fakeImport(') + '\n;globalThis.stores = { LocalStore, FireStore };', ctx);
  return Object.assign(t, ctx.stores);
}
test('FireStore.confirmed: only a server answer counts; a refusal, an error or silence is false', async () => {
  const t = cloud({ server: () => Promise.resolve({ exists: () => false }) }); assert.equal(await t.FireStore.confirmed(1000), false, 'signed out'); await t.FireStore.init();
  assert.equal(await t.FireStore.confirmed(1000), true); assert.deepEqual(t.asked, ['users/u1/meta/ping']);
  const off = cloud({ server: () => Promise.reject(new Error('offline')) }); await off.FireStore.init(); assert.equal(await off.FireStore.confirmed(1000), false);
  const mute = cloud({ server: () => new Promise(() => {}) }); await mute.FireStore.init(); assert.equal(await mute.FireStore.confirmed(20), false); assert.equal(await mute.LocalStore.confirmed(1), true);
});
test('watchSettings: onFresh once, when the server has confirmed them; without it nothing changes', async () => {
  const t = cloud({}), snap = (time, cache) => ({ exists: () => true, data: () => ({ notify: { time: time } }), metadata: { fromCache: cache } }); await t.FireStore.init();
  const off = t.FireStore.watchSettings((s) => t.calls.push(s.notify.time), () => t.calls.push('fresh')); assert.equal(t.subs.length, 2); assert.equal(t.subs[0].opt, null); assert.deepEqual(plain(t.subs[1].opt), { includeMetadataChanges: true });
  t.subs.forEach((s) => s.send(snap('19:00', true))); t.subs.forEach((s) => s.send(snap('21:00', false))); t.subs[1].send(snap('21:00', true)); t.subs[1].send(snap('21:00', false));
  assert.deepEqual(t.calls, ['19:00', '21:00', 'fresh']); off(); assert.ok(t.subs.every((s) => s.off));
  t.FireStore.watchSettings(() => {}); assert.equal(t.subs.length, 3);
  t.calls.length = 0; t.LocalStore.watchSettings(() => t.calls.push('set'), () => t.calls.push('fresh')); await new Promise((r) => setImmediate(r)); await t.LocalStore.updateSettings({ weekStart: 1 }); assert.deepEqual(t.calls, ['set', 'fresh', 'set']);
});

// ---- the release ----
test('2.14: version, patch note, and the address only in its one place', () => {
  assert.match(html, /const APP_VERSION = 34;/); assert.match(swText, /const CACHE = 'booknook-v34';/);
  const note = /\{v:33, ver:'2\.14', date:'2026-12-29', title:'Reminders and a shortcut', notes:\[([^\n]*)\]\},\n  \{v:32,/.exec(html)[1];
  for (const part of [/Start reading/, /home screen/, /day or two/, /haven\\'t read yet/, /comes out/, /Settings → Notifications/]) assert.match(note, part);
  assert.equal(html.split('workers.dev').length, 2);   // the public address, in its one place
});
