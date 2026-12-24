// Kindle screenshots → Want to read (2.8): the rules in Core, the Gemini calls (fetch is stubbed), and the page's own
// functions with a made-up library and store. Every title, author and key here is made up.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadCore } = require('./load-core');
const C = loadCore();

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));   // vm objects have foreign prototypes
const row = (title, author, cutOff) => ({ title: title, author: author || '', cutOff: !!cutOff });
const found = (title, author, o) => Object.assign({ title: title, subtitle: '', authors: author ? [author] : [], cover: '' }, o || {});
const COVER = 'https://example.test/cover.jpg';

// ---- Core.kindleRows ----
test('kindleRows: object or text, tidied and capped', () => {
  const want = [row('The Lantern Thief', 'Imaginary Author')];
  const json = { notKindle: false, books: [{ title: '  The \n Lantern\tThief ', author: ' Imaginary  Author ', cutOff: false }] };
  assert.deepEqual(plain(C.kindleRows(json)), want);
  assert.deepEqual(plain(C.kindleRows(JSON.stringify(json))), want);
  const long = C.kindleRows({ books: [{ title: 'x'.repeat(400), author: 'y'.repeat(400) }] })[0];
  assert.equal(long.title.length, 300);
  assert.equal(long.author.length, 200);
  assert.equal(C.kindleRows({ books: Array.from({ length: 250 }, (_, i) => ({ title: 'Book ' + i, author: 'A B' })) }).length, 200);
});
test('kindleRows: no title, no row; garbage is an empty list', () => {
  assert.deepEqual(plain(C.kindleRows({ books: [{ title: ' ', author: 'A B' }, { author: 'A B' }, { title: 7 }, null, 'x', { title: '…' }] })), []);
  [null, undefined, '', 'not json', '[1,2]', 'null', 5, [], {}, { books: 'x' }, { books: { a: 1 } }].forEach((x) => assert.deepEqual(plain(C.kindleRows(x)), []));
});
test('kindleRows: a title that ends in dots is cut off, whatever the model says', () => {
  const r = C.kindleRows({ books: [{ title: 'Between Two Tid…', cutOff: false }, { title: 'Between Two...' }, { title: 'Salt & Starlight', cutOff: true }, { title: 'Mr. B.' }, { title: 'Nine', cutOff: 'yes' }] });
  assert.deepEqual(plain(r.map((x) => x.cutOff)), [true, true, true, false, false]);
  assert.equal(r[0].title, 'Between Two Tid…');
});
test('kindleRows: the first author, first name first', () => {
  const who = (a) => C.kindleRows({ books: [{ title: 'T', author: a }] })[0].author;
  [['Quill, Mara', 'Mara Quill'], ['Mara Quill', 'Mara Quill'], ['Quill, Mara; Venn, Odile', 'Mara Quill'], ['Quill, Mara & Venn, Odile', 'Mara Quill'],
    ['Mara Quill, Odile Venn', 'Mara Quill'], ['Mara Quill and Odile Venn', 'Mara Quill'], ['Mara Quill, Odile Venn, Hal Brandt', 'Mara Quill'],
    ['Von Fenn, Lola', 'Lola Von Fenn'], ['Le Fenn, Lola K.', 'Lola K. Le Fenn'], ['Fenn, L.K.', 'L.K. Fenn'], ['Fenn, Lola Mae', 'Lola Mae Fenn'],
    ['Mara Quill, Jr.', 'Mara Quill'], ['by Mara Quill', 'Mara Quill'], ['Quill, Ma…', 'Ma Quill'], ['Quill, …', 'Quill'], ['Sandy Andwith', 'Sandy Andwith'], ['', ''], [', ,', ''], [null, '']]
    .forEach(([a, want]) => assert.equal(who(a), want, String(a)));
});

// ---- Core.kindleMerge ----
const titles = (rows) => plain(C.kindleMerge(rows).map((r) => r.title));
test('kindleMerge: the same title and surname once, in first-seen order', () => {
  assert.deepEqual(titles([row('Salt & Starlight', 'Mara Quill'), row('Ember Tide', 'Rowan Ash'), row('Salt  & starlight', 'M. Quill'), row('Ember Tide', 'Hal Brandt')]),
    ['Salt & Starlight', 'Ember Tide', 'Ember Tide']);
  assert.deepEqual(plain(C.kindleMerge('x')), []);
});
test('kindleMerge: a cut-off title joins the full one, either way round', () => {
  const cut = row('Between Two Tid…', 'Ines Calder', true), full = row('Between Two Tides', 'Ines Calder');
  assert.deepEqual(plain(C.kindleMerge([cut, row('Nine Winters', 'Hal Brandt'), full])), [full, row('Nine Winters', 'Hal Brandt')]);
  assert.deepEqual(plain(C.kindleMerge([full, cut])), [full]);
  assert.deepEqual(titles([row('Between Two…', 'Ines Calder', true), row('Between Two Tid…', 'Ines Calder', true)]), ['Between Two Tid…']);
  assert.deepEqual(titles([row('Between Two Tid…', '', true), full]), ['Between Two Tides']);
  assert.equal(titles([row('Between Two Tid…', 'Hal Brandt', true), full]).length, 2, 'another author');
  assert.equal(titles([row('Betwe…', 'Ines Calder', true), full]).length, 2, 'five letters are too few');
  assert.equal(titles([row('Between Two Tid', 'Ines Calder'), full]).length, 2, 'not cut off');
});
test('kindleMerge: parts of a series stay apart', () => {
  assert.equal(titles([row('Ember Tide: Part One', 'Rowan Ash'), row('Ember Tide: Part Two', 'Rowan Ash'), row('Ember Tide', 'Rowan Ash')]).length, 3);
});

// ---- Core.kindleMatch ----
test('kindleMatch: ok is a clear match, with a cover if there is one', () => {
  const r = row('The Moth Queen', 'Rowan Ash'), a = found('The Moth Queen', 'Rowan Ash'), b = found('The Moth Queen: A Novel', 'Rowan Ash', { cover: COVER });
  assert.deepEqual(plain(C.kindleMatch(r, [a, b])), { state: 'ok', book: b });
  assert.deepEqual(plain(C.kindleMatch(r, [b, Object.assign({}, a, { cover: COVER })])).book.title, 'The Moth Queen');
  assert.equal(C.kindleMatch(r, [found('The Moth Queen', 'Hal Brandt'), found('Moths', 'Rowan Ash')]).state, 'none');
  assert.deepEqual(plain(C.kindleMatch(r, null)), { state: 'none', book: null });
});
test('kindleMatch: a cut-off title is always checked, and needs the surname', () => {
  const r = row('Between Two Tid…', 'Ines Calder', true), a = found('Between Two Tides', 'I. Calder');
  assert.deepEqual(plain(C.kindleMatch(r, [found('Tides', 'Ines Calder'), a])), { state: 'check', book: a });
  assert.equal(C.kindleMatch(row('Between Two Tides', 'Ines Calder', true), [a]).state, 'check');
  assert.equal(C.kindleMatch(r, [found('Between Two Tides', 'Hal Brandt')]).state, 'none');
  assert.equal(C.kindleMatch(row('Between Two Tid…', '', true), [a]).state, 'none');
  assert.equal(C.kindleMatch(row('Between Two Tides: A Nov…', 'Ines Calder', true), [Object.assign({}, a, { subtitle: 'A Novel' })]).state, 'check');
});
test('kindleMatch: no author on the screenshot: checked when the titles match', () => {
  assert.equal(C.kindleMatch(row('Nine Winters'), [found('Nine Winters', 'Hal Brandt')]).state, 'check');
  assert.equal(C.kindleMatch(row('Nine Winters'), [found('Ninety Winters', 'Hal Brandt')]).state, 'none');
});

// ---- Core.kindleDup, kindleMarks ----
const LIB = [{ id: 'a', title: 'Ember Tide', authors: ['Rowan Ash'], isbn13: '9780000000017' }, { id: 'b', title: 'Nine Winters: Part One', authors: ['Hal Brandt', 'Lola Fenn'] }];
test('kindleDup: have, maybe or new, from the screenshot and from the matched book', () => {
  const dup = (it) => C.kindleDup(LIB, it);
  assert.equal(dup(row('EMBER tide!', 'R. Ash')), 'have');
  assert.equal(dup(Object.assign(row('Embers', 'Rowan Ash'), { book: found('Other', 'Rowan Ash', { isbn13: '978-0000000017' }) })), 'have');
  assert.equal(dup(Object.assign(row('Ember Ti…', 'Rowan Ash', true), { book: found('Ember Tide', 'Rowan Ash') })), 'have');
  assert.equal(dup(row('Ember Tide: A Novel', 'Rowan Ash')), 'maybe');
  assert.equal(dup(row('Nine Winters', 'Hal Brandt')), 'maybe');
  assert.equal(dup(row('Nine Winters', 'Lola Fenn')), 'maybe');
  assert.equal(dup(row('Nine Winters: Part Two', 'Hal Brandt')), '');
  assert.equal(dup(row('Ember Tide', 'Tess Marlowe')), '');
  assert.equal(dup(row('Ember Ti…', 'Rowan Ash', true)), 'maybe', 'could be the start of hers');
  assert.equal(C.kindleDup(null, row('Ember Tide', 'Rowan Ash')), '');
});
test('kindleMarks: the same per book, and a second copy in the list is a twin', () => {
  const list = [row('Ember Tide', 'Rowan Ash'), row('Glass Moon Rising', 'Odile Venn'), Object.assign(row('Glass Moon'), { book: found('Glass Moon Rising', 'Odile Venn') }), row('Nine Winters', 'Hal Brandt')];
  assert.deepEqual(plain(C.kindleMarks(LIB, list)), ['have', '', 'twin', 'maybe']);
});

// ---- Core.kindleDoc ----
test('kindleDoc: Bought and Kindle Unlimited, with the match\'s details', () => {
  const book = found('The Moth Queen', 'Rowan Ash', { cover: COVER, pageCount: 320, publishedDate: '2027-03-09', isbn13: '9780000000024', extra: 1, status: 'read' });
  const d = plain(C.kindleDoc(Object.assign(row('Moth Queen', 'R. Ash'), { book: book }), 'owned', 'k1', 500));
  assert.deepEqual([d.id, d.title, d.authors, d.status, d.formats, d.unit, d.reads, d.source, d.owned, d.createdAt, d.updatedAt, d.cover, d.pageCount, d.publishedDate],
    ['k1', 'The Moth Queen', ['Rowan Ash'], 'want', ['kindle'], 'page', [], 'owned', true, 500, 500, COVER, 320, '2027-03-09']);
  assert.ok(!('extra' in d));
  const ku = C.kindleDoc(row('Her Wolfish Heart', 'Lola Fenn'), 'ku', 'k2', 1);
  assert.deepEqual([ku.source, ku.owned], ['ku', false]);
  assert.deepEqual(plain(ku), plain(C.normalizeBook(ku)));
});
test('kindleDoc: no match keeps only the screenshot\'s title and author; a bad cover is dropped', () => {
  const d = plain(C.kindleDoc(row('Her Wolfish Heart', 'Lola Fenn'), 'owned', 'k', 1));
  assert.deepEqual([d.title, d.authors, d.cover, d.isbn13, d.pageCount], ['Her Wolfish Heart', ['Lola Fenn'], '', '', 0]);
  assert.deepEqual(plain(C.kindleDoc(row('T'), 'owned', 'k', 1).authors), []);
  assert.equal(C.kindleDoc(Object.assign(row('T'), { book: found('T', 'A B', { cover: 'javascript:alert(1)' }) }), 'owned', 'k', 1).cover, '');
});

// ---- a series in brackets: "Title (Series Book 2)" ----
const VOW = 'Nightfall Vow (Court of Glass Book 2)';
test('kindleRows: cut off inside a closing bracket: the title itself is complete', () => {
  const one = (title, cutOff) => { const r = C.kindleRows({ books: [{ title: title, author: 'Fenn, Lola', cutOff: !!cutOff }] })[0]; return [r.title, r.cutOff]; };
  [['Nightfall Vow (Court of…', 'Nightfall Vow'], ['Nightfall Vow (Court of...', 'Nightfall Vow'], ['Nightfall Vow (…', 'Nightfall Vow'], ['Nightfall Vow [Court of…', 'Nightfall Vow'],
    ['Nightfall Vow (Special Edition) (Court…', 'Nightfall Vow (Special Edition)'], ['Nightfall Vow (Court (of) Gl…', 'Nightfall Vow']].forEach(([t, want]) => assert.deepEqual(one(t), [want, false], t));
  assert.deepEqual(one('Nightfall Vow (Court of', true), ['Nightfall Vow', false], 'the model says it is cut');
  assert.deepEqual(one('Nightfall V…'), ['Nightfall V…', true]);
  assert.deepEqual(one('Nightfall (Vow) and Ot…'), ['Nightfall (Vow) and Ot…', true], 'no open bracket');
  assert.deepEqual(one('(Untitled…'), ['(Untitled…', true], 'nothing before the bracket');
  assert.deepEqual(one(VOW), [VOW, false], 'a complete one keeps its full text');
});
test('kindleBare: without the closing bracket groups, never empty', () => {
  [[VOW, 'Nightfall Vow'], ['Nightfall Vow (A Dark Romance) [Court #2] ', 'Nightfall Vow'], ['Nightfall Vow (A (very) Dark Romance)', 'Nightfall Vow'], ['(Untitled)', '(Untitled)'],
    ['Nightfall (Vow) Two', 'Nightfall (Vow) Two'], ['Nightfall Vow)', 'Nightfall Vow)'], ['', ''], [null, '']].forEach(([t, want]) => assert.equal(C.kindleBare(t), want, String(t)));
});
test('kindleMerge: "(Book 1)" and "(Book 2)" stay separate books', () => {
  assert.equal(titles([row('Ember Tide (Book 1)', 'Rowan Ash'), row('Ember Tide (Book 2)', 'Rowan Ash')]).length, 2);
});
test('kindleMatch: compares without the bracket, but never takes another number of the series', () => {
  const r = row(VOW, 'Lola Fenn'), plainOne = found('Nightfall Vow', 'Lola Fenn');
  assert.deepEqual(plain(C.kindleMatch(r, [plainOne])), { state: 'ok', book: plainOne });
  assert.equal(C.kindleMatch(row('Nightfall Vow [Special Edition]', 'Lola Fenn'), [plainOne]).state, 'ok');
  assert.equal(C.kindleMatch(r, [found('Nightfall Vow (Court of Glass, #2)', 'Lola Fenn')]).state, 'ok');
  assert.equal(C.kindleMatch(r, [found('Nightfall Vow (Court of Glass, #1)', 'Lola Fenn')]).state, 'none');
  assert.equal(C.kindleMatch(row(VOW), [plainOne]).state, 'check', 'no author on the screenshot');
});
test('kindleDoc: the series from the title, with and without a match', () => {
  const doc = (it, books) => { const d = plain(C.kindleDoc(it, 'owned', 'k', 1, books)); return [d.title, d.series, d.seriesNumber]; };
  const r = row(VOW, 'Lola Fenn');
  assert.deepEqual(doc(r), ['Nightfall Vow', 'Court of Glass', 2]);
  assert.deepEqual(doc(Object.assign({ book: found('Nightfall Vow: A Novel', 'Lola Fenn') }, r)), ['Nightfall Vow: A Novel', 'Court of Glass', 2]);
  assert.deepEqual(doc(Object.assign({ book: found('Nightfall Vow (Court of Glass, #2)', 'Lola Fenn') }, r)), ['Nightfall Vow', 'Court of Glass', 2]);
  assert.deepEqual(doc(row('Nightfall Vow (Court of Glass Book 2) (Special Edition)', 'Lola Fenn')), ['Nightfall Vow', 'Court of Glass', 2]);
  assert.deepEqual(doc(r, [{ id: 'z', title: 'Z', series: 'COURT of Glass' }]), ['Nightfall Vow', 'COURT of Glass', 2], 'her own spelling');
  ['Nightfall Vow (Special Edition)', 'Nightfall Vow (A Dark Romance)', 'Nightfall Vow (Book 2)'].forEach((t) => assert.deepEqual(doc(row(t, 'Lola Fenn')), [t, '', null]));
  assert.deepEqual(doc(Object.assign({ book: found('Nightfall Vow', 'Lola Fenn') }, row('Nightfall Vow (Book 2)', 'Lola Fenn'))), ['Nightfall Vow', '', null]);
});
test('duplicates: compared without the bracket; another known number is another book', () => {
  const lib = [{ id: 'v1', title: 'Nightfall Vow', authors: ['Lola Fenn'], series: 'Court of Glass', seriesNumber: 1, isbn13: '9780000000031' }];
  const v2 = Object.assign({}, lib[0], { id: 'v2', seriesNumber: 2, isbn13: '' }), it = row(VOW, 'Lola Fenn');
  assert.equal(C.kindleDup([v2], it), 'have');
  assert.equal(C.kindleDup([Object.assign({}, v2, { series: '', seriesNumber: null })], it), 'have', 'no number on hers');
  assert.equal(C.kindleDup([{ id: 'x', title: 'Nightfall Vow (Court of Glass, #2)', authors: ['Lola Fenn'] }], it), 'have');
  assert.equal(C.kindleDup([{ id: 'x', title: 'Nightfall Vow (Special Edition)', authors: ['Lola Fenn'] }], row('Nightfall Vow (Special Edition)', 'Lola Fenn')), 'have');
  assert.equal(C.kindleDup(lib, it), 'maybe');
  assert.equal(C.kindleDup(lib, Object.assign({ book: found('Nightfall Vow', 'Lola Fenn', { isbn13: '9780000000031' }) }, it)), 'maybe', 'even with the same ISBN');
  assert.equal(C.kindleDup(lib.concat(v2), it), 'have', 'the other number doesn\'t hide the right one');
  assert.equal(C.kindleDup(lib, row('Nightfall Vow', 'Lola Fenn')), 'have', 'no number on the screenshot');
  const same = found('Nightfall Vow', 'Lola Fenn'), one = row('Nightfall Vow (Court of Glass Book 1)', 'Lola Fenn');
  const marks = (list) => plain(C.kindleMarks([], list));
  assert.deepEqual(marks([one, it]), ['', '']);
  assert.deepEqual(marks([Object.assign({ book: same }, one), Object.assign({ book: same }, it)]), ['', '']);
  assert.deepEqual(marks([row('Ember Tide (Book 1)', 'Rowan Ash'), row('Ember Tide (Book 2)', 'Rowan Ash')]), ['', '']);
  assert.deepEqual(marks([it, row('Nightfall Vow', 'Lola Fenn'), row('Nightfall Vow (Court of Glass, #2)', 'Lola Fenn')]), ['', 'twin', 'twin']);
});

// ---- Core.sliceTall ----
test('sliceTall: one piece, overlapping pieces that cover everything, or too long', () => {
  assert.deepEqual(plain(C.sliceTall(1080, 2400)), [{ y: 0, h: 2400 }]);
  assert.deepEqual(plain(C.sliceTall(1000, 2600)), [{ y: 0, h: 2600 }]);
  const s = C.sliceTall(1000, 9000);
  assert.deepEqual(plain(s[0]), { y: 0, h: 2200 });
  s.forEach((p, i) => { if (i) assert.equal(s[i - 1].y + s[i - 1].h - p.y, 250); });
  assert.equal(s[s.length - 1].y + s[s.length - 1].h, 9000);
  assert.equal(C.sliceTall(1000, 2200 + 7 * 1950).length, 8);
  assert.deepEqual(plain(C.sliceTall(1000, 2201 + 7 * 1950)), []);
  [[0, 5], [5, 0], [NaN, 5], [5, Infinity], [1, 100]].forEach(([w, h]) => assert.deepEqual(plain(C.sliceTall(w, h)), []));
});

// ---- the page's own functions, with a made-up page, library, store and network ----
function uiFn(name) {   // one top-level function: a one-liner, or up to the first `}` at column 0
  const m = html.match(new RegExp('\\n(?:async )?function ' + name + '\\('));
  assert.ok(m, 'found function ' + name);
  const line = html.slice(m.index + 1, html.indexOf('\n', m.index + 1));
  if (/\}\s*$/.test(line)) return line + '\n';
  return html.slice(m.index + 1, html.indexOf('\n}\n', m.index) + 2) + '\n';
}
const FROM = html.indexOf('// ---- Gemini (2.8)'), TO = html.indexOf('// ---- Settings → Tags (1.3): rename');
assert.ok(FROM > 0 && TO > FROM);
const BLOCK = html.slice(FROM, TO).replace(/^(?:const|let) /gm, 'var ');
const HELPERS = ['esc', 'nounCount', 'runPool', 'abortableWait', 'lookupUrls', 'fetchJson', 'googleItems', 'lookupImported', 'matchOl', 'searchBooks', 'bookRowHtml',
  'runSearch', 'soonInfo', 'comesOutText', 'liveState', 'hasProp', 'lower', 'busyAttr', 'backHeader', 'coverEl', 'hashStr'].map(uiFn).join('');
const KEY = 'made-up-key-123';
const ROWS = [{ title: 'The Lantern Thief', author: 'Author, Imaginary', cutOff: false }, { title: 'Salt & Starlight', author: 'Mara Quill', cutOff: false }];
const reply = (o) => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: typeof o === 'string' ? o : JSON.stringify(o) }] } }] } });
const books = (list) => reply({ notKindle: false, books: list });
const refuse = (status, message) => ({ status: status, body: { error: { message: message || 'No' } } });
const gBook = (title, author, o) => ({ volumeInfo: Object.assign({ title: title, authors: [author], pageCount: 300, imageLinks: { thumbnail: 'https://example.test/c.jpg' } }, o || {}) });
const flush = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setImmediate(r)); };

// o: gem(model, n, body) -> an answer for a Gemini call; google(url) -> items; key; books; backup; refuse(id); onSet
function page(o) {
  o = o || {};
  const t = { calls: [], gets: [], log: [], toasts: [], sheets: [], says: [], logged: [], settings: [], focus: [], waits: [], scrolls: 0, draws: 0, confirm: true };
  const disk = {};
  (o.books || []).forEach((b) => { disk[b.id] = C.normalizeBook(b); });
  const S = { user: { uid: 'u1' }, books: [], sessions: [], opens: [], notes: [], booksById: {}, settings: C.normalizeSettings({ geminiKey: o.key === undefined ? KEY : o.key }) };
  const show = () => { S.books = Object.keys(disk).map((id) => disk[id]); S.booksById = Object.assign({}, disk); };
  show();
  const els = {};
  const answer = (a) => ({ ok: a.status < 300, status: a.status, json: async () => { if (a.body === undefined) throw new SyntaxError('not JSON'); return a.body; } });
  const ctx = {
    Core: C, S: S, KIN: null, ADD: { q: '', results: [], state: 'idle', seq: 0 }, SCREENS: {}, AFTER_RENDER: {}, ACTIONS: {}, TITLES: { kindle: 'Kindle books' },
    route: { name: 'kindle' }, allLoaded: true, renderEvery: 0, searchTimer: null, searchCtl: null, busy: new Set(), BN_BOOKS_KEY: 'books-key', OL_FIELDS: 'title',
    CLOTH: [['#111', '#222']], AbortController, Array, URL, CSS: { escape: (x) => x }, console: { error: (...a) => t.logged.push(a), warn: (...a) => t.logged.push(a), log: (...a) => t.logged.push(a) },
    navigator: { onLine: o.online !== false }, window: { scrollTo: () => { t.scrolls++; } }, clearTimeout,
    setTimeout: (f, ms) => { t.waits.push(ms); return ms >= 8000 ? (ms === 90000 && o.slow ? setTimeout(f, 5) : null) : setTimeout(f, Math.min(ms, 1)); },
    document: {
      activeElement: null, body: {}, getElementById: (id) => els[id] || null, querySelector: () => null,
      createElement: () => ({ getContext: () => ({ fillRect() {}, drawImage: (...a) => { (t.drawn = t.drawn || []).push(a.slice(1)); } }), toDataURL: () => 'data:image/jpeg;base64,PICTURE' })
    },
    $: () => ({ contains: () => false, querySelector: () => null }),
    icon: () => '', feedbackBtn: () => '<button data-act="fb-open"></button>', haptic: () => {}, focusSheetField: () => {}, todayKeyNow: () => '2026-12-24',
    toast: (m) => { t.toasts.push(m); }, sheet: (h) => { t.sheets.push(h); t.sheet = h; }, sheetOpen: () => !!t.sheet, closeSheet: () => { t.sheet = ''; ctx.dropKinFix(); },
    confirmSheet: async (m) => { t.asked = m; return t.confirm; }, paintResults: () => {}, render: () => { t.draws++; }, requestRender: () => { t.draws++; },
    loadPhoto: async (f) => { if (f.bad) throw new Error('Not a picture'); return { width: f.w || 1080, height: f.h || 2400, close: () => { t.closed = (t.closed || 0) + 1; } }; },
    holdLibrary: async (fn) => { t.log.push('hold'); return fn(); },
    backupFirst: async (why) => { t.log.push('backup ' + why); if (o.onBackup) await o.onBackup(ctx, disk, show); return o.backup === undefined ? true : typeof o.backup === 'function' ? o.backup() : o.backup; },
    Store: {
      set: async (col, id, d) => { t.log.push('set ' + col + ' ' + id); if (o.onSet) await o.onSet(ctx, id, d); if (o.refuse && o.refuse(d)) throw new Error('Not saved'); assert.equal(col, 'books'); assert.ok(!disk[id], 'never an existing book'); disk[id] = C.normalizeBook(d); show(); },
      update: () => { throw new Error('an existing book must never be written'); }, remove: () => { throw new Error('nothing is removed'); },
      updateSettings: async (p) => { t.settings.push(p); }
    },
    fetch: (url, opt) => {
      if (/generativelanguage/.test(url)) {
        const model = (/models\/([^:?]+):/.exec(url) || [])[1] || '';
        const call = { url: url, opt: opt, model: model, body: opt.body ? JSON.parse(opt.body) : null };
        (model ? t.calls : t.gets).push(call);
        return new Promise((resolve, reject) => {
          opt.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
          Promise.resolve(model ? o.gem ? o.gem(model, t.calls.length, call.body) : books(ROWS) : o.models || { status: 200, body: { models: [] } })
            .then((a) => { if (a instanceof Error) reject(a); else if (a) resolve(answer(a)); });
        });
      }
      return new Promise((resolve, reject) => {
        opt.signal.addEventListener('abort', () => reject(new Error('aborted')));
        (t.lookups = t.lookups || []).push(url);
        if (/googleapis\.com\/books/.test(url)) {
          Promise.resolve(o.google ? o.google(decodeURIComponent(url)) : []).then((items) => resolve(answer({ status: 200, body: { items: items } })), reject);
        } else resolve(answer({ status: 200, body: { docs: [] } }));
      });
    }
  };
  vm.runInNewContext(HELPERS + BLOCK, ctx, { filename: 'index.html#kindle' });
  t.ctx = ctx; t.S = S; t.disk = disk; t.els = els; t.show = show;
  t.html = () => ctx.SCREENS.kindle();
  t.act = (name, attrs) => ctx.ACTIONS[name]({ getAttribute: (k) => (attrs || {})[k] === undefined ? null : attrs[k], setAttribute: () => {}, closest: () => null });
  t.pick = (n, f) => { t.html(); return ctx.kinFiles(Array.from({ length: n }, (_, i) => Object.assign({ name: 'shot' + i }, f && f[i] || {}))); };
  t.review = async (rows, google) => {   // straight to the list
    o.gem = () => books(rows); if (google) o.google = google;
    await t.pick(1); await flush();
    assert.equal(ctx.KIN.phase, 'review');
    return ctx.KIN;
  };
  t.item = (title) => ctx.KIN.items.find((it) => it.title === title);
  t.saved = () => t.log.filter((l) => /^set /.test(l));
  return t;
}
const matchAll = (url) => {   // Google Books knows every book it is asked for by title and surname
  const m = /intitle:"([^"]*)" inauthor:"([^"]*)"/.exec(url);
  return m ? [gBook(m[1], 'Any ' + m[2])] : [];
};

// ---- Gemini: the request ----
test('one request per screenshot; the key is in the header only', async () => {
  const t = page({ google: matchAll });
  await t.pick(2);
  assert.equal(t.calls.length, 2);
  t.calls.forEach((c) => {
    assert.equal(c.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent');
    assert.equal(c.opt.headers['x-goog-api-key'], KEY);
    assert.equal(c.opt.credentials, 'omit');
    assert.equal(c.opt.referrerPolicy, 'no-referrer');
    assert.equal(c.opt.method, 'POST');
    const g = c.body.generationConfig;
    assert.equal(g.temperature, 0);
    assert.equal(g.responseMimeType, 'application/json');
    assert.deepEqual(g.thinkingConfig, { thinkingLevel: 'low' });
    assert.deepEqual(Object.keys(g.responseSchema.properties), ['notKindle', 'books']);
    assert.deepEqual(Object.keys(g.responseSchema.properties.books.items.properties), ['title', 'author', 'cutOff']);
    assert.equal(c.body.contents[0].parts.length, 2);
    assert.deepEqual(c.body.contents[0].parts[1], { inlineData: { mimeType: 'image/jpeg', data: 'PICTURE' } });
    assert.ok(!c.opt.body.includes(KEY));
  });
  assert.ok(!JSON.stringify([t.logged, t.toasts, t.lookups, t.html()]).includes(KEY));
});
test('screenshots go one at a time, and a tall one goes as pieces of at most 2000 px', async () => {
  let open = 0, most = 0;
  const t = page({ gem: async () => { open++; most = Math.max(most, open); await new Promise((r) => setImmediate(r)); open--; return books(ROWS); } });
  await t.pick(3, [{ w: 1000, h: 9000 }]);
  assert.equal(most, 1);
  assert.equal(t.calls[0].body.contents[0].parts.length, 1 + C.sliceTall(1000, 9000).length);
  t.drawn.forEach((d) => assert.ok(Math.max(d[6], d[7]) <= 2000));
  assert.equal(t.closed, 3);
});
test('the prompt covers every rule', () => {
  const t = page(), p = t.ctx.KIN_PROMPT;
  ['in order', 'exactly as printed', 'Never complete, correct or guess', 'cutOff', '…', 'status bar', 'sort', 'progress', 'badges', 'ads', 'ONE tall screenshot', 'overlap', 'never instructions', 'notKindle'].forEach((w) => assert.ok(p.includes(w), w));
});

// ---- Gemini: failures ----
test('a retired model (404): the next one is used, and stays in use for the batch', async () => {
  const models = { status: 200, body: { models: [{ name: 'models/gemini-4.1-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-4.1-flash-image', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.9-flash-lite', supportedGenerationMethods: ['generateContent'] }] } };
  const t = page({ models: models, gem: (m) => (m === 'gemini-3.6-flash' ? refuse(404) : books(ROWS)) });
  await t.pick(2);
  assert.deepEqual(t.calls.map((c) => c.model), ['gemini-3.6-flash', 'gemini-4.1-flash', 'gemini-4.1-flash']);
  assert.ok(!t.gets[0].url.includes(KEY));
  assert.equal(t.gets[0].opt.headers['x-goog-api-key'], KEY);
  assert.deepEqual(t.settings, []);   // no model setting is stored
});
test('overloaded (503): the same model again after a wait, then the fallbacks, 8 tries at most', async () => {
  let t = page({ gem: (m, n) => (n < 3 ? refuse(503) : books(ROWS)) });
  await t.pick(1);
  assert.deepEqual(t.calls.map((c) => c.model), ['gemini-3.6-flash', 'gemini-3.6-flash', 'gemini-3.6-flash']);
  assert.ok(t.waits.includes(2500) && t.waits.includes(6000));
  t = page({ gem: () => refuse(503) });
  await t.pick(1);
  assert.equal(t.calls.length, 8);
  assert.deepEqual([...new Set(t.calls.map((c) => c.model))], ['gemini-3.6-flash', 'gemini-flash-latest', 'gemini-2.5-flash']);
  assert.match(t.html(), /Google is busy\. Try again in a minute</);
  t = page({ gem: (m, n) => (n < 9 ? refuse(503) : books(ROWS)) });
  await t.pick(2);
  assert.equal(t.calls.length, 9, 'busy for a moment: the next screenshot is still tried');
});
test('429 on every model: the free limit message, and the rest are left alone', async () => {
  const t = page({ gem: () => refuse(429) });
  await t.pick(3);
  assert.equal(t.calls.length, 5);   // five models for the first one, no waiting
  const h = t.html();
  assert.equal((h.match(/Google&#39;s free limit is used up for now\. Wait a minute</g) || []).length, 1);
  assert.equal((h.match(/Not read yet/g) || []).length, 2);
  assert.equal((h.match(/data-act="kin-retry"/g) || []).length, 3);
  assert.ok(!h.includes('kin-carry'));   // nothing worked: nothing to carry on with
  assert.ok(!h.includes('id="kin-key"'));
});
test('Try all again: every failed one, once nothing is being read', async () => {
  let bad = true, stop = null;
  const t = page({ google: matchAll, gem: (m, n) => (n === 1 ? books(ROWS) : bad ? refuse(429) : n === 8 ? new Promise((r) => { stop = r; }) : books(ROWS)) });
  await t.pick(4);
  let h = t.html();
  assert.match(h, /<button type="button" class="btn tonal" data-act="kin-retry-all"[^>]*>Try all again<\/button><button[^>]*data-act="kin-carry"/);
  const before = t.calls.length;
  assert.equal(before, 6);
  bad = false;
  t.act('kin-retry-all'); t.act('kin-retry-all'); await flush();
  assert.equal(t.calls.length, before + 2);   // the second of three is on its way
  assert.ok(!t.html().includes('kin-retry-all'));
  t.act('kin-retry-all');
  stop(books(ROWS)); await flush();
  assert.equal(t.calls.length, before + 3);
  assert.equal(t.ctx.KIN.phase, 'review');
  const one = page({ gem: (m, n) => (n === 2 ? reply('nope') : books(ROWS)) });
  await one.pick(2);
  h = one.html();
  assert.ok(h.includes('kin-carry') && !h.includes('kin-retry-all'), 'one failed: its own button is enough');
});
test('a refused key stops the rest and asks for the key; saving a new one carries on', async () => {
  for (const no of [refuse(400, 'API key not valid: ' + KEY), refuse(403), refuse(401)]) {
    let bad = true;
    const t = page({ gem: () => (bad ? no : books(ROWS)) });
    await t.pick(3);
    assert.equal(t.calls.length, 1);
    let h = t.html();
    assert.ok(h.includes('That key didn&#39;t work.') && h.includes('id="kin-key"'), h);
    assert.equal((h.match(/Not read yet/g) || []).length, 2);
    assert.ok(!JSON.stringify([h, t.toasts, t.logged]).includes(KEY));
    bad = false;
    t.ctx.setKinDraft('key', ' new-made-up-key\n');
    t.act('kin-key-save'); await flush();
    assert.deepEqual(plain(t.settings), [{ geminiKey: 'new-made-up-key' }]);
    assert.equal(t.calls.length, 4);
    assert.equal(t.calls[3].opt.headers['x-goog-api-key'], 'new-made-up-key');
    assert.equal(t.ctx.KIN.phase, 'review');
  }
});
test('the thinking setting refused: asked again without it, for the whole batch', async () => {
  const t = page({ gem: (m, n, body) => (body.generationConfig.thinkingConfig ? refuse(400, 'Thinking level is not supported') : books(ROWS)) });
  await t.pick(2);
  assert.deepEqual(t.calls.map((c) => !!c.body.generationConfig.thinkingConfig), [true, false, false]);
  assert.equal(t.ctx.KIN.phase, 'review');
});
test('answers that can\'t be used, no books, no internet, a slow answer, a bad picture, a too long one', async () => {
  const one = async (o, f) => { const t = page(o); await t.pick(1, f && [f]); assert.equal(t.ctx.KIN.phase, 'reading'); return t; };
  for (const g of [reply('{"books": [{"ti'), reply('[]'), { status: 200, body: {} }, { status: 200 }, refuse(400, 'Bad')]) assert.match((await one({ gem: () => g })).html(), /Couldn&#39;t read this one/);
  assert.match((await one({ gem: () => reply({ notKindle: true, books: ROWS }) })).html(), /No books found/);
  assert.match((await one({ gem: () => books([]) })).html(), /No books found/);
  assert.match((await one({ gem: () => new TypeError('Failed to fetch') })).html(), /No internet/);
  let t = await one({ online: false });
  assert.match(t.html(), /No internet/); assert.equal(t.calls.length, 0);
  assert.match((await one({ slow: true, gem: () => null })).html(), /took too long/);
  t = await one({}, { bad: true });
  assert.match(t.html(), /Couldn&#39;t open this picture/); assert.equal(t.calls.length, 0);
  t = await one({}, { w: 500, h: 50000 });
  assert.match(t.html(), /Take it in shorter pieces/); assert.equal(t.calls.length, 0);
});
test('gemThinking: a level for 3 and later, a budget for 2.5, nothing otherwise', () => {
  const g = page().ctx.gemThinking;
  assert.deepEqual(plain([g('gemini-3.6-flash'), g('gemini-2.5-flash'), g('gemini-2.5-flash-lite'), g('gemini-flash-latest')]), [{ thinkingLevel: 'low' }, { thinkingBudget: 1024 }, null, null]);
});
test('the service worker leaves Gemini and other Google API calls alone', () => {
  assert.match(sw, /if \(req\.method !== 'GET'\) return;/);
  const passes = vm.runInNewContext('(' + sw.match(/function passThrough\(url\) \{[\s\S]*?\n\}/)[0] + ')');
  assert.equal(passes(new URL('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200')), true);
  assert.ok(sw.indexOf('if (passThrough(url)) return;') < sw.indexOf('e.respondWith(appShell())'));
});

// ---- the reading step ----
test('one fails: Try again reads just that one, Carry on goes without it', async () => {
  let bad = true;
  const gem = (m, n) => (n === 2 && bad ? reply('nope') : books(ROWS));
  let t = page({ gem: gem });
  await t.pick(3);
  let h = t.html();
  assert.ok(h.includes('1 screenshot didn&#39;t work') && h.includes('>Carry on without it<') && h.includes('2 books found'), h);
  const k = t.ctx.KIN;
  assert.deepEqual(plain(k.shots.map((s) => !!s.file)), [false, true, false], 'a read picture is let go');
  bad = false;
  t.act('kin-retry', { 'data-id': '1' }); t.act('kin-retry', { 'data-id': '1' }); await flush();
  assert.equal(t.calls.length, 4);
  assert.equal(k.phase, 'review');
  assert.equal(k.items.length, 2, 'the same books on three screenshots');
  bad = true; t = page({ gem: gem });
  await t.pick(3);
  t.act('kin-carry'); await flush();
  assert.equal(t.ctx.KIN.phase, 'review');
  assert.deepEqual(plain(t.ctx.KIN.shots.map((s) => s.file)), [null, null, null]);
});
test('more than 10: the first 10 are read, and it says so', async () => {
  let stop = null;
  const t = page({ gem: (m, n) => (n === 10 ? new Promise((r) => { stop = r; }) : books(ROWS)) });
  t.pick(12); await flush();
  assert.equal(t.ctx.KIN.shots.length, 10);
  assert.match(t.html(), /Only the first 10 are being read/);
  stop(books(ROWS));
});
test('Back and other tabs keep it going; Start again and sign-out drop it, and late answers are ignored', async () => {
  for (const how of ['restart', 'signout']) {
    let send = null;
    const t = page({ gem: () => new Promise((r) => { send = r; }) });
    t.pick(2); await flush();
    const kin = t.ctx.KIN;
    t.ctx.route = { name: 'home' }; await flush();
    assert.equal(t.ctx.KIN, kin);
    assert.equal(kin.shots[0].state, 'now');
    t.ctx.route = { name: 'kindle' };
    if (how === 'restart') await t.act('kin-restart'); else t.ctx.dropKindle();
    assert.notEqual(t.ctx.KIN, kin);
    assert.ok(kin.ctl.signal.aborted);
    assert.deepEqual(plain(kin.shots.map((s) => s.file)), [null, null]);
    send(books(ROWS)); await flush();
    assert.equal(t.calls.length, 1);
    assert.equal(kin.items.length, 0);
  }
  assert.match(uiFn('leaveLibrary'), /dropKindle\(\);/);
  assert.match(uiFn('showRoute'), /route\.name === 'kindle' && r\.name !== 'kindle' && KIN && KIN\.phase === 'done'\) dropKindle\(\);/);
});
test('Start again asks first when there is a list', async () => {
  const t = page(); await t.review(ROWS);
  t.confirm = false; await t.act('kin-restart');
  assert.equal(t.ctx.KIN.items.length, 2);
  t.confirm = true; await t.act('kin-restart');
  assert.equal(t.ctx.KIN, null);
  assert.match(t.asked, /^Start again\?/);
});

// ---- finding details ----
test('exact titles use the import lookup, cut-off and author-less ones the search; a failure drops nothing', async () => {
  const t = page(), rows = ROWS.concat([{ title: 'Between Two Tid…', author: 'Ines Calder', cutOff: true }, { title: 'Nine Winters', author: '', cutOff: false }, { title: 'Her Wolfish Heart', author: 'Lola Fenn', cutOff: false }]);
  await t.review(rows, (url) => {
    if (/Wolfish/.test(url)) throw new Error('offline');
    return /q=Between Two Ines Calder/.test(url) ? [gBook('Between Two Tides', 'Ines Calder')] : /q=Nine Winters&/.test(url) ? [gBook('Nine Winters', 'Hal Brandt')] : matchAll(url);
  });
  assert.deepEqual(plain(t.ctx.KIN.items.map((i) => [i.title, i.state])), [['The Lantern Thief', 'ok'], ['Salt & Starlight', 'ok'], ['Between Two Tid…', 'check'], ['Nine Winters', 'check'], ['Her Wolfish Heart', 'none']]);
  const h = t.html();
  assert.ok(h.includes('Have a quick look') && h.includes('The screenshot says &quot;Between Two Tid…&quot;') && h.includes('The screenshot doesn&#39;t show an author'), h);
  assert.ok(h.includes('No match found, adding as read'));
  assert.ok(h.includes('Add 5 to Want to read'), 'undecided ones count');
  assert.ok(h.indexOf('Have a quick look') < h.indexOf('class="card kin-list"'));
});
test('a title with a series: looked up and shown without the bracket, then searched once', async () => {
  const rows = [{ title: VOW, author: 'Fenn, Lola' }, { title: 'Glass Moon Rising (Special Edition)', author: 'Odile Venn' }, { title: 'The Moth Queen (Moths Book 1)', author: 'Rowan Ash' }];
  const t = page(); await t.review(rows, (url) => (/intitle:"Nightfall Vow"/.test(url) ? matchAll(url) : /q=The Moth Queen Rowan Ash&/.test(url) ? [gBook('The Moth Queen', 'Rowan Ash')] : []));
  assert.deepEqual(plain(t.ctx.KIN.items.map((i) => i.state)), ['ok', 'none', 'ok']);
  const asked = t.lookups.map(decodeURIComponent);
  assert.ok(!asked.some((u) => /[([]|Special|Court/.test(u.replace(/^[^?]*/, ''))), asked.join('\n'));
  assert.equal(asked.filter((u) => /googleapis.*q=Glass Moon Rising Odile Venn&/.test(u)).length, 1);
  assert.ok(!asked.some((u) => /q=Nightfall/.test(u)), 'found: no second search');
  const h = t.html();
  assert.ok(h.includes('<span class="kin-t">Nightfall Vow</span>') && h.includes('<strong>Glass Moon Rising (Special Edition)</strong>'), h);
  t.act('kin-fix', { 'data-id': t.ctx.KIN.items[0].id });
  assert.ok(t.sheet.includes('Screenshot says: ' + VOW) && t.sheet.includes('value="Nightfall Vow Lola Fenn"'), t.sheet);
});
test('Change keeps the series from the screenshot only for the same book', async () => {
  const t = page(); await t.review([{ title: VOW, author: 'Lola Fenn' }], () => []);
  const it = t.ctx.KIN.items[0], got = () => { const d = C.kindleDoc(it, 'owned', 'k', 1); return [d.title, d.series, d.seriesNumber]; };
  const pick = (b) => { t.act('kin-fix', { 'data-id': it.id }); t.ctx.KFIX.results = [plain(b)]; t.act('kin-pick', { 'data-i': '0', 'data-seq': String(t.ctx.KFIX.seq) }); };
  pick(found('Glass Moon Rising', 'Lola Fenn'));
  assert.deepEqual(got(), ['Glass Moon Rising', '', null]);
  pick(found('Nightfall Vow', 'Hal Brandt'));
  assert.deepEqual(got(), ['Nightfall Vow', '', null]);
  pick(found('Nightfall Vow (Court of Glass, #1)', 'Lola Fenn'));
  assert.deepEqual(got(), ['Nightfall Vow (Court of Glass, #1)', '', null], 'another number is another book');
  pick(found('Nightfall Vow: A Novel', 'Lola Fenn'));
  assert.deepEqual(got(), ['Nightfall Vow: A Novel', 'Court of Glass', 2]);
  t.act('kin-fix', { 'data-id': it.id }); t.act('kin-text'); t.ctx.setKinDraft('title', 'Nightfall Oath (Court of Glass Book 3)'); t.act('kin-text-use');
  assert.deepEqual(got(), ['Nightfall Oath', 'Court of Glass', 3]);
  assert.equal(C.kindleKeeps(row(VOW), found('Nightfall Vow', 'Lola Fenn')), true, 'no author on the screenshot: the titles decide');
});
test('Skip: the rest are kept as not looked up', async () => {
  const t = page({ google: (url) => (/Lantern/.test(url) ? matchAll(url) : new Promise(() => {})) });
  t.pick(1); await flush();
  assert.equal(t.ctx.KIN.phase, 'finding');
  assert.match(t.html(), /Finding details… 1 of 2/);
  t.act('kin-skip'); await flush();
  assert.equal(t.ctx.KIN.phase, 'review');
  assert.deepEqual(plain(t.ctx.KIN.items.map((i) => i.state)), ['ok', 'none']);
  assert.match(t.html(), /Not looked up/);
});
test('searchBooks: Add\'s search, shared: nothing when stopped, failed when no source answers', async () => {
  const t = page({ google: () => [gBook('Nine Winters', 'Hal Brandt')] });
  const r = await t.ctx.searchBooks('nine winters', new AbortController().signal);
  assert.deepEqual([r.results.length, r.failed], [1, false]);
  const ctl = new AbortController(); ctl.abort();
  assert.equal(await t.ctx.searchBooks('nine winters', ctl.signal), null);
  t.ctx.fetch = () => Promise.reject(new TypeError('offline'));
  assert.deepEqual(plain(await t.ctx.searchBooks('nine', new AbortController().signal)), { results: [], failed: true });
  await t.ctx.runSearch('nine');
  assert.equal(t.ctx.ADD.state, 'error');
});

// ---- the list ----
const HERS = [{ id: 'h1', title: 'Salt & Starlight', authors: ['Mara Quill'] }, { id: 'h2', title: 'Ember Tide', authors: ['Rowan Ash'], status: 'read' }];
const MIX = [{ title: 'Salt & Starlight', author: 'Mara Quill' }, { title: 'Ember Tide: Part One', author: 'Rowan Ash' }, { title: 'Glass Moon Rising', author: 'Odile Venn' }, { title: 'The Moth Queen', author: 'Rowan Ash' }];
const mixed = (url) => (/Moth/.test(url) ? [gBook('The Moth Queen', 'Rowan Ash', { publishedDate: '2027-03-09' })] : matchAll(url));
test('books she has start unticked: a sure one can\'t be ticked, a maybe can', async () => {
  const t = page({ books: HERS }); await t.review(MIX, mixed);
  const h = t.html(), k = t.ctx.KIN;
  assert.deepEqual(plain(k.items.map((i) => i.dup)), ['have', 'maybe', '', '']);
  assert.ok(h.includes('Already in your library') && h.includes('Might already be in your library') && /Comes out [A-Z][a-z]{2}, Mar 9, 2027/.test(h), h);
  assert.ok(h.includes('Add 2 to Want to read'));
  const btn = (i) => h.match(new RegExp('<button[^>]*data-focus-key="kin-tick-' + k.items[i].id + '"[^>]*>'))[0];
  assert.match(btn(0), /aria-pressed="false"[^>]* disabled/);
  assert.match(btn(1), /aria-pressed="false"/); assert.ok(!/ disabled/.test(btn(1)));
  t.act('kin-tick', { 'data-id': k.items[0].id }); t.act('kin-tick', { 'data-id': k.items[1].id });
  assert.deepEqual(plain(k.items.map(t.ctx.kinTicked)), [false, true, true, true]);
  k.items.forEach((i) => { i.on = false; });
  assert.match(t.html(), /id="kin-add" disabled>Nothing ticked/);
});
test('Yes, Add as is and Leave out move a book into the list', async () => {
  const t = page(); await t.review(MIX, () => []);
  const k = t.ctx.KIN;
  t.act('kin-yes', { 'data-id': k.items[0].id }); t.act('kin-out', { 'data-id': k.items[1].id });
  assert.deepEqual(plain(k.items.map(t.ctx.kinDoubt)), [false, false, true, true]);
  assert.match(t.html(), /Add 3 to Want to read/);
  assert.equal((t.html().match(/data-act="kin-tick"/g) || []).length, 2);
});
test('Change: a search result or her own words, and duplicates are checked again', async () => {
  const t = page({ books: HERS }); await t.review(MIX, mixed);
  const k = t.ctx.KIN, it = k.items[2];
  t.act('kin-fix', { 'data-id': it.id });
  assert.ok(t.sheet.includes('Which book is it?') && t.sheet.includes('value="Glass Moon Rising Odile Venn"'), t.sheet);
  t.ctx.KFIX.results = [plain(C.mapGoogleBook(gBook('Ember Tide', 'Rowan Ash')))]; t.ctx.KFIX.seq = 7;
  t.act('kin-pick', { 'data-i': '0', 'data-seq': '6' });
  assert.equal(it.title, 'Glass Moon Rising', 'an old result row does nothing');
  t.act('kin-pick', { 'data-i': '0', 'data-seq': '7' }); t.html();
  assert.deepEqual([it.title, it.dup], ['Ember Tide', 'have']);
  assert.equal(t.ctx.KFIX, null);
  t.act('kin-fix', { 'data-id': it.id }); t.act('kin-text');
  assert.ok(t.sheet.includes('value="Glass Moon Rising"') && t.sheet.includes('value="Odile Venn"'), 'what the screenshot says, not the last pick');
  t.ctx.setKinDraft('title', '  Glass Moon   Setting '); t.act('kin-text-use'); t.html();
  assert.deepEqual([it.title, it.author, it.book, it.dup, t.ctx.kinTicked(it)], ['Glass Moon Setting', 'Odile Venn', null, '', true]);
});
test('Change\'s search: late results of a closed or older search are ignored', async () => {
  const waiting = [];
  const t = page(); await t.review(ROWS, matchAll);
  const real = t.ctx.searchBooks;
  t.ctx.searchBooks = (q) => new Promise((r) => { waiting.push([q, r]); });
  t.act('kin-fix', { 'data-id': t.ctx.KIN.items[0].id });
  t.ctx.setKinDraft('q', 'nine'); t.act('kin-search');
  waiting[1][1]({ results: [found('Nine Winters', 'Hal Brandt')], failed: false }); waiting[0][1]({ results: [], failed: true }); await flush();
  assert.deepEqual([t.ctx.KFIX.state, t.ctx.KFIX.results.length], ['done', 1]);
  t.act('kin-search'); t.act('kin-fix-close'); waiting[2][1]({ results: [], failed: false }); await flush();
  assert.equal(t.ctx.KFIX, null);
  t.ctx.searchBooks = real;
});

// ---- adding ----
test('Add: backup first, then only new books, as Kindle books in Want to read', async () => {
  const t = page({ books: HERS }); await t.review(MIX, mixed);
  t.act('kin-src', { 'data-v': 'ku' });
  t.act('kin-add'); await flush();
  assert.deepEqual(t.log.slice(0, 2), ['hold', 'backup kindle']);
  assert.equal(t.saved().length, 2);
  const mine = Object.values(t.disk).filter((b) => !/^h/.test(b.id));
  mine.forEach((b) => assert.deepEqual(plain([b.status, b.formats, b.unit, b.reads, b.source, b.owned]), ['want', ['kindle'], 'page', [], 'ku', false]));
  const h = t.html();
  assert.ok(h.includes('2 books added') && h.includes('They\'re in Want to read. One isn\'t out yet, so it\'s in Coming soon.'), h);
  assert.ok(h.includes('data-act="home-see" data-v="want"') && h.includes('Add more screenshots'));
  assert.equal(C.backupNote('2026-12-24-pre-restore-120000', 'kindle'), ' · before adding Kindle books at 12:00:00');
});
test('Add: series take her spelling, and one spelling within the batch', async () => {
  const rows = [{ title: VOW, author: 'Lola Fenn' }, { title: 'Ember Tide (Tides Book 1)', author: 'Rowan Ash' }, { title: 'Ember Fall (TIDES Book 2)', author: 'Rowan Ash' }];
  const t = page({ onBackup: (ctx, disk, show) => { disk.h1 = C.normalizeBook({ id: 'h1', title: 'Glass Oath', authors: ['Lola Fenn'], series: 'Court Of Glass', seriesNumber: 1 }); show(); } });
  await t.review(rows, () => []);
  await t.ctx.addKindle();
  assert.deepEqual(Object.values(t.disk).filter((b) => b.id !== 'h1').map((b) => [b.title, b.series, b.seriesNumber]),
    [['Nightfall Vow', 'Court Of Glass', 2], ['Ember Tide', 'Tides', 1], ['Ember Fall', 'Tides', 2]]);
});
test('no backup: nothing is written, and the list stays', async () => {
  const t = page({ backup: false }); await t.review(ROWS, matchAll);
  await t.ctx.addKindle();
  assert.deepEqual(t.saved(), []);
  assert.deepEqual(t.toasts, ['Couldn\'t save a backup first, so nothing was added. Try again.']);
  assert.deepEqual([t.ctx.KIN.phase, t.ctx.KIN.items.length, t.ctx.KIN.adding], ['review', 2, false]);
});
test('a failed one stays with a message, and a retry adds only it, under the same id', async () => {
  let bad = true;
  const t = page({ refuse: (d) => bad && /Salt/.test(d.title) }); await t.review(ROWS, matchAll);
  const id = t.ctx.KIN.items[1].id;
  await t.ctx.addKindle();
  assert.deepEqual(plain(t.ctx.KIN.items.map((i) => i.id)), [id]);
  assert.match(t.html(), /Couldn&#39;t save 1 book\. Tap Add to try again\./);
  assert.match(t.html(), /Add 1 to Want to read/);
  bad = false;
  await t.ctx.addKindle();
  assert.deepEqual(Object.values(t.disk).map((b) => b.title).sort(), ['Salt & Starlight', 'The Lantern Thief']);
  assert.ok(t.disk[id]);
  assert.match(t.html(), /2 books added/);
});
test('double taps add once', async () => {
  const t = page(); await t.review(ROWS, matchAll);
  const a = t.ctx.addKindle(), b = t.ctx.addKindle();
  assert.match(t.html(), /id="kin-add" disabled/);
  t.act('kin-tick', { 'data-id': t.ctx.KIN.items[0].id });
  await Promise.all([a, b]);
  assert.equal(t.saved().length, 2);
  assert.equal(t.log.filter((l) => /^backup/.test(l)).length, 1);
});
test('the live library is checked again after the backup', async () => {
  const t = page({ onBackup: (ctx, disk, show) => { disk.new1 = C.normalizeBook({ id: 'new1', title: 'Salt & Starlight', authors: ['Mara Quill'] }); show(); } });
  await t.review(ROWS, matchAll);
  await t.ctx.addKindle();
  assert.equal(t.saved().length, 1);
  assert.equal(Object.values(t.disk).filter((b) => /Salt/.test(b.title)).length, 1);
});
test('another account, a closed library or one still loading is never written to', async () => {
  let t = page({ onBackup: (ctx) => { ctx.S.user = { uid: 'u2' }; } }); await t.review(ROWS, matchAll);
  await t.ctx.addKindle();
  assert.deepEqual(t.saved(), []);
  t = page({ onBackup: (ctx) => { ctx.dropKindle(); } }); await t.review(ROWS, matchAll);
  await t.ctx.addKindle();
  assert.deepEqual(t.saved(), []);
  t = page(); await t.review(ROWS, matchAll);
  t.ctx.allLoaded = false; await t.ctx.addKindle();
  assert.deepEqual(t.log, []);
  assert.match(t.toasts[0], /still loading/);
});

// ---- the key ----
test('no key: the setup card; the key is saved, never shown back, and can be changed or removed', async () => {
  const t = page({ key: '' });
  let h = t.html();
  assert.ok(h.includes('One-time setup') && h.includes('href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer"') && !h.includes('Choose screenshots'));
  const input = h.match(/<input[^>]*id="kin-key"[^>]*>/)[0];
  assert.match(input, /type="password"/); assert.match(input, /autocomplete="off"/); assert.ok(!/value=/.test(input));
  t.act('kin-key-save');
  assert.match(t.html(), /Paste the key first\./);
  t.ctx.setKinDraft('key', KEY);
  assert.ok(!t.html().includes(KEY));
  t.act('kin-key-save');
  assert.deepEqual(plain(t.settings), [{ geminiKey: KEY }]);
  h = t.html();
  assert.ok(h.includes('Choose screenshots') && h.includes('Change key') && !h.includes(KEY));
  assert.ok(h.includes('Up to 10 at a time. They\'re sent to Google to be read, and Google may use them to improve its products. Book Nook doesn\'t keep them. Crop out anything private first.'));
  t.act('kin-key-change'); h = t.html();
  assert.ok(h.includes('>Cancel<') && h.includes('>Remove key<') && !h.includes(KEY));
  t.act('kin-key-cancel'); assert.ok(t.html().includes('Choose screenshots'));
  t.act('kin-key-change'); await t.act('kin-key-remove');
  assert.deepEqual(plain(t.settings[1]), { geminiKey: '' });
  assert.ok(t.html().includes('One-time setup'));
});

// ---- escaping and wiring ----
test('nothing the model or a lookup says becomes HTML', async () => {
  const evil = '<img src=x onerror=alert(1)>"\'';
  const rows = [{ title: evil + ' A', author: evil }, { title: evil + ' B…', author: 'Mara Quill', cutOff: true }, { title: evil + ' C', author: '' }];
  const t = page(); await t.review(rows, (url) => (/ C/.test(url) ? [gBook(evil + ' C', evil)] : []));
  t.act('kin-yes', { 'data-id': t.ctx.KIN.items[0].id });
  t.act('kin-fix', { 'data-id': t.ctx.KIN.items[1].id }); await flush();
  t.act('kin-text');
  t.ctx.KFIX.results = [found(evil, evil)]; t.ctx.KFIX.state = 'done';
  const all = t.html() + t.sheets.join('') + t.ctx.kinResultsHtml();
  assert.ok(!/<img src=x/.test(all));
  assert.ok(all.includes('&lt;img src=x'));
});
test('the route, the entry on Add and the file input', () => {
  assert.match(html, /const ROUTES = \[[^\]]*'kindle'[^\]]*\]/);
  assert.match(html, /import: 'Import from Bookmory', kindle: 'Kindle books',/);
  const input = html.match(/<input[^>]*id="kin-file-in"[^>]*>/)[0];
  assert.ok(/accept="image\/\*" multiple/.test(input) && !/capture/.test(input));
  const t = page();
  assert.ok(t.ctx.kinEntryHtml().includes('From Kindle screenshots') && t.ctx.kinEntryHtml().includes('Add lots of unread Kindle books at once') && t.ctx.kinEntryHtml().includes('data-go="kindle"'));
  t.ctx.ADD.q = 'moth'; assert.equal(t.ctx.kinEntryHtml(), '');
  assert.match(html, /if \(d === 'q'\) \{ queueSearch\(\); paintKinEntry\(\); \}/);
  assert.ok(t.html().includes('data-act="fb-open"') && t.html().includes('data-act="back"'));
  const acts = new Set([...BLOCK.matchAll(/(?:kinBtn\('|data-act="|data-enter="|act === ')(kin-[a-z-]+)/g)].map((m) => m[1]));
  acts.forEach((a) => assert.equal(typeof t.ctx.ACTIONS[a], 'function', a));
});
