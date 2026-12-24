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
