const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadCore } = require('./load-core');
const C = loadCore();

// Every id and document below is made up.
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const storeSrc = html.match(/<script id="store">([\s\S]*?)<\/script>/)[1];
const plain = (v) => JSON.parse(JSON.stringify(v));   // vm objects have foreign prototypes
const tick = () => new Promise((r) => setImmediate(r));
function later() { const d = {}; d.promise = new Promise((res, rej) => { d.resolve = res; d.reject = rej; }); return d; }
const refusal = (code) => Object.assign(new Error('refused'), { code: code || 'permission-denied' });

// An unhandled rejection anywhere in this file is a bug in the code under test.
const unhandled = [];
process.on('unhandledRejection', (err) => { unhandled.push(err); });

// The page's store block, with made-up browser parts and a made-up Firestore whose answers the test gives.
function loadStores() {
  const t = { toasts: [], errors: [], writes: [], waits: [], timers: new Set(), saves: 0, disk: {}, authCb: null };
  const write = (kind, info) => { const d = later(); t.writes.push(Object.assign(d, { kind: kind }, info)); return d.promise; };
  const mods = {
    app: { initializeApp: () => ({}) },
    auth: {
      getAuth: () => ({}), getRedirectResult: () => Promise.resolve(null),
      onAuthStateChanged: (auth, cb) => { t.authCb = cb; cb({ uid: 'u1' }); },
      signOut: () => Promise.resolve().then(() => { t.authCb(null); })
    },
    firestore: {
      initializeFirestore: () => 'db', persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}),
      doc: (db, ...parts) => {
        if (parts.some((p) => p.indexOf('/') >= 0)) throw new Error('bad path');
        return parts.join('/');
      },
      setDoc: (ref, d, opt) => write('set', { ref: ref, opt: opt }),
      updateDoc: (ref) => write('update', { ref: ref }),
      deleteDoc: (ref) => write('delete', { ref: ref }),
      writeBatch: () => { const refs = []; return { delete: (r) => { refs.push(r); }, commit: () => write('batch', { refs: refs }) }; },
      waitForPendingWrites: () => { const d = later(); t.waits.push(d); return d.promise; }
    }
  };
  const ctx = {
    Core: C, TEST_MODE: false, BN_FB_CONFIG: {}, navigator: { onLine: true }, toast: (m) => { t.toasts.push(m); },
    console: { error: (...a) => { t.errors.push(a); } },
    window: { addEventListener: () => {} },
    localStorage: { getItem: (k) => (k in t.disk ? t.disk[k] : null), setItem: (k, v) => { t.saves++; t.disk[k] = v; } },
    setTimeout: (f, ms) => { const id = setTimeout(() => { t.timers.delete(id); f(); }, ms); t.timers.add(id); return id; },
    clearTimeout: (id) => { t.timers.delete(id); clearTimeout(id); },
    fakeImport: (url) => Promise.resolve(mods[url.match(/firebase-(\w+)\.js$/)[1]])
  };
  const src = storeSrc.replace(/\bimport\(/g, 'fakeImport(') + '\n;globalThis.stores = { LocalStore, FireStore };';
  vm.runInNewContext(src, ctx, { filename: 'index.html#store' });
  return Object.assign(t, ctx.stores);
}
async function cloud() { const t = loadStores(); await t.FireStore.init(); return t; }
// Has the promise finished yet? Its value, or 'waiting'.
async function peek(p) { await tick(); return Promise.race([p, Promise.resolve('waiting')]); }

// ---- Core.saveTracker ----
test('idle waits for all writes', async () => {
  const s = C.saveTracker(), a = later(), b = later();
  await s.idle();                          // nothing under way: at once
  s.add(a.promise); s.add(b.promise);
  const idle = s.idle().then(() => 'idle');
  a.resolve();
  assert.equal(await peek(idle), 'waiting');
  b.reject(refusal());                     // finished either way
  assert.equal(await idle, 'idle');
  await s.idle();
});
test('idle also waits for writes added while it waits', async () => {
  const s = C.saveTracker(), a = later(), b = later();
  s.add(a.promise);
  const idle = s.idle().then(() => 'idle');
  s.add(b.promise);
  a.resolve();
  assert.equal(await peek(idle), 'waiting');
  b.resolve();
  assert.equal(await idle, 'idle');
});
test('a refused write is counted after its mark and not after a later one', async () => {
  const s = C.saveTracker(), before = s.mark();
  assert.equal(typeof before, 'number');
  s.add(Promise.resolve()); s.add(Promise.reject(refusal()));
  await s.idle();
  const after = s.mark();
  assert.equal(s.refusedSince(before), 1);
  assert.equal(s.refusedSince(after), 0);
  s.add(Promise.reject(refusal()));
  await s.idle();
  assert.equal(s.refusedSince(before), 2);
  assert.equal(s.refusedSince(after), 1);
});
test('an older write refused after the mark counts too', async () => {
  const s = C.saveTracker(), a = later();
  s.add(a.promise);
  const mark = s.mark();
  a.reject(refusal());
  await s.idle();
  assert.equal(s.refusedSince(mark), 1);
});

// ---- both stores ----
test('both stores have saveMark, settled and removeMany', () => {
  const t = loadStores();
  ['saveMark', 'settled', 'removeMany'].forEach((k) => {
    assert.equal(typeof t.LocalStore[k], 'function', 'LocalStore.' + k);
    assert.equal(typeof t.FireStore[k], 'function', 'FireStore.' + k);
  });
});
test('LocalStore: saved at once', async () => {
  const t = loadStores();
  assert.equal(t.LocalStore.saveMark(), 0);
  assert.equal(await t.LocalStore.settled(0, 60000), true);
  assert.equal(t.timers.size, 0);
});
test('LocalStore: removeMany is one save and one notification', async () => {
  const t = loadStores(), S = t.LocalStore, seen = [];
  for (const id of ['n1', 'n2', 'n3']) await S.set('notes', id, { bookId: 'b1', text: 'Made up ' + id });
  S.watch('notes', (docs) => { seen.push(plain(docs.map((d) => d.id))); });
  await tick(); seen.length = 0; t.saves = 0;
  assert.equal(await S.removeMany('notes', ['n1', 'gone', 'n3']), undefined);
  assert.deepEqual(seen, [['n2']]);
  assert.equal(t.saves, 1);
  await S.removeMany('notes', []);
  await S.removeMany('notes', ['gone']);
  assert.equal(t.saves, 1);
  assert.equal(seen.length, 1);
  await assert.rejects(S.removeMany('nope', ['n2']), /Unknown collection/);
  await assert.rejects(S.removeMany('notes', ['n2', '']), /document id/);
  assert.equal(t.saves, 1);                // a bad id removes nothing
});

// ---- FireStore ----
test('settled is true once the server has every write', async () => {
  const t = await cloud(), S = t.FireStore, mark = S.saveMark();
  await S.set('notes', 'n1', { bookId: 'b1', text: 'Made up' });
  await S.updateSettings({ theme: 'dark' });
  const ok = S.settled(mark, 60000);
  await tick();
  t.waits[0].resolve();
  t.writes[0].resolve();
  assert.equal(await peek(ok), 'waiting');
  t.writes[1].resolve();
  assert.equal(await ok, true);
  assert.equal(t.timers.size, 0);
  assert.deepEqual(t.toasts, []);
});
test('settled waits for writes left over from before a reload', async () => {
  const t = await cloud(), ok = t.FireStore.settled(t.FireStore.saveMark(), 60000);
  assert.equal(await peek(ok), 'waiting');
  t.waits[0].resolve();
  assert.equal(await ok, true);
});
test('a refused write: toast as before, and settled is false until a later mark', async () => {
  const t = await cloud(), S = t.FireStore, mark = S.saveMark();
  await S.set('notes', 'n1', { bookId: 'b1', text: 'Made up' });
  t.writes[0].reject(refusal());
  await tick();
  assert.deepEqual(t.toasts, ['Could not save — try again']);
  assert.equal(t.errors.length, 1);
  const no = S.settled(mark, 60000), yes = S.settled(S.saveMark(), 60000);
  await tick();
  t.waits.forEach((w) => w.resolve());
  assert.equal(await no, false);
  assert.equal(await yes, true);
  assert.equal(t.timers.size, 0);
});
test('not-found on an update is not a refusal', async () => {
  const t = await cloud(), S = t.FireStore, mark = S.saveMark();
  await S.update('books', 'gone', { rating: 4 });
  t.writes[0].reject(refusal('not-found'));
  const ok = S.settled(mark, 60000);
  await tick(); t.waits[0].resolve();
  assert.equal(await ok, true);
  assert.deepEqual(t.toasts, []);
  // Only for updates: anything else keeps its toast and counts.
  await S.remove('books', 'gone');
  t.writes[1].reject(refusal('not-found'));
  const no = S.settled(mark, 60000);
  await tick(); t.waits[1].resolve();
  assert.equal(await no, false);
  assert.equal(t.toasts.length, 1);
});
test('offline: settled is false at the limit, and the late answer is harmless', async () => {
  const t = await cloud(), S = t.FireStore, mark = S.saveMark();
  await S.set('notes', 'n1', { bookId: 'b1', text: 'Made up' });
  assert.equal(await S.settled(mark, 20), false);
  assert.equal(t.timers.size, 0);
  t.waits[0].reject(refusal('cancelled'));
  t.writes[0].reject(refusal());
  await tick();
  assert.deepEqual(unhandled, []);
});
test('settled is false when waiting for the server fails', async () => {
  const t = await cloud(), no = t.FireStore.settled(t.FireStore.saveMark(), 60000);
  await tick();
  t.waits[0].reject(refusal('cancelled'));
  assert.equal(await no, false);
  assert.equal(t.timers.size, 0);
});
test('settled is false when signed out or after an account change', async () => {
  assert.equal(await loadStores().FireStore.settled(0, 60000), false);   // never signed in
  const t = await cloud(), S = t.FireStore, mark = S.saveMark();
  await S.signOut();
  assert.equal(await S.settled(mark, 60000), false);
  assert.equal(await S.settled(S.saveMark(), 60000), false);
  t.authCb({ uid: 'u2' });
  const old = S.settled(mark, 60000), fresh = S.settled(S.saveMark(), 60000);
  await tick();
  t.waits.forEach((w) => w.resolve());
  assert.equal(await old, false);
  assert.equal(await fresh, false);        // marked in the same moment as the change: the safe answer
  const next = S.settled(S.saveMark(), 60000);
  await tick(); t.waits[t.waits.length - 1].resolve();
  assert.equal(await next, true);
  assert.deepEqual(t.toasts, []);          // a changed account is not a failed save
});
test('settled is false when the account changes while it waits', async () => {
  const t = await cloud(), no = t.FireStore.settled(t.FireStore.saveMark(), 60000);
  await tick();
  t.authCb({ uid: 'u2' });
  t.waits[0].resolve();
  assert.equal(await no, false);
});
test('the same account reported again changes nothing', async () => {
  const t = await cloud(), mark = t.FireStore.saveMark();
  t.authCb({ uid: 'u1' });
  const ok = t.FireStore.settled(mark, 60000);
  await tick(); t.waits[0].resolve();
  assert.equal(await ok, true);
});
test('FireStore: removeMany deletes in whole batches, in order', async () => {
  const t = await cloud(), S = t.FireStore, mark = S.saveMark();
  const ids = Array.from({ length: 501 }, (x, i) => 's' + i);
  assert.equal(await S.removeMany('sessions', ids), undefined);   // resolves before the server answers
  assert.deepEqual(t.writes.map((w) => w.kind + w.refs.length), ['batch500', 'batch1']);
  assert.equal(t.writes[0].refs[0], 'users/u1/sessions/s0');
  assert.equal(t.writes[1].refs[0], 'users/u1/sessions/s500');
  t.writes[0].resolve(); t.writes[1].reject(refusal());
  const no = S.settled(mark, 60000);
  await tick(); t.waits[0].resolve();
  assert.equal(await no, false);
  assert.deepEqual(t.toasts, ['Could not save — try again']);
});
test('FireStore: removeMany with nothing or something wrong writes nothing', async () => {
  const t = await cloud(), S = t.FireStore;
  await S.removeMany('sessions', []);
  await assert.rejects(S.removeMany('nope', ['s1']), /Unknown collection/);
  const ids = Array.from({ length: 501 }, (x, i) => 's' + i);
  await assert.rejects(S.removeMany('sessions', ids.concat('')), /document id/);
  await assert.rejects(S.removeMany('sessions', ids.concat('a/b')), /bad path/);
  await S.signOut();
  await assert.rejects(S.removeMany('sessions', ['s1']), /Not signed in/);
  assert.equal(t.writes.length, 0);
});
test('no promise was left unhandled', async () => {
  await tick();
  assert.deepEqual(unhandled, []);
});
