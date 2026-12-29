// 2.11: the Collections screens: shelves in the Library, one collection, Add books, the card on a book's page, the filter.
// The page's own functions run on a tiny DOM with a made-up library and store. Every book here is made up.
const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm');
const { loadCore } = require('./load-core');
const tinyDom = require('./tiny-dom');
const C = loadCore();
const html = fs.readFileSync('index.html', 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));   // vm objects have their own prototypes
const NOW = Date.UTC(2026, 11, 25, 12), D = 864e5;
const flush = async () => { for (let i = 0; i < 25; i++) await new Promise((r) => setImmediate(r)); };
const RETRY = "Couldn't save. Try again.", TAKEN = 'You already have a collection with that name.';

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
const SECTION = html.slice(html.indexOf('// ---- Collections (2.11): her own lists of books ----'), html.indexOf('// All five data sets have loaded once')).replace(/^(const|let) /gm, 'var ');
assert.ok(SECTION.length > 9000);
const ENTER = uiFn('showRoute').split('\n').filter((l) => /r\.name === '(collection|coladd)'/.test(l)).join('\n');   // what opening these screens resets
const LIBRARY = html.slice(html.indexOf('SCREENS.library = function'), html.indexOf('\n};\n', html.indexOf('SCREENS.library = function')) + 4);
const INPUT = html.split('\n').filter((l) => /^  if \(t\.id === '(col-q|col-name)'\)/.test(l)).join('\n');
const FNS = ['esc', '$', 'nounCount', 'hasProp', 'busyAttr', 'isBusy', 'busyKey', 'runAction', 'bookFromEl', 'backHeader', 'coverEl', 'hashStr', 'icon', 'formatIcons', 'chip', 'spiceMini', 'spiceLabel', 'soonInfo', 'todayKeyNow',
  'bookLabel', 'libFiltered', 'libSelect', 'libSelects', 'libSearchHtml', 'libBookHtml', 'libSpiceText', 'libFiltersHtml', 'libModeHtml', 'libListHtml', 'paintLib', 'render', 'renderKeep', 'holdFocus', 'restoreHeldFocus', 'tickRow', 'paintPart', 'sameRoute', 'cleanRoute',
  'confirmSheet', 'settleConfirm', 'writeBooksPlan', 'runPool', 'fbWhere'];
const CONSTS = ['ROUTES', 'TITLES', 'STATUS_ORDER', 'STATUS_LABELS', 'FORMAT_ORDER', 'FORMAT_LABELS', 'PATHS', 'SPICE_SVG', 'SPICE_MINI', 'CLOTH', 'LIB', 'LIB_SORTS', 'LIB_SPICE', 'AFTER_RENDER', 'PATCH_RENDER'];
const ACTS = ['lib-mode', 'lib-clear', 'home-see', 'sheet-cancel', 'confirm-yes', 'confirm-no'];

const k = C.collectionKey;
// in: { name: when it was added (0 = not known) }
const bk = (id, o, inn) => {
  const at = {}; Object.keys(inn || {}).forEach((n) => { if (inn[n]) at[k(n)] = inn[n]; });
  return C.normalizeBook(Object.assign({ id: id, title: 'Book ' + id, authors: ['Rowan Ash'], status: 'want', formats: ['kindle'], pageCount: 300, updatedAt: NOW - D, createdAt: NOW - D, collections: Object.keys(inn || {}), collectionAt: at }, o || {}));
};
const entry = (name, sort, order) => ({ [k(name)]: { name: name, sort: sort || 'new', order: order || [] } });

// t.failBooks: ids whose saves are refused; t.failSet: settings saves are refused; t.backup: false = no backup can be made;
// t.hold: every save, and the library's news of it, waits for t.go().
function page(books, info, at) {
  const dom = tinyDom(), t = { toasts: [], scrolls: [], follows: [], updates: [], sets: [], log: [], whole: 0, failBooks: [], failSet: false, backup: true, hold: false, waiting: [], stack: [], stored: info || {} };
  dom.root.innerHTML = '<main id="app"></main><div id="sheet"></div>';
  const app = dom.document.getElementById('app'), host = dom.document.getElementById('sheet');
  const put = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(app), 'innerHTML');
  Object.defineProperty(app, 'innerHTML', { get: function () { return put.get.call(app); }, set: function (h) { t.whole++; put.set.call(app, h); } });
  const S = { user: { uid: 'u1' }, books: [], booksById: {}, sessions: [], opens: [], notes: [], settings: C.normalizeSettings({ collections: t.stored }) };
  t.library = (list) => { S.books = list.map(C.normalizeBook); S.booksById = {}; S.books.forEach((b) => { S.booksById[b.id] = b; }); };
  t.library(books);
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
  const later = (write) => (t.hold ? new Promise((res, rej) => t.waiting.push(() => { try { write(); res(); } catch (e) { rej(e); } })) : Promise.resolve().then(write));
  const ctx = {
    Core: C, S: S, GATE: { mode: null }, route: at || { name: 'library' }, fadeTimer: null, navPending: false, renderDirty: false, renderDay: '', editGroup: null, FOCUS_HOLD: '', renderEvery: 0, sheetResolve: null,
    POS: null, FIN: null, DNF: null, TD: null, NOTE: null, abortCoverSearch: () => {},
    SCREENS: {}, ACTIONS: {}, busy: new Set(), CSS: { escape: (x) => x }, document: dom.document, Date: FakeDate, console: { error: () => { t.logged = true; } }, setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 1)), clearTimeout: clearTimeout,
    endStagger: () => {}, stopTick: () => {}, startTick: () => {}, isWide: () => false, isDesk: () => false, patchLibDesk: () => false, LIB_UI: { sel: '' }, wakeRelease: () => {}, feedbackBtn: () => '', haptic: () => {}, header: (x, extra) => '<h1>' + x + '</h1>' + (extra || ''), localKey: () => '2026-12-25',
    reduceMQ: null, window: { scrollBy: (o) => { t.scrolls.push(plain(o)); } }, seriesNow: () => ({}), yearShown: () => 2026, libSeriesHtml: () => '', liveState: () => ({ books: S.books }), requestRender: () => ctx.render(), afterHistory: (f) => f(), histReplace: (s) => { t.replaced = plain(s); },
    chFollow: (by, moves) => { t.follows.push([by, plain(moves)]); }, holdLibrary: (f) => f(), backupFirst: async (why) => { t.log.push('backup:' + why); return t.backup; },
    toast: (m) => { t.toasts.push(m); }, sheet: (h) => { if (ctx.sheetResolve) { const r = ctx.sheetResolve; ctx.sheetResolve = null; r(false); } host.innerHTML = '<div class="sheet">' + h + '</div>'; t.open = true; }, closeSheet: () => { t.open = false; }, sheetOpen: () => !!t.open,
    go: (r) => { if (ctx.sameRoute(r, ctx.route)) return; t.stack.push(ctx.route); t.show(r); }, history: { back: () => { t.backs = (t.backs || 0) + 1; if (t.stack.length) t.show(t.stack.pop()); } },
    Store: {
      update: (col, id, patch) => { t.updates.push([id, plain(patch)]); t.log.push('book:' + id); return later(() => {
        if (t.failBooks.indexOf(id) >= 0) throw new Error('refused');
        t.library(S.books.map((b) => (b.id === id ? Object.assign({}, b, patch) : b))); ctx.render();   // the watcher
      }); },
      mergeSetting: (key, sub, v) => { assert.equal(key, 'collections'); t.sets.push([sub, plain(v)]); t.log.push((v ? 'entry:' : 'drop:') + sub); return later(() => {
        if (t.failSet) throw new Error('refused');
        t.stored = Object.assign({}, t.stored); t.stored[sub] = v;
        t.settings();
      }); }
    }
  };
  t.settings = () => { S.settings = C.normalizeSettings({ collections: t.stored }); t.stored = plain(S.settings.collections); ctx.colInfo(); ctx.render(); };
  vm.runInNewContext(CONSTS.map(uiConst).join('') + FNS.map(uiFn).join('') + SECTION + ACTS.map((a) => 'ACTIONS[' + JSON.stringify(a) + '] = ' + uiAction(a) + ';\n').join('')
    + LIBRARY
    + "SCREENS.book = function () { return colCard(S.booksById[route.id]); };\n"
    + 'function enter(r) {\n' + ENTER + '\n}\nfunction typed(t) {\n' + INPUT + '\n}', ctx, { filename: 'index.html#collections' });
  t.show = (r) => { ctx.enter(r); ctx.route = ctx.cleanRoute(r); t.open = false; app.innerHTML = ''; ctx.render(); };
  t.ctx = ctx; t.S = S; t.app = app; t.host = host;
  t.$ = (s) => dom.document.querySelector(s); t.$$ = (s) => dom.document.querySelectorAll(s);
  t.focus = () => dom.document.activeElement;
  t.click = (el) => {   // what the page's click handler does
    assert.ok(el, 'something to tap'); if (el.disabled) return; el.focus();
    const g = el.getAttribute('data-go'); if (g) ctx.go({ name: g, id: el.getAttribute('data-id') || undefined }); else ctx.runAction(el.getAttribute('data-act'), el, {});
  };
  t.act = (name, v) => t.$('#sheet [data-act="' + name + '"]' + (v ? '[data-v="' + v + '"]' : ''));
  t.btn = (fk) => t.$$('#app [data-focus-key]').find((n) => n.getAttribute('data-focus-key') === fk);
  t.type = (id, v) => { const el = dom.document.getElementById(id); assert.ok(el, 'field ' + id); el.value = v; ctx.typed(el); };
  t.ids = () => t.$$('#col-in [data-go="book"]').map((n) => n.getAttribute('data-id')).join();
  t.rows = () => t.$$('#col-rows .lib-row').map((n) => n.getAttribute('data-b')).join();
  t.err = () => t.$('#col-name-err').textContent;
  t.of = (id) => plain(S.booksById[id].collections);
  t.go = () => { const w = t.waiting; t.waiting = []; w.forEach((f) => f()); };
  ctx.render(); t.whole = 0;
  return t;
}
const inside = (books, info, name) => { const t = page(books, info, { name: 'collection', id: k(name) }); t.stack = [{ name: 'library' }]; t.ctx.LIB.mode = 'collections'; return t; };
const FIVE = () => ['a', 'b', 'c', 'd', 'e'].map((id, i) => bk(id, { status: i < 2 ? 'read' : 'want' }, { 'Cosy ones': NOW - (i + 1) * D }));

// ---- the Library ----
test('switch: Books, Series, Collections; filters and nothing else on Books', () => {
  const t = page(FIVE());
  assert.deepEqual(t.$$('#app [data-act="lib-mode"]').map((n) => n.textContent), ['Books', 'Series', 'Collections']);
  t.click(t.btn('lib-mode-collections'));
  assert.equal(t.ctx.LIB.mode, 'collections'); assert.equal(t.btn('lib-mode-collections').getAttribute('aria-pressed'), 'true'); assert.ok(t.focus() === t.btn('lib-mode-collections'));
  assert.equal(t.$('#lib-q'), null); assert.equal(t.$$('.col-shelf').length, 1);
  assert.equal(t.$('.fab'), null, 'the round + would cover New collection'); assert.equal(t.$('#lib-view'), null);
  t.click(t.btn('lib-mode-series')); assert.ok(t.$('.fab')); assert.equal(t.$('#lib-view'), null);
  t.click(t.btn('lib-mode-books')); assert.ok(t.$('#lib-q') && t.$('.fab') && t.$('#lib-view')); assert.match(html, /\.lib-mode button\{padding:8px 4px;font-size:14px\}/);
});
test('shelves: by name, read counts, covers with "+N" for each width, an empty shelf, New collection', () => {
  const many = []; for (let i = 0; i < 12; i++) many.push(bk('m' + i, { status: i < 3 ? 'read' : 'want' }, { 'Vacation': NOW - i }));
  const t = page(many.concat(FIVE()), entry('Book club')); t.click(t.btn('lib-mode-collections'));
  const sh = t.$$('.col-shelf');
  assert.deepEqual(sh.map((n) => n.getAttribute('aria-label')), ['Book club, No books yet', 'Cosy ones, 2 of 5 read', 'Vacation, 3 of 12 read']);
  assert.deepEqual(sh.map((n) => n.querySelectorAll('.cover.s').length), [0, 5, 9]);
  assert.match(sh[0].textContent, /An empty shelf, ready for books/); assert.equal(sh[0].querySelectorAll('.col-plank').length, 1);
  assert.deepEqual(sh[1].querySelectorAll('.col-more').map((n) => n.getAttribute('class') + n.textContent), ['col-more m4+1']);
  assert.deepEqual(sh[2].querySelectorAll('.col-more').map((n) => n.textContent), ['+8', '+5', '+4', '+3']);
  assert.match(t.$('#lib-list').textContent, /New collection$/);
  t.click(sh[1]); assert.deepEqual(plain(t.ctx.route), { name: 'collection', id: 'c:cosy ones' });
  assert.match(html, /@container \(max-width:563\.98px\)\{ \.col-row \.cover:nth-child\(n\+5\)\{display:none\} \.col-more\.m4\{display:block\} \}/);
});
test('none yet: a short empty state; the first one is made and opened', async () => {
  const t = page([bk('a')]); t.click(t.btn('lib-mode-collections'));
  assert.equal(t.$('#lib-list h2').textContent, 'No collections yet');
  t.click(t.btn('col-new')); assert.equal(t.$('#sheet h3').textContent, 'New collection'); assert.ok(t.focus() === t.$('#col-name'));
  t.click(t.act('col-name-save')); assert.equal(t.err(), 'Type a name'); await flush();
  t.type('col-name', '  Gifts   from Mom '); assert.equal(t.err(), '');
  t.click(t.act('col-name-save')); t.click(t.act('col-name-save')); await flush();
  assert.deepEqual(t.sets, [['c:gifts from mom', { name: 'Gifts from Mom', sort: 'new', order: [] }]], 'once');
  assert.deepEqual(plain(t.ctx.route), { name: 'collection', id: 'c:gifts from mom' }); assert.equal(t.$('#app h1').textContent, 'Gifts from Mom');
  assert.match(t.app.textContent, /No books yet/); assert.match(t.app.textContent, /Nothing in here yet/); assert.equal(t.btn('col-order'), undefined); assert.equal(t.updates.length, 0); assert.ok(!t.log.some((x) => /backup/.test(x)));
});
test('the name: taken in any case, too long; a failed save keeps the sheet and her text', async () => {
  const t = page(FIVE()); t.click(t.btn('lib-mode-collections')); t.click(t.btn('col-new'));
  t.type('col-name', 'cosy ONES'); t.click(t.act('col-name-save')); assert.equal(t.err(), TAKEN); await flush();
  t.type('col-name', 'x'.repeat(61)); t.click(t.act('col-name-save')); assert.equal(t.err(), 'Use 60 characters or fewer'); await flush();
  t.type('col-name', 'Snow'); t.failSet = true; t.click(t.act('col-name-save')); await flush();
  assert.deepEqual(t.toasts, [RETRY]); assert.ok(t.open); assert.equal(t.ctx.COL_NAME.v, 'Snow'); assert.equal(t.$('#col-name-go').disabled, false); assert.equal(t.$$('.col-shelf').length, 1);
  t.failSet = false; t.click(t.act('col-name-save')); await flush(); assert.equal(t.$('#app h1').textContent, 'Snow');
});
test('the filter: only with a collection, filters, is cleared with the others, follows a rename, lets go of a deleted one', () => {
  assert.equal(page([bk('a')]).$('#lib-collection'), null);
  const t = page(FIVE().concat(bk('z'))), shown = () => t.$$('#lib-list [data-go="book"]').length, sel = () => t.$('#lib-collection');
  assert.deepEqual(sel().children.map((n) => n.textContent), ['Any collection', 'Cosy ones']); assert.equal(shown(), 6);
  const ids = t.$$('.filters select').map((n) => n.id); assert.equal(ids[ids.indexOf('lib-tag') + 1], 'lib-collection');
  t.ctx.LIB.collection = 'c:cosy ones'; t.ctx.render(); assert.equal(shown(), 5); assert.ok('selected' in sel().children[1].attrs);
  t.ctx.LIB.q = 'nothing like it'; t.ctx.render(); t.click(t.$('#lib-list [data-act="lib-clear"]')); assert.equal(t.ctx.LIB.collection, ''); assert.equal(shown(), 6);
  t.ctx.LIB.collection = 'c:cosy ones'; t.ctx.ACTIONS['home-see']({ getAttribute: () => 'want' }); assert.equal(t.ctx.LIB.collection, '');
  t.ctx.LIB.status = '';
  t.ctx.LIB.collection = 'c:cosy ones'; t.library([bk('a', {}, { Warm: 1 }), bk('z')]); t.ctx.COL_UI.moved['c:cosy ones'] = 'c:warm'; t.ctx.render();
  assert.equal(t.ctx.LIB.collection, 'c:warm'); assert.equal(shown(), 1);
  t.library([bk('a'), bk('z')]); t.ctx.render(); assert.equal(t.ctx.LIB.collection, ''); assert.equal(sel(), null); assert.equal(shown(), 2);
});

test('six filters, seven with a collection: an odd last one takes the row when two are across; long tags wrap', () => {
  const n = (t) => t.$('.filters').children.length; assert.equal(n(page([bk('a')])), 6); assert.equal(n(page(FIVE())), 7);
  assert.match(html, /@media \(max-width:447\.98px\)\{ \.filters>:last-child:nth-child\(odd\)\{grid-column:1\/-1\} \}/);
  assert.match(html, /\.chip\.tag\{[^}]*flex:0 1 auto;max-width:100%;min-width:0;overflow-wrap:anywhere\}/);
});

// ---- inside one ----
test('newest added: the cover grid, ticks on read books, the count; books open', () => {
  const t = inside(FIVE(), {}, 'Cosy ones');
  assert.equal(t.$('#app h1').textContent, 'Cosy ones'); assert.equal(t.$('.col-count').textContent, '2 of 5 read'); assert.equal(t.ids(), 'a,b,c,d,e');
  assert.equal(t.$$('.lib-grid .lib-item').length, 5); assert.equal(t.$$('.col-w .col-tick').length, 2); assert.equal(t.$('.lib-item').getAttribute('aria-label'), 'Book a by Rowan Ash, Read');
  assert.equal(t.btn('col-order').textContent, 'Newest added'); assert.equal(t.sets.length + t.updates.length, 0, 'looking writes nothing');
  t.click(t.$('.lib-item')); assert.deepEqual(plain(t.ctx.route), { name: 'book', id: 'a' });
  assert.equal(inside([bk('a', {}, { Solo: 1 })], {}, 'Solo').btn('col-order'), undefined, 'one book needs no order');
});
test('my order: the first time it starts from what is on screen and opens moving; then numbered rows', async () => {
  const t = inside(FIVE(), {}, 'Cosy ones');
  t.click(t.btn('col-order')); assert.equal(t.act('col-move'), null); assert.equal(t.act('col-sort', 'new').getAttribute('aria-pressed'), 'true');
  t.click(t.act('col-sort', 'mine')); t.click(t.act('col-sort', 'mine')); await flush();
  assert.deepEqual(t.sets, [['c:cosy ones', { name: 'Cosy ones', sort: 'mine', order: ['a', 'b', 'c', 'd', 'e'] }]], 'an old Bookmory list gets its entry, once');
  assert.equal(t.rows(), 'a,b,c,d,e');
  t.click(t.btn('col-done'));
  assert.deepEqual(t.$$('.col-n').map((n) => n.textContent), ['1', '2', '3', '4', '5']); assert.equal(t.btn('col-order').textContent, 'My order'); assert.ok(t.focus() === t.btn('col-order'));
  assert.match(t.$('#col-in .lib-row').textContent, /^1.*Book a.*Rowan Ash✓$/); assert.equal(t.$('#col-in .lib-row').getAttribute('aria-label'), '1. Book a by Rowan Ash, Read');
  t.click(t.btn('col-order')); t.click(t.act('col-sort', 'new')); await flush(); assert.equal(t.sets[1][1].order.length, 5, 'her order is kept'); assert.ok(t.$('.lib-grid'));
  t.click(t.btn('col-order')); t.click(t.act('col-sort', 'mine')); await flush(); assert.equal(t.$('#col-rows'), null, 'and used again without moving'); assert.equal(t.ids(), 'a,b,c,d,e');
  t.click(t.btn('col-order')); t.click(t.act('col-move')); assert.equal(t.rows(), 'a,b,c,d,e'); assert.ok(t.focus() === t.btn('col-done'));
});
const ORDER = () => entry('Cosy ones', 'mine', ['a', 'b', 'c', 'd', 'e']);
const moving = () => { const t = inside(FIVE(), ORDER(), 'Cosy ones'); t.ctx.setColMode('move'); t.pick = (id) => t.click(t.btn('col-hold-' + id)); t.held = () => t.$$('#col-rows [aria-pressed="true"]').map((n) => n.getAttribute('data-b')).join(); t.off = () => ['col-top', 'col-up', 'col-down'].filter((n) => t.btn(n).disabled).join(); return t; };
test('moving: a tapped book is picked, one at a time, tapped again it is let go; the bar names it', () => {
  const t = moving();
  assert.equal(t.$('.col-hint').textContent, 'Tap a book, then move it.'); assert.equal(t.$$('#col-rows button').length, 5, 'no arrows in the rows'); assert.deepEqual(t.$$('.col-mvbar button').map((n) => n.textContent), ['⇑To top', '↑Up', '↓Down']);
  assert.equal(t.$$('.col-mvbar [aria-hidden="true"]').length, 3); assert.equal(t.off(), 'col-top,col-up,col-down'); assert.equal(t.btn('col-up').getAttribute('aria-label'), 'Up');
  t.whole = 0; const bar = t.btn('col-up');
  t.pick('b'); assert.equal(t.held(), 'b'); assert.equal(t.off(), ''); assert.deepEqual(['col-top', 'col-up', 'col-down'].map((n) => t.btn(n).getAttribute('aria-label')), ['Move Book b to the top', 'Move Book b up', 'Move Book b down']);
  t.pick('a'); assert.equal(t.held(), 'a'); assert.equal(t.off(), 'col-top,col-up'); t.pick('e'); assert.equal(t.off(), 'col-down');
  t.pick('e'); assert.equal(t.held(), ''); assert.equal(t.off(), 'col-top,col-up,col-down'); assert.ok(t.focus() === t.btn('col-hold-e'));
  t.ctx.ACTIONS['col-down'](); assert.equal(t.sets.length, 0, 'nothing picked: nothing moves'); assert.ok(t.whole === 0 && t.btn('col-up') === bar);
});
test('moving: repeated taps on Down take the same book along; numbers, focus and covers follow; every tap is saved', async () => {
  const t = moving(), cover = t.$$('#col-rows .cover'), down = t.btn('col-down'); t.pick('a'); t.whole = 0; t.hold = true;
  t.click(down); t.click(down); t.click(down);
  assert.equal(t.rows(), 'b,c,d,a,e'); assert.equal(t.held(), 'a'); assert.ok(t.focus() === down); assert.equal(t.$('#col-say').textContent, 'Now 4 of 5');
  assert.deepEqual(t.$$('#col-rows .col-n').map((n) => n.textContent), ['1', '2', '3', '4', '5']); assert.equal(t.btn('col-hold-a').querySelector('.col-n').textContent, '4'); assert.equal(t.btn('col-hold-a').getAttribute('aria-label'), '4. Book a by Rowan Ash');
  await flush(); t.waiting.shift()(); await flush(); assert.equal(t.rows(), 'b,c,d,a,e', 'the first save arriving never undoes the later taps');
  t.click(down); assert.equal(t.rows(), 'b,c,d,e,a'); assert.equal(t.off(), 'col-down'); assert.ok(t.focus() === t.btn('col-hold-a'), 'at the end: the book itself'); t.click(down); assert.equal(t.rows(), 'b,c,d,e,a');
  t.click(t.btn('col-up')); assert.equal(t.rows(), 'b,c,d,a,e'); t.click(t.btn('col-top')); assert.equal(t.rows(), 'a,b,c,d,e'); assert.equal(t.off(), 'col-top,col-up'); assert.ok(t.focus() === t.btn('col-hold-a')); assert.equal(t.$('#col-say').textContent, 'Now 1 of 5');
  t.pick('d'); t.click(t.btn('col-top')); assert.equal(t.rows(), 'd,a,b,c,e'); assert.equal(t.$$('#col-rows .col-n').map((n) => n.textContent).join(''), '12345');
  await flush(); t.go(); await flush();
  assert.deepEqual(plain(t.stored['c:cosy ones'].order), ['d', 'a', 'b', 'c', 'e']); assert.equal(t.sets.length, 7); assert.deepEqual(plain(t.ctx.COL_UI.wait), {});
  assert.equal(t.whole, 0, 'never drawn whole again'); assert.ok(cover.every((n) => n.isConnected)); assert.equal(t.held(), 'd');
  t.hold = false; t.stored = entry('Cosy ones', 'mine', ['d', 'c', 'b', 'a', 'e']); t.settings(); assert.equal(t.rows(), 'd,c,b,a,e', 'then another device changes it'); assert.equal(t.held(), 'd');
});
test('moving: scrolls only when the picked row is not wholly between the top edge and the bar', () => {
  const t = moving(); let y = 0;   // rows of 100px from 150px down, the bar at 500px
  t.$$('#col-rows .lib-row').concat(t.$('.col-mvbar')).forEach((n) => { n.getBoundingClientRect = () => { if (n.classList.contains('col-mvbar')) return { top: 500, bottom: 560 }; const top = 150 + 100 * n.parent.children.indexOf(n) - y; return { top: top, bottom: top + 100 }; }; });
  t.pick('b'); t.click(t.btn('col-down')); assert.deepEqual(t.scrolls, []);
  t.click(t.btn('col-down')); assert.deepEqual(t.scrolls, [{ top: 58, behavior: 'smooth' }]); y = 158;
  t.ctx.reduceMQ = { matches: true }; t.click(t.btn('col-top')); assert.deepEqual(t.scrolls[1], { top: -16, behavior: 'auto' });
});
test('the picked book is let go when moving ends, on leaving, and when it leaves the collection elsewhere', () => {
  const t = moving(), again = () => { t.ctx.setColMode('move'); assert.equal(t.held(), ''); t.pick('c'); };
  t.pick('c'); t.click(t.btn('col-done')); assert.equal(t.ctx.COL_UI.pick, ''); again();
  t.show({ name: 'library' }); t.show({ name: 'collection', id: 'c:cosy ones' }); assert.equal(t.ctx.COL_UI.pick, ''); again();
  const all = t.S.books; t.library(all.map((b) => (b.id === 'c' ? bk('c') : b))); t.ctx.render(); assert.equal(t.rows(), 'a,b,d,e'); assert.equal(t.held(), ''); assert.equal(t.off(), 'col-top,col-up,col-down');
  t.library(all); t.ctx.render(); assert.equal(t.held(), '', 'also when it comes back');
});
test('a failed move goes back to what is stored and says so', async () => {
  const t = moving(); t.pick('a');
  t.failSet = true; t.click(t.btn('col-down')); assert.equal(t.rows(), 'b,a,c,d,e'); await flush();
  assert.equal(t.rows(), 'a,b,c,d,e'); assert.deepEqual(t.toasts, [RETRY]);
});
test('changes from another device show; books not in her order come last', () => {
  const t = inside(FIVE(), entry('Cosy ones', 'mine', ['c', 'gone', 'a']), 'Cosy ones'); assert.equal(t.ids(), 'c,a,e,d,b');
  t.stored = entry('Cosy ones', 'mine', ['e', 'd', 'c', 'b', 'a']); t.settings(); assert.equal(t.ids(), 'e,d,c,b,a');
  t.whole = 0; t.ctx.render(); assert.equal(t.whole, 0, 'nothing changed: nothing drawn');
});
test('take books out: one patch each, a double tap once, the focus moves on; an old list stays when it is empty', async () => {
  const t = inside(FIVE().slice(0, 2).map((b) => Object.assign({}, b, { collections: ['Cosy ones', 'Other'], tags: ['Fae'] })), {}, 'Cosy ones');
  t.click(t.btn('col-menu')); assert.deepEqual(t.$$('#sheet .btn').map((n) => n.textContent), ['Rename', 'Take books out', 'Delete collection', 'Cancel']);
  t.click(t.act('col-take')); assert.equal(t.rows(), 'a,b');
  const b = t.btn('col-out-a'); t.click(b); t.click(b); await flush();
  assert.equal(t.updates.length, 1); assert.deepEqual(t.updates[0][1].collections, ['Other']); assert.deepEqual(Object.keys(t.updates[0][1]).sort(), ['collectionAt', 'collections']); assert.deepEqual(plain(t.S.booksById.a.tags), ['Fae']);
  assert.equal(t.rows(), 'b'); assert.ok(t.focus() === t.btn('col-out-b')); assert.deepEqual(t.toasts, ['Taken out of Cosy ones']); assert.ok(t.btn('col-done'));
  t.failBooks = ['b']; t.click(t.btn('col-out-b')); await flush(); assert.equal(t.rows(), 'b'); assert.equal(t.toasts[1], RETRY);
  t.failBooks = []; t.click(t.btn('col-out-b')); await flush();
  assert.match(t.app.textContent, /Nothing in here yet/); assert.deepEqual(plain(t.stored['c:cosy ones']), { name: 'Cosy ones', sort: 'new', order: [] }); assert.equal(t.btn('col-done'), undefined); assert.ok(t.focus() === t.btn('col-add'));
});
test('a collection that is gone: a plain line and a way back; the same on Add books', () => {
  for (const name of ['collection', 'coladd']) {
    const t = page([bk('a')], {}, { name: name, id: 'c:nope' });
    assert.match(t.app.textContent, /This collection isn't here any more\./); assert.ok(t.$('#app [data-act="back"]'));
    t.click(t.$('#app [data-act="col-tab"]')); assert.equal(t.ctx.route.name, 'library'); assert.equal(t.ctx.LIB.mode, 'collections');
  }
  const out = page([], {}, { name: 'collection', id: 'c:nope' }); out.S.user = null; out.ctx.render(); assert.match(out.app.textContent, /Loading…/);
});

// ---- Add books ----
test('add books: not the ones already in it, Recent order, 40 at a time, the search keeps the ticks and the box', async () => {
  const many = []; for (let i = 0; i < 90; i++) many.push(bk('m' + i, { updatedAt: NOW - i, authors: [i % 2 ? 'Hal Brandt' : 'Lola Fenn'] }));
  const t = inside(FIVE().concat(many), {}, 'Cosy ones'), rows = () => t.$$('#col-add-list .tick-row'), tick = (id) => t.click(t.btn('col-pick-' + id)), go = () => t.$('#col-add-go');
  t.click(t.btn('col-add')); assert.equal(t.ctx.route.name, 'coladd'); assert.match(t.app.textContent, /To Cosy ones/);
  assert.equal(rows().length, 40); assert.equal(rows()[0].getAttribute('data-v'), 'm0'); assert.ok(go().disabled); assert.equal(go().textContent, 'Tick some books');
  t.whole = 0; const box = t.$('#col-q');
  t.click(t.$('#app [data-act="col-more"]')); assert.equal(rows().length, 80); assert.ok(t.focus() === rows()[40]);
  tick('m5'); tick('m2'); assert.equal(go().textContent, 'Add 2 books'); assert.ok(t.focus() === t.btn('col-pick-m2'));
  t.type('col-q', 'book m77'); await new Promise((r) => setTimeout(r, 20)); assert.equal(rows().length, 1); assert.equal(go().textContent, 'Add 2 books');
  tick('m77'); t.type('col-q', 'zzz'); await new Promise((r) => setTimeout(r, 20)); assert.match(t.$('#col-add-list').textContent, /No books match\./); assert.equal(go().textContent, 'Add 3 books');
  t.type('col-q', ''); await new Promise((r) => setTimeout(r, 20)); assert.equal(rows().length, 40); assert.equal(t.btn('col-pick-m5').getAttribute('aria-pressed'), 'true');
  tick('m5'); assert.equal(go().textContent, 'Add 2 books'); tick('m5');
  t.ctx.render(); assert.ok(t.$('#col-q') === box && t.whole === 0, 'the box is never replaced');
  const b = go(); t.click(b); t.click(go()); await flush();
  assert.equal(t.updates.length, 3); assert.equal(t.backs, 1); assert.equal(t.ctx.route.name, 'collection'); assert.deepEqual(t.toasts, ['3 books added to Cosy ones']); assert.ok(!t.log.some((x) => /backup/.test(x)), 'no backup');
  assert.deepEqual(t.updates[0][1], { collections: ['Cosy ones'], collectionAt: { 'c:cosy ones': NOW } }); assert.equal(t.$('.col-count').textContent, '2 of 8 read'); assert.equal(t.sets.length, 0);
  t.click(t.btn('col-add')); assert.equal(go().textContent, 'Tick some books', 'opened again: no ticks');
});
test('add books: into her own order they go last, in the order ticked, also one that was in it before', async () => {
  const t = inside(FIVE().concat(bk('x'), bk('y')), entry('Cosy ones', 'mine', ['x', 'c', 'a']), 'Cosy ones');
  t.click(t.btn('col-add')); t.click(t.btn('col-pick-y')); t.click(t.btn('col-pick-x')); t.click(t.$('#col-add-go')); await flush();
  assert.equal(t.ids(), 'c,a,e,d,b,y,x'); assert.deepEqual(plain(t.stored['c:cosy ones'].order), ['c', 'a', 'e', 'd', 'b', 'y', 'x']);
});
test('add books: one that fails keeps its tick, the rest are in', async () => {
  const t = inside(FIVE().concat(bk('x'), bk('y')), {}, 'Cosy ones'); t.click(t.btn('col-add')); t.click(t.btn('col-pick-x')); t.click(t.btn('col-pick-y'));
  t.failBooks = ['y']; t.click(t.$('#col-add-go')); await flush();
  assert.equal(t.ctx.route.name, 'coladd'); assert.deepEqual(t.toasts, ["Couldn't save 1 book. Try again."]); assert.equal(t.$('#col-add-go').textContent, 'Add 1 book'); assert.equal(t.btn('col-pick-x'), undefined);
  t.failBooks = []; t.click(t.$('#col-add-go')); await flush(); assert.deepEqual(t.of('y'), ['Cosy ones']); assert.equal(t.ctx.route.name, 'collection');
  const all = inside(FIVE(), {}, 'Cosy ones'); all.click(all.btn('col-add')); assert.match(all.app.textContent, /Every book is in this collection already\./);
});

// ---- a book's page ----
test('the card and its sheet: chips, a draft, one patch from the live book', async () => {
  const t = page([bk('a', {}, { Snow: 5 }), bk('b', {}, { Warm: 1, Zest: 1 }), bk('c')], entry('Warm', 'mine', ['b']), { name: 'book', id: 'a' });
  assert.deepEqual(t.$$('.col-chip').map((n) => n.textContent), ['Snow']); assert.equal(t.btn('col-put').textContent, 'Change');
  t.click(t.btn('col-put')); const on = () => t.$$('#sheet .tick-row').map((n) => n.textContent + (n.getAttribute('aria-pressed') === 'true' ? '+' : '')).join();
  assert.equal(on(), 'Snow+,Warm,Zest'); t.click(t.act('col-put-tick', 'c:warm')); t.click(t.act('col-put-tick', 'c:snow')); assert.equal(on(), 'Snow,Warm+,Zest');
  t.click(t.act('sheet-cancel')); await flush(); assert.equal(t.updates.length + t.sets.length, 0, 'Cancel changes nothing');
  t.click(t.btn('col-put')); t.click(t.act('col-put-tick', 'c:warm')); t.click(t.act('col-put-tick', 'c:snow'));
  t.library(t.S.books.map((b) => (b.id === 'a' ? bk('a', {}, { Snow: 5, Zest: 7 }) : b))); t.ctx.render(); assert.equal(on(), 'Snow,Warm+,Zest', 'a redraw never touches the sheet');
  const save = t.act('col-put-save'); t.click(save); t.click(save); await flush();
  assert.deepEqual(t.updates, [['a', { collections: ['Zest', 'Warm'], collectionAt: { 'c:zest': 7, 'c:warm': NOW } }]], 'what another device added stays'); assert.equal(t.open, false);
  assert.deepEqual(plain(t.stored['c:warm'].order), ['b', 'a']); assert.deepEqual(plain(t.stored['c:snow']), { name: 'Snow', sort: 'new', order: [] }, 'its last book left: the collection stays');
  t.click(t.$$('.col-chip')[0]); assert.deepEqual(plain(t.ctx.route), { name: 'collection', id: 'c:warm' });
  const none = page([bk('a')], {}, { name: 'book', id: 'a' }); assert.match(none.app.textContent, /Not in a collection yet\./); assert.equal(none.btn('col-put').textContent, 'Add to collection');
  assert.match(html, /\+ status \+ spice \+ colCard\(b\) \+ details/);
});
test('the sheet: a new collection comes back ticked, the draft stays; a failed save keeps the ticks', async () => {
  const t = page([bk('a', {}, { Snow: 5 })], {}, { name: 'book', id: 'a' }); t.click(t.btn('col-put')); t.click(t.act('col-put-tick', 'c:snow'));
  t.click(t.act('col-put-new')); t.click(t.act('col-name-cancel')); assert.equal(t.$('#sheet h3').textContent, 'Which collections?'); assert.deepEqual(plain(t.ctx.COL_PUT.ticks), []);
  t.click(t.act('col-put-new')); t.type('col-name', 'Warm'); t.click(t.act('col-name-save')); await flush();
  assert.equal(t.act('col-put-tick', 'c:warm').getAttribute('aria-pressed'), 'true'); assert.equal(t.act('col-put-tick', 'c:snow').getAttribute('aria-pressed'), 'false'); assert.equal(t.updates.length, 0); assert.equal(t.ctx.route.name, 'book');
  t.failBooks = ['a']; t.click(t.act('col-put-save')); await flush(); assert.deepEqual(t.toasts, [RETRY]); assert.ok(t.open); assert.deepEqual(plain(t.ctx.COL_PUT.ticks), ['c:warm']); assert.deepEqual(t.of('a'), ['Snow']);
  t.failBooks = []; t.click(t.act('col-put-save')); await flush(); assert.deepEqual(t.of('a'), ['Warm']); assert.equal(t.open, false);
});

// ---- rename and delete ----
const rename = async (t, name) => { t.click(t.btn('col-menu')); t.click(t.act('col-rename')); t.type('col-name', name); t.click(t.act('col-name-save')); t.click(t.act('col-name-save')); await flush(); };
test('rename: backup, the new entry, the books, then the old entry; the page, Back and the filter follow', async () => {
  const t = inside(FIVE(), entry('Cosy ones', 'mine', ['e', 'd', 'c', 'b', 'a']), 'Cosy ones'); t.ctx.LIB.collection = 'c:cosy ones';
  await rename(t, 'Warm ones');
  assert.deepEqual(t.log, ['backup:collections', 'entry:c:warm ones', 'book:a', 'book:b', 'book:c', 'book:d', 'book:e', 'drop:c:cosy ones']);
  assert.deepEqual(plain(t.stored), entry('Warm ones', 'mine', ['e', 'd', 'c', 'b', 'a'])); assert.deepEqual(t.updates[0][1], { collections: ['Warm ones'], collectionAt: { 'c:warm ones': NOW - D } });
  assert.deepEqual(plain(t.ctx.route), { name: 'collection', id: 'c:warm ones' }); assert.deepEqual(t.replaced, { route: { name: 'collection', id: 'c:warm ones' } }); assert.equal(t.$('#app h1').textContent, 'Warm ones'); assert.equal(t.ids(), 'e,d,c,b,a');
  assert.equal(t.open, false); assert.deepEqual(t.toasts, ['Renamed to Warm ones. A backup was saved first.']); assert.equal(t.ctx.libColKey(), 'c:warm ones');
  assert.deepEqual(t.follows, [['collection', [['c:cosy ones', 'c:warm ones']]]], 'its challenges follow (2.12)');
  t.show({ name: 'collection', id: 'c:cosy ones' }); assert.equal(t.$('#app h1').textContent, 'Warm ones', 'an older page in the history finds it');
  assert.equal(C.backupNote('2026-12-25-pre-restore-143205', 'collections'), ' · before collection changes at 14:32:05');
});
test('rename: only the capitals, the same name, one that is taken, there and back', async () => {
  const t = inside(FIVE().concat(bk('z', {}, { Warm: 1 })), {}, 'Cosy ones');
  await rename(t, 'COSY ones'); assert.deepEqual(plain(t.stored), entry('COSY ones')); assert.deepEqual(t.of('a'), ['COSY ones']); assert.ok(!t.log.some((x) => /^drop/.test(x))); assert.equal(t.$('#app h1').textContent, 'COSY ones');
  assert.deepEqual(t.follows, [], 'the same collection'); const n = t.log.length; await rename(t, 'COSY ones'); assert.equal(t.log.length, n, 'nothing to do'); assert.equal(t.open, false);
  await rename(t, 'warm'); assert.equal(t.err(), TAKEN); assert.ok(t.open); assert.equal(t.log.length, n); t.click(t.act('col-name-cancel'));
  await rename(t, 'Beta'); await rename(t, 'Cosy ones'); assert.deepEqual(t.of('e'), ['Cosy ones']); assert.deepEqual(Object.keys(t.stored), ['c:cosy ones']); assert.equal(t.ids(), 'a,b,c,d,e');
});
test('rename without a backup changes nothing and keeps her text', async () => {
  const t = inside(FIVE(), {}, 'Cosy ones'); t.backup = false; await rename(t, 'Warm');
  assert.deepEqual(t.log, ['backup:collections']); assert.deepEqual(t.toasts, ["Couldn't save a backup first, so nothing was changed. Try again."]);
  assert.ok(t.open); assert.equal(t.ctx.COL_NAME.v, 'Warm'); assert.equal(t.$('#app h1').textContent, 'Cosy ones'); assert.equal(t.btn('col-menu').disabled, false); assert.equal(t.$('#col-name-go').disabled, false);
  t.backup = true; t.click(t.act('col-name-save')); await flush(); assert.equal(t.$('#app h1').textContent, 'Warm');
});
test('rename: a book that fails stays in the old one, which stays; the same rename again finishes it', async () => {
  const t = inside(FIVE(), entry('Cosy ones', 'mine', ['e', 'd', 'c', 'b', 'a']), 'Cosy ones'); t.failBooks = ['b', 'c']; await rename(t, 'Warm');
  assert.deepEqual(t.toasts, ["Couldn't save 2 books. Try again."]); assert.deepEqual(Object.keys(t.stored).sort(), ['c:cosy ones', 'c:warm']); assert.deepEqual(t.of('b'), ['Cosy ones']); assert.equal(t.ids(), 'c,b'); assert.ok(t.open); assert.deepEqual(t.follows, []);
  t.failBooks = []; t.click(t.act('col-name-save')); await flush();
  assert.deepEqual(plain(t.stored), entry('Warm', 'mine', ['e', 'd', 'c', 'b', 'a'])); assert.equal(t.ids(), 'e,d,c,b,a'); assert.equal(t.$('#app h1').textContent, 'Warm');
});
test('rename: a refused entry touches no book; an empty collection needs no backup', async () => {
  const t = inside(FIVE(), {}, 'Cosy ones'); t.failSet = true; await rename(t, 'Warm'); assert.equal(t.updates.length, 0); assert.deepEqual(t.toasts, [RETRY]); assert.equal(t.$('#app h1').textContent, 'Cosy ones');
  const e = inside([bk('a')], entry('Club'), 'Club'); await rename(e, 'Book club'); assert.deepEqual(e.log, ['entry:c:book club', 'drop:c:club']); assert.equal(e.$('#app h1').textContent, 'Book club'); assert.deepEqual(e.toasts, ['Renamed to Book club.']);
});
test('while the books change, the page stays as it is and its buttons wait', async () => {
  const t = inside(FIVE(), {}, 'Cosy ones'); t.click(t.btn('col-menu')); t.click(t.act('col-rename')); t.type('col-name', 'Warm'); t.hold = true; t.click(t.act('col-name-save')); await flush();
  assert.ok(t.btn('col-menu').disabled && t.btn('col-add').disabled && t.$('#col-name-go').disabled); t.go(); await flush();
  t.waiting.splice(0, 3).forEach((f) => f()); await flush(); assert.equal(t.ids(), 'a,b,c,d,e'); assert.equal(t.S.books.filter((b) => b.collections[0] === 'Warm').length, 3);
  t.hold = false; t.go(); await flush(); assert.equal(t.$('#app h1').textContent, 'Warm'); assert.equal(t.btn('col-menu').disabled, false); assert.equal(t.ids(), 'a,b,c,d,e');
});
const del = async (t, yes) => { t.click(t.btn('col-menu')); t.click(t.act('col-delete')); const text = t.$('#sheet .confirm-text').textContent; t.click(t.act(yes === false ? 'confirm-no' : 'confirm-yes')); await flush(); return text; };
test('delete: asks, backs up, the books stay, the entry goes last, then back to the tab', async () => {
  const t = inside(FIVE(), entry('Cosy ones'), 'Cosy ones'); t.ctx.LIB.collection = 'c:cosy ones';
  assert.equal(await del(t, false), 'Delete Cosy ones? The 5 books in it will stay in your library.'); assert.equal(t.log.length, 0);
  await del(t);
  assert.deepEqual([t.log[0], t.log.length, t.log[6]], ['backup:collections', 7, 'drop:c:cosy ones']); assert.equal(t.S.books.length, 5); assert.deepEqual(t.of('a'), []); assert.deepEqual(t.stored, {});
  assert.equal(t.backs, 1); assert.equal(t.ctx.route.name, 'library'); assert.match(t.app.textContent, /No collections yet/); assert.deepEqual(t.toasts, ['Deleted Cosy ones. A backup was saved first.']); assert.equal(t.ctx.libColKey(), '');
  assert.equal(await del(inside([bk('a', {}, { Solo: 1 })], {}, 'Solo'), false), 'Delete Solo? The book in it will stay in your library.');
  const e = inside([bk('a')], entry('Club'), 'Club'); assert.equal(await del(e), 'Delete Club? It has no books in it.'); assert.deepEqual(e.log, ['drop:c:club']);
});
test('delete: no backup, or a book that fails: the collection stays', async () => {
  const t = inside(FIVE(), entry('Cosy ones'), 'Cosy ones'); t.backup = false; await del(t);
  assert.deepEqual(t.log, ['backup:collections']); assert.equal(t.ids(), 'a,b,c,d,e'); assert.equal(t.btn('col-menu').disabled, false);
  t.backup = true; t.failBooks = ['d']; await del(t); assert.equal(t.toasts[1], "Couldn't save 1 book. Try again."); assert.equal(t.ids(), 'd'); assert.ok(t.stored['c:cosy ones']); assert.equal(t.ctx.route.name, 'collection');
  t.failBooks = []; await del(t); assert.deepEqual(t.stored, {}); assert.equal(t.ctx.route.name, 'library');
});

// ---- odd names, sign-out, wiring ----
test('odd names, titles and ids are escaped everywhere and safe as keys', async () => {
  const bad = '"><img src=x onerror=1>', id = 'x"y', name = '__proto__ & <b>"\'';   // the tiny DOM also refuses broken nesting
  const t = inside([bk(id, { title: bad, authors: [bad], status: 'read' }, { [name]: 5 }), bk('b', { title: bad }, { [name]: 4, __proto__x: 1 }), bk('c', { title: bad })], {}, name);
  const clean = (what) => { assert.equal(t.$$('#app img').length + t.$$('#sheet img').length, 0, what); assert.equal(t.$$('#app b').length <= t.$$('.col-h').length, true, what); };
  clean('grid'); assert.equal(t.$('#app h1').textContent, name);
  t.click(t.btn('col-order')); t.click(t.act('col-sort', 'mine')); await flush(); clean('moving'); t.click(t.btn('col-hold-' + id)); t.click(t.btn('col-down')); await flush(); clean('picked'); assert.equal(t.rows(), 'b,' + id);
  t.click(t.btn('col-done')); clean('numbered'); t.click(t.btn('col-menu')); clean('menu'); assert.equal(t.$('#sheet h3').textContent, name); t.click(t.act('col-take')); clean('out'); t.click(t.btn('col-out-' + id)); await flush(); assert.equal(t.updates[0][0], id);
  t.click(t.btn('col-add')); clean('add'); assert.ok(t.btn('col-pick-c')); assert.equal(t.ctx.fbWhere(), 'Add books · ' + name);
  t.show({ name: 'library' }); clean('shelves'); assert.equal(t.$$('.col-shelf').length, 2); t.click(t.btn('lib-mode-books')); t.ctx.LIB.collection = k(name); t.ctx.render(); assert.equal(t.$$('#lib-list [data-go="book"]').length, 1);
  t.show({ name: 'book', id: 'b' }); clean('card'); t.click(t.btn('col-put')); clean('sheet'); t.show({ name: 'collection', id: k(name) }); await rename(t, '__proto__'); assert.equal(t.$('#app h1').textContent, '__proto__'); assert.deepEqual(t.of('b'), ['__proto__x', '__proto__'].sort((a, b) => t.of('b').indexOf(a) - t.of('b').indexOf(b)));
});
test('sign-out drops every draft; an answer that comes late changes nothing', async () => {
  assert.match(uiFn('leaveLibrary'), /LIB\.collection = '';/); assert.match(uiFn('leaveLibrary'), /resetColUi\(\);/);
  const t = inside(FIVE().concat(bk('x')), entry('Cosy ones', 'mine', ['a']), 'Cosy ones'), ui = t.ctx.COL_UI;
  t.ctx.setColMode('move'); t.hold = true; t.click(t.btn('col-hold-a')); t.click(t.btn('col-down')); t.click(t.btn('col-add')); ui.pick = 'a'; t.ctx.COL_ADD.q = 'x'; t.click(t.btn('col-pick-x')); t.click(t.$('#col-add-go')); await flush();
  t.ctx.COL_NAME = { key: '' }; t.ctx.COL_PUT = { id: 'a' }; t.failSet = true;
  t.S.user = null; t.library([]); t.ctx.resetColUi(); t.ctx.route = { name: 'home' }; t.app.innerHTML = '<p>gate</p>'; t.ctx.PATCH_RENDER.home = () => true; t.go(); await flush();
  assert.equal(t.app.innerHTML, '<p>gate</p>'); assert.deepEqual(t.toasts, []); assert.equal(t.backs, undefined); assert.equal(t.updates.length, 0);
  assert.deepEqual(plain([ui.mode, ui.pick, ui.wait, ui.moved, ui.redo, ui.writing, ui.hold, t.ctx.COL_ADD.q, t.ctx.COL_ADD.picks, t.ctx.COL_ADD.busy, t.ctx.COL_NAME, t.ctx.COL_PUT]), ['', '', {}, {}, null, false, '', '', [], false, null, null]);
});
test('routes, titles, the watcher, the patch note', () => {
  assert.match(html, /const ROUTES = \[[^\]]*'collection', 'coladd'[^\]]*\]/); assert.match(html, /const TITLES = \{[^\n]*collection: 'Collection', coladd: 'Add books'/); assert.match(uiFn('startWatchers'), /S\.settings = s; colInfo\(\);/);
  assert.match(html, /\n  \{v:30, ver:'2\.11', date:'2026-12-25', title:'Collections', notes:\['Make your own lists, like Comfort rereads\. Find them in Library → Collections\.','Add a book to a collection from its page, or tick several at once inside the collection\.','Sort a collection by newest added, or put the books in your own order\.','Collections you had in Bookmory are already there\.'\]\},\n/);
  for (const c of ['iconbtn', 'btn.small', 'chip', 'seg button']) assert.match(html, new RegExp('\\.' + c.replace('.', '\\.') + '\\{[^}]*(?:min-)?height:44px'), c + ' is a 44px target');
});
