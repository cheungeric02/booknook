const { test } = require('node:test'); const assert = require('node:assert');
const { loadCore } = require('./load-core');
const C = loadCore();
const plain = (v) => JSON.parse(JSON.stringify(v));
const at = (y, m, d, h, min) => new Date(y, m - 1, d, h || 0, min || 0).getTime();   // local time (R2)

// ---- made-up Bookmory export, shaped like SheetJS sheet_to_json(ws, {header:1, raw:false, defval:''}) ----
const LOG = ['Read period', 'Star ratings', 'Comment', 'Read time'];
const HEAD = ['Title', 'Authors', 'Translators', 'Illustrators', 'Narrators', 'Publisher', 'Publication date', 'Language',
  'ISBN', 'Book type', 'Total pages', 'Tags in use', 'Collections', 'Wishlist', 'Plan to read again', 'Read status']
  .concat(LOG, LOG);
const FIELD = { Title: 'title', Authors: 'authors', Publisher: 'publisher', 'Publication date': 'pub', Language: 'lang',
  ISBN: 'isbn', 'Book type': 'type', 'Total pages': 'pages', 'Tags in use': 'tags', Collections: 'cols',
  'Plan to read again': 'again', 'Read status': 'status' };
const LOGF = { 'Read period': 'period', 'Star ratings': 'rating', Comment: 'comment', 'Read time': 'time' };
function bookRow(f, head) {
  const seen = {};
  return (head || HEAD).map(function (h) {
    if (LOGF[h]) { const k = seen[h] = (seen[h] || 0) + 1; const lg = (f.logs || [])[k - 1]; return lg ? (lg[LOGF[h]] || '') : ''; }
    if (h === 'Wishlist') return 'No';
    if (h === 'Plan to read again') return f.again || 'No';
    return FIELD[h] ? (f[FIELD[h]] || '') : '';
  });
}
function groupRow(head) {
  const seen = {};
  return (head || HEAD).map(function (h) {
    if (h !== 'Read period') return '';
    seen[h] = (seen[h] || 0) + 1; return 'Reading log ' + seen[h];
  });
}
const LONG = 'A Very Long Title: With Subtitle?';      // sanitized: 'A Very Long Title With Subtitle'
const BOOKS = [
  { title: 'The Lantern Keeper', authors: 'Mira Quill, Otto Fenn', publisher: 'Hollow Press', pub: '2019/04/07', lang: 'English',
    isbn: '978-1-23456-789-7', type: 'E-book', pages: 'p. 1,950', tags: '#Cozy #Slow Burn', cols: 'Book club, Favourites', again: 'Yes',
    status: "I've read it all!",
    logs: [{ period: '1/5/2025 ~ 1/7/2025', rating: '4.5', comment: 'Lovely', time: '3h' },
      { period: '3/1/2026 ~ 3/2/2026', rating: '5' }] },
  { title: 'Paper Moons', authors: 'Ada Wren', pub: '2021', isbn: 'B0ABCDEFGH', type: 'Paperback', pages: 'p. 676', status: 'Reading',
    logs: [{ period: '11/20/2026 ~ ', time: '12h 16m' }] },
  { title: 'Quiet Rivers', authors: 'Ben Holt', isbn: '0-306-40615-2', status: 'To read' },
  { title: 'Salt and Thunder', authors: 'Cleo Marsh', type: 'Hardcover', status: 'Gave up',
    logs: [{ period: '2026 ~ 3/27/2026', time: '33m' }] },
  { title: 'Glass Garden', authors: 'Dee Park', type: 'Audiobook', status: 'Pause', logs: [{ period: '10/1/2026 ~ ', time: '7h' }] },
  { title: 'Iron Tea', authors: 'Nell Gray', status: 'To read', tags: '#Mystery' },
  { title: 'IRON  TEA', authors: ' nell  gray, Someone Else', status: "I've read it all!", tags: '#Cozy', cols: 'Comfort',
    logs: [{ period: '2/2/2026 ~ 2/2/2026', time: '1h' }] },
  { title: 'Game Night', authors: 'Pat Lee', status: "I've read it all!", logs: [{ period: '5/1/2026 ~ 5/1/2026' }] },
  { title: 'Game Night', authors: 'Sam Roe', status: 'To read' },
  { title: LONG, authors: 'Vic Long', status: 'To read' },
  { title: 'The Chronicles of Somewhere Part One', authors: 'Kit Bay', status: "I've read it all!" },
  { title: 'The Chronicles of Somewhere Part Two', authors: 'Kit Bay', status: "I've read it all!" }
];
const NOTE_HEAD = ['Date', 'Page', 'Note type', 'Contents'];
function notesSheet(name, rows) { return { name: name, rows: [[''], NOTE_HEAD].concat(rows) }; }
function exportSheets(head) {
  const h = head || HEAD;
  const shortRow = bookRow({ title: 'Short Row', authors: 'Al Bo' }, h).slice(0, Math.max(h.indexOf('Title'), h.indexOf('Authors')) + 1);
  return [
    { name: 'Book list', rows: [groupRow(h), h].concat(BOOKS.map(function (b) { return bookRow(b, h); }), [shortRow],[h.map(() => '')]) },
    notesSheet('Notes (Paper Moons)', [
      ['11/21/2026 9:05 PM', 'p. 12', 'Book Content', '  A line\nwith break  '],
      ['11/22/2026 12:30 AM', '', 'Thought', 'My thought'],
      ['11/23/2026 12:15 PM', 'p. 1,002', 'Summary', 'Sum'],
      ['not a date', 'p. 3', 'Thought', 'undated'],
      ['11/24/2026 1:00 PM', 'p. 9', 'Thought', '   ']          // dated but empty → skipped
    ]),
    notesSheet(('Notes (' + 'A Very Long Title With Subtitle').slice(0, 31), [['1/2/2026 8:00 AM', '', 'Thought', 'cut name']]),
    notesSheet('Notes (Game Night)', [['5/1/2026 10:00 PM', 'p. 5', 'Thought', 'which one']]),
    notesSheet(('Notes (The Chronicles of Somewhere').slice(0, 31), [['5/1/2026 10:00 PM', '', 'Thought', 'ambiguous']]),
    notesSheet('Notes (Nowhere Book)', [['5/1/2026 10:00 PM', '', 'Thought', 'no book']])
  ];
}
const M = C.mapBookmory(exportSheets());
const byTitle = (t, a) => M.books.find((b) => b.title === t && (!a || b.authors[0] === a));
const keyOf = (b) => b.id.slice(3);

// ---- normalizeBook: the two new fields ----
test('normalizeBook: collections and importedFrom default empty, junk repaired', () => {
  const b = C.normalizeBook({});
  assert.deepEqual(plain(b.collections), []); assert.equal(b.importedFrom, '');
  const c = C.normalizeBook({ collections: ['A', '', 3, 'B'], importedFrom: 'bogus' });
  assert.deepEqual(plain(c.collections), ['A', 'B']); assert.equal(c.importedFrom, '');
  assert.equal(C.normalizeBook({ importedFrom: 'bookmory' }).importedFrom, 'bookmory');
});

// ---- mapBookmory: books ----
test('mapBookmory: the full book from a rich row', () => {
  const b = byTitle('The Lantern Keeper'), k = keyOf(b);
  assert.match(b.id, /^bm-[0-9a-z]+$/);
  assert.deepEqual(plain(b.authors), ['Mira Quill', 'Otto Fenn']);
  assert.equal(b.publisher, 'Hollow Press'); assert.equal(b.publishedDate, '2019-04-07'); assert.equal(b.language, 'en');
  assert.equal(b.isbn13, '9781234567897'); assert.equal(b.isbn10, '');
  assert.equal(b.pageCount, 1950); assert.deepEqual(plain(b.formats), ['kindle']);
  assert.equal(b.owned, false); assert.equal(b.importedFrom, 'bookmory'); assert.equal(b.unit, 'page');
  assert.deepEqual(plain(b.tags), ['Cozy', 'Slow Burn', 'Book club', 'Favourites', 'Read again']);
  assert.deepEqual(plain(b.collections), ['Book club', 'Favourites']);
  assert.equal(b.status, 'read'); assert.equal(b.currentPos, 0);
  assert.deepEqual(plain(b.reads), [
    { readId: 'bm-' + k + '-1', start: at(2025, 1, 5), finish: at(2025, 1, 7), status: 'read', rating: 4.5, review: 'Lovely', dnfReason: '', dnfPos: 0, prevPos: null },
    { readId: 'bm-' + k + '-2', start: at(2026, 3, 1), finish: at(2026, 3, 2), status: 'read', rating: 5, review: '', dnfReason: '', dnfPos: 0, prevPos: null }
  ]);
  assert.equal(b.lastReadAt, at(2026, 3, 2, 20));
  assert.deepEqual(plain(b), plain(C.normalizeBook(b)));   // already normalized
});
test('mapBookmory: value formats (yyyy pub date, ASIN dropped, ISBN-10, comma-free pages, blank language)', () => {
  const p = byTitle('Paper Moons');
  assert.equal(p.publishedDate, '2021'); assert.equal(p.isbn13, ''); assert.equal(p.isbn10, '');
  assert.equal(p.pageCount, 676); assert.deepEqual(plain(p.formats), ['paperback']); assert.equal(p.language, '');
  assert.deepEqual(plain(p.tags), []); assert.deepEqual(plain(p.collections), []);
  const q = byTitle('Quiet Rivers');
  assert.equal(q.isbn10, '0306406152'); assert.equal(q.isbn13, ''); assert.deepEqual(plain(q.formats), []);
  assert.deepEqual(plain(byTitle('Salt and Thunder').formats), ['hardcover']);
  assert.deepEqual(plain(byTitle('Glass Garden').formats), ['audiobook']);
});
test('mapBookmory: status map', () => {
  assert.equal(byTitle('The Lantern Keeper').status, 'read');
  assert.equal(byTitle('Paper Moons').status, 'reading');
  assert.equal(byTitle('Quiet Rivers').status, 'want');
  assert.equal(byTitle('Salt and Thunder').status, 'dnf');
  assert.equal(byTitle('Glass Garden').status, 'paused');
});
test('mapBookmory: open-ended read and its single session', () => {
  const p = byTitle('Paper Moons'), k = keyOf(p);
  assert.deepEqual(plain(p.reads), [{ readId: 'bm-' + k + '-1', start: at(2026, 11, 20), finish: 0, status: 'reading', rating: 0, review: '', dnfReason: '', dnfPos: 0, prevPos: null }]);
  const ss = M.sessions.filter((s) => s.bookId === p.id);
  const ms = (12 * 60 + 16) * 60000;
  assert.deepEqual(plain(ss), [{ id: 'bm-' + k + '-1-20261120', bookId: p.id, readId: 'bm-' + k + '-1', start: at(2026, 11, 20, 20), end: at(2026, 11, 20, 20) + ms,
    pausedMs: 0, durationMs: ms, fromPos: 0, toPos: 0, unit: 'page', device: '', source: 'import', needsReview: false }]);
  assert.equal(p.lastReadAt, at(2026, 11, 20, 20));
  const g = byTitle('Glass Garden');
  assert.equal(g.reads[0].status, 'paused');
  assert.deepEqual(M.sessions.filter((s) => s.bookId === g.id).map((s) => s.durationMs), [7 * 3600000]);
});
test('mapBookmory: closed period spreads the read time evenly over each day at 20:00', () => {
  const b = byTitle('The Lantern Keeper'), k = keyOf(b);
  const r1 = M.sessions.filter((s) => s.readId === 'bm-' + k + '-1');
  assert.deepEqual(r1.map((s) => s.id), ['bm-' + k + '-1-20250105', 'bm-' + k + '-1-20250106', 'bm-' + k + '-1-20250107']);
  assert.deepEqual(r1.map((s) => s.start), [at(2025, 1, 5, 20), at(2025, 1, 6, 20), at(2025, 1, 7, 20)]);
  r1.forEach((s) => { assert.equal(s.durationMs, 3600000); assert.equal(s.end, s.start + 3600000); assert.equal(s.bookId, b.id); assert.equal(s.source, 'import'); });
  // no read time: one 0-ms session per day (marks the day read, adds no minutes)
  const r2 = M.sessions.filter((s) => s.readId === 'bm-' + k + '-2');
  assert.deepEqual(r2.map((s) => [s.start, s.durationMs, s.end]), [[at(2026, 3, 1, 20), 0, at(2026, 3, 1, 20)], [at(2026, 3, 2, 20), 0, at(2026, 3, 2, 20)]]);
  M.sessions.forEach((s) => assert.deepEqual(plain(s), plain(C.normalizeSession(s))));
});
test('mapBookmory: a malformed start counts as the single end day; dnf read', () => {
  const b = byTitle('Salt and Thunder'), k = keyOf(b);
  assert.deepEqual(plain(b.reads), [{ readId: 'bm-' + k + '-1', start: at(2026, 3, 27), finish: at(2026, 3, 27), status: 'dnf', rating: 0, review: '', dnfReason: '', dnfPos: 0, prevPos: null }]);
  const ss = M.sessions.filter((s) => s.bookId === b.id);
  assert.deepEqual(ss.map((s) => [s.id, s.start, s.durationMs]), [['bm-' + k + '-1-20260327', at(2026, 3, 27, 20), 33 * 60000]]);
});
test('mapBookmory: duplicate rows fold into the most progressed one; same title, other author stays apart', () => {
  const iron = M.books.filter((b) => /iron\s+tea/i.test(b.title));
  assert.equal(iron.length, 1);
  assert.equal(iron[0].status, 'read');
  assert.deepEqual(plain(iron[0].tags), ['Cozy', 'Comfort', 'Mystery']);
  assert.deepEqual(plain(iron[0].collections), ['Comfort']);
  assert.equal(iron[0].reads.length, 1);
  assert.equal(M.merged, 1);
  const games = M.books.filter((b) => b.title === 'Game Night');
  assert.deepEqual(games.map((b) => b.authors[0]).sort(), ['Pat Lee', 'Sam Roe']);
  assert.notEqual(games[0].id, games[1].id);
  // 12 rows + 1 short row, one folded away; blank row skipped
  assert.equal(M.books.length, 12);
  const short = byTitle('Short Row');
  assert.deepEqual(plain(short.authors), ['Al Bo']); assert.equal(short.status, 'want'); assert.deepEqual(plain(short.reads), []);
});
test('mapBookmory: columns are found by name in the header row, not by position', () => {
  const head = HEAD.slice(); const t = head.indexOf('Title'), s = head.indexOf('Read status');
  head[t] = 'Read status'; head[s] = 'Title';
  head.splice(3, 0, 'Some New Column');
  const M2 = C.mapBookmory(exportSheets(head));
  assert.deepEqual(plain(M2), plain(M));
});
test('mapBookmory: ids are deterministic', () => {
  assert.deepEqual(plain(C.mapBookmory(exportSheets())), plain(M));
});

// ---- mapBookmory: notes ----
test('mapBookmory: notes sheet by exact name, formats, types and ids', () => {
  const p = byTitle('Paper Moons'), k = keyOf(p);
  const ns = M.notes.filter((n) => n.bookId === p.id);
  assert.deepEqual(ns.map((n) => [n.type, n.text, n.createdAt, n.position]), [
    ['quote', 'A line\nwith break', at(2026, 11, 21, 21, 5), 12],
    ['note', 'My thought', at(2026, 11, 22, 0, 30), null],
    ['note', 'Sum', at(2026, 11, 23, 12, 15), 1002],
    ['note', 'undated', 0, 3]
  ]);
  assert.deepEqual(ns.map((n) => n.id), ['bm-' + k + '-' + at(2026, 11, 21, 21, 5) + '-2', 'bm-' + k + '-' + at(2026, 11, 22, 0, 30) + '-3',
    'bm-' + k + '-' + at(2026, 11, 23, 12, 15) + '-4', 'bm-' + k + '-0-5']);
  ns.forEach((n) => { assert.equal(n.source, 'bookmory'); assert.equal(n.unit, 'page'); assert.deepEqual(plain(n), plain(C.normalizeNote(n))); });
  assert.ok(!M.notes.some((n) => n.createdAt === at(2026, 11, 24, 13)));   // the empty dated row is not a note
});
test('mapBookmory: hashtags split only on a # that starts the cell or follows a space', () => {
  const m = C.mapBookmory([{ name: 'Book list', rows: [groupRow(), HEAD,
    bookRow({ title: 'Sharp Notes', authors: 'Lee Key', tags: ' #C# Lang #Fantasy  #  # Odd#Tag ' })] }]);
  assert.deepEqual(plain(m.books[0].tags), ['C# Lang', 'Fantasy', 'Odd#Tag']);
});
test('mapBookmory: cut sheet name matches by prefix; a shared title prefers the book not on want', () => {
  assert.deepEqual(M.notes.filter((n) => n.bookId === byTitle(LONG).id).map((n) => n.text), ['cut name']);
  assert.deepEqual(M.notes.filter((n) => n.bookId === byTitle('Game Night', 'Pat Lee').id).map((n) => n.text), ['which one']);
});
test('mapBookmory: ambiguous or unknown notes sheets are unmatched and not imported', () => {
  assert.deepEqual(plain(M.unmatched), [('Notes (The Chronicles of Somewhere').slice(0, 31), 'Notes (Nowhere Book)']);
  assert.equal(M.notes.filter((n) => n.text === 'ambiguous' || n.text === 'no book').length, 0);
  assert.equal(M.notes.length, 6);
});
test('mapBookmory: no Book list sheet is not a Bookmory export', () => {
  assert.throws(() => C.mapBookmory([{ name: 'Sheet1', rows: [['a']] }]), /Not a Bookmory export/);
  assert.throws(() => C.mapBookmory(null), /Not a Bookmory export/);
});

// ---- planImport ----
const EMPTY = { books: [], sessions: [], notes: [] };
test('planImport: into an empty library everything is created', () => {
  const p = C.planImport(EMPTY, M);
  assert.deepEqual(plain(p.create), plain({ books: M.books, sessions: M.sessions, notes: M.notes }));
  assert.deepEqual(plain(p.skip), { books: [], sessions: [], notes: [] });
  assert.deepEqual(plain(p.bookPatches), []);
  assert.deepEqual(plain(p.unmatched), plain(M.unmatched));
});
test('planImport: a second run on the imported state creates nothing', () => {
  const first = C.planImport(EMPTY, M).create;
  const p = C.planImport(first, M);
  assert.deepEqual(plain(p.create), { books: [], sessions: [], notes: [] });
  assert.deepEqual(plain(p.bookPatches), []);
  assert.equal(p.skip.books.length, M.books.length);
  assert.equal(p.skip.sessions.length, M.sessions.length);
  assert.equal(p.skip.notes.length, M.notes.length);
});
test('planImport: matches her books by ISBN-13, ISBN-10 and title+author; re-points and patches reads', () => {
  const lantern = byTitle('The Lantern Keeper'), lk = keyOf(lantern), paper = byTitle('Paper Moons'), quiet = byTitle('Quiet Rivers');
  const paperSession = M.sessions.find((s) => s.bookId === paper.id);
  const paperNote = M.notes.find((n) => n.bookId === paper.id && n.createdAt > 0);
  const state = {
    books: [
      { id: 'mine1', title: 'Totally Different Title', isbn13: '978-1234567897', reads: [{ readId: 'r0', status: 'read' }] },
      { id: 'mine2', title: '  paper moons ', authors: ['ADA  WREN'] },        // un-normalized, no reads
      { id: 'mine3', title: 'Quiet', isbn10: '0306406152', reads: [{ readId: 'x' }] }
    ],
    sessions: [{ id: 'own-s', bookId: 'mine2', start: paperSession.start, source: 'timer' }],
    notes: [{ id: 'own-n', bookId: 'mine2', createdAt: paperNote.createdAt, text: ' ' + paperNote.text + ' ' }]
  };
  const p = C.planImport(state, M);
  assert.deepEqual(p.skip.books.map((b) => b.id).sort(), [lantern.id, paper.id, quiet.id].sort());
  assert.ok(!p.create.books.some((b) => [lantern.id, paper.id, quiet.id].indexOf(b.id) >= 0));
  // Lantern → mine1: its sessions re-pointed, readIds kept; mine1 gains the two imported reads BEFORE hers
  const ls = p.create.sessions.filter((s) => s.readId.indexOf('bm-' + lk + '-') === 0);
  assert.equal(ls.length, 5);
  ls.forEach((s) => assert.equal(s.bookId, 'mine1'));
  const patch1 = p.bookPatches.find((x) => x.id === 'mine1');
  assert.deepEqual(patch1.reads.map((r) => r.readId), ['bm-' + lk + '-1', 'bm-' + lk + '-2', 'r0']);
  assert.deepEqual(plain(patch1.reads[0]), plain(lantern.reads[0]));
  // Paper Moons → mine2 by title+author: its session clashes on (bookId, start) → skipped; one note clashes → skipped
  assert.equal(p.create.sessions.filter((s) => s.bookId === 'mine2').length, 0);
  assert.equal(p.skip.sessions.filter((s) => s.bookId === 'mine2').length, 1);
  assert.deepEqual(p.create.notes.filter((n) => n.bookId === 'mine2').map((n) => n.text), ['My thought', 'Sum', 'undated']);
  assert.deepEqual(p.skip.notes.map((n) => n.text), ['A line\nwith break']);
  // its only imported read is still 'reading' → dropped (she tracks it in Book Nook) → no patch
  assert.equal(p.bookPatches.find((x) => x.id === 'mine2'), undefined);
  // Quiet Rivers → mine3 by ISBN-10; it has no imported reads → no patch
  assert.equal(p.bookPatches.find((x) => x.id === 'mine3'), undefined);
  assert.equal(p.bookPatches.length, 1);
});
const emberRow = (status, logs) => C.mapBookmory([{ name: 'Book list', rows: [groupRow(), HEAD,
  bookRow({ title: 'Ember Road', authors: 'Jo Vale', status: status, logs: logs })] }]);
const hers = (reads) => ({ books: [{ id: 'hers', title: 'Ember Road', authors: ['Jo Vale'], status: 'read', reads: reads }] });
test('planImport: finished imported reads go before hers (oldest first), so her latest read stays last', () => {
  // log 1 = a later 'read' rated 3, log 2 (the last) takes the row status → an older 'dnf'
  const inc = emberRow('Gave up', [{ period: '3/1/2025 ~ 3/2/2025', rating: '3' }, { period: '1/1/2024 ~ 1/5/2024' }]);
  const k = keyOf(inc.books[0]);
  const p = C.planImport(hers([{ readId: 'h1', start: at(2026, 8, 1), finish: at(2026, 8, 9), status: 'read', rating: 5 }]), inc);
  assert.equal(p.bookPatches.length, 1);
  const reads = p.bookPatches[0].reads;
  assert.equal(p.bookPatches[0].id, 'hers');
  assert.deepEqual(reads.map((r) => [r.readId, r.status, r.rating]), [['bm-' + k + '-2', 'dnf', 0], ['bm-' + k + '-1', 'read', 3], ['h1', 'read', 5]]);
  assert.equal(reads[reads.length - 1].readId, 'h1');
});
test('planImport: in-progress imported reads are never added to her book', () => {
  const p = C.planImport(hers([]), emberRow('Reading', [{ period: '11/1/2026 ~ ' }]));
  assert.deepEqual(plain(p.bookPatches), []);
  assert.equal(p.skip.books.length, 1);
  // paused last read dropped, the finished one before it still added
  const inc = emberRow('Pause', [{ period: '1/1/2024 ~ 1/5/2024' }, { period: '10/1/2026 ~ ' }]);
  const q = C.planImport(hers([{ readId: 'h1', status: 'reading' }]), inc);
  assert.deepEqual(q.bookPatches[0].reads.map((r) => r.readId), ['bm-' + keyOf(inc.books[0]) + '-1', 'h1']);
});
test('planImport: a session or note whose id already exists is skipped', () => {
  const s = M.sessions[0], n = M.notes[0];
  const p = C.planImport({ sessions: [{ id: s.id, bookId: 'elsewhere', start: 1 }], notes: [{ id: n.id, bookId: 'elsewhere', createdAt: 1 }] }, M);
  assert.equal(p.create.sessions.length, M.sessions.length - 1);
  assert.equal(p.create.notes.length, M.notes.length - 1);
  assert.deepEqual(p.skip.sessions.map((x) => x.id), [s.id]);
  assert.deepEqual(p.skip.notes.map((x) => x.id), [n.id]);
});

const sameMinute = C.mapBookmory([
  { name: 'Book list', rows: [groupRow(), HEAD, bookRow({ title: 'Minute Book', authors: 'Lu Min', status: 'Reading' })] },
  notesSheet('Notes (Minute Book)', [
    ['6/1/2026 9:00 PM', 'p. 1', 'Thought', 'first'],
    ['6/1/2026 9:00 PM', 'p. 2', 'Book Content', 'second'],
    ['6/1/2026 9:00 PM', 'p. 2', 'Book Content', 'second']
  ])
]);
test('planImport: notes in one import never knock each other out, even in the same minute', () => {
  assert.equal(sameMinute.notes.length, 3);
  const p = C.planImport(EMPTY, sameMinute);
  assert.deepEqual(p.create.notes.map((n) => n.text), ['first', 'second', 'second']);
  assert.equal(p.skip.notes.length, 0);
  const again = C.planImport(p.create, sameMinute);           // a re-run still creates nothing
  assert.equal(again.create.notes.length, 0); assert.equal(again.skip.notes.length, 3);
});
test('planImport: an existing note skips only the same book, minute and text', () => {
  const book = sameMinute.books[0], t = at(2026, 6, 1, 21);
  const p = C.planImport({ books: [book], notes: [{ id: 'own', bookId: book.id, createdAt: t, text: 'first' }] }, sameMinute);
  assert.deepEqual(p.skip.notes.map((n) => n.text), ['first']);
  assert.deepEqual(p.create.notes.map((n) => n.text), ['second', 'second']);
});

// ---- lookupAgrees / enrichFromLookup ----
test('lookupAgrees: title (subtitle allowed) and first author surname must agree', () => {
  const imp = { title: 'The Lantern Keeper', authors: ['Mira Quill'] };
  assert.equal(C.lookupAgrees(imp, { title: 'The Lantern Keeper: A Novel', authors: ['Mira  QUILL'] }), true);
  assert.equal(C.lookupAgrees(imp, { title: 'the lantern keeper', authors: ['M. Quill', 'Other'] }), true);
  assert.equal(C.lookupAgrees({ title: 'Lantern Keeper (Book 1)', authors: ['Mira Quill'] }, { title: 'Lantern Keeper', authors: ['Quill'] }), true);
  assert.equal(C.lookupAgrees({ title: 'Café Nights', authors: ['José Núñez'] }, { title: 'Cafe Nights', authors: ['Jose Nunez'] }), true);
  assert.equal(C.lookupAgrees(imp, { title: 'The Lantern', authors: ['Mira Quill'] }), false);
  assert.equal(C.lookupAgrees(imp, { title: 'The Lantern Keeper', authors: ['Mira Quillson'] }), false);
  assert.equal(C.lookupAgrees(imp, { title: 'The Lantern Keeper', authors: [] }), false);
  assert.equal(C.lookupAgrees(imp, null), false);
});
test('enrichFromLookup: fills only empty fields, never title/authors/tags/status/reads', () => {
  const imp = byTitle('Paper Moons');
  const found = { title: 'Paper Moons: Stories', authors: ['A. Wren'], cover: 'https://covers.example/p.jpg', description: 'D',
    pageCount: 300, isbn13: '9780000000002', isbn10: '0000000000', publisher: 'Theirs', publishedDate: '2020-01-01', tags: ['T'], status: 'read' };
  const e = C.enrichFromLookup(imp, found);
  assert.equal(e.cover, 'https://covers.example/p.jpg'); assert.equal(e.description, 'D');
  assert.equal(e.isbn13, '9780000000002'); assert.equal(e.isbn10, '0000000000'); assert.equal(e.publisher, 'Theirs');
  assert.equal(e.pageCount, 676); assert.equal(e.publishedDate, '2021');            // already set → kept
  assert.equal(e.title, 'Paper Moons'); assert.deepEqual(plain(e.authors), ['Ada Wren']); assert.deepEqual(plain(e.tags), []);
  assert.equal(e.status, 'reading'); assert.deepEqual(plain(e.reads), plain(imp.reads)); assert.equal(e.id, imp.id);
  const q = C.enrichFromLookup(byTitle('Quiet Rivers'), { pageCount: 120, cover: 'http://insecure/x.jpg', publisher: 'P' });
  assert.equal(q.pageCount, 120); assert.equal(q.cover, ''); assert.equal(q.publisher, 'P');
  assert.deepEqual(plain(C.enrichFromLookup(imp, null)), plain(imp));
});

// ---- importedRemoval ----
test('importedRemoval: removes imported sessions/notes and only the imported books she has not used', () => {
  const state = {
    books: [{ id: 'A', importedFrom: 'bookmory' }, { id: 'B', importedFrom: 'bookmory' }, { id: 'C', importedFrom: 'bookmory' },
      { id: 'D', importedFrom: 'bookmory' }, { id: 'E' }],
    sessions: [{ id: 's1', bookId: 'A', source: 'import', start: 1 }, { id: 's2', bookId: 'B', source: 'import', start: 2 },
      { id: 's3', bookId: 'B', source: 'timer', start: 3 }, { id: 's4', bookId: 'E', source: 'import', start: 4 }],
    notes: [{ id: 'n1', bookId: 'A', source: 'bookmory' }, { id: 'n2', bookId: 'C', source: 'app' }],
    openSessions: [{ bookId: 'D', start: 5 }]
  };
  assert.deepEqual(plain(C.importedRemoval(state)), { books: ['A'], sessions: ['s1', 's2', 's4'], notes: ['n1'] });
  assert.deepEqual(plain(C.importedRemoval({})), { books: [], sessions: [], notes: [] });
  assert.deepEqual(plain(C.importedRemoval({ books: [{ id: 'A', importedFrom: 'bookmory' }] })), { books: ['A'], sessions: [], notes: [] });
});

// ---- Kindle → Kindle Unlimited (1.1 build 8) ----
test('importedKindleBought: only imported Kindle books still marked Bought', () => {
  const state = { books: [
    { id: 'A', importedFrom: 'bookmory', formats: ['kindle'], source: 'owned' },
    { id: 'B', importedFrom: 'bookmory', formats: ['paperback'], source: 'owned' },
    { id: 'C', importedFrom: 'bookmory', formats: ['kindle'], source: 'ku' },
    { id: 'D', importedFrom: 'bookmory', formats: ['kindle'], source: 'library' },
    { id: 'E', formats: ['kindle'], source: 'owned' },
    { id: 'F', importedFrom: 'bookmory', formats: ['kindle', 'paperback'] }
  ] };
  assert.deepEqual(plain(C.importedKindleBought(state)), ['A', 'F']);
  assert.deepEqual(plain(C.importedKindleBought({})), []);
});
test('importedKindleKu: only imported Kindle books marked Kindle Unlimited (the undo)', () => {
  const state = { books: [
    { id: 'A', importedFrom: 'bookmory', formats: ['kindle'], source: 'ku' },
    { id: 'B', importedFrom: 'bookmory', formats: ['paperback'], source: 'ku' },
    { id: 'C', importedFrom: 'bookmory', formats: ['kindle'], source: 'owned' },
    { id: 'D', formats: ['kindle'], source: 'ku' },
    { id: 'E', importedFrom: 'bookmory', formats: ['audiobook', 'kindle'], source: 'ku' }
  ] };
  assert.deepEqual(plain(C.importedKindleKu(state)), ['A', 'E']);
  assert.deepEqual(plain(C.importedKindleKu({})), []);
  // Set then Set back is a round trip
  const after = { books: state.books.map((b) => C.importedKindleKu(state).includes(b.id) ? Object.assign({}, b, { source: 'owned' }) : b) };
  assert.deepEqual(plain(C.importedKindleBought(after)), ['A', 'C', 'E']);   // C was already Bought
  assert.deepEqual(plain(C.importedKindleKu(after)), []);
});
test('mapBookmory: Kindle e-books come in as Kindle Unlimited, others as Bought', () => {
  const sheets = [{ name: 'Book list', rows: [groupRow(), HEAD,
    bookRow({ title: 'Ebook One', authors: 'Ann Writer', type: 'E-book', status: 'Read' }),
    bookRow({ title: 'Paper Two', authors: 'Ben Writer', type: 'Paperback', status: 'Read' })] }];
  const m = C.mapBookmory(sheets), by = (t) => m.books.find((b) => b.title === t);
  assert.equal(by('Ebook One').source, 'ku'); assert.equal(by('Paper Two').source, 'owned');
  assert.deepEqual(plain(C.importedKindleBought({ books: m.books })), []);
});
