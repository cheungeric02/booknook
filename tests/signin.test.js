// 2.15: signing in with Google. iPhone and iPad always use the pop-up window (a redirect ends on an error page there); everything else is as before.
// The whole page runs, boot included, on a tiny DOM with a made-up Firebase: nothing here reaches the internet.
const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm');
const tinyDom = require('./tiny-dom');
const html = fs.readFileSync('index.html', 'utf8');
const block = (id) => html.match(new RegExp('<script id="' + id + '">([\\s\\S]*?)</script>'))[1];
const SCRIPTS = ['config', 'core', 'art', 'store', 'ui', 'boot'].map((id) => new vm.Script(block(id).replace(/\bimport\(/g, 'fakeImport('), { filename: 'index.html#' + id }));

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';   // iPadOS says this too
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
const BLOCKED = 'auth/popup-blocked', UNSUPPORTED = 'auth/operation-not-supported-in-environment';
const NOTE = 'Your browser blocked the Google sign-in window. Allow pop-ups for this site, then tap Sign in with Google again. If you opened this link inside another app, open it in Safari or Chrome instead.';
const HINT = 'If sign-in gets stuck here, open Book Nook in Safari or Chrome instead.';
const BUTTON = '[data-act="gate-signin"]';
const fail = (code) => () => Promise.reject(Object.assign(new Error(code), { code }));
const forever = () => new Promise(() => {});
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

// o: ua, touch (maxTouchPoints), app ('media' or 'ios': opened from an icon), popup/redirect (what Firebase answers), auth ('wait': no first answer yet)
async function launch(o) {
  const dom = tinyDom(), t = { calls: [], errors: [], popup: o.popup, redirect: o.redirect };
  const El = Object.getPrototypeOf(dom.root), on = {}, disk = {};
  Object.assign(El, { addEventListener() {}, matches() { return false; }, getClientRects() { return [1]; } });
  Object.defineProperty(El, 'style', { get() { return { setProperty() {}, removeProperty() {} }; } });
  dom.root.innerHTML = '<nav id="nav"></nav><main id="app"></main><div id="sheet"></div><div id="toast" class="toast"></div>';
  const doc = Object.assign(dom.document, { addEventListener: (n, f) => { (on[n] = on[n] || []).push(f); }, removeEventListener() {}, visibilityState: 'visible', hasFocus: () => true,
    documentElement: { setAttribute() {}, removeAttribute() {}, clientWidth: 400, style: { setProperty() {} } } });
  const mods = {
    app: { initializeApp: () => ({}) },
    auth: {
      getAuth: () => 'auth', getRedirectResult: () => Promise.resolve(null), GoogleAuthProvider: class {},
      onAuthStateChanged: (a, cb) => { t.auth = cb; if (o.auth !== 'wait') cb(null); }, signOut: () => Promise.resolve(),
      signInWithPopup: () => { t.calls.push('popup'); return (t.popup || (() => Promise.resolve({ user: { uid: 'u1', displayName: '' } })))(); },
      signInWithRedirect: () => { t.calls.push('redirect'); return (t.redirect || (() => Promise.resolve()))(); }
    },
    firestore: { initializeFirestore: () => 'db', persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}), collection: (db, ...p) => p.join('/'), doc: (db, ...p) => p.join('/'), onSnapshot: () => () => {} }
  };
  const past = [null];
  const navigator = { onLine: true, userAgent: o.ua, maxTouchPoints: o.touch || 0 };
  if (o.app === 'ios') navigator.standalone = true;
  const ctx = vm.createContext({
    console: { error: (...a) => { t.errors.push(a); }, warn() {}, log() {} }, document: doc, URLSearchParams, URL, AbortController, CSS: { escape: (v) => v }, Node: {}, Event: class {}, navigator,
    location: { search: '', pathname: '/booknook/', hash: '', protocol: 'https:', origin: 'https://reader.example' }, innerHeight: 800, innerWidth: 400, scrollY: 0, scrollTo() {},
    getComputedStyle: () => ({ getPropertyValue: () => '0ms' }), matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' && o.app === 'media', addEventListener() {} }),
    fetch: () => Promise.reject(new Error('no network in a test')), fakeImport: (url) => Promise.resolve(mods[url.match(/firebase-(\w+)\.js$/)[1]]),
    localStorage: { getItem: (k) => (k in disk ? disk[k] : null), setItem: (k, v) => { disk[k] = String(v); }, removeItem: (k) => { delete disk[k]; } },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, addEventListener() {}, removeEventListener() {},
    history: { get state() { return past[0]; }, pushState: (s) => { past[0] = s; }, replaceState: (s) => { past[0] = s; }, back() {} }
  });
  ctx.window = ctx;
  SCRIPTS.forEach((s) => s.runInContext(ctx));
  t.js = (code) => vm.runInContext(code, ctx);
  t.press = () => { const el = doc.querySelector(BUTTON); assert.ok(el && !el.disabled, 'a Sign in button to tap'); on.click.forEach((f) => f({ target: el })); };
  t.tap = async () => { t.press(); await settle(); };
  t.msgs = () => doc.querySelectorAll('.gate-msg').map((e) => e.textContent);
  t.alert = () => { const e = doc.querySelector('.gate [role="alert"]'); return e ? e.textContent : ''; };
  t.button = () => { const e = doc.querySelector(BUTTON); return !!e && !e.disabled; };
  t.toast = () => { const e = doc.querySelector('#toast'); return e.classList.contains('show') ? e.textContent : ''; };
  t.state = () => t.js("GATE.mode || (S.user && 'in')");
  t.doc = doc;
  await settle();
  assert.deepEqual(t.errors, []); assert.equal(t.state(), o.auth === 'wait' ? 'loading' : 'signin');
  return t;
}

// ---- which way in ----
test('iPhone and iPad: always the pop-up window, in a tab or from an icon', async () => {
  for (const o of [{ ua: IPHONE }, { ua: IPHONE, app: 'ios' }, { ua: IPHONE, app: 'media' }, { ua: IPAD }, { ua: IPAD, app: 'ios' }, { ua: MAC, touch: 5 }, { ua: MAC, touch: 5, app: 'media' }]) {
    const t = await launch(o); await t.tap();
    assert.deepEqual(t.calls, ['popup'], JSON.stringify(o)); assert.equal(t.state(), 'in'); assert.equal(t.toast(), '');
  }
});
test('isIos: an iPad posing as a Mac counts, a real Mac and Android do not', async () => {
  for (const [ua, touch, want] of [[IPHONE, 5, true], [IPAD, 5, true], [MAC, 5, true], [MAC, 0, false], [MAC, 1, false], [ANDROID, 5, false]]) {
    const t = await launch({ ua, touch }); assert.equal(t.js('isIos()'), want, ua + ' ' + touch);
  }
});
test('everything else is as before: pop-up in a tab, redirect from an icon or when the pop-up is blocked', async () => {
  for (const d of [{ ua: ANDROID, touch: 5 }, { ua: MAC }]) {
    const tab = await launch(d); await tab.tap();
    assert.deepEqual(tab.calls, ['popup']); assert.equal(tab.state(), 'in');
    for (const app of ['media', 'ios']) { const t = await launch(Object.assign({ app }, d)); await t.tap(); assert.deepEqual(t.calls, ['redirect']); assert.equal(t.state(), 'signin'); assert.deepEqual(t.msgs(), []); }
    for (const code of [BLOCKED, UNSUPPORTED]) {
      const t = await launch(Object.assign({ popup: fail(code) }, d)); await t.tap();
      assert.deepEqual(t.calls, ['popup', 'redirect'], code); assert.deepEqual(t.msgs(), []); assert.equal(t.toast(), '');
    }
  }
});
test('the pop-up opens straight from the tap, also on a retry', async () => {
  const t = await launch({ ua: IPHONE, popup: fail(BLOCKED) });
  for (let n = 1; n <= 2; n++) {
    t.press(); for (let i = 0; i < 3; i++) await Promise.resolve();   // promises only: no timer, no network
    assert.equal(t.calls.length, n); await settle();
  }
});

// ---- blocked ----
test('iPhone, pop-up blocked: signIn rejects with that error, no redirect', async () => {
  for (const app of [undefined, 'ios']) for (const code of [BLOCKED, UNSUPPORTED]) {
    const t = await launch({ ua: IPHONE, app, popup: fail(code) });
    await assert.rejects(t.js('Store.signIn()'), { code }); assert.deepEqual(t.calls, ['popup']);
  }
});
test('blocked: the message stays on the sign-in screen, under a button that still works', async () => {
  for (const code of [BLOCKED, UNSUPPORTED]) {
    const t = await launch({ ua: IPHONE, popup: fail(code) }); await t.tap();
    assert.equal(t.alert(), NOTE); assert.deepEqual(t.msgs(), [NOTE]); assert.ok(t.button()); assert.equal(t.toast(), '');
    assert.equal(t.doc.querySelector('.gate [role="alert"]').previousElementSibling.getAttribute('data-act'), 'gate-signin');
    t.js('render()'); assert.equal(t.alert(), NOTE, 'a redraw keeps it');
  }
});
test('the message goes when a new try starts, and after signing in', async () => {
  const t = await launch({ ua: IPHONE, popup: fail(BLOCKED) }); await t.tap(); assert.equal(t.alert(), NOTE);
  let answer; t.popup = () => new Promise((r) => { answer = r; }); await t.tap();
  assert.deepEqual(t.msgs(), [], 'while the window is open'); assert.equal(t.button(), false, 'busy');
  answer({ user: { uid: 'u1', displayName: '' } }); await settle();
  assert.equal(t.state(), 'in'); assert.equal(t.js('GATE.note'), '');
  t.js("leaveLibrary('signin')"); assert.deepEqual(t.msgs(), []);
});
test('the message goes when the sign-in arrives another way, and whenever the library is left', async () => {
  const t = await launch({ ua: IPHONE, popup: fail(BLOCKED) }); await t.tap();
  t.auth({ uid: 'u1', displayName: '' }); await settle(); assert.equal(t.state(), 'in'); assert.equal(t.js('GATE.note'), '');
  for (const mode of ['signin', 'denied']) {
    const u = await launch({ ua: IPHONE, popup: fail(BLOCKED) }); await u.tap(); assert.equal(u.alert(), NOTE);
    u.js("leaveLibrary('" + mode + "')"); assert.equal(u.alert(), ''); assert.equal(u.js('GATE.note'), '');
  }
});
test('a closed window is silent; any other error is the same short message as before', async () => {
  for (const code of ['auth/popup-closed-by-user', 'auth/cancelled-popup-request']) {
    const t = await launch({ ua: IPHONE, popup: fail(code) }); await t.tap();
    assert.deepEqual(t.msgs(), []); assert.equal(t.toast(), ''); assert.deepEqual(t.errors, []); assert.ok(t.button()); assert.deepEqual(t.calls, ['popup']);
  }
  const t = await launch({ ua: IPHONE, popup: fail('auth/network-request-failed') }); await t.tap();
  assert.equal(t.toast(), 'Couldn\'t sign in. Try again.'); assert.deepEqual(t.msgs(), []); assert.deepEqual(t.calls, ['popup']);
});

// ---- the quiet line ----
test('opened from an icon on iPhone or iPad: one quiet line, on the sign-in screen only', async () => {
  for (const o of [{ ua: IPHONE, app: 'ios' }, { ua: IPHONE, app: 'media' }, { ua: MAC, touch: 5, app: 'ios' }]) {
    const t = await launch(o); assert.deepEqual(t.msgs(), [HINT]); assert.equal(t.alert(), '');
    assert.equal(t.doc.querySelector('.gate-msg').previousElementSibling.getAttribute('data-act'), 'gate-signin');
  }
  for (const o of [{ ua: IPHONE }, { ua: MAC, touch: 5 }, { ua: MAC, app: 'media' }, { ua: ANDROID, app: 'media' }, { ua: ANDROID }]) assert.deepEqual((await launch(o)).msgs(), [], JSON.stringify(o));
  const wait = await launch({ ua: IPHONE, app: 'ios', auth: 'wait' }); assert.deepEqual(wait.msgs(), []); assert.equal(wait.button(), false);
  const no = await launch({ ua: IPHONE, app: 'ios' }); no.js("leaveLibrary('denied')"); assert.deepEqual(no.msgs(), ['This Google account can\'t open this library.']);
});
test('the blocked message takes the place of the quiet line', async () => {
  const t = await launch({ ua: IPHONE, app: 'ios', popup: fail(BLOCKED) }); await t.tap(); assert.deepEqual(t.msgs(), [NOTE]);
  t.popup = forever; await t.tap(); assert.deepEqual(t.msgs(), [HINT]);
});

// ---- the release ----
test('2.15: version and patch note', () => {
  assert.match(html, /const APP_VERSION = 34;/); assert.match(fs.readFileSync('sw.js', 'utf8'), /const CACHE = 'booknook-v34';/);
  assert.ok(html.includes("const PATCH_NOTES = [\n  {v:34, ver:'2.15', date:'2027-01-01', title:'Sign-in on iPhone', notes:['Signing in with Google now works differently on iPhone and iPad, to avoid an error page.','If your browser blocks the sign-in window, Book Nook tells you what to do.']},\n  {v:33,"));
});
