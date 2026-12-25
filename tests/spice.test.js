// 2.7: the spice level of a book (Core, CSV, backups, the shared control, book page, Finished! sheet)
// and the move to Coming soon when a published date is changed to a future one. All test data is made up.
const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm');
const { loadCore } = require('./load-core');
const Core = loadCore();
const html = fs.readFileSync('index.html', 'utf8');

const T = '2026-12-24', T0 = Date.UTC(2026, 10, 1), T1 = Date.UTC(2026, 11, 1);
const plain = function (x) { return JSON.parse(JSON.stringify(x)); };   // vm objects have their own prototypes
const reading = function (o) {
  return Core.normalizeBook(Object.assign({ id: 'b1', title: 'Test Book', status: 'reading', formats: ['paperback'], pageCount: 300,
    publishedDate: '2024-05-01', reads: [{ readId: 'r1', status: 'reading', start: T0 }] }, o || {}));
};

// ---- the field ----
test('normalizeBook: spice keeps the integers 0 to 5, anything else is null', () => {
  [0, 1, 2, 3, 4, 5].forEach(function (v) { assert.strictEqual(Core.normalizeBook({ id: 'x', spice: v }).spice, v); });
  [undefined, null, '', '3', 2.5, 6, -1, NaN, Infinity, true, [], {}].forEach(function (v) {
    assert.strictEqual(Core.normalizeBook({ id: 'x', spice: v }).spice, null, String(v));
  });
  assert.strictEqual(Core.normalizeBook({ id: 'x' }).spice, null);
});
test('status changes, finishing, DNF, rereads and progress never write spice', () => {
  const b = reading({ spice: 4 });
  const done = Object.assign({}, b, Core.finishRead(b, { rating: 5, review: 'Good', finish: T1 }, T1));
  const patches = { finishRead: Core.finishRead(b, { rating: 2 }, T1), markWant: Core.markWant(b), pauseRead: Core.pauseRead(b, T1),
    startReading: Core.startReading(b, T1), dnfRead: Core.dnfRead(b, { reason: 'x' }, T1), setPos: Core.setPos(b, 50, T1),
    readAgain: Core.readAgain(done, T1), undoFinish: Core.markWant(done) };
  Object.keys(patches).forEach(function (k) {
    assert.ok(!('spice' in patches[k]), k);
    assert.equal(Core.normalizeBook(Object.assign({}, b, patches[k])).spice, 4, k);
  });
});
test('spice does not touch the star rating', () => {
  const b = reading({ status: 'read', spice: 5, reads: [{ readId: 'r1', status: 'read', rating: 2, start: T0, finish: T1 }] });
  assert.equal(Core.bookRating(b), 2);
  assert.equal(Core.bookRating(reading({ spice: 5 })), 0);
});
test('a looked-up or enriched book keeps its spice', () => {
  assert.equal(Core.enrichFromLookup(reading({ spice: 0 }), { publisher: 'Test House' }).spice, 0);
});
test('spice survives JSON export/import, a cloud backup and a restore', () => {
  const state = { books: [reading({ id: 'a', spice: 3 }), reading({ id: 'b', spice: 0 }), reading({ id: 'c' })], sessions: [], openSessions: [], notes: [], settings: {} };
  const levels = function (s) { return plain(s.books.map(function (b) { return b.spice; })); };
  assert.deepEqual(levels(Core.importJSON(Core.exportJSON(state))), [3, 0, null]);
  const bk = Core.makeBackup('2026-12-24', state, T1, 400, 'daily');
  const back = Core.importJSON(Core.joinBackup(bk.head, bk.parts.map(function (p) { return p.doc; })));
  assert.deepEqual(levels(back), [3, 0, null]);
  const now = plain(state); now.books[0].spice = null; now.books[1].spice = 5;
  const plan = Core.restorePlan(now, back);
  assert.deepEqual(plain(plan.books.set.map(function (b) { return [b.id, b.spice]; })), [['a', 3], ['b', 0]]);
});
test('books CSV: spice comes right after rating, spice_before right after spice, for any status', () => {
  const rows = Core.exportCSV('books', { books: [reading({ id: 'a', spice: 3, spiceBefore: 0 }), reading({ id: 'b', spice: 0, spiceBefore: 5 }), reading({ id: 'c' })] }).split('\r\n');
  const cols = rows[0].split(','), i = cols.indexOf('spice');
  assert.equal(cols[i - 1], 'rating'); assert.equal(cols[i + 1], 'spice_before'); assert.equal(cols[i + 2], 'review');
  assert.deepEqual(rows.slice(1, 4).map(function (r) { return r.split(',').slice(i, i + 2); }), [['3', '0'], ['0', '5'], ['', '']]);
  rows.slice(1, 4).forEach(function (r) { assert.equal(r.split(',').length, cols.length); });
});

// ---- shouldMoveToSoon: each condition on its own ----
const move = function (o, date, sessions, today) { return Core.shouldMoveToSoon(reading(o), date, sessions || [], today || T); };
test('shouldMoveToSoon: an unstarted reading or paused book with a new future date', () => {
  assert.strictEqual(move({}, '2027-01-08'), true);
  assert.strictEqual(move({ status: 'paused', reads: [{ readId: 'r1', status: 'paused', start: T0 }] }, '2027-01-08'), true);
  assert.strictEqual(move({ reads: [] }, '2027-01-08'), true);
  assert.strictEqual(move({ publishedDate: '' }, 'Jan 8, 2027'), true);
});
test('shouldMoveToSoon: month-only and year-only dates; today and the past are not soon', () => {
  assert.equal(move({}, '2027-02'), true); assert.equal(move({}, 'Feb 2027'), true); assert.equal(move({}, '2027'), true);
  assert.equal(move({}, '2026-12-25'), true);
  ['2026-12-24', '2026-12-23', '2026-12', '2026', '', 'next spring', null].forEach(function (d) { assert.strictEqual(move({}, d), false, String(d)); });
});
test('shouldMoveToSoon: only when the date really changed', () => {
  assert.equal(move({ publishedDate: '2027-01-08' }, '2027-01-08'), false);
  assert.equal(move({ publishedDate: '2027-1-8' }, 'Jan 8, 2027'), false);
  assert.equal(move({ publishedDate: '2027' }, ' 2027 '), false);
  assert.equal(move({ publishedDate: '2027-01-08' }, '2027-01-09'), true);
});
test('shouldMoveToSoon: want, read and dnf books keep their status', () => {
  ['want', 'read', 'dnf'].forEach(function (s) { assert.equal(move({ status: s, reads: [] }, '2027-01-08'), false, s); });
});
test('shouldMoveToSoon: not once reading has begun', () => {
  assert.equal(move({ currentPos: 1 }, '2027-01-08'), false);
  assert.equal(move({}, '2027-01-08', [{ id: 's1', bookId: 'b1', start: T0, end: T0 + 60000 }]), false);
  assert.equal(move({}, '2027-01-08', [{ id: 's1', bookId: 'other', start: T0, end: T0 + 60000 }]), true);
  ['read', 'dnf'].forEach(function (s) {
    assert.equal(move({ reads: [{ readId: 'r0', status: s, finish: T0 }, { readId: 'r1', status: 'reading', start: T1 }] }, '2027-01-08'), false, s);
  });
});

// ---- UI: the real helpers and actions with small stubs ----
function uiFn(name) {
  const i = html.indexOf('\nfunction ' + name + '(');
  assert.ok(i >= 0, 'found function ' + name);
  const eol = html.indexOf('\n', i + 1), line = html.slice(i + 1, eol);
  if (/\}\s*$/.test(line)) return line + '\n';
  return html.slice(i + 1, html.indexOf('\n}\n', i) + 2);
}
function uiConst(name) {   // const NAME = ...;  on one or more lines
  const i = html.indexOf('\nconst ' + name + ' = ');
  assert.ok(i >= 0, 'found const ' + name);
  return html.slice(i + 1, html.indexOf(';\n', i) + 2).replace('const ', 'var ');   // var: may run twice in one context
}
function uiAction(name) {   // 'name': [async] function (el) { ... }  as an expression
  const i = html.indexOf("\n  '" + name + "': ");
  assert.ok(i >= 0, 'found action ' + name);
  const from = i + ("\n  '" + name + "': ").length;
  return html.slice(from, html.indexOf('\n  }', from) + 4);
}
const el = function (attrs) { return { disabled: false, getAttribute: function (k) { return k in attrs ? String(attrs[k]) : null; } }; };
function world(books, extra) {
  const byId = {}; books.forEach(function (b) { byId[b.id] = Core.normalizeBook(b); });
  const log = { updates: [], sets: [], toasts: [], held: [], offers: [] };
  const ctx = Object.assign({
    Core: Core, log: log, console: { error: function () {} }, busyAttr: function (k) { return ' data-busy="' + k + '"'; },
    S: { books: Object.keys(byId).map(function (k) { return byId[k]; }), booksById: byId, sessions: [], opens: [], settings: { dayEndsHour: 3, yearlyGoals: {} } },
    Store: {
      update: function (c, id, p) { if (log.fail) return Promise.reject(new Error('no')); log.updates.push(plain([c, id, p])); return Promise.resolve(); },
      set: function (c, id, d) { log.sets.push(plain(d)); return Promise.resolve(); }
    },
    toast: function (t) { log.toasts.push(t); }, haptic: function () {}, holdFocus: function (fk) { log.held.push(fk); },
    fin: function (v) { return Number(v) || 0; }, finBanner: function () { return ''; }, localKey: function () { return T; }, keyToTs: function () { return T1; },
    closeSheet: function () {}, sheet: function () {}, afterHistory: function () {}, clearAddDrafts: function () {}, dupSheet: function () {}, paintPick: function () {},
    stopOpenForStatus: function () { return Promise.resolve(false); }, openNextInSeries: function () { return false; }, chFinished: function () {},
    seriesAddOffer: function (b, p) { log.offers.push([b.id, p.status || '']); return null; },
    FIN: null, EDIT: null, PICK: null, FORMAT_ORDER: ['paperback'], route: { name: 'edit', id: 'b1' }
  }, extra || {});
  return { ctx: ctx, log: log, run: function (code) { return vm.runInNewContext(code, ctx); } };
}
const CONTROL = ['esc', 'spicePick', 'spiceControl'].map(uiFn).join('\n') + uiConst('SPICE_SVG');
const buttons = function (out) { return out.match(/<button[\s\S]*?<\/button>/g); };

test('spiceControl: five peppers and No spice, filled up to the level, one pressed', () => {
  const w = world([]);
  const draw = function (v) { return w.run(CONTROL + '\nspiceControl(' + v + ', "book-spice", "sp-l", "b1")'); };
  const three = draw(3), b = buttons(three);
  assert.equal(b.length, 6);
  assert.match(three, /^<div class="spice" role="group" aria-labelledby="sp-l">/);
  assert.deepEqual(b.map(function (x) { return (/aria-label="([^"]+)"/.exec(x) || [])[1]; }), ['1 pepper', '2 peppers', '3 peppers', '4 peppers', '5 peppers', undefined]);
  assert.deepEqual(b.map(function (x) { return /aria-pressed="true"/.test(x); }), [false, false, true, false, false, false]);
  assert.deepEqual(b.slice(0, 5).map(function (x) { return /class="pep on"/.test(x); }), [true, true, true, false, false]);
  b.forEach(function (x) { assert.match(x, /^<button type="button"/); assert.match(x, /data-id="b1"/); assert.match(x, /data-busy="book-spice:b1"/); });
  assert.deepEqual(b.map(function (x) { return /data-focus-key="([^"]+)"/.exec(x)[1]; }), ['book-spice-1', 'book-spice-2', 'book-spice-3', 'book-spice-4', 'book-spice-5', 'book-spice-0']);
  assert.match(three, /<p class="sub">3 of 5 · tap again to clear<\/p>$/);
  const none = draw(0), nb = buttons(none);
  assert.match(nb[5], /class="chip on"[^>]*aria-pressed="true"[^>]*>No spice</);
  assert.doesNotMatch(none, /pep on/); assert.match(none, /<p class="sub">No spice · tap again to clear<\/p>$/);
  const blank = draw('null');
  assert.doesNotMatch(blank, /aria-pressed="true"|pep on|chip on/); assert.match(blank, /<p class="sub">Not rated yet<\/p>$/);
});
test('spice colours and tap size', () => {
  assert.match(html, /\[data-theme=dark\],[^{]*\{[^}]*--spice:#e58368/);
  assert.match(html, /\[data-theme=light\]\{[^}]*--spice:#b3402a/);
  assert.match(html, /\.pep\{[^}]*width:44px;height:44px[^}]*color:var\(--muted\)/);
  assert.match(html, /\.pep\.on\{color:var\(--spice\)\}/);
});
test('book page: the Spice level card follows Status for every book; a tap saves, the same tap clears', async () => {
  assert.match(html, /\+ head \+ about \+ progress \+ status \+ spice \+ colCard\(b\) \+ details/);
  assert.match(html, /const spice = '<section class="card"><h3 id="bk-sp-l">Spice level<\/h3>' \+ spiceControl\(b\.spice, 'book-spice', 'bk-sp-l', b\.id\)\n    \+ \(Core\.timesRead\(b\) \? spiceWasHtml\(b\.spiceBefore, b\.spice\) : ''\) \+ romanceLink\(b, 'book-romance'\) \+ '<\/section>';/);
  const tap = async function (spice, v, fail) {
    const w = world([reading({ spice: spice })]); w.log.fail = fail;
    w.ctx.el = el({ 'data-id': 'b1', 'data-v': v, 'data-focus-key': 'book-spice-' + v });
    await w.run(uiFn('bookFromEl') + uiFn('spicePick') + '(' + uiAction('book-spice') + ')(el)');
    assert.deepEqual(w.log.held, ['book-spice-' + v]);
    return w.log;
  };
  assert.deepEqual((await tap(null, 3)).updates, [['books', 'b1', { spice: 3 }]]);
  assert.deepEqual((await tap(3, 3)).updates, [['books', 'b1', { spice: null }]]);
  assert.deepEqual((await tap(3, 0)).updates, [['books', 'b1', { spice: 0 }]]);
  assert.deepEqual((await tap(0, 0)).updates, [['books', 'b1', { spice: null }]]);
  assert.deepEqual((await tap(null, 2, true)).toasts, ["Couldn't save. Try again."]);
});

const FINISH = CONTROL + ['openFinished', 'finSheetHtml', 'fmtNum', 'starsHtml', 'setFinSpice', 'finSpiceHtml', 'spiceWasHtml', 'romanceLink'].map(uiFn).join('\n');
test('Finished! sheet: starts from the book\'s spice, sits under the stars, repaints only itself', () => {
  const box = { innerHTML: '', querySelector: function () { return null; } };
  const w = world([reading({ spice: 2 })], { document: { activeElement: null, getElementById: function (id) { return id === 'fin-spice' ? box : null; } } });
  const out = w.run(FINISH + '\nopenFinished(S.booksById.b1); finSheetHtml();');
  const at = ['data-stars', 'id="fin-spice-l">Spice level<', '<div id="fin-spice">', 'id="fin-review"'].map(function (s) { return out.indexOf(s); });
  at.forEach(function (i) { assert.ok(i >= 0); });
  assert.deepEqual(at.slice().sort(function (a, b) { return a - b; }), at);
  assert.match(out, /2 of 5 · tap again to clear/);
  w.ctx.FIN.review = 'typed so far'; w.ctx.FIN.rating = 4;
  w.run('setFinSpice(5)');
  assert.match(box.innerHTML, /^<div class="spice"[\s\S]*5 of 5/);
  assert.equal(w.ctx.FIN.review, 'typed so far'); assert.equal(w.ctx.FIN.rating, 4); assert.equal(w.ctx.FIN.spice, 5);
  w.run('setFinSpice(5)');
  assert.strictEqual(w.ctx.FIN.spice, null); assert.match(box.innerHTML, /Not rated yet/);
});
test('Finished! save: spice goes in the same patch only when it was touched', async () => {
  const save = async function (code) {
    const w = world([reading({ spice: 2 })], { document: { activeElement: null, getElementById: function () { return null; } } });
    w.ctx.el = el({});
    await w.run(FINISH + '\nopenFinished(S.booksById.b1);' + code + '(' + uiAction('fin-save') + ')(el)');
    assert.equal(w.log.updates.length, 1); assert.equal(w.log.updates[0][2].status, 'read');
    return w.log.updates[0][2];
  };
  assert.ok(!('spice' in await save('')));
  assert.strictEqual((await save('setFinSpice(4);')).spice, 4);
  assert.strictEqual((await save('setFinSpice(0);')).spice, 0);
  assert.strictEqual((await save('setFinSpice(2);')).spice, null);
});

// ---- Edit and manual add ----
const year = +Core.dayKey(Date.now(), 3).slice(0, 4), SOON = (year + 1) + '-06-15';
const BAD = 'the published date couldn\'t be read. Try Oct 16, 2026.';
async function saveEdit(book, text, o) {
  const b = reading(book), w = world([b]);
  Object.assign(w.ctx.S, o || {});
  w.ctx.EDIT = { id: 'b1', f: { publishedDate: text } };
  w.ctx.editPatch = function () { return { title: 'Test Book', publishedDate: Core.normPubDate(text), currentPos: 0 }; };
  await w.run(['todayKeyNow', 'hasOpenTimer', 'pubDateUnread'].map(uiFn).join('\n') + uiConst('PUB_UNREAD') + '(' + uiAction('edit-save') + ')()');
  assert.equal(w.log.updates.length, 1); assert.equal(w.log.offers.length, 1);
  return { patch: w.log.updates[0][2], toasts: w.log.toasts };
}
test('Edit: a new future date moves an unstarted book to Coming soon in the same save', async () => {
  const r = await saveEdit({ pinned: true }, SOON);
  assert.deepEqual(r.toasts, ['Saved. Moved to Coming soon']);
  assert.equal(r.patch.status, 'want'); assert.strictEqual(r.patch.pinned, false); assert.strictEqual(r.patch.currentPos, 0);
  assert.equal(r.patch.publishedDate, SOON); assert.equal(r.patch.title, 'Test Book');
  assert.deepEqual(r.patch.reads.map(function (x) { return [x.readId, x.status]; }), [['r1', 'paused']]);
  assert.equal(Core.isComingSoon(Object.assign(reading(), r.patch), Core.dayKey(Date.now(), 3)), true);
});
test('Edit: an open timer, a session or the same date keeps the status', async () => {
  const same = async function (r) { r = await r; assert.deepEqual(r.toasts, ['Saved']); assert.ok(!('status' in r.patch) && !('reads' in r.patch) && !('pinned' in r.patch)); };
  await same(saveEdit({}, SOON, { opens: [{ bookId: 'b1' }] }));
  await same(saveEdit({}, SOON, { sessions: [{ id: 's1', bookId: 'b1' }] }));
  await same(saveEdit({ publishedDate: SOON }, SOON));
  await same(saveEdit({}, ''));
});
test('Edit: an unreadable date is saved with a hint', async () => {
  const r = await saveEdit({}, 'next spring');
  assert.deepEqual(r.toasts, ['Saved, but ' + BAD]); assert.equal(r.patch.publishedDate, 'next spring'); assert.ok(!('status' in r.patch));
});
async function add(date, manual) {
  const w = world([]);
  w.ctx.cand = { title: 'New Test Book', publishedDate: date }; w.ctx.el = el({});
  await w.run(['todayKeyNow', 'pubDateUnread', 'openAddSheet'].map(uiFn).join('\n') + uiConst('PUB_UNREAD')
    + '\nopenAddSheet(cand' + (manual ? ', true' : '') + '); PICK.formats = ["paperback"]; PICK.status = "reading"; (' + uiAction('pick-save') + ')(el)');
  assert.equal(w.log.sets.length, 1);
  return w.log;
}
test('Add: the picked status stays; the date hint is for typed books only', async () => {
  const soon = await add(SOON, true);
  assert.equal(soon.sets[0].status, 'reading'); assert.deepEqual(soon.toasts, ['Added to your library']);
  assert.deepEqual((await add('next spring', true)).toasts, ['Added, but ' + BAD]);
  assert.deepEqual((await add('next spring', false)).toasts, ['Added to your library']);
  assert.deepEqual((await add('', true)).toasts, ['Added to your library']);
  assert.match(uiAction('manual-next'), /openAddSheet\(c, true\);/);
  assert.match(html, /if \(c\) openAddSheet\(c\);/);
});
