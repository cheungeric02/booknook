const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadCore } = require('./load-core');
const C = loadCore();

// Every note below is made up.
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));   // vm objects have foreign prototypes
const N = (id, text, at, o) => Object.assign({ id: id, kind: 'idea', text: text, where: 'Home', ver: 'v', at: at, sent: false }, o || {});
const ids = (list) => plain(list.map((n) => n.id));
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

// ---- Core: one list from the cloud and this device's outbox ----
test('merge: phone and computer notes combine, oldest first', () => {
  const out = C.feedbackMerge([N('phone1', 'a', 10), N('phone2', 'b', 30)], [N('pc1', 'c', 20)]);
  assert.deepEqual(ids(out), ['phone1', 'pc1', 'phone2']);
});
test('merge: the same note on both sides shows once, and sent wins either way', () => {
  assert.deepEqual(plain(C.feedbackMerge([N('a', 'x', 1, { sent: true })], [N('a', 'x', 1)])), [N('a', 'x', 1, { sent: true })]);
  assert.deepEqual(plain(C.feedbackMerge([N('a', 'x', 1)], [N('a', 'x', 1, { sent: true })])), [N('a', 'x', 1, { sent: true })]);
});
test('merge: same id with a different text keeps both, always under the same new id', () => {
  const cloud = [N('a', 'phone text', 1)], box = [N('a', 'computer text', 2)];
  const out = plain(C.feedbackMerge(cloud, box));
  assert.deepEqual(out.map((n) => n.text), ['phone text', 'computer text']);
  assert.equal(out[0].id, 'a');
  assert.notEqual(out[1].id, 'a');
  assert.deepEqual(plain(C.feedbackMerge(cloud, box)), out);
  assert.doesNotMatch(out[1].id, /[\/.]/);           // a valid document id
  const plan = plain(C.feedbackPlan(cloud, box));
  assert.deepEqual(plan, { set: [out[1]], update: [], clear: [] });
  // Uploaded: the outbox still holds the old id, and that is seen as the same note now.
  assert.deepEqual(plain(C.feedbackPlan(cloud.concat(out[1]), box)), { set: [], update: [], clear: [out[1].id] });
  assert.equal(C.feedbackMerge(cloud.concat(out[1]), box).length, 2);
});
test('merge: two different outbox notes with one id are both kept', () => {
  const out = C.feedbackMerge([], [N('a', 'one', 1), N('a', 'two', 2), N('a', 'one', 1, { sent: true })]);
  assert.deepEqual(plain(out.map((n) => [n.text, n.sent])), [['one', true], ['two', false]]);
});
test('merge and plan: empty or broken sides', () => {
  assert.deepEqual(plain(C.feedbackMerge([], [])), []);
  assert.deepEqual(plain(C.feedbackMerge(null, undefined)), []);
  assert.deepEqual(ids(C.feedbackMerge([N('a', 'x', 1)], null)), ['a']);
  assert.deepEqual(ids(C.feedbackMerge(null, [N('a', 'x', 1), null, { text: ' ' }])), ['a']);
  assert.deepEqual(plain(C.feedbackPlan([], [])), { set: [], update: [], clear: [] });
});
test('merge: the inputs are not changed', () => {
  const cloud = [N('a', 'x', 1)], box = [N('a', 'x', 1, { sent: true })];
  C.feedbackMerge(cloud, box); C.feedbackPlan(cloud, box);
  assert.equal(cloud[0].sent, false);
});
test('plan: missing in the cloud -> set, sent only here -> update, otherwise clear', () => {
  const cloud = [N('b', 'b', 2), N('c', 'c', 3), N('d', 'd', 4, { sent: true })];
  const box = [N('a', 'a', 1), N('b', 'b', 2, { sent: true }), N('c', 'c', 3), N('d', 'd', 4)];
  assert.deepEqual(plain(C.feedbackPlan(cloud, box)), { set: [N('a', 'a', 1)], update: ['b'], clear: ['c', 'd'] });
});
test('plan: a second run after everything landed only clears', () => {
  const box = [N('a', 'a', 1), N('b', 'b', 2, { sent: true })];
  assert.deepEqual(plain(C.feedbackPlan(C.feedbackPlan([], box).set, box)), { set: [], update: [], clear: ['a', 'b'] });
});
test('the cap limits what is shown, never what is uploaded', () => {
  const box = Array.from({ length: 130 }, (x, i) => N('n' + i, 't' + i, i));
  assert.equal(C.feedbackMerge([], box).length, 100);
  assert.equal(C.feedbackPlan([], box).set.length, 130);
  assert.equal(C.feedbackOutbox([], box).length, 130);
});
test('a cleaned text stays the same when cleaned again (or it would look like another note)', () => {
  for (const t of ['a'.repeat(1999) + '   b', 'a'.repeat(1999) + '\u{1F600}']) {
    const once = C.normalizeFeedback([N('a', t, 1)])[0], twice = C.normalizeFeedback([once])[0];
    assert.equal(once.text, 'a'.repeat(1999));
    assert.equal(twice.text, once.text);
  }
});

// ---- the page's own code, with a made-up store, storage and document ----
const FBS = html.slice(html.indexOf('// ---- Tell Eric (2.2)'), html.indexOf('// ---- Series page (2.0)'));
const fbConst = (name) => html.match(new RegExp('\\nconst ' + name + ' = [^\\n]*'))[0].replace('const ', 'var ');
const KEY = 'booknook:feedback', MOVED = KEY + '-moved';

function page(o) {
  o = o || {};
  const t = { disk: {}, cloud: new Map(), calls: [], toasts: [], settles: [], shares: [], renders: 0, offline: false, refuse: false, noDisk: () => false, box: null, open: false, on: {} };
  if (o.outbox) t.disk[KEY] = JSON.stringify(o.outbox);
  (o.cloud || []).forEach((n) => t.cloud.set(n.id, n));
  const S = { user: { uid: 'u1' }, feedback: [], feedbackLoaded: false };
  t.deliver = () => ctx.fbDelivered(Array.from(t.cloud.values()).map((n) => Object.assign({}, n)));
  let refused = 0;
  const write = (kind, id, fn) => {
    t.calls.push(kind + ' ' + id);
    if (t.noStore) return Promise.reject(new Error('store down'));
    return Promise.resolve().then(() => {
      const was = t.cloud.get(id);
      fn();
      t.deliver();
      if (t.refuse) setImmediate(() => { refused++; if (was) t.cloud.set(id, was); else t.cloud.delete(id); t.deliver(); });
    });
  };
  const Store = {
    set: (col, id, d) => { assert.equal(col, 'feedback'); return write('set', id, () => t.cloud.set(id, plain(d))); },
    update: (col, id, p) => write('update', id, () => { if (t.cloud.has(id)) t.cloud.set(id, Object.assign({}, t.cloud.get(id), plain(p))); }),
    remove: (col, id) => write('remove', id, () => t.cloud.delete(id)),
    saveMark: () => refused,
    settled: (mark, ms) => {
      assert.ok(ms >= 10000 && ms <= 20000);
      const end = () => !t.offline && refused === mark;
      if (!t.hold) return new Promise((r) => setTimeout(() => r(end()), 5));
      return new Promise((r) => { t.settles.push((v) => r(v === undefined ? end() : v)); });
    }
  };
  const list = { get outerHTML() { return t.listHtml; }, set outerHTML(v) { t.listHtml = v; }, remove: () => { t.listHtml = ''; } };
  const btn = { get textContent() { return t.sendLabel; }, set textContent(v) { t.sendLabel = v; }, remove: () => { t.sendLabel = ''; } };
  const document = {
    getElementById: (id) => (id === 'fb-text' ? t.box : null),
    querySelectorAll: () => [],
    querySelector: (q) => {
      if (q.indexOf('.fb-list') >= 0) return t.listHtml ? list : null;
      if (q.indexOf('fb-send') >= 0) return t.sendLabel ? btn : null;
      if (q.indexOf('.fb-ctx') >= 0) return { insertAdjacentHTML: (w, h) => { assert.equal(w, 'afterend'); t.listHtml = h; } };
      if (q.indexOf('.sheet-actions') >= 0) return { insertAdjacentHTML: (w, h) => { assert.equal(w, 'afterbegin'); t.sendLabel = h.replace(/<[^>]*>/g, ''); } };
      return null;
    }
  };
  const ctx = {
    Core: C, S: S, GATE: { mode: null, load: '' }, Store: Store, ACTIONS: {}, TEST_MODE: false, APP_DISPLAY: '2.6', APP_VERSION: 25, route: { name: 'home' }, TITLES: {}, pointerActive: false,
    console: { error: () => {} }, setTimeout: setTimeout, clearTimeout: clearTimeout, document: document,
    window: { addEventListener: (k, f) => { t.on[k] = f; } },
    navigator: { share: (d) => { t.shares.push(d.text); return t.onShare ? t.onShare() : Promise.resolve(); } },
    localStorage: {
      getItem: (k) => (k in t.disk ? t.disk[k] : null),
      setItem: (k, v) => { if (t.noDisk(k)) throw new Error('full'); t.disk[k] = v; }
    },
    esc: (s) => String(s), icon: () => '', chip: () => '', hasProp: (a, k) => Object.prototype.hasOwnProperty.call(a, k),
    toast: (m) => { t.toasts.push(m); }, render: () => { t.renders++; }, scheduleRender: () => { t.renders++; },
    sheetOpen: () => t.open, closeSheet: () => { t.open = false; }, focusSheetField: () => {},
    sheet: (h) => {
      t.open = true; t.sheetHtml = h;
      t.box = { value: h.match(/<textarea[^>]*>([\s\S]*?)<\/textarea>/)[1] };
      t.listHtml = (h.match(/<ul class="fb-list">[\s\S]*<\/ul>/) || [''])[0];
      t.sendLabel = (h.match(/data-act="fb-send">([^<]*)</) || ['', ''])[1];
    }
  };
  vm.runInNewContext(fbConst('FB_KEY') + fbConst('FB') + '\n' + FBS, ctx, { filename: 'index.html#fb' });
  return Object.assign(t, {
    S: S, ctx: ctx, act: ctx.ACTIONS,
    outbox: () => JSON.parse(t.disk[KEY] || '[]'), moved: () => JSON.parse(t.disk[MOVED] || '[]'),
    texts: () => Array.from(t.cloud.values()).map((n) => n.text).sort(),
    shown: () => plain(ctx.fbAll()), done: async () => { for (let i = 0; i < 40 && (i < 3 || ctx.FB.syncing); i++) { await tick(); await new Promise((r) => setTimeout(r, 3)); } assert.equal(ctx.FB.syncing, false, 'the sync ended'); }
  });
}
const writes = (t, kind) => t.calls.filter((c) => c.indexOf(kind) === 0);

test('sync: this device\'s notes join the ones already in the account', async () => {
  const t = page({ outbox: [N('pc1', 'from the computer', 2), N('pc2', 'sent from the computer', 3, { sent: true })], cloud: [N('ph1', 'from the phone', 1)] });
  assert.deepEqual(ids(t.shown()), ['pc1', 'pc2']);          // before the cloud answers
  t.deliver(); await t.done();
  assert.deepEqual(ids(t.shown()), ['ph1', 'pc1', 'pc2']);
  assert.deepEqual(t.outbox(), []);
  assert.deepEqual(ids(t.moved()), ['pc1', 'pc2']);
  assert.equal(t.cloud.get('pc2').sent, true);
  assert.deepEqual(writes(t, 'set'), ['set pc1', 'set pc2']);
  t.deliver(); await t.done();
  assert.equal(t.calls.length, 2);                           // nothing more to do
});
test('sync: nothing happens before the cloud list arrived, or when nobody is signed in', async () => {
  const t = page({ outbox: [N('a', 'x', 1)] });
  t.ctx.fbSync(); t.on.online(); await t.done();
  assert.deepEqual(t.calls, []);
  t.S.feedbackLoaded = true; t.S.user = null;
  t.ctx.fbSync(); await t.done();
  assert.deepEqual(t.calls, []);
  assert.equal(t.outbox().length, 1);
});
test('sync offline: the outbox stays, no endless loop, and going online finishes it', async () => {
  const t = page({ outbox: [N('a', 'x', 1)] });
  t.offline = true; t.deliver(); await t.done();
  assert.deepEqual(t.calls, ['set a']);
  assert.deepEqual(ids(t.outbox()), ['a']);
  assert.deepEqual(t.moved(), []);
  assert.equal(t.shown().length, 1);
  t.offline = false; t.on.online(); await t.done();
  assert.deepEqual(t.outbox(), []);
  assert.deepEqual(ids(t.moved()), ['a']);
  assert.deepEqual(t.calls, ['set a']);
});
test('sync refused: the outbox stays and the write is not repeated until the next "online"', async () => {
  const t = page({ outbox: [N('a', 'x', 1)] });
  t.refuse = true; t.deliver(); await t.done(); await t.done();
  assert.deepEqual(t.calls, ['set a']);
  assert.deepEqual(ids(t.outbox()), ['a']);
  assert.deepEqual(t.moved(), []);
  t.refuse = false; t.on.online(); await t.done();
  assert.deepEqual(t.calls, ['set a', 'set a']);
  assert.deepEqual(t.outbox(), []);
  assert.deepEqual(t.texts(), ['x']);
});
test('sync: a note saved while it waits is kept, and goes up in the next run', async () => {
  const t = page({ outbox: [N('a', 'first', 1)] });
  t.hold = true; t.deliver(); await tick();
  t.act['fb-open'](); t.box.value = 'second'; t.act['fb-save']();
  assert.equal(t.outbox().length, 2);
  t.hold = false; t.settles.shift()();
  await t.done();
  assert.deepEqual(t.outbox(), []);
  assert.deepEqual(t.texts(), ['first', 'second']);
  assert.equal(t.moved().length, 2);
});
test('sync: a note added by another tab while it waits is not cleared before it is confirmed', async () => {
  const t = page({ outbox: [N('a', 'first', 1)] });
  t.hold = true; t.deliver(); await tick();
  const b = N('b', 'other tab', 2);
  t.disk[KEY] = JSON.stringify(t.outbox().concat(b)); t.cloud.set('b', b); t.deliver();
  t.settles.shift()(); await tick();
  assert.deepEqual(ids(t.outbox()), ['b']);
  t.settles.shift()(false); await t.done();
  assert.deepEqual(ids(t.outbox()), ['b']);
});
test('sync: a note deleted while it waits stays deleted', async () => {
  const t = page({ outbox: [N('a', 'x', 1), N('b', 'y', 2)] });
  t.hold = true; t.deliver(); await tick();
  t.act['fb-open']();
  t.act['fb-del']({ getAttribute: () => 'a' });
  assert.deepEqual(ids(t.shown()), ['b']);
  t.hold = false; t.settles.shift()(); await t.done();
  assert.deepEqual(ids(t.shown()), ['b']);
  assert.deepEqual(t.outbox(), []);
  assert.deepEqual(t.texts(), ['y']);
  assert.deepEqual(ids(t.moved()), ['b']);
});
test('sync: a note marked sent while it waits stays sent everywhere', async () => {
  const t = page({ outbox: [N('a', 'x', 1)] });
  t.hold = true; t.deliver(); await tick();
  t.act['fb-open'](); await t.act['fb-send']();
  assert.equal(t.shown()[0].sent, true);
  t.hold = false; t.settles.shift()(); await t.done();
  assert.equal(t.cloud.get('a').sent, true);
  assert.equal(t.shown()[0].sent, true);
  assert.deepEqual(t.outbox(), []);
});
test('sync: sent in another tab while it waits is brought to the cloud, not dropped', async () => {
  const t = page({ outbox: [N('a', 'x', 1)] });
  t.hold = true; t.deliver(); await tick();
  t.disk[KEY] = JSON.stringify([N('a', 'x', 1, { sent: true })]);
  t.hold = false; t.settles.shift()(); await t.done();
  t.ctx.fbSync(); await t.done();
  assert.equal(t.cloud.get('a').sent, true);
  assert.deepEqual(t.outbox(), []);
});
test('sync: if the archive can\'t be written, the outbox is left alone', async () => {
  const t = page({ outbox: [N('a', 'x', 1)] });
  t.noDisk = (k) => k === MOVED; t.deliver(); await t.done();
  assert.deepEqual(ids(t.outbox()), ['a']);
  assert.deepEqual(ids(t.shown()), ['a']);
  const broken = page({ outbox: [N('a', 'x', 1)] });
  broken.disk[MOVED] = '{oops'; broken.deliver(); await broken.done();
  assert.deepEqual(ids(broken.outbox()), ['a']);
  assert.equal(broken.disk[MOVED], '{oops');
});
test('sync: the archive only grows, once per note', async () => {
  const t = page({ outbox: [N('a', 'x', 1), N('b', 'y', 2)] });
  t.disk[MOVED] = JSON.stringify([N('old', 'earlier', 0), N('a', 'x', 1)]);
  t.deliver(); await t.done();
  assert.deepEqual(ids(t.moved()), ['old', 'a', 'b']);
});
test('sync: an account change while it waits keeps the outbox', async () => {
  for (const next of [null, { uid: 'u2' }]) {
    const t = page({ outbox: [N('a', 'x', 1)] });
    t.hold = true; t.deliver(); await tick();
    t.S.user = next;
    if (!next) { t.S.feedback = []; t.S.feedbackLoaded = false; }
    t.hold = false; t.settles.forEach((f) => f(true)); t.settles = [];
    t.S.feedbackLoaded = false;
    await t.done();
    assert.deepEqual(ids(t.outbox()), ['a']);
    assert.deepEqual(t.moved(), []);
  }
});
test('sync: a confirmed note that is no longer in the cloud list stays in the outbox', async () => {
  const t = page({ outbox: [N('a', 'x', 1)] });
  t.hold = true; t.deliver(); await tick();
  t.cloud.clear(); t.deliver();
  t.settles.shift()(true); await tick();
  t.settles.forEach((f) => f(true)); t.settles = []; t.hold = false; await t.done();
  assert.deepEqual(ids(t.outbox()), ['a']);
});
test('sync: one note the store won\'t take doesn\'t hold up the others', async () => {
  const t = page({ outbox: [N('bad', 'x', 1), N('b', 'y', 2)] });
  const set = t.ctx.Store.set;
  t.ctx.Store.set = (c, id, d) => (id === 'bad' ? Promise.reject(new Error('bad path')) : set(c, id, d));
  t.deliver(); await t.done();
  assert.deepEqual(ids(t.outbox()), ['bad']);
  assert.deepEqual(t.texts(), ['y']);
});
test('sync: same id, different text: both end up in the account', async () => {
  const t = page({ outbox: [N('a', 'computer', 2)], cloud: [N('a', 'phone', 1)] });
  t.deliver(); await t.done();
  assert.deepEqual(t.texts(), ['computer', 'phone']);
  assert.deepEqual(t.outbox(), []);
  assert.equal(t.shown().length, 2);
  assert.equal(writes(t, 'set').length, 1);
});
test('sync: 130 notes all go up', async () => {
  const t = page({ outbox: Array.from({ length: 130 }, (x, i) => N('n' + i, 't' + i, i)) });
  t.deliver(); await t.done();
  assert.equal(t.cloud.size, 130);
  assert.deepEqual(t.outbox(), []);
  assert.equal(t.moved().length, 130);
});

// ---- saving, deleting, sending ----
test('save: the note is on this device before anything is sent to the store', async () => {
  const t = page();
  t.act['fb-open'](); t.box.value = '  My idea '; t.act['fb-save']();
  assert.deepEqual(t.outbox().map((n) => n.text), ['My idea']);
  assert.deepEqual(t.calls, []);
  assert.equal(t.open, false);
  t.deliver(); await t.done();
  assert.deepEqual(t.texts(), ['My idea']);
});
test('save with storage full: straight to the account; only if that fails too, the toast and her text stay', async () => {
  const t = page();
  t.deliver(); t.noDisk = () => true;
  t.act['fb-open'](); t.box.value = 'Keep me'; await t.act['fb-save']();
  assert.deepEqual(t.texts(), ['Keep me']);
  assert.equal(t.open, false);
  t.noStore = true;
  t.act['fb-open'](); t.box.value = 'Still here'; await t.act['fb-save']();
  assert.equal(t.open, true);
  assert.equal(t.box.value, 'Still here');
  assert.equal(t.toasts.pop(), 'Couldn\'t save the note. Try again.');
  t.box.value = 'Again'; t.noStore = false; await t.act['fb-save']();   // not stuck busy
  assert.deepEqual(t.texts(), ['Again', 'Keep me']);
  const early = page();                                       // the account hasn't answered yet: nothing goes to it
  early.noDisk = () => true;
  early.act['fb-open'](); early.box.value = 'Early'; await early.act['fb-save']();
  assert.deepEqual(early.calls, []);
  assert.equal(early.box.value, 'Early');
  assert.equal(early.toasts.length, 1);
});
test('delete: gone from both places, also when storage is blocked', async () => {
  const t = page({ outbox: [N('a', 'x', 1)], cloud: [N('b', 'y', 2), N('c', 'z', 3, { sent: true })] });
  t.offline = true; t.deliver(); await t.done();
  t.act['fb-open'](); t.box.value = 'typing';
  t.act['fb-del']({ getAttribute: () => 'a' });
  t.noDisk = () => true;
  t.act['fb-del']({ getAttribute: () => 'b' });
  t.act['fb-del']({ getAttribute: () => 'c' });               // sent meanwhile: not deleted
  assert.deepEqual(ids(t.shown()), ['c']);
  assert.equal(t.box.value, 'typing');
  await t.done();
  assert.deepEqual(Array.from(t.cloud.keys()), ['c']);
  assert.deepEqual(t.outbox(), []);
});
test('delete: a refused start of the delete brings the note back', async () => {
  const t = page({ cloud: [N('b', 'y', 2)] });
  t.deliver(); t.act['fb-open'](); t.noStore = true;
  t.act['fb-del']({ getAttribute: () => 'b' });
  await tick();
  assert.deepEqual(ids(t.shown()), ['b']);
  assert.equal(t.toasts.pop(), 'Couldn\'t delete the note. Try again.');
});
test('send: one message with the notes of both devices, and both are marked sent', async () => {
  const t = page({ outbox: [N('pc', 'computer note', 2)], cloud: [N('ph', 'phone note', 1), N('old', 'sent before', 0, { sent: true })] });
  t.offline = true; t.deliver(); await t.done();
  t.act['fb-open']();
  assert.equal(t.sendLabel, 'Send to Eric (2)');
  const p = t.act['fb-send']();
  assert.equal(t.shares.length, 1);                           // before any await: the tap still counts
  await p;
  assert.match(t.shares[0], /^Book Nook feedback \(2\)[\s\S]*phone note[\s\S]*computer note/);
  assert.doesNotMatch(t.shares[0], /sent before/);
  await t.done();
  assert.ok(Array.from(t.cloud.values()).every((n) => n.sent));
  assert.ok(t.shown().every((n) => n.sent));
});
test('send: only what was in the message is marked sent', async () => {
  const t = page({ cloud: [N('a', 'x', 1)] });
  t.deliver(); t.act['fb-open']();
  t.onShare = () => { t.cloud.set('b', N('b', 'arrived meanwhile', 2)); t.deliver(); return Promise.resolve(); };
  await t.act['fb-send'](); await t.done();
  assert.equal(t.cloud.get('a').sent, true);
  assert.equal(t.cloud.get('b').sent, false);
  const many = page({ cloud: Array.from({ length: 120 }, (x, i) => N('n' + i, 't' + i, i)) });
  many.deliver(); many.act['fb-open'](); await many.act['fb-send'](); await many.done();
  assert.equal(Array.from(many.cloud.values()).filter((n) => n.sent).length, 100);
  assert.equal(many.shown().filter((n) => !n.sent).length, 20);
});
test('send: a cloud note with the same id but another text is not marked sent', async () => {
  const t = page({ outbox: [N('a', 'computer', 2)], cloud: [N('a', 'phone', 1)] });
  t.act['fb-open']();                                         // the cloud list arrives while the share menu is open
  t.onShare = () => { t.deliver(); return Promise.resolve(); };
  await t.act['fb-send'](); await t.done();
  const by = (x) => Array.from(t.cloud.values()).find((n) => n.text === x);
  assert.equal(by('phone').sent, false);
  assert.equal(by('computer').sent, true);
});
test('send: closing the share menu marks nothing', async () => {
  const t = page({ cloud: [N('a', 'x', 1)] });
  t.deliver(); t.act['fb-open'](); t.box.value = 'typed';
  t.onShare = () => Promise.reject(Object.assign(new Error('no'), { name: 'AbortError' }));
  await t.act['fb-send'](); await t.done();
  assert.ok(Array.from(t.cloud.values()).every((n) => !n.sent));
  assert.equal(t.cloud.size, 2);
});
test('send with storage full: the typed note is in the message and ends up sent in the account', async () => {
  const t = page();
  t.deliver(); t.noDisk = () => true;
  t.act['fb-open'](); t.box.value = 'typed';
  const p = t.act['fb-send']();
  assert.match(t.shares[0], /typed/);
  await p; await t.done();
  assert.deepEqual(Array.from(t.cloud.values()).map((n) => [n.text, n.sent]), [['typed', true]]);
});

// ---- the open sheet ----
test('open sheet: new cloud notes appear without touching the text box', async () => {
  const t = page();
  t.deliver(); t.act['fb-open']();
  const box = t.box, was = t.sheetHtml; box.value = 'half a thou';
  assert.equal(t.listHtml, ''); assert.equal(t.sendLabel, '');
  t.cloud.set('a', N('a', 'from the phone', 1)); t.deliver();
  assert.match(t.listHtml, /from the phone/); assert.equal(t.sendLabel, 'Send to Eric (1)');
  t.cloud.set('b', N('b', 'another', 2)); t.deliver();
  assert.match(t.listHtml, /another/); assert.equal(t.sendLabel, 'Send to Eric (2)');
  t.cloud.clear(); t.deliver();
  assert.equal(t.listHtml, ''); assert.equal(t.sendLabel, '');
  assert.equal(t.box, box); assert.equal(box.value, 'half a thou'); assert.equal(t.sheetHtml, was);
});
test('open sheet: a press in progress is not interrupted; the list follows right after', async () => {
  const t = page();
  t.deliver(); t.act['fb-open']();
  t.ctx.pointerActive = true;
  t.cloud.set('a', N('a', 'from the phone', 1)); t.deliver();
  assert.equal(t.listHtml, '');
  t.ctx.pointerActive = false;
  await new Promise((r) => setTimeout(r, 250));
  assert.match(t.listHtml, /from the phone/);
});
test('sheet text says where the notes are kept', () => {
  const t = page(); t.act['fb-open']();
  assert.match(t.sheetHtml, /Your notes are saved to your account, so they show on your phone and your computer\. Eric gets them when you tap Send\./);
  assert.doesNotMatch(html, /saved on this phone/);
});

// ---- wiring ----
test('wiring: watcher, sign-out, and not part of the five data sets', () => {
  assert.match(html, /const STORE_COLS = \[[^\]]*'feedback'\];/);
  const start = html.slice(html.indexOf('function startWatchers('), html.indexOf('// ---- sign-in gate ----'));
  assert.match(start, /watchOffs\.push\(Store\.watch\('feedback', fbDelivered\)\);/);
  assert.doesNotMatch(start, /(ready|allReady)\('feedback'\)/);
  assert.match(html, /allLoadedSet\.size < 5/);
  const stop = html.slice(html.indexOf('function stopWatchers('), html.indexOf('function startWatchers('));
  assert.match(stop, /S\.feedback = \[\]; S\.feedbackLoaded = false; FB\.tried = \{\};/);
  assert.doesNotMatch(html.slice(html.indexOf('function liveState('), html.indexOf('function liveState(') + 200).split('\n')[0], /feedback/);
});
test('store: a feedback document is a clean note under its own id, or nothing', () => {
  const src = html.match(/<script id="store">([\s\S]*?)<\/script>/)[1], disk = {};
  const ctx = { Core: C, TEST_MODE: true, console: console, window: { addEventListener: () => {} },
    localStorage: { getItem: (k) => (k in disk ? disk[k] : null), setItem: (k, v) => { disk[k] = v; } } };
  vm.runInNewContext(src + '\n;globalThis.norm = storeNormDoc; globalThis.LS = LocalStore;', ctx);
  assert.deepEqual(plain(ctx.norm('feedback', 'doc1', { id: 'other', kind: 'nope', text: ' hi ', at: 4, updatedAt: 9 })),
    { id: 'doc1', kind: 'idea', text: 'hi', where: '', ver: '', at: 4, sent: false });
  assert.equal(ctx.norm('feedback', 'doc1', { text: '  ' }), null);
  assert.equal(ctx.norm('feedback', 'doc1', null), null);
});
test('test mode: the outbox key is not the key LocalStore keeps the collection under', () => {
  const m = html.match(/const FB_KEY = TEST_MODE \? '([^']+)' : '([^']+)';/);
  assert.equal(m[2], KEY);                                    // where her existing notes are
  assert.notEqual(m[1], 'booknook-test:feedback');
});
