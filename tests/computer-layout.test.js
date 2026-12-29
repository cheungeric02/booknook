// 2.13: the computer layout: the Library's filters column and preview, a book's page in two columns, the two widths (1024 and 1280px).
// The whole page script runs on a tiny DOM with a made-up library and store. Every book here is made up.
const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm'); const { execFileSync } = require('child_process');
const tinyDom = require('./tiny-dom');
process.env.TZ = 'UTC';
const html = fs.readFileSync('index.html', 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));   // vm objects have their own prototypes
const START = Date.UTC(2026, 11, 29, 12), D = 864e5;
const flush = async () => { for (let i = 0; i < 25; i++) await new Promise((r) => setImmediate(r)); };
// The version just before this layout: what phones and tablets must still get. null where the history isn't there.
const before = (() => { try { return execFileSync('git', ['show', 'fde4ab8:index.html'], { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return null; } })();

const errors = [];   // what the page logs as an error in any test
const script = (page, id) => new RegExp('<script id="' + id + '">([\\s\\S]*?)</script>').exec(page)[1];
const bk = (id, o) => Object.assign({ id: id, title: 'Book ' + id, authors: ['Rowan Ash'], status: 'want', formats: ['kindle'], pageCount: 300, updatedAt: START - D, createdAt: START - D }, o || {});
const read = (rating) => [{ readId: 'r1', status: 'read', start: START - 9 * D, finish: START - 5 * D, rating: rating }];
const SIX = () => [
  bk('a', { status: 'reading', currentPos: 90, spice: 2, updatedAt: START - 1, description: 'A lighthouse, a map & a goat.', series: 'Tides', seriesNumber: 2, tags: ['cosy'] }),
  bk('b', { status: 'read', reads: read(4.5), updatedAt: START - 2, formats: ['paperback'], cover: 'https://example.com/b.jpg' }),
  bk('c', { spice: 0, updatedAt: START - 3 }), bk('d', { status: 'dnf', updatedAt: START - 4 }),
  bk('e', { publishedDate: '2027-03-02', updatedAt: START - 5, spice: 5 }), bk('f', { status: 'paused', updatedAt: START - 6, series: 'Tides', collections: ['Cosy ones'] })];

// o.width: the window; o.route: the first screen; t.hold: saves wait for t.go().
function page(books, o) {
  o = Object.assign({ width: 1400, route: { name: 'library' }, html: html }, o || {});
  const dom = tinyDom(), t = { whole: 0, now: START, width: o.width, scrolled: [], updates: [], ticks: [], hold: false, waiting: [], opens: [] };
  dom.root.innerHTML = '<nav id="nav"></nav><main id="app"></main><div id="sheet"></div><div id="toast"></div>';
  const byId = dom.document.getElementById, app = byId('app');
  const put = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(app), 'innerHTML');
  Object.defineProperty(app, 'innerHTML', { get: () => put.get.call(app), set: (h) => { t.whole++; put.set.call(app, h); } });
  Object.assign(Object.getPrototypeOf(app), { getClientRects: () => [1], addEventListener() {} });
  const on = {}, listen = (type, fn, cap) => { (on[type] = on[type] || []).push([fn, !!cap]); };
  const mqs = [], mq = (q) => {
    const m = /^\(min-width:(\d+)px\)$/.exec(q), one = { fns: [], addEventListener: (type, fn) => one.fns.push(fn), get matches() { return !!m && t.width >= +m[1]; } };
    mqs.push(one); return one;
  };
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(t.now); } static now() { return t.now; } }
  const root = { style: { setProperty() {}, removeProperty() {} }, setAttribute() {}, removeAttribute() {}, clientWidth: 1400 };
  const doc = Object.assign(Object.create(dom.document), { addEventListener: listen, removeEventListener() {}, documentElement: root, visibilityState: 'visible', hasFocus: () => true, createElement: () => ({ style: {} }) });
  const ctx = { document: doc, console: { log() {}, warn() {}, error: (...e) => { errors.push(e.map(String).join(' ')); } }, Date: FakeDate, URLSearchParams: URLSearchParams, URL: URL, AbortController: AbortController, CSS: { escape: (x) => x },
    location: { search: '?db=off', protocol: 'http:', pathname: '/', hash: '' }, navigator: {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout: (f, ms) => setTimeout(f, Math.min(ms || 0, 1)), clearTimeout: clearTimeout, setInterval: (f) => { t.ticks.push(f); return f; }, clearInterval: (f) => { t.ticks = t.ticks.filter((x) => x !== f); },
    getComputedStyle: () => ({ getPropertyValue: () => '', overflowX: 'visible', overflowY: 'visible' }), history: { stack: [null], pushState: (s) => ctx.history.stack.push(plain(s)), replaceState: (s) => { ctx.history.stack.splice(-1, 1, plain(s)); },
      back: () => { ctx.history.stack.pop(); const s = ctx.history.stack[ctx.history.stack.length - 1]; setTimeout(() => (on['w:popstate'] || []).forEach((l) => l[0]({ state: s })), 0); } },
    matchMedia: mq, innerWidth: o.width, innerHeight: 800, scrollY: 0, scrollTo: (x, y) => { ctx.scrollY = y; }, scrollBy: (x, y) => { t.scrolled.push(y); ctx.scrollY += y; }, addEventListener: (type, fn) => listen('w:' + type, fn) };
  ctx.window = ctx; vm.createContext(ctx);
  ['config', 'core', 'art'].forEach((id) => vm.runInContext(script(o.html, id), ctx));
  const saved = (write) => (t.hold ? new Promise((res) => t.waiting.push(() => { write(); res(); })) : Promise.resolve().then(write));
  ctx.Store = {
    update: (col, id, patch) => { t.updates.push([col, id, plain(patch)]); return saved(() => t.library(t.S.books.map((b) => (b.id === id ? Object.assign({}, b, patch) : b)))); },
    set: (col, id, d) => { t.updates.push([col, id, plain(d)]); return saved(() => { if (col === 'openSessions') { t.S.opens = t.S.opens.filter((x) => x.bookId !== id).concat([d]); ctx.requestRender(); } }); },
    remove: (col, id) => { t.updates.push([col, id, null]); return saved(() => { if (col === 'openSessions') t.S.opens = t.S.opens.filter((x) => x.bookId !== id); if (col === 'books') t.library(t.S.books.filter((b) => b.id !== id)); ctx.requestRender(); }); },
    mergeSetting: () => Promise.resolve(), updateSettings: () => Promise.resolve()
  };
  vm.runInContext(script(o.html, 'ui'), ctx, { filename: 'index.html#ui' });
  t.get = (x) => vm.runInContext(x, ctx); t.S = t.get('S'); t.LIB = t.get('LIB'); t.ctx = ctx; t.app = app;
  const byDoc = (list) => { t.S.books = list.map(t.get('Core').normalizeBook); t.S.booksById = {}; t.S.books.forEach((b) => { t.S.booksById[b.id] = b; }); };
  t.library = (list) => { byDoc(list); ctx.requestRender(); };
  t.S.user = { uid: 'u1' }; byDoc(books); if (o.before) o.before(t);
  ctx.history.stack = [{ route: o.route }]; t.get('route = ' + JSON.stringify(o.route)); ctx.buildNav(); ctx.render(); t.whole = 0;
  t.$ = (s) => dom.document.querySelector(s); t.$$ = (s) => dom.document.querySelectorAll(s); t.focus = () => dom.document.activeElement;
  t.route = () => plain(t.get('route')); t.sel = () => t.get('LIB_UI').sel; t.sheet = () => t.$('#sheet').classList.contains('open');
  t.fire = (type, target, x) => { const e = Object.assign({ type: type, target: target, detail: 0, timeStamp: t.now, clientX: 0, clientY: 0, preventDefault() {}, stopPropagation() {} }, x || {}); (on[type] || []).slice().sort((p, q) => q[1] - p[1]).forEach((l) => l[0](e)); };
  // A click with the mouse, 2 s after the last one unless x says otherwise.
  t.click = (el, x) => { assert.ok(el, 'something to click'); if (el.disabled) return; if (!x || !x.quick) t.now += 2000; el.focus(); t.fire('click', el, Object.assign({ detail: 1 }, x)); };
  t.enter = (el) => { el.focus(); t.fire('click', el, { detail: 0 }); };
  t.key = (k, el) => t.fire('keydown', el || t.focus(), { key: k });
  t.type = (v) => { const q = byId('lib-q'); q.focus(); q.value = v; t.fire('input', q); };
  t.pick = (id, v) => { const s = byId(id); s.focus(); s.value = v; t.fire('change', s); };
  t.resize = (w) => { const was = mqs.map((m) => m.matches); t.width = w; mqs.forEach((m, i) => { if (m.matches !== was[i]) m.fns.forEach((f) => f()); }); };
  t.tile = (id) => t.$$('#lib-list [data-go="book"]').find((n) => n.getAttribute('data-id') === id) || null;
  t.ids = () => t.$$('#lib-list [data-go="book"]').map((n) => n.getAttribute('data-id')).join('');
  t.act = (a, v, box) => t.$((box || '#app') + ' [data-act="' + a + '"]' + (v === undefined ? '' : '[data-v="' + v + '"]'));
  t.open = () => t.$('#lw').classList.contains('open'); t.title = () => { const h = t.$('#lw-prev h2'); return h ? h.textContent : ''; };
  t.go = async () => { const w = t.waiting; t.waiting = []; w.forEach((f) => f()); await flush(); };
  t.back = async () => { ctx.history.back(); await new Promise((r) => setTimeout(r, 5)); await flush(); };
  return t;
}
const rules = (q) => { const i = html.indexOf('\n@media (min-width:' + q + 'px){', html.indexOf('/* Computer layout (2.13)')); return html.slice(i, html.indexOf('\n}\n', i)); };

// ---- below 1024px ----
test('below 1024px the Library and a book\'s page have the markup they had before', { skip: before ? false : 'no history here' }, () => {
  const states = [{}, { view: 'list' }, { mode: 'series' }, { mode: 'collections' }, { q: 'zzz' }, { status: 'read', spice: [2, 'none'], rating: 3, sort: 'title' }, { collection: 'c:cosy ones' }];
  const open = (t) => { t.S.opens = [{ bookId: 'a', start: START - 60000, running: true, segments: [], readId: '' }].map((x) => t.get('Core').normalizeOpen ? t.get('Core').normalizeOpen(x) : x); };
  for (const width of [360, 880, 1023]) {
    for (const st of states) {
      const both = [before, html].map((h) => page(SIX(), { width: width, html: h, before: (t) => { Object.assign(t.LIB, plain(st)); } }).app.innerHTML);
      assert.ok(both[0].length > 500); assert.equal(both[1], both[0], width + ' ' + JSON.stringify(st));
    }
    const none = [before, html].map((h) => page([], { width: width, html: h }).app.innerHTML); assert.equal(none[1], none[0]);
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const both = [before, html].map((h) => page(SIX(), { width: width, html: h, route: { name: 'book', id: id }, before: open }).app.innerHTML);
      assert.ok(both[0].length > 2000); assert.equal(both[1], both[0], width + ' book ' + id);
    }
  }
});
test('below 1024px a click opens the book page and every redraw is whole, as before', async () => {
  const t = page(SIX(), { width: 1023 });
  assert.equal(t.$('#lw'), null); assert.ok(t.$('.fab')); t.library(t.S.books); await flush(); assert.equal(t.whole, 1);
  t.click(t.tile('c')); assert.deepEqual(t.route(), { name: 'book', id: 'c' }); assert.equal(t.$('.bw'), null);
});
test('CSS: all of it is inside min-width queries', () => {
  const css = html.slice(html.indexOf('/* Computer layout (2.13)'), html.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0, out = '', at = [];
  for (const c of css) { if (c === '{') { if (!depth) { at.push(out.trim()); out = ''; } depth++; } else if (c === '}') depth--; else if (!depth) out += c; }
  assert.equal(depth, 0); assert.equal(out.trim(), ''); assert.ok(at.length >= 4);
  at.forEach((a) => assert.match(a, /^@media \(min-width:(1024|1280|1440|1500)px\)/));
  assert.match(rules(1024), /\n  \.sheet\{max-height:86%;border-radius:28px;[^}]*\}\n  \.handle\{display:none\}/); assert.match(rules(1024), /#sheet \.scrim\{align-items:center\}/);
  assert.match(rules(1280), /\.lw\.open\{grid-template-columns:220px minmax\(0,1fr\) 320px\}/); assert.match(rules(1500), /\.lw\.open\{grid-template-columns:248px minmax\(0,1fr\) 380px\}/); assert.match(rules(1280), /\.st-nums\{grid-template-columns:repeat\(9,/);
});

// ---- the filters column ----
test('Library at 1024px: header, filters with counts, no floating button', () => {
  const t = page(SIX(), { width: 1024 });
  assert.equal(t.$('.fab'), null); assert.ok(t.$('.lw-head [data-go="add"]') && t.$('.lw-head [data-go="notes"]') && t.$('.lw-head .fb-btn')); assert.equal(t.$$('.lw-head [data-act="lib-mode"]').length, 3);
  assert.deepEqual(t.$$('#lw-st button').map((n) => n.textContent), ['All books 6', 'Want to read 2', 'Reading 1', 'Read 1', 'Did not finish 1', 'Paused 1']);
  assert.deepEqual(t.$$('#lw-sp .chip').map((n) => n.getAttribute('aria-label')), ['1 pepper', '2 peppers', '3 peppers', '4 peppers', '5 peppers', 'No spice', 'Not rated']);
  assert.deepEqual(t.$$('#lw-more select').map((n) => n.id), ['lib-format', 'lib-tag', 'lib-collection', 'lib-rating', 'lib-year']);
  assert.equal(page([bk('x')], { width: 1024 }).$('#lib-collection'), null, 'no collections: no filter for them');
  assert.equal(t.$('#lw-n').textContent, '6 books'); assert.equal(t.$('#lw-n').getAttribute('aria-live'), 'polite'); assert.ok(t.$('#lw-tools #lib-sort') && t.$('#lw-tools #lib-view'));
  assert.match(t.act('spice-open').textContent, /^Rate your books · 3 without a spice level$/); t.click(t.act('spice-open')); assert.equal(t.route().name, 'spice');
  assert.equal(page([bk('x', { spice: 1 })]).act('spice-open'), null);
});
test('filters: status, spice (several), the rest; counts stay those of the whole library; focus stays', () => {
  const t = page(SIX(), { width: 1100 });
  t.click(t.act('lib-status', 'want')); assert.equal(t.ids(), 'ce'); assert.equal(t.$('#lw-n').textContent, '2 books');
  assert.equal(t.act('lib-status', 'want').getAttribute('aria-pressed'), 'true'); assert.ok(t.focus() === t.act('lib-status', 'want')); assert.match(t.$('#lw-st').textContent, /^All books 6/);
  t.click(t.act('lib-spice-set', 5)); assert.equal(t.ids(), 'e'); assert.equal(t.$('#lw-n').textContent, '1 book'); assert.ok(t.focus() === t.act('lib-spice-set', 5)); t.click(t.act('lib-spice-set', 0)); assert.equal(t.ids(), 'ce');
  assert.deepEqual(plain(t.LIB.spice), [5, 0]); assert.deepEqual(t.$$('#lw-sp .chip').filter((n) => n.getAttribute('aria-pressed') === 'true').length, 2);
  t.click(t.act('lib-clear')); assert.equal(t.ids(), 'abcdef'); assert.equal(t.act('lib-clear'), null); assert.ok(t.focus() === t.$('#lib-q'));
  t.pick('lib-format', 'paperback'); assert.equal(t.ids(), 'b'); assert.ok(t.focus() === t.$('#lib-format')); assert.ok(t.act('lib-clear'));
  assert.equal(t.whole, 0, 'patched, never drawn whole');
});
test('typing: the list, the count and Clear filters follow; the box itself is never replaced', () => {
  const t = page(SIX()), q = t.$('#lib-q'), a = t.tile('a');
  assert.equal(t.act('lib-clear'), null);
  t.type('book a'); assert.equal(t.ids(), 'a'); assert.ok(t.tile('a') === a, 'the same cover'); assert.ok(t.act('lib-clear')); assert.equal(t.$('#lw-n').textContent, '1 book');
  t.type('zzz'); assert.match(t.$('#lib-list').textContent, /^No books match/); assert.equal(t.$('#lw-n').textContent, '0 books');
  t.type(''); assert.equal(t.act('lib-clear'), null); assert.equal(t.ids(), 'abcdef'); assert.ok(t.$('#lib-q') === q && t.focus() === q); assert.equal(t.whole, 0);
  t.type('book b'); t.click(t.act('lib-clear')); assert.equal(q.value, ''); assert.equal(t.ids(), 'abcdef');
});
test('sort, list view, Series, Collections, an empty library', () => {
  const t = page(SIX().reverse()), b = t.tile('b');
  assert.equal(t.ids(), 'abcdef'); t.LIB.sort = 'title'; t.S.books.find((x) => x.id === 'a').title = 'Zebra'; t.ctx.render(); assert.equal(t.ids(), 'bcdefa'); assert.ok(t.tile('b') === b);
  t.click(t.$('#lib-view')); assert.equal(t.$$('#lib-list .lib-row').length, 6); assert.equal(t.$('#lib-view').getAttribute('aria-label'), 'Show as grid'); assert.ok(t.focus() === t.$('#lib-view'));
  t.click(t.act('lib-mode', 'series')); assert.equal(t.$('#lw-fil'), null); assert.equal(t.$('#lw-prev'), null); assert.ok(t.$('.nofil .lib-list')); assert.ok(t.focus() === t.act('lib-mode', 'series'));
  t.click(t.act('lib-mode', 'collections')); assert.equal(t.$$('.nofil .col-shelf').length, 1); assert.ok(t.act('col-new'));
  const e = page([]); assert.match(e.$('.nofil #lib-list').textContent, /^Your shelves are empty/); assert.equal(e.$('#lw-fil'), null); assert.equal(e.$('.fab'), null); assert.ok(e.$('.lw-head [data-go="add"]'));
});

// ---- the preview ----
test('preview: opens on a click, switches, closes; the covers are never rebuilt and stay at their height', () => {
  const t = page(SIX()), tiles = t.$$('#lib-list [data-go="book"]');
  assert.equal(t.open(), false); assert.equal(t.$('#lw-prev').innerHTML, '');
  let y = 300; t.tile('c').getBoundingClientRect = () => ({ top: t.open() ? y + 240 : y, bottom: y + 400 });   // it moves down when the grid has less room
  t.click(t.tile('c')); assert.ok(t.open()); assert.equal(t.title(), 'Book c'); assert.deepEqual(t.scrolled, [240]); assert.equal(t.route().name, 'library');
  assert.ok(t.tile('c').classList.contains('sel')); assert.equal(t.tile('c').getAttribute('aria-current'), 'true');
  t.$('#lw-prev').scrollTop = 90; t.click(t.tile('b')); assert.equal(t.title(), 'Book b'); assert.equal(t.$('#lw-prev').scrollTop, 0); assert.deepEqual(t.scrolled, [240], 'nothing moved');
  assert.deepEqual(t.$$('#lib-list .sel').map((n) => n.getAttribute('data-id')), ['b']); assert.equal(t.tile('c').getAttribute('aria-current'), null);
  t.click(t.act('lib-close')); assert.equal(t.open(), false); assert.equal(t.$('#lw-prev').innerHTML, ''); assert.ok(t.focus() === t.tile('b')); assert.equal(t.$('#lib-list .sel'), null);
  assert.ok(t.$$('#lib-list [data-go="book"]').every((n, i) => n === tiles[i])); assert.equal(t.whole, 0);
});
test('preview: what it shows for each kind of book', () => {
  const t = page(SIX()), show = (id) => { t.click(t.tile(id)); return t.$('#lw-prev').textContent; };
  const a = show('a'); assert.match(a, /300 pages · Tides #2/); assert.match(a, /p\. 90 of 300 · 30%/); assert.match(a, /Start reading/); assert.match(a, /A lighthouse, a map & a goat\./);
  const b = show('b'); assert.doesNotMatch(b, /Start reading|Read again|About this book/); assert.ok(t.$('#lw-prev .stars')); assert.equal(t.$('#pv-now').innerHTML, '');
  assert.doesNotMatch(show('d'), /Start reading/); const e = show('e'); assert.doesNotMatch(e, /Start reading/); assert.ok(t.$('#lw-prev .lib-out')); assert.match(show('c'), /Start reading/); assert.match(show('f'), /· Tides[^#]/);
  assert.equal(t.act('book-status', 'paused').getAttribute('aria-pressed'), 'true');
});
test('the full page: the button, the selected book again, Enter twice; the choice is there on Back', async () => {
  const t = page(SIX()); t.click(t.tile('b')); t.click(t.act('lib-full')); assert.deepEqual(t.route(), { name: 'book', id: 'b' }); assert.ok(t.$('.bw'));
  await t.back(); assert.equal(t.route().name, 'library'); assert.ok(t.open()); assert.equal(t.title(), 'Book b'); assert.ok(t.tile('b').classList.contains('sel'));
  t.click(t.tile('b')); assert.deepEqual(t.route(), { name: 'book', id: 'b' });
  const k = page(SIX()); k.enter(k.tile('c')); assert.equal(k.title(), 'Book c'); k.enter(k.tile('d')); assert.equal(k.title(), 'Book d'); k.enter(k.tile('d')); assert.deepEqual(k.route(), { name: 'book', id: 'd' });
});
test('double click: the book of the first click, whatever the second one lands on', () => {
  const second = { quick: true, detail: 2 };
  for (const on of ['tile', 'gap', 'status', 'close']) {
    const t = page(SIX()); t.click(t.tile('c'));
    t.click({ tile: t.tile('f'), gap: t.$('#lib-list'), status: t.act('book-status', 'paused'), close: t.act('lib-close') }[on], second);
    assert.deepEqual(t.route(), { name: 'book', id: 'c' }, on); assert.equal(t.updates.length, 0); assert.equal(t.sel(), 'c');
    t.click(t.act('book-delete'), { quick: true, detail: 3 }); assert.equal(t.sheet(), false, 'a third click does nothing');
  }
  const s = page(SIX()); s.click(s.tile('c'), { clientX: 50, clientY: 50 }); s.now += 200; s.click(s.tile('f'), { quick: true, clientX: 52, clientY: 50 }); assert.deepEqual(s.route(), { name: 'book', id: 'c' }, 'a browser that counts anew when the target changes');
  const o = page(SIX()); o.click(o.tile('c')); o.click(o.tile('c')); assert.equal(o.route().id, 'c'); o.click(o.act('book-delete'), second); assert.equal(o.sheet(), false, 'a double click on the previewed book');
  const n = page(SIX()); n.click(n.tile('c')); n.click(n.tile('f')); assert.equal(n.title(), 'Book f'); assert.equal(n.route().name, 'library');
  n.click(n.tile('a'), { quick: true, clientX: 300 }); assert.equal(n.title(), 'Book a', 'two quick clicks on two covers');
});
test('Escape: not over a sheet, not while it clears the search box, else it closes the preview', () => {
  const t = page(SIX()); t.click(t.tile('b')); t.ctx.sheet('<p>Hi</p>');
  t.key('Escape'); assert.equal(t.sheet(), false); assert.ok(t.open(), 'only the sheet closes');
  t.type('book'); t.key('Escape', t.$('#lib-q')); assert.ok(t.open()); t.type(''); t.key('Escape', t.$('#lib-q')); assert.equal(t.open(), false); assert.ok(t.focus() === t.tile('b'));
  t.key('Escape'); assert.equal(t.sel(), ''); t.click(t.tile('b')); t.type('book c'); t.click(t.act('lib-close')); assert.ok(t.focus() === t.$('#lib-view'), 'its cover is filtered out');
});
test('the choice survives filters and sorting; it ends with the book, the tab and signing out', async () => {
  const t = page(SIX()); t.click(t.tile('c')); t.click(t.act('lib-status', 'read')); assert.equal(t.tile('c'), null); assert.equal(t.title(), 'Book c'); t.pick('lib-sort', 'title'); assert.equal(t.title(), 'Book c');
  t.click(t.act('lib-status', 'all')); assert.ok(t.tile('c').classList.contains('sel'));
  t.library(t.S.books.filter((b) => b.id !== 'c')); await flush(); assert.equal(t.open(), false); assert.equal(t.sel(), ''); assert.equal(t.$('#lw-prev').innerHTML, ''); assert.equal(t.ids(), 'abdef'); assert.equal(t.whole, 0);
  t.click(t.tile('a')); t.click(t.act('lib-mode', 'series')); t.click(t.act('lib-mode', 'books')); assert.equal(t.sel(), ''); assert.equal(t.open(), false);
  const d = page(SIX()); d.click(d.tile('a')); d.click(d.act('lib-full')); d.library(d.S.books.filter((b) => b.id !== 'a')); await flush(); await d.back(); assert.equal(d.open(), false);
  assert.match(html, /LIB\.collection = ''; LIB_UI\.sel = '';/);
});
test('1024 to 1279px: a click goes to the book page', () => {
  for (const width of [1024, 1279]) { const t = page(SIX(), { width: width }); t.click(t.tile('c')); assert.deepEqual(t.route(), { name: 'book', id: 'c' }); assert.equal(t.sel(), ''); t.click(t.act('book-delete'), { quick: true, detail: 2 }); assert.ok(t.sheet(), 'clicks are as they were'); }
});

// ---- what its buttons do ----
test('preview actions: status and spice save, the panel follows with its scroll and focus, one cover changes', async () => {
  const t = page(SIX()); t.click(t.tile('c')); const others = t.$$('#lib-list [data-go="book"]').filter((n) => n.getAttribute('data-id') !== 'c'), cover = t.tile('c').querySelector('.cover'), top = t.$('#pv-top').firstElementChild;
  t.$('#lw-prev').scrollTop = 70; t.hold = true;
  t.click(t.act('book-spice', 3)); assert.equal(t.act('book-spice', 3).disabled, true, 'busy'); await flush(); await t.go();
  assert.deepEqual(t.updates.pop(), ['books', 'c', { spice: 3 }]); assert.equal(t.act('book-spice', 3).getAttribute('aria-pressed'), 'true'); assert.ok(t.focus() === t.act('book-spice', 3)); assert.ok(t.tile('c').querySelector('.sp-mini'));
  t.click(t.act('book-status', 'paused')); assert.equal(t.act('book-status', 'paused').disabled, true); await flush(); await t.go(); await t.go();
  assert.equal(t.S.booksById.c.status, 'paused'); assert.ok(t.focus() === t.act('book-status', 'paused')); assert.match(t.$('#lw-st').textContent, /Paused 2$/);
  assert.equal(t.$('#lw-prev').scrollTop, 70); assert.ok(others.every((n) => n.isConnected)); assert.ok(t.tile('c').querySelector('.cover') === cover && t.$('#pv-top').firstElementChild === top, 'its covers stay too'); assert.equal(t.whole, 0);
  t.hold = false; t.click(t.act('lib-status', 'paused')); t.click(t.act('book-status', 'want')); await flush(); assert.equal(t.tile('c'), null); assert.equal(t.title(), 'Book c', 'hidden by the filter, still previewed');
});
test('preview: Read and Did not finish ask first; choosing Reading undoes a finish', async () => {
  const t = page(SIX()); t.click(t.tile('a')); t.click(t.act('book-status', 'read')); assert.ok(t.sheet()); assert.match(t.$('#sheet').textContent, /Finished!/); t.key('Escape'); assert.ok(t.open());
  t.click(t.act('book-status', 'dnf')); assert.match(t.$('#sheet').textContent, /Did not finish/); t.click(t.act('dnf-save', undefined, '#sheet')); await flush();
  assert.equal(t.S.booksById.a.status, 'dnf'); assert.equal(t.sheet(), false); assert.equal(t.act('timer-resume'), null); assert.equal(t.title(), 'Book a');
  t.click(t.act('book-status', 'reading')); await flush(); assert.equal(t.S.booksById.a.status, 'reading'); assert.ok(t.act('timer-resume'));
});
test('preview timer: start, a clock that ticks without a redraw, pause, stop; it ends with the preview', async () => {
  const t = page(SIX()); t.click(t.tile('c')); assert.equal(t.ticks.length, 0);
  t.click(t.act('timer-resume')); await flush(); assert.equal(t.route().name, 'library'); assert.equal(t.S.booksById.c.status, 'reading'); assert.ok(t.focus() === t.act('timer-pause')); assert.equal(t.ticks.length, 1);
  const clock = t.$('#pv-act [data-elapsed]'), was = clock.textContent; t.now += 65000; t.ticks[0](); assert.notEqual(clock.textContent, was); assert.match(clock.textContent, /1:05/);
  t.now += 5000; t.ctx.render(); assert.ok(t.$('#pv-act [data-elapsed]') === clock, 'time alone redraws nothing'); assert.equal(t.ticks.length, 1);
  t.click(t.tile('b')); assert.equal(t.ticks.length, 0, 'another book: no clock'); t.click(t.tile('c')); assert.equal(t.ticks.length, 1);
  t.click(t.act('timer-pause')); await flush(); assert.equal(t.ticks.length, 0); assert.match(t.$('#pv-act').textContent, /^Paused/); assert.ok(t.focus() === t.act('timer-resume'));
  t.click(t.act('timer-resume')); await flush(); t.click(t.act('timer-stop')); assert.match(t.$('#sheet').textContent, /Where did you stop\?/); t.key('Escape'); assert.ok(t.open());
  t.click(t.act('lib-close')); assert.equal(t.ticks.length, 0); assert.equal(t.whole, 0);
});
test('Clear filters appearing with the mouse never takes the focus later', () => {
  const t = page(SIX()); t.type('book'); t.act('lib-clear').focus(); t.click(t.act('lib-clear')); t.focus().blur(); t.LIB.q = 'book a'; t.ctx.paintLib(); assert.ok(t.act('lib-clear')); assert.ok(t.focus() !== t.act('lib-clear'));
});

// ---- the two widths ----
test('crossing a width redraws the Library and a book\'s page only; typed text, focus and place stay', () => {
  const t = page(SIX(), { width: 1000 }); t.type('book'); t.ctx.scrollY = 500; t.resize(1100); assert.equal(t.whole, 1); assert.ok(t.$('#lw')); assert.equal(t.$('#lib-q').getAttribute('value'), 'book'); assert.ok(t.focus() === t.$('#lib-q')); assert.equal(t.ctx.scrollY, 500);
  t.resize(1200); assert.equal(t.whole, 1); t.resize(1300); assert.equal(t.whole, 1, 'patched'); t.click(t.tile('c')); assert.ok(t.open());
  t.resize(1200); assert.equal(t.open(), false); assert.equal(t.$('#lw-prev').innerHTML, ''); assert.equal(t.sel(), 'c'); t.resize(1300); assert.equal(t.title(), 'Book c');
  t.resize(900); assert.equal(t.$('#lw'), null); assert.ok(t.$('.fab')); assert.equal(t.$('#lib-list .sel'), null);
  const b = page(SIX(), { width: 1000, route: { name: 'book', id: 'a' } }); b.act('book-status', 'paused').focus(); b.ctx.scrollY = 240; b.resize(1100); assert.ok(b.$('.bw')); assert.ok(b.focus() === b.act('book-status', 'paused')); assert.equal(b.ctx.scrollY, 240); b.resize(1000); assert.equal(b.$('.bw'), null);
  for (const name of ['home', 'add', 'edit', 'settings', 'stats', 'calendar', 'notes', 'soon', 'series', 'spice']) {
    const o = page(SIX(), { width: 1000, route: { name: name, id: 'a' } }), h = o.app.innerHTML; o.resize(1100); o.resize(1300); o.resize(900); assert.equal(o.whole, 0, name); assert.equal(o.app.innerHTML, h);
  }
});
test('the redraw keeps the first cover in view at its height when nothing is previewed', () => {
  const t = page(SIX(), { width: 1000 }), P = Object.getPrototypeOf(t.app), old = P.getBoundingClientRect; t.ctx.scrollY = 900;
  P.getBoundingClientRect = function () { const id = this.getAttribute('data-id'); return id === 'a' ? { top: -500, bottom: -300 } : id === 'c' ? { top: t.$('#lw') ? 260 : 40, bottom: 400 } : id ? { top: 900, bottom: 1000 } : { top: 0, bottom: 0 }; };
  try { t.resize(1100); } finally { P.getBoundingClientRect = old; }
  assert.deepEqual(t.scrolled, [220]);
});

// ---- the book page ----
test('book page: two columns from 1024px, with everything the one column has', () => {
  const t = page(SIX(), { width: 1024, route: { name: 'book', id: 'a' } }), col = t.$('.bw').children, heads = (n) => n.querySelectorAll('h3').map((h) => h.textContent);
  assert.equal(col.length, 2); assert.ok(col[0].querySelector('.bk-head')); assert.deepEqual(heads(col[0]), ['Status', 'Spice level', 'Collections']); assert.ok(col[0].querySelector('[role="progressbar"]'));
  assert.deepEqual(heads(col[1]), ['About this book', 'Details', 'Reads', 'Sessions', 'Notes']); assert.ok(col[1].querySelector('.bk-del')); assert.ok(t.$('.topbar [data-act="book-edit"]'));
  const words = (x) => x.app.textContent.split(/\s+/).sort().join(' '); assert.equal(words(t).length, words(page(SIX(), { width: 1000, route: { name: 'book', id: 'a' } })).length);
  const p = t.$('#bk-desc'), more = t.act('desc-more'); assert.equal(more.hidden, true); p.scrollHeight = 200; p.clientHeight = 80; t.get('AFTER_RENDER').book(); assert.equal(more.hidden, false);
});
test('version 2.13, build 32, its note', () => {
  assert.match(html, /const APP_VERSION = 32;/); assert.match(fs.readFileSync('sw.js', 'utf8'), /'booknook-v32'/);
  assert.match(html, /const PATCH_NOTES = \[\n  \{v:32, ver:'2\.13', date:'2026-12-29', title:'A layout for your computer', notes:\['On a computer, Book Nook now uses the whole screen\. Your phone looks the same as before\.','Library: filters and search sit on the left, with bigger covers beside them\.','Click a book to preview it on the right\. Double-click it, or choose Open full page, for everything else\.','Home, Calendar, Stats and book pages have more room, and pop-ups open in the middle\.'\]\}/);
});
test('no action failed along the way', () => { assert.deepEqual(errors, []); });
