// 2.10: the romance.io link, the level from before she read a book, spice in the Library, and the Spice levels list.
// The page's own functions run on a tiny DOM with a made-up library and store. Every book here is made up.
const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm');
const { loadCore } = require('./load-core');
const tinyDom = require('./tiny-dom');
const C = loadCore();
const html = fs.readFileSync('index.html', 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));   // vm objects have their own prototypes
const T = '2026-12-24', T0 = Date.UTC(2026, 9, 1), T1 = Date.UTC(2026, 10, 1), T2 = Date.UTC(2026, 11, 1), NOW = Date.UTC(2026, 11, 24, 12);
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

function uiFn(name) {
  const m = new RegExp('\\n(?:async )?function ' + name.replace('$', '\\$') + '\\(').exec(html);
  assert.ok(m, 'found function ' + name);
  const line = html.slice(m.index + 1, html.indexOf('\n', m.index + 1));
  if (/\}\s*(?:\/\/.*)?$/.test(line)) return line + '\n';
  return html.slice(m.index + 1, html.indexOf('\n}\n', m.index) + 2) + '\n';
}
function uiConst(name) {
  const i = html.search(new RegExp('\\n(?:const|let) ' + name + ' = '));
  assert.ok(i >= 0, 'found ' + name);
  return html.slice(i + 1, html.slice(i).search(/;(?:\s*\/\/.*)?\n/) + i + 1).replace(/^(const|let) /, 'var ') + '\n';
}
function uiAction(name) {
  const i = html.indexOf("\n  '" + name + "': "), from = i + ("\n  '" + name + "': ").length;
  assert.ok(i >= 0, 'found action ' + name);
  const line = html.slice(from, html.indexOf('\n', from));
  return /\},?$/.test(line) ? line.replace(/,$/, '') : html.slice(from, html.indexOf('\n  }', from) + 4);
}
const LIST = html.slice(html.indexOf('// ---- Spice levels (2.10): every book'), html.indexOf('// All five data sets have loaded once')).replace(/^const /gm, 'var ');
assert.ok(LIST.length > 2000);
const FNS = ['esc', '$', 'nounCount', 'hasProp', 'busyAttr', 'isBusy', 'bookFromEl', 'backHeader', 'coverEl', 'hashStr', 'fin', 'fmtNum', 'starsHtml', 'icon', 'formatIcons', 'chip',
  'spiceMini', 'spicePick', 'spiceControl', 'spiceLabel', 'romanceLink', 'spiceWasHtml', 'finSpiceHtml', 'openFinished', 'finSheetHtml', 'setFinSpice', 'soonInfo', 'todayKeyNow',
  'bookLabel', 'libFiltered', 'libSelect', 'libSelects', 'libSearchHtml', 'libBookHtml', 'libSpiceText', 'openLibSpice', 'setLibSpice', 'libFiltersHtml', 'libListHtml', 'paintLib', 'render', 'restoreHeldFocus'];
const CONSTS = ['STATUS_ORDER', 'STATUS_LABELS', 'FORMAT_ORDER', 'FORMAT_LABELS', 'PATHS', 'SPICE_SVG', 'SPICE_MINI', 'CLOTH', 'LIB', 'LIB_SORTS', 'LIB_SPICE', 'AFTER_RENDER', 'PATCH_RENDER'];
const ACTS = ['book-spice', 'fin-spice', 'fin-save', 'lib-spice', 'lib-spice-set', 'lib-spice-clear', 'lib-spice-done', 'lib-clear', 'home-see', 'sheet-cancel'];

const bk = (id, o) => C.normalizeBook(Object.assign({ id: id, title: 'Book ' + id, authors: ['Rowan Ash'], status: 'want', formats: ['kindle'], pageCount: 300, updatedAt: T0, createdAt: T0 }, o || {}));
const read = (o) => Object.assign({ readId: 'r1', status: 'read', start: T0, finish: T1, rating: 4 }, o || {});

// The app around those functions. o.route: the screen; t.fail: saves are refused; t.hold: saves and their snapshots wait for t.go().
function page(books, o) {
  o = o || {};
  const dom = tinyDom(), t = { dom: dom, toasts: [], updates: [], routes: [], waiting: [], whole: 0, fail: false, hold: false };
  dom.root.innerHTML = '<main id="app"></main><div id="sheet"></div>';
  const app = dom.document.getElementById('app'), host = dom.document.getElementById('sheet');
  const put = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(app), 'innerHTML');
  Object.defineProperty(app, 'innerHTML', { get: function () { return put.get.call(app); }, set: function (h) { t.whole++; put.set.call(app, h); } });
  const S = { user: { uid: 'u1' }, books: [], booksById: {}, sessions: [], opens: [], settings: C.normalizeSettings({}) };
  t.library = (list) => { S.books = list.map(C.normalizeBook); S.booksById = {}; S.books.forEach((b) => { S.booksById[b.id] = b; }); };
  t.library(books);
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
  const ctx = {
    Core: C, S: S, FIN: null, GATE: { mode: null }, route: { name: o.route || 'spice' }, fadeTimer: null, navPending: false, renderDirty: false, renderDay: '', editGroup: null, FOCUS_HOLD: '',
    SCREENS: {}, ACTIONS: {}, busy: new Set(), TITLES: { spice: 'Spice levels', library: 'Library' }, CSS: { escape: (x) => x }, document: dom.document, Date: FakeDate, console: { error: () => { t.logged = true; } },
    endStagger: () => {}, stopTick: () => {}, startTick: () => {}, isWide: () => false, isDesk: () => false, patchLibDesk: () => false, wakeRelease: () => {}, feedbackBtn: () => '', haptic: () => {}, finBanner: () => '', header: (x) => '<h1>' + x + '</h1>',
    localKey: () => T, keyToTs: () => T2, stopOpenForStatus: async (b) => { if (o.onStop) o.onStop(t, b); return false; }, openNextInSeries: () => false, chFinished: () => {}, holdFocus: () => {},
    go: (r) => { t.routes.push(r); }, toast: (m) => { t.toasts.push(m); }, sheet: (h) => { host.innerHTML = h; }, closeSheet: () => { host.innerHTML = ''; },
    Store: { update: (col, id, patch) => {
      t.updates.push([id, plain(patch)]);
      const write = () => {
        if (t.fail) throw new Error('refused');
        t.library(S.books.map((b) => (b.id === id ? Object.assign({}, b, patch, { updatedAt: NOW }) : b)));
        ctx.render();   // the watcher
      };
      return t.hold ? new Promise((res, rej) => t.waiting.push(() => { try { write(); res(); } catch (e) { rej(e); } })) : Promise.resolve().then(write);
    } }
  };
  vm.runInNewContext(CONSTS.map(uiConst).join('') + FNS.map(uiFn).join('') + LIST + ACTS.map((a) => 'ACTIONS[' + JSON.stringify(a) + '] = ' + uiAction(a) + ';\n').join('')
    + "SCREENS.library = function () { return libFiltersHtml() + '<div id=\"lib-list\">' + libListHtml() + '</div>'; };", ctx, { filename: 'index.html#spice' });
  t.ctx = ctx; t.S = S; t.app = app; t.host = host;
  t.$ = (s) => dom.document.querySelector(s); t.$$ = (s) => dom.document.querySelectorAll(s);
  t.tap = (el) => { assert.ok(el, 'something to tap'); if (el.disabled) return undefined; el.focus(); return ctx.ACTIONS[el.getAttribute('data-act')](el); };
  t.rows = () => t.$$('#sp-list li').map((n) => n.getAttribute('data-sp'));
  t.row = (id) => t.$$('#sp-list li').find((n) => n.getAttribute('data-sp') === id);
  t.pep = (id, v) => t.row(id).querySelector('[data-v="' + v + '"]');
  t.level = (id) => t.row(id).querySelector('.sp-ctl .sub').textContent;
  t.count = () => t.$('#sp-count').textContent;
  t.heads = () => t.$$('#sp-list h3').map((n) => n.textContent);
  t.leave = () => { app.innerHTML = '<p>Home</p>'; ctx.resetSpiceUi(); };
  t.go = () => { const w = t.waiting; t.waiting = []; w.forEach((f) => f()); };
  if (o.route !== 'none') ctx.render();
  t.whole = 0;
  return t;
}

// ---- 1. the lookup link ----
const q = (o) => decodeURIComponent(C.lookupUrls(o).romance.replace(/^https:\/\/www\.google\.com\/search\?q=/, ''));
test('lookupUrls: romance is a web search of romance.io for the bare title and first author', () => {
  assert.equal(C.lookupUrls({ title: 'Ember & Tide (Moths Book 2)', authors: ['Odile Venn', 'Hal Brandt'], isbn13: '9780000000017' }).romance,
    'https://www.google.com/search?q=site%3Aromance.io%20Ember%20%26%20Tide%20Odile%20Venn');
  assert.equal(q({ title: 'Nine Winters', authors: [] }), 'site:romance.io Nine Winters');
  assert.equal(q({ title: '', authors: [' Hal Brandt '] }), 'site:romance.io Hal Brandt');
  assert.equal(q({}), 'site:romance.io');
  assert.match(C.lookupUrls({ title: 'Nine Winters' }).goodreads, /goodreads\.com\/search\?q=Nine%20Winters$/);
});
test('the link: new tab, no opener, escaped, the same words, a 44px target in the brass link style', () => {
  const t = page([], { route: 'none' }), a = t.ctx.romanceLink(bk('a', { title: 'A "Quoted" <b>Moth</b>' }), 'k"1');
  assert.match(a, /^<a class="sp-link" href="https:\/\/www\.google\.com\/search\?q=site%3Aromance\.io[^"<>]*" target="_blank" rel="noopener noreferrer" data-focus-key="k&quot;1">Look it up on romance\.io<\/a>$/);
  assert.match(html, /\.sp-link\{[^}]*min-height:44px[^}]*color:var\(--brass\);font-weight:600;text-decoration:underline\}/);
});
test('Book Nook itself never asks romance.io for anything', () => {
  const code = html.split('\n').filter((l) => /romance\.io/i.test(l) && !/^\s*(\/\/|\/\*)/.test(l) && !/^  \{v:29,/.test(l));
  assert.equal(code.length, 2, code.join('\n'));
  assert.ok(code.some((l) => l.includes("['site:romance.io', Core.kindleBare(b.title)")) && code.some((l) => l.includes('>Look it up on romance.io</a>')));
  assert.ok(!/https?:\/\/[\w.]*romance\.io/i.test(html));
  assert.equal(html.split('.romance)').length - 1, 1, 'the address is used once: in the link');
  assert.ok(!/romance/i.test(fs.readFileSync('sw.js', 'utf8')));
});

// ---- 2. the level from before ----
test('spiceBefore: normalised like spice; kept in export, backup, restore, lookups and status changes', () => {
  [0, 1, 5].forEach((v) => assert.strictEqual(C.normalizeBook({ id: 'x', spiceBefore: v }).spiceBefore, v));
  [undefined, null, '3', 2.5, 6, -1, NaN, true, [], {}].forEach((v) => assert.strictEqual(C.normalizeBook({ id: 'x', spiceBefore: v }).spiceBefore, null, String(v)));
  const b = bk('a', { status: 'read', spice: 5, spiceBefore: 0, reads: [read()] }), state = { books: [b], sessions: [], openSessions: [], notes: [], settings: {} };
  const back = C.importJSON(C.exportJSON(state));
  assert.strictEqual(back.books[0].spiceBefore, 0);
  const cloud = C.makeBackup(T, state, NOW, 400, 'daily');
  assert.strictEqual(C.importJSON(C.joinBackup(cloud.head, cloud.parts.map((p) => p.doc))).books[0].spiceBefore, 0);
  const plan = C.restorePlan({ books: [bk('a', { status: 'read', spice: 5, reads: [read()] })] }, back);
  assert.deepEqual(plan.books.set.map((x) => x.spiceBefore), [0]);
  assert.strictEqual(C.enrichFromLookup(b, { publisher: 'Test House' }).spiceBefore, 0);
  [C.readAgain(b, NOW), C.markWant(b), C.pauseRead(b, NOW), C.startReading(b, NOW), C.dnfRead(b, {}, NOW), C.finishRead(b, {}, NOW), C.setPos(b, 5, NOW)].forEach((p) => assert.ok(!('spiceBefore' in p) && !('spice' in p)));
});
test('imports, tags, series and Edit write only their own fields, so spiceBefore stays', () => {
  const mine = bk('a', { title: 'Ember Tide', status: 'read', spice: 5, spiceBefore: 2, reads: [read()], tags: ['Cosy'], series: 'Moths' });
  const plan = C.planImport({ books: [mine], sessions: [], notes: [] }, { backup: true, books: [bk('z', { title: 'Ember Tide', status: 'read', cover: 'https://example.com/c.jpg', reads: [read({ readId: 'r9', finish: T2 })] })], sessions: [], notes: [] });
  assert.equal(plan.bookPatches.length, 1); assert.ok(!('spice' in plan.bookPatches[0]) && !('spiceBefore' in plan.bookPatches[0]));
  assert.ok(!/spice/i.test(uiFn('editPatch') + uiFn('writeTagChanges') + uiFn('writeSeriesPlan')));
});
test('spiceWas: the level kept, else the one a first finish would keep', () => {
  assert.strictEqual(C.spiceWas(bk('a', { spice: 3 })), 3); assert.strictEqual(C.spiceWas(bk('a', { spice: 0 })), 0); assert.strictEqual(C.spiceWas(bk('a')), null);
  assert.strictEqual(C.spiceWas(bk('a', { spice: 4, reads: [read()] })), null, 'finished before 2.10: nothing');
  assert.strictEqual(C.spiceWas(bk('a', { spice: 4, spiceBefore: 2, reads: [read()] })), 2);
  assert.strictEqual(C.spiceWas(bk('a', { spice: 4, spiceBefore: 2 })), 2, 'an undone finish keeps the first one');
  assert.strictEqual(C.spiceWas(bk('a', { spice: 4, reads: [read({ status: 'dnf' })] })), 4, 'stopping is not finishing');
});
// Finish `book` through the sheet, tapping the given peppers first. o.meanwhile: what another device stores while the sheet is open.
async function finish(book, taps, o) {
  o = o || {};
  const t = page([book], { route: 'none', onStop: o.meanwhile && ((x) => x.library([Object.assign({}, book, o.meanwhile)])) });
  t.ctx.openFinished(t.S.booksById[book.id]);
  taps.forEach((v) => t.tap(t.host.querySelector('[data-v="' + v + '"]')));
  t.shown = t.$('#fin-spice').textContent;
  await t.tap(t.host.querySelector('[data-act="fin-save"]'));
  assert.equal(t.updates.length, 1);
  t.patch = t.updates[0][1]; t.book = t.S.booksById[book.id];
  return t;
}
const now = (o) => bk('a', Object.assign({ status: 'reading', reads: [{ readId: 'r1', status: 'reading', start: T0 }] }, o));
test('the first finish keeps the level the book had, changed or not, 0 counts too', async () => {
  let t = await finish(now({ spice: 3 }), [5]);
  assert.deepEqual([t.book.status, t.book.spice, t.book.spiceBefore], ['read', 5, 3]);
  t = await finish(now({ spice: 3 }), []);
  assert.strictEqual(t.patch.spiceBefore, 3); assert.ok(!('spice' in t.patch));
  t = await finish(now({ spice: 0 }), [2]);
  assert.deepEqual([t.book.spice, t.book.spiceBefore], [2, 0]);
  t = await finish(now({ spice: 3 }), [3]);
  assert.deepEqual([t.book.spice, t.book.spiceBefore], [null, 3], 'cleared while finishing');
  t = await finish(now({}), [4]);
  assert.ok(!('spiceBefore' in t.patch), 'no level before: nothing to keep'); assert.strictEqual(t.book.spiceBefore, null);
});
test('want, paused and did-not-finish books finished through the sheet count too', async () => {
  for (const o of [{ status: 'want', reads: [] }, { status: 'paused', reads: [{ readId: 'r1', status: 'paused', start: T0 }] }, { status: 'dnf', reads: [read({ status: 'dnf' })] }]) {
    assert.strictEqual((await finish(now(Object.assign({ spice: 2 }, o)), [4])).book.spiceBefore, 2, o.status);
  }
  assert.equal(html.split('Core.finishRead(').length - 1, 1, 'the sheet is the only way to finish');
});
test('it is the stored level at save time, not the one the sheet opened with', async () => {
  const t = await finish(now({ spice: 3 }), [5], { meanwhile: { spice: 1 } });
  assert.deepEqual([t.patch.spice, t.patch.spiceBefore], [5, 1]);
});
test('a reread, a book finished earlier and an undone finish', async () => {
  const again = { status: 'reading', reads: [read(), { readId: 'r2', status: 'reading', start: T2 }] };
  let t = await finish(now(Object.assign({ spice: 4, spiceBefore: 2 }, again)), [5]);
  assert.ok(!('spiceBefore' in t.patch)); assert.deepEqual([t.book.spice, t.book.spiceBefore], [5, 2]);
  t = await finish(now(Object.assign({ spice: 4 }, again)), [5]);
  assert.ok(!('spiceBefore' in t.patch)); assert.strictEqual(t.book.spiceBefore, null);
  assert.doesNotMatch(t.shown, /Was /);
  t = await finish(now({ spice: 3 }), [5]);
  const undone = C.normalizeBook(Object.assign({}, t.book, C.startReading(t.book, NOW)));
  assert.equal(C.timesRead(undone), 0);
  t = await finish(undone, [1]);
  assert.ok(!('spiceBefore' in t.patch)); assert.deepEqual([t.book.spice, t.book.spiceBefore], [1, 3], 'the level from before the first finish');
});
test('setting spice on the book page never touches spiceBefore', async () => {
  for (const o of [{ spice: 3 }, { status: 'read', spice: 3, spiceBefore: 1, reads: [read()] }]) {
    const t = page([bk('a', o)], { route: 'none' });
    t.dom.root.insertAdjacentHTML('beforeend', '<div id="ctl">' + t.ctx.spiceControl(3, 'book-spice', 'l', 'a') + '</div>');
    await t.tap(t.$('#ctl [data-v="5"]'));
    assert.deepEqual(t.updates, [['a', { spice: 5 }]]);
  }
});
test('the finish sheet: "Was 3 before you read it" follows her pick; the link, the stars and the review stay', () => {
  const t = page([now({ spice: 3 })], { route: 'none' });
  t.ctx.openFinished(t.S.booksById.a);
  const link = t.$('#sheet .sp-link'), box = t.$('#fin-review'), stars = t.$('#sheet [data-stars]'), text = () => t.$('#fin-spice').textContent;
  assert.ok(link && t.host.innerHTML.indexOf('id="fin-spice"') < t.host.innerHTML.indexOf('sp-link') && t.host.innerHTML.indexOf('sp-link') < t.host.innerHTML.indexOf('id="fin-review"'));
  assert.doesNotMatch(text(), /Was/);
  t.ctx.FIN.review = 'typed'; t.ctx.FIN.rating = 4;
  const tap = (v) => t.tap(t.host.querySelector('[data-v="' + v + '"]'));
  tap(5); assert.match(text(), /5 of 5 · tap again to clearWas 3 before you read it$/);
  assert.equal(t.dom.document.activeElement.getAttribute('data-focus-key'), 'fin-spice-5');
  tap(3); assert.doesNotMatch(text(), /Was/);
  tap(3); assert.match(text(), /Not rated yetWas 3 before you read it$/);
  assert.deepEqual([t.ctx.FIN.review, t.ctx.FIN.rating], ['typed', 4]);
  assert.ok(t.$('#sheet .sp-link') === link && t.$('#fin-review') === box && t.$('#sheet [data-stars]') === stars, 'not redrawn');
  const none = page([now({ spice: 0 })], { route: 'none' });
  none.ctx.openFinished(none.S.booksById.a); none.tap(none.host.querySelector('[data-v="1"]'));
  assert.match(none.$('#fin-spice').textContent, /Was no spice before you read it$/);
  const blank = page([now({})], { route: 'none' });
  blank.ctx.openFinished(blank.S.booksById.a); blank.tap(blank.host.querySelector('[data-v="1"]'));
  assert.doesNotMatch(blank.$('#fin-spice').textContent, /Was/);
  const again = page([now({ spice: 4, spiceBefore: 2, reads: [read(), { readId: 'r2', status: 'reading', start: T2 }] })], { route: 'none' });
  again.ctx.openFinished(again.S.booksById.a);
  assert.match(again.$('#fin-spice').textContent, /Was 2 before you read it$/, 'already kept');
});
test('the book page line: only when kept, finished and different', () => {
  const t = page([], { route: 'none' }), src = /const spice = ('<section class="card"><h3 id="bk-sp-l">[\s\S]*?'<\/section>');\n/.exec(html)[1];
  const card = (o) => { t.ctx.b = bk('a', o); return vm.runInContext(src, t.ctx); };
  const done = { status: 'read', reads: [read()] };
  assert.match(card(Object.assign({ spice: 5, spiceBefore: 3 }, done)), /5 of 5 · tap again to clear<\/p><p class="sub">Was 3 before you read it<\/p><a class="sp-link"/);
  assert.match(card(Object.assign({ spice: 1, spiceBefore: 0 }, done)), /Was no spice before you read it/);
  assert.match(card(Object.assign({ spiceBefore: 3 }, done)), /Not rated yet<\/p><p class="sub">Was 3 before you read it/);
  [Object.assign({ spice: 3, spiceBefore: 3 }, done), Object.assign({ spice: 3 }, done), { spice: 5, spiceBefore: 3 }, {}].forEach((o) => {
    assert.doesNotMatch(card(o), /Was /); assert.match(card(o), /<a class="sp-link"/, 'the link is always there');
  });
});

// ---- 3. the Library ----
const SHELF = [bk('p3', { spice: 3, tags: ['Cosy'], updatedAt: 6 }), bk('p1', { spice: 1, updatedAt: 5 }), bk('p5', { spice: 5, updatedAt: 4 }), bk('no', { spice: 0, updatedAt: 3 }), bk('un', { updatedAt: 2, status: 'read', reads: [read()] }),
  bk('out', { spice: 2, publishedDate: '2027-05-01', updatedAt: 1 })];
test('filterBooks: spice levels and not rated, alone, together and with the other filters', () => {
  const ids = (f) => C.filterBooks(SHELF, f, 'recent').map((b) => b.id).join();
  assert.equal(ids({ spice: [3] }), 'p3'); assert.equal(ids({ spice: [5, 1] }), 'p1,p5'); assert.equal(ids({ spice: [0] }), 'no');
  assert.equal(ids({ spice: ['none'] }), 'un'); assert.equal(ids({ spice: ['none', 0, 3] }), 'p3,no,un');
  [[], undefined, null, 3, 'none'].forEach((v) => assert.equal(ids({ spice: v }), 'p3,p1,p5,no,un,out', String(v)));
  assert.equal(ids({ spice: [3, 5], tag: 'Cosy' }), 'p3'); assert.equal(ids({ spice: ['none'], status: 'want' }), ''); assert.equal(ids({ spice: ['none', 1], rating: 3 }), 'un');
  assert.equal(ids({ spice: [1, 3], q: 'book p1' }), 'p1');
});
test('list and grid: as many small peppers as the level, said in the label; none for 0 and not rated', () => {
  const t = page(SHELF, { route: 'library' });
  for (const view of ['grid', 'list']) {
    t.ctx.LIB.view = view; t.ctx.render();
    const row = (id) => t.$('#lib-list [data-id="' + id + '"]'), n = (id) => row(id).querySelectorAll('.sp-mini svg').length, label = (id) => row(id).getAttribute('aria-label');
    assert.deepEqual(['p1', 'p3', 'p5', 'out', 'no', 'un'].map(n), [1, 3, 5, 2, 0, 0], view);
    assert.equal(label('p3'), 'Book p3 by Rowan Ash, spice 3 of 5'); assert.equal(label('no'), 'Book no by Rowan Ash, no spice'); assert.equal(label('un'), 'Book un by Rowan Ash');
    assert.match(label('out'), /^Book out by Rowan Ash, .*, spice 2 of 5$/);
    assert.equal(row('no').querySelectorAll('.sp-mini').length, 0);
    const g = row('p3').querySelectorAll('.sp-mini');
    assert.equal(g.length, 1); assert.equal(g[0].getAttribute('aria-hidden'), 'true'); assert.equal(g[0].querySelectorAll('[aria-hidden]').length, 0, 'one group');
    assert.equal(g[0].querySelector('svg').getAttribute('width'), '14');
    assert.ok(g[0].parent === (view === 'list' ? row('p3').querySelector('.line') : row('p3')), 'never on the title\'s line');
  }
});
test('the filter button and its sheet: toggles, label, the list behind, Clear, Done', () => {
  const t = page(SHELF, { route: 'library' }), btn = () => t.$('#lib-spice'), shown = () => t.$$('#lib-list [data-go]').map((n) => n.getAttribute('data-id')).join();
  assert.equal(btn().textContent, 'Any spice'); assert.ok(btn().parent.classList.contains('filters'));
  t.tap(btn());
  assert.equal(t.$('#sheet h3').textContent, 'Spice level');
  const all = t.$$('#sheet .chip');
  assert.deepEqual(all.map((n) => n.getAttribute('aria-label') || n.textContent), ['1 pepper', '2 peppers', '3 peppers', '4 peppers', '5 peppers', 'No spice', 'Not rated']);
  assert.deepEqual(all.map((n) => n.querySelectorAll('.sp-mini svg').length), [1, 2, 3, 4, 5, 0, 0]);
  const pick = (v) => t.tap(t.host.querySelector('[data-v="' + v + '"]')), on = () => t.$$('#sheet [aria-pressed="true"]').map((n) => n.getAttribute('data-v')).join();
  t.whole = 0;
  pick(3); assert.deepEqual([btn().textContent, shown(), on()], ['Spice: 3', 'p3', '3']);
  pick(2); assert.deepEqual([btn().textContent, shown(), on()], ['Spice: 2, 3', 'p3,out', '2,3']);
  pick(0); pick('none'); assert.deepEqual([btn().textContent, shown(), on()], ['Spice: 4 chosen', 'p3,no,un,out', '2,3,0,none']);
  assert.deepEqual(plain(t.ctx.LIB.spice), [2, 3, 0, 'none']);
  pick(2); pick(3); pick('none'); assert.deepEqual([btn().textContent, shown()], ['Spice: none', 'no']);
  pick(0); pick('none'); assert.deepEqual([btn().textContent, shown()], ['Spice: not rated', 'un']);
  t.tap(t.$('#sheet [data-act="lib-spice-clear"]')); assert.deepEqual([btn().textContent, shown(), on()], ['Any spice', 'p3,p1,p5,no,un,out', '']);
  assert.equal(t.whole, 0, 'the screen behind was never redrawn whole');
  pick(1); t.tap(t.$('#sheet [data-act="lib-spice-done"]'));
  assert.equal(t.host.innerHTML, ''); assert.equal(t.dom.document.activeElement, btn()); assert.equal(btn().textContent, 'Spice: 1');
  t.ctx.render(); assert.deepEqual([btn().textContent, shown()], ['Spice: 1', 'p1'], 'kept like the other filters');
  t.tap(btn()); assert.equal(on(), '1');
});
test('Clear filters and "See Want to read" clear spice too', () => {
  const t = page(SHELF, { route: 'library' });
  t.ctx.LIB.spice = [4]; t.ctx.render();
  t.tap(t.$('#lib-list [data-act="lib-clear"]'));
  assert.equal(t.ctx.LIB.spice.length, 0); assert.equal(t.$('#lib-spice').textContent, 'Any spice');
  t.ctx.LIB.spice = [4]; t.ctx.ACTIONS['home-see']({ getAttribute: () => 'want' }); assert.equal(t.ctx.LIB.spice.length, 0);
});
test('the sheet\'s way to the list: a count, gone at 0', () => {
  const t = page(SHELF, { route: 'library' }); t.tap(t.$('#lib-spice'));
  const row = t.$('#sheet [data-act="spice-open"]');
  assert.equal(row.textContent, 'Rate your books · 1 without a spice level');
  t.tap(row); assert.deepEqual(plain(t.routes), [{ name: 'spice' }]);
  const full = page([bk('a', { spice: 0 })], { route: 'library' }); full.tap(full.$('#lib-spice'));
  assert.equal(full.$('#sheet [data-act="spice-open"]'), null);
});

// ---- 4. the list ----
const TODO = [bk('d1', { status: 'dnf', updatedAt: 99, reads: [read({ status: 'dnf' })] }), bk('r1', { status: 'read', lastReadAt: 10, reads: [read()] }), bk('r2', { status: 'read', lastReadAt: 20, reads: [read()] }),
  bk('w1', { updatedAt: 5 }), bk('soon', { updatedAt: 90, publishedDate: '2027-05-01' }), bk('w2', { updatedAt: 7 }), bk('p1', { status: 'paused' }), bk('n1', { status: 'reading', lastReadAt: 30 }), bk('n2', { status: 'reading', lastReadAt: 40 }),
  bk('rated', { status: 'reading', spice: 2 }), bk('mild', { spice: 0 })];
test('spiceTodo: only unrated books; reading, paused, want (not out yet last), read, did not finish; the latest first', () => {
  assert.deepEqual(plain(C.spiceTodo(TODO, T).map((g) => [g.status, g.books.map((b) => b.id).join()])),
    [['reading', 'n2,n1'], ['paused', 'p1'], ['want', 'w2,w1,soon'], ['read', 'r2,r1'], ['dnf', 'd1']]);
  assert.equal(C.spiceTodo(TODO, '2027-06-01')[2].books[0].id, 'soon', 'out by then');
  assert.equal(C.spiceTodo([bk('a', { spice: 0 })], T).length, 0); assert.equal(C.spiceTodo(null, T).length, 0);
});
test('the screen: the count, headings with counts, rows with cover, title, author, peppers and the link', () => {
  const t = page(TODO);
  assert.equal(t.$('#app h1').textContent, 'Spice levels'); assert.ok(t.$('#app [data-act="back"]'));
  assert.equal(t.count(), '9 books without a spice level'); assert.equal(t.$('#sp-count').getAttribute('role'), 'status');
  assert.deepEqual(t.heads(), ['Reading · 2', 'Paused · 1', 'Want to read · 3', 'Read · 2', 'Did not finish · 1']);
  assert.equal(t.rows().join(), 'n2,n1,p1,w2,w1,soon,r2,r1,d1');
  const r = t.row('w1');
  assert.ok(r.querySelector('.cover.s')); assert.equal(r.querySelector('strong').textContent, 'Book w1'); assert.match(r.textContent, /Rowan Ash/);
  assert.equal(r.querySelectorAll('.sp-ctl button').length, 6); assert.equal(t.level('w1'), 'Not rated yet');
  const g = r.querySelector('.spice'); assert.equal(g.getAttribute('aria-labelledby'), r.querySelector('strong').id);
  assert.match(r.querySelector('.sp-link').getAttribute('href'), /site%3Aromance\.io%20Book%20w1%20Rowan%20Ash$/);
  const keys = t.$$('#app [data-focus-key]').map((n) => n.getAttribute('data-focus-key')); assert.equal(new Set(keys).size, keys.length, 'every control has its own key');
  assert.equal(t.$('#sp-more').innerHTML, '');
  assert.equal(page([bk('a')]).count(), '1 book without a spice level');
});
test('a tap saves; the row stays with its level, can be corrected and cleared, and only that row changes', async () => {
  const t = page(TODO), covers = t.$$('#sp-list .cover'), others = t.$$('#sp-list button').filter((n) => !t.row('w2').contains(n));
  t.tap(t.pep('w2', 4));
  assert.equal(t.count(), '8 books without a spice level', 'at once'); assert.equal(t.level('w2'), '4 of 5 · tap again to clear'); assert.equal(t.heads()[2], 'Want to read · 2');
  assert.ok(t.dom.document.activeElement === t.pep('w2', 4), 'focus stays on the pepper');
  await flush();
  assert.deepEqual(t.updates, [['w2', { spice: 4 }]]); assert.equal(t.S.booksById.w2.spice, 4);
  assert.equal(t.rows().join(), 'n2,n1,p1,w2,w1,soon,r2,r1,d1', 'nothing moved'); assert.equal(t.level('w2'), '4 of 5 · tap again to clear');
  t.tap(t.pep('w2', 0)); await flush(); assert.equal(t.level('w2'), 'No spice · tap again to clear'); assert.strictEqual(t.S.booksById.w2.spice, 0);
  t.tap(t.pep('w2', 0)); await flush(); assert.strictEqual(t.S.booksById.w2.spice, null); assert.equal(t.count(), '9 books without a spice level');
  assert.equal(t.whole, 0, 'never drawn whole again');
  assert.ok(t.$$('#sp-list .cover').every((n, i) => n === covers[i]), 'the same covers'); assert.ok(others.every((n) => n.isConnected), 'the other rows untouched');
  assert.ok(t.dom.document.activeElement === t.pep('w2', 0));
  assert.ok(t.updates.every((u) => Object.keys(u[1]).join() === 'spice'));
});
test('gone the next time the list is opened', async () => {
  const t = page(TODO); t.tap(t.pep('n2', 1)); await flush();
  t.leave(); t.ctx.render();
  assert.equal(t.rows().join(), 'n1,p1,w2,w1,soon,r2,r1,d1'); assert.equal(t.count(), '8 books without a spice level');
  assert.match(uiFn('showRoute'), /if \(r\.name === 'spice' && route\.name !== 'spice'\) resetSpiceUi\(\);/);
  t.ctx.resetSpiceUi(); t.ctx.render(); assert.equal(t.$('#sp-list').getAttribute('data-visit'), String(t.ctx.SPICE_UI.visit), 'an old list still on screen is never patched');
});
test('quick taps on several rows all save, whatever order the answers come in', async () => {
  const t = page(TODO); t.hold = true;
  t.tap(t.pep('n2', 1)); t.tap(t.pep('n1', 2)); t.tap(t.pep('w1', 3)); t.tap(t.pep('w1', 5));
  assert.equal(t.count(), '6 books without a spice level'); assert.equal(t.level('w1'), '5 of 5 · tap again to clear');
  t.go(); await flush();
  assert.deepEqual(['n2', 'n1', 'w1'].map((id) => t.S.booksById[id].spice), [1, 2, 5]);
  assert.deepEqual(['n2', 'n1', 'w1'].map((id) => t.level(id)[0]), ['1', '2', '5']); assert.equal(t.count(), '6 books without a spice level');
  assert.equal(Object.keys(t.ctx.SPICE_UI.wait).length, 0);
});
test('a store that answers before its data arrives: the row never flips back', async () => {
  const t = page(TODO); let late;
  t.ctx.Store.update = (c, id, p) => { late = () => { t.library(t.S.books.map((b) => (b.id === id ? Object.assign({}, b, p) : b))); t.ctx.render(); }; return Promise.resolve(); };
  t.tap(t.pep('n2', 3)); await flush(); t.ctx.render();
  assert.equal(t.level('n2'), '3 of 5 · tap again to clear');
  late(); assert.equal(t.level('n2'), '3 of 5 · tap again to clear'); assert.equal(Object.keys(t.ctx.SPICE_UI.wait).length, 0);
  t.library(t.S.books.map((b) => (b.id === 'n2' ? Object.assign({}, b, { spice: null }) : b))); t.ctx.render();
  assert.equal(t.level('n2'), 'Not rated yet', 'refused by the server later: what is stored');
});
test('a failed save puts the row back and says so; the others keep theirs', async () => {
  const t = page(TODO); t.tap(t.pep('n1', 2)); await flush();
  t.fail = true; t.tap(t.pep('n2', 4)); t.tap(t.pep('n1', 5)); await flush();
  assert.deepEqual(t.toasts, ["Couldn't save. Try again.", "Couldn't save. Try again."]);
  assert.equal(t.level('n2'), 'Not rated yet'); assert.equal(t.level('n1'), '2 of 5 · tap again to clear'); assert.equal(t.count(), '8 books without a spice level'); assert.equal(t.whole, 0);
  t.fail = false; t.tap(t.pep('n2', 4)); await flush(); assert.strictEqual(t.S.booksById.n2.spice, 4);
});
test('two taps on one row, the first refused: the second one stands', async () => {
  const t = page(TODO); t.hold = true; t.tap(t.pep('w1', 3)); t.tap(t.pep('w1', 5));
  t.fail = true; t.waiting.shift()(); await flush();
  assert.equal(t.level('w1'), '5 of 5 · tap again to clear'); assert.equal(t.toasts.length, 1);
  t.fail = false; t.go(); await flush(); assert.strictEqual(t.S.booksById.w1.spice, 5); assert.equal(t.level('w1'), '5 of 5 · tap again to clear');
});
test('40 rows at first, Show more adds the next 40 without redrawing the first', async () => {
  const many = []; for (let i = 0; i < 95; i++) many.push(bk('m' + i, { updatedAt: 1000 - i, status: i < 30 ? 'reading' : 'want' }));
  const t = page(many), first = t.$$('#sp-list .cover'), btn = () => t.$('#sp-more button');
  assert.equal(t.rows().length, 40); assert.deepEqual(t.heads(), ['Reading · 30', 'Want to read · 65'], 'counts of the whole group'); assert.equal(btn().textContent, 'Show more');
  t.tap(t.pep('m39', 2)); await flush();
  assert.equal(t.rows().length, 40, 'a rated row is not replaced by the next one');
  t.tap(btn()); assert.equal(t.rows().length, 80); assert.ok(t.row('m40').contains(t.dom.document.activeElement), 'on with the first new row');
  assert.ok(first.every((n, i) => n === t.$$('#sp-list .cover')[i])); assert.ok(btn());
  t.tap(btn()); assert.equal(t.rows().length, 95); assert.equal(btn(), null); assert.equal(t.rows().join(), many.map((b) => b.id).join()); assert.equal(t.whole, 0);
});
test('changes from another device: books come, go and change while the rest stays put', () => {
  const t = page(TODO), keep = t.row('w1');
  t.library(TODO.filter((b) => b.id !== 'p1' && b.id !== 'n2').map((b) => (b.id === 'w2' ? Object.assign({}, b, { spice: 5 }) : b.id === 'r1' ? Object.assign({}, b, { title: 'Ember <i>Tide</i>' }) : b))
    .concat([bk('new', { updatedAt: 999 }), bk('pz', { status: 'paused' })]));
  t.ctx.render();
  assert.equal(t.rows().join(), 'n1,pz,w2,w1,soon,new,r2,r1,d1'); assert.equal(t.level('w2'), '5 of 5 · tap again to clear'); assert.equal(t.row('r1').querySelector('strong').textContent, 'Ember <i>Tide</i>');
  assert.ok(t.row('w1') === keep && t.whole === 0); assert.deepEqual(t.heads().slice(0, 2), ['Reading · 1', 'Paused · 1']);
  t.library(TODO.map((b) => Object.assign({}, b, { status: 'read' }))); t.ctx.render(); assert.equal(t.rows().filter((id) => id === 'n1').length, 1, 'a new status never doubles a row');
});
test('nothing left: every book rated, now or already', async () => {
  const t = page([bk('a'), bk('b', { spice: 1 })]); t.tap(t.pep('a', 0)); await flush();
  assert.equal(t.count(), 'Every book has a spice level.'); assert.equal(t.rows().join(), 'a');
  t.leave(); t.ctx.render(); assert.equal(t.$('#sp-list'), null); assert.equal(t.$('#app .empty').textContent, 'Every book has a spice level.');
  t.library([bk('c')]); t.ctx.render(); assert.equal(t.rows().join(), 'c');
});
test('sign-out drops the visit: a late answer changes nothing', async () => {
  assert.match(uiFn('leaveLibrary'), /resetSpiceUi\(\);/);
  const t = page(TODO); t.hold = true; t.tap(t.pep('n2', 4));
  t.ctx.resetSpiceUi(); t.library([]); t.app.innerHTML = '<p>gate</p>'; t.ctx.route = { name: 'home' }; t.ctx.PATCH_RENDER.home = () => true;
  t.go(); await flush();
  assert.equal(t.app.innerHTML, '<p>gate</p>'); const ui = t.ctx.SPICE_UI;
  assert.deepEqual(plain([ui.groups, ui.max, ui.wait, ui.drawn]), [[], 40, {}, {}]);
});
test('titles, authors and ids are escaped everywhere', () => {
  const bad = '"><img src=x onerror=1>', t = page([bk('x"y', { title: bad, authors: [bad], status: 'reading' })]);   // the tiny DOM also refuses broken nesting
  assert.equal(t.$$('#app img').length, 0); assert.equal(t.$('#sp-list strong').textContent, bad);
  t.tap(t.$('#sp-list .pep')); assert.equal(t.updates[0][0], 'x"y');
  const lib = page([bk('x"y', { title: bad, authors: [bad], spice: 2 })], { route: 'library' });
  assert.equal(lib.$$('#app img').length, 0); assert.equal(lib.$('#lib-list [data-go]').getAttribute('aria-label'), bad + ' by ' + bad + ', spice 2 of 5');
});

// ---- wiring ----
test('route, title, Settings row, version', () => {
  assert.match(html, /const ROUTES = \[[^\]]*'spice'[^\]]*\]/); assert.match(html, /const TITLES = \{[^\n]*spice: 'Spice levels'/);
  assert.match(html, /const PATCH_NOTES = \[\n(?:  \{v:3\d[^\n]*\n)*  \{v:29, ver:'2\.10', date:'2026-12-24', title:'Spice levels', notes:\['Look a book\\'s spice level up on romance\.io, from its page or when you finish it\.','Change the level after reading and Book Nook still shows what it was before\.','See peppers in your Library, filter by spice, and rate your unrated books in one list\.'\]\},\n/);
  assert.match(html, /const APP_DISPLAY = PATCH_NOTES\[0\]\.ver;/);
  assert.ok(!/(?:Number|parseFloat|parseInt)\((?:APP_DISPLAY|[a-z]\w*\.ver\b)|\+(?:APP_DISPLAY|p\.ver)\b(?! )/.test(html), '2.10 is never read as a number');
  const note = C.normalizeFeedback([{ id: 'f1', text: 'Hi', at: NOW, ver: 'Book Nook 2.10 (build 29)' }])[0]; assert.equal(note.ver, 'Book Nook 2.10 (build 29)');
});
