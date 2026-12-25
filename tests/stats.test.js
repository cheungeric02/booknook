const { loadCore } = require('./load-core');
const C = loadCore();
const { test } = require('node:test'); const assert = require('node:assert');

const M = 60000, H = 3600e3, DAY = 86400000;
const T = (y, mo, d, h, mi) => Date.UTC(y, mo, d, h || 0, mi || 0);   // mo is 0-based
// Session builder: starts at `start`, lasts `dur` ms, pages/positions `from`→`to`.
function sess(id, bookId, start, dur, from, to, extra) {
  return Object.assign({ id, bookId, readId: 'r', start, end: start + dur, durationMs: dur,
    fromPos: from, toPos: to, unit: 'page', source: 'timer' }, extra || {});
}
const noNaN = (v) => JSON.stringify(v, (k, x) => {
  if (typeof x === 'number' && !isFinite(x)) throw new Error('non-finite at ' + k);
  return x;
});

// --- Brief tests ---
test('DNF counts time and pages, not a finished book', () => {
  /* Book A (300 p) finished Dec 5; book B (200 p) DNF Dec 6. A read 0→100, B read 0→50. */
  const books = [
    { id: 'A', title: 'A', pageCount: 300, status: 'read',
      reads: [{ readId: 'a1', start: T(2026, 11, 1), finish: T(2026, 11, 5), status: 'read', rating: 4 }] },
    { id: 'B', title: 'B', pageCount: 200, status: 'dnf',
      reads: [{ readId: 'b1', start: T(2026, 11, 2), finish: T(2026, 11, 6), status: 'dnf' }] }
  ];
  const sessions = [
    sess('s1', 'A', T(2026, 11, 2, 10), H, 0, 100),
    sess('s2', 'B', T(2026, 11, 3, 10), H, 0, 50)
  ];
  const st = C.stats(books, sessions, {}, null);
  assert.equal(st.booksFinished, 1); assert.equal(st.pages, 150);
  assert.equal(st.ms, 2 * H);
});

test('rereads each count as a finished book', () => {
  /* One book read twice: finished Mar 2026 and Nov 2026. */
  const books = [{ id: 'A', title: 'A', pageCount: 300, status: 'read', reads: [
    { readId: 'a1', start: T(2026, 1, 1), finish: T(2026, 2, 1), status: 'read', rating: 4 },
    { readId: 'a2', start: T(2026, 10, 1), finish: T(2026, 10, 20), status: 'read', rating: 5 }
  ] }];
  const st = C.stats(books, [], {}, null);
  assert.equal(st.booksFinished, 2);
});

test('needsReview and tick sessions add no time', () => {
  const books = [{ id: 'A', pageCount: 300, status: 'reading' }];
  const sessions = [
    sess('s1', 'A', T(2026, 11, 2, 10), H, 0, 20),
    sess('s2', 'A', T(2026, 11, 3, 10), 8 * H, 20, 20, { needsReview: true }),
    sess('s3', null, T(2026, 11, 4, 10), 0, 0, 0, { source: 'tick' })
  ];
  const st = C.stats(books, sessions, {}, null);
  assert.equal(st.ms, 3600e3); assert.equal(st.sessions, 1);
});

test('Kindle % book contributes equivalent pages', () => {
  /* 300-page book, 10%→20% */
  const books = [{ id: 'K', pageCount: 300, unit: 'percent', formats: ['kindle'], status: 'reading' }];
  const sessions = [sess('s1', 'K', T(2026, 11, 2, 10), H, 10, 20, { unit: 'percent' })];
  const st = C.stats(books, sessions, {}, null);
  assert.equal(st.pages, 30);
  assert.deepEqual(st.byFormat.kindle, { books: 0, pages: 30, ms: H });
});

test('range filters by session start', () => {
  /* Three sessions on Nov 30 23:30, Dec 1 10:00, Dec 31 23:00; range = December 2026.
     The Nov 30 session ends in December but starts before → excluded. */
  const books = [{ id: 'A', pageCount: 300, status: 'reading' }];
  const sessions = [
    sess('s1', 'A', T(2026, 10, 30, 23, 30), H, 0, 10),
    sess('s2', 'A', T(2026, 11, 1, 10), H, 10, 30),
    sess('s3', 'A', T(2026, 11, 31, 23), 30 * M, 30, 40)
  ];
  const st = C.stats(books, sessions, {}, { from: T(2026, 11, 1), to: T(2027, 0, 1) });
  assert.equal(st.sessions, 2); assert.equal(st.pages, 30); assert.equal(st.ms, H + 30 * M);
  const jan = C.stats(books, sessions, {}, { from: T(2027, 0, 1), to: T(2027, 1, 1) });
  assert.equal(jan.sessions, 0); assert.equal(jan.ms, 0);
});

test('calendarMonth: two books in a day, a tick day, a rest day', () => {
  /* December 2026: Dec 9 reads A then B then A again; Dec 10 is a tick only; Dec 11 is a rest day. */
  const sessions = [
    sess('s1', 'A', T(2026, 11, 9, 8), 20 * M, 0, 10),
    sess('s2', 'B', T(2026, 11, 9, 12), 10 * M, 0, 5),
    sess('s3', 'A', T(2026, 11, 9, 20), 5 * M, 10, 12),
    sess('s4', null, T(2026, 11, 10, 9), 0, 0, 0, { source: 'tick' })
  ];
  const d = C.calendarMonth(sessions, {}, new Set(['2026-12-11']), 2026, 11);
  assert.deepEqual(d[8].bookIds, ['A', 'B']); assert.equal(d[9].tick, true); assert.equal(d[10].rest, true); assert.equal(d.length, 31);
  assert.equal(d[8].key, '2026-12-09'); assert.equal(d[8].ms, 35 * M); assert.equal(d[8].tick, false);
  assert.deepEqual(d[9].bookIds, []); assert.equal(d[9].ms, 0); assert.equal(d[8].rest, false);
});

test('pickNext respects filters and returns null when nothing fits', () => {
  /* rnd = () => 0 */
  const books = [
    { id: 'R', status: 'reading', pageCount: 100, formats: ['paperback'] },
    { id: 'W1', status: 'want', pageCount: 600, formats: ['hardcover'], tags: ['fantasy'], owned: true },
    { id: 'W2', status: 'want', pageCount: 250, formats: ['kindle'], tags: ['mystery'], owned: false },
    { id: 'W3', status: 'want', pageCount: 0, formats: ['paperback'], tags: ['mystery'], owned: true }
  ];
  const rnd = () => 0;
  assert.equal(C.pickNext(books, {}, rnd).id, 'W1');
  assert.equal(C.pickNext(books, { maxPages: 300 }, rnd).id, 'W2');
  assert.equal(C.pickNext(books, { format: 'paperback' }, rnd).id, 'W3');
  assert.equal(C.pickNext(books, { tag: 'mystery', ownedOnly: true }, rnd).id, 'W3');
  assert.equal(C.pickNext(books, { maxPages: 100 }, rnd), null);
  assert.equal(C.pickNext([], {}, rnd), null);
});

const NOTES = [
  { id: 'n1', bookId: 'A', type: 'quote', text: 'one', createdAt: T(2026, 10, 1, 12) },
  { id: 'n2', bookId: 'A', type: 'quote', text: 'two', createdAt: T(2026, 10, 2, 12) },
  { id: 'n3', bookId: 'A', type: 'note', text: 'three', createdAt: T(2026, 10, 3, 12) },
  { id: 'n4', bookId: 'B', type: 'highlight', text: 'four', createdAt: T(2026, 10, 4, 12) },
  { id: 'n5', bookId: 'B', type: 'quote', text: 'five', createdAt: T(2026, 10, 5, 12) },
  { id: 'n6', bookId: 'B', type: 'quote', text: 'six', createdAt: T(2026, 10, 6, 12) },
  { id: 'n7', bookId: 'C', type: 'quote', text: 'seven', createdAt: T(2026, 10, 7, 12) },
  { id: 'n8', bookId: 'C', type: 'note', text: 'eight', createdAt: T(2026, 10, 8, 12) }
];
test('dailyHighlights is stable within a day and changes across days', () => {
  /* same key → same ids */
  const ids = (k) => C.dailyHighlights(NOTES, k).map((n) => n.id);
  assert.deepEqual(ids('2026-12-10'), ids('2026-12-10'));
  assert.deepEqual(C.dailyHighlights(NOTES.slice().reverse(), '2026-12-10').map((n) => n.id), ids('2026-12-10'));
  assert.equal(ids('2026-12-10').length, 3);
  const days = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'].map((k) => ids(k).join());
  assert.ok(new Set(days).size > 1, 'picks should vary across days');
});

const STATE = {
  books: [
    C.normalizeBook({ id: 'A', title: 'He said, "hi"\nthere', authors: ['Author One', 'Author Two'], pageCount: 300,
      formats: ['paperback', 'kindle'], tags: ['fiction'], status: 'read',
      reads: [{ readId: 'a1', start: T(2026, 11, 1), finish: T(2026, 11, 5), status: 'read', rating: 4.5 }] }),
    C.normalizeBook({ id: 'B', title: 'Plain', pageCount: 200, status: 'want' })
  ],
  sessions: [C.normalizeSession(sess('s1', 'A', T(2026, 11, 2, 10), H, 0, 100))],
  openSessions: [C.normalizeOpenSession({ bookId: 'B', readId: 'b1', start: T(2026, 11, 9), pauses: [], running: true })],
  notes: [C.normalizeNote({ id: 'n1', bookId: 'A', type: 'quote', text: 'a, b', createdAt: T(2026, 11, 3) })],
  settings: C.normalizeSettings({ dayEndsHour: 3 })
};
test('export → import round-trips', () => {
  const state = STATE;
  assert.deepEqual(C.importJSON(C.exportJSON(state)).books, state.books);
  const back = C.importJSON(C.exportJSON(state));
  assert.deepEqual(back.sessions, state.sessions); assert.deepEqual(back.openSessions, state.openSessions);
  assert.deepEqual(back.notes, state.notes); assert.deepEqual(back.settings, state.settings);
});

test('importJSON rejects other files', () => {
  assert.throws(() => C.importJSON('{"a":1}'), /Not a Book Nook backup/);
});

test('CSV quotes commas, quotes and newlines', () => {
  /* title: He said, "hi"\nthere */
  const csv = C.exportCSV('books', STATE);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'id,title,authors,status,formats,pageCount,owned,tags,collections,rating,spice,spice_before,review,started,finished');
  assert.ok(csv.indexOf('"He said, ""hi""\nthere"') >= 0);
});

test('pruneBackups keeps the newest N', () => {
  assert.deepEqual(C.pruneBackups(['2026-12-01', '2026-12-03', '2026-12-02'], 2), ['2026-12-01']);
});

// --- Ruling tests ---
test('ruling 1: counted sessions use start in range, skip needsReview/tick; missing book = 0 pages', () => {
  const sessions = [sess('s1', 'GONE', T(2026, 11, 2, 10), H, 0, 100), sess('s2', 'A', 0, H, 0, 10)];
  const st = C.stats([{ id: 'A', pageCount: 100 }], sessions, {}, null);
  assert.equal(st.sessions, 1); assert.equal(st.pages, 0); assert.equal(st.ms, H);
});

test('ruling 2: finished-read breakdowns (format, tag, author, ratings, months, avg days)', () => {
  const books = [
    { id: 'A', title: 'A', authors: ['Zed', 'Amy'], pageCount: 300, formats: ['kindle'], tags: ['sf', 'classic'], status: 'read',
      reads: [{ readId: 'a1', start: T(2026, 0, 1), finish: T(2026, 0, 11), status: 'read', rating: 4.5 },
              { readId: 'a2', start: T(2026, 5, 1), finish: T(2026, 5, 3, 12), status: 'read', rating: 0 }] },
    { id: 'B', title: 'B', authors: ['Amy'], pageCount: 500, tags: ['sf'], status: 'dnf',
      reads: [{ readId: 'b1', start: T(2026, 2, 1), finish: T(2026, 2, 2), status: 'dnf', rating: 2 }] },
    { id: 'C', title: 'C', authors: ['Bo'], pageCount: 100, status: 'read',
      reads: [{ readId: 'c1', start: 0, finish: T(2026, 5, 20), status: 'read', rating: 3 }] }
  ];
  const st = C.stats(books, [], {}, null);
  assert.equal(st.booksFinished, 3);
  assert.deepEqual(st.byFormat, { kindle: { books: 2, pages: 0, ms: 0 }, paperback: { books: 1, pages: 0, ms: 0 } });
  assert.deepEqual(st.byTag, { sf: 2, classic: 2 });
  assert.deepEqual(st.byAuthor, { Zed: 2, Amy: 2, Bo: 1 });
  assert.deepEqual(st.ratings, { '4.5': 1, '3': 1 });
  assert.deepEqual(st.booksPerMonth, [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0]);
  assert.equal(st.avgDaysPerBook, (10 + 3) / 2);   // ceil(2.5 days) = 3; C has no start
  assert.deepEqual(st.records.longestBook, { bookId: 'A', pageCount: 300 });
  assert.deepEqual(st.records.fastestFinish, { bookId: 'A', ms: 2.5 * DAY });
  assert.deepEqual(st.records.topAuthor, { author: 'Amy', n: 2 });   // tie with Zed → alphabetical
  const dec = C.stats(books, [], {}, { from: T(2026, 5, 15) });
  assert.equal(dec.booksFinished, 1);
});

test('ruling 3: empty input gives zeros and never NaN', () => {
  const st = C.stats(null, null, null, null);
  noNaN(st);
  assert.equal(st.pagesPerHour, 0); assert.equal(st.avgSessionMs, 0); assert.equal(st.avgDaysPerBook, 0);
  assert.equal(st.booksPerMonth.length, 12); assert.equal(st.pagesPerMonth.length, 12);
  assert.equal(st.hourWeekday.length, 7); assert.equal(st.hourWeekday[0].length, 24);
  assert.deepEqual(st.records, { longestBook: null, fastestFinish: null, longestSession: null, topAuthor: null });
  const s2 = C.stats([{ id: 'A', pageCount: 100 }], [sess('s1', 'A', T(2026, 11, 2), 30 * M, 0, 30),
    sess('s2', 'A', T(2026, 11, 3), 90 * M, 30, 90)], {}, null);
  assert.equal(s2.pagesPerHour, 45); assert.equal(s2.avgSessionMs, 60 * M);
});

test('ruling 4: msPerDay uses dayEndsHour, hourWeekday and pagesPerMonth use local start', () => {
  /* 2026-12-10 is a Thursday (4). Session at 02:00 with dayEndsHour 3 → day 2026-12-09. */
  const sessions = [sess('s1', 'A', T(2026, 11, 10, 2), H, 0, 10), sess('s2', 'A', T(2026, 11, 10, 14), 30 * M, 10, 15)];
  const st = C.stats([{ id: 'A', pageCount: 100 }], sessions, { dayEndsHour: 3 }, null);
  assert.deepEqual(st.msPerDay, { '2026-12-09': H, '2026-12-10': 30 * M });
  assert.equal(st.hourWeekday[4][2], H); assert.equal(st.hourWeekday[4][14], 30 * M);
  assert.equal(st.pagesPerMonth[11], 15);
  assert.deepEqual(st.records.longestSession, { sessionId: 's1', bookId: 'A', ms: H });
});

test('ruling 6: range from-only and to-only', () => {
  const sessions = [sess('s1', 'A', T(2026, 0, 5), H, 0, 10), sess('s2', 'A', T(2026, 6, 5), H, 10, 20)];
  const books = [{ id: 'A', pageCount: 100 }];
  assert.equal(C.stats(books, sessions, {}, { from: T(2026, 3, 1) }).sessions, 1);
  assert.equal(C.stats(books, sessions, {}, { to: T(2026, 3, 1) }).sessions, 1);
  assert.equal(C.stats(books, sessions, {}, { to: T(2026, 0, 5) }).sessions, 0);   // to is exclusive
  assert.equal(C.stats(books, sessions, {}, {}).sessions, 2);
});

test('ruling 7: calendarMonth month is 0-based, honours dayEndsHour, tolerates rest array/null', () => {
  const sessions = [sess('s1', 'A', T(2027, 1, 1, 1), H, 0, 10), sess('s2', 'B', T(2027, 1, 3, 9), H, 0, 10, { needsReview: true })];
  const feb = C.calendarMonth(sessions, { dayEndsHour: 2 }, ['2027-02-28'], 2027, 1);
  assert.equal(feb.length, 28); assert.equal(feb[0].key, '2027-02-01'); assert.equal(feb[27].rest, true);
  assert.deepEqual(feb[0].bookIds, []);          // 01:00 Feb 1 belongs to Jan 31 with dayEndsHour 2
  assert.deepEqual(feb[2].bookIds, []); assert.equal(feb[2].ms, 0);   // needsReview ignored
  const jan = C.calendarMonth(sessions, { dayEndsHour: 2 }, null, 2027, 0);
  assert.deepEqual(jan[30].bookIds, ['A']); assert.equal(jan[30].rest, false);
});

test('ruling 8: pickNext uses rnd index clamped, defaults to Math.random', () => {
  const books = [{ id: 'W1', status: 'want' }, { id: 'W2', status: 'want' }, { id: 'W3', status: 'want' }];
  assert.equal(C.pickNext(books, {}, () => 0.5).id, 'W2');
  assert.equal(C.pickNext(books, {}, () => 1).id, 'W3');
  assert.ok(['W1', 'W2', 'W3'].includes(C.pickNext(books, null).id));
});

test('ruling 9: dailyHighlights skips empty and same-day notes, honours n and dayEndsHour, returns normalized', () => {
  const notes = [
    { id: 'e', bookId: 'A', text: '   ', createdAt: T(2026, 10, 1) },
    { id: 'today', bookId: 'A', text: 'today', createdAt: T(2026, 11, 10, 12) },
    { id: 'late', bookId: 'A', text: 'late night', createdAt: T(2026, 11, 10, 1) },
    { id: 'old', bookId: 'A', text: 'old', createdAt: T(2026, 11, 1) }
  ];
  assert.deepEqual(C.dailyHighlights(notes, '2026-12-10').map((n) => n.id), ['old']);
  assert.deepEqual(C.dailyHighlights(notes, '2026-12-10', 3, 2).map((n) => n.id).sort(), ['late', 'old']);
  assert.equal(C.dailyHighlights(NOTES, '2026-12-10', 5).length, 5);
  assert.equal(C.dailyHighlights(notes, '2026-12-10')[0].type, 'note');
  assert.deepEqual(C.dailyHighlights(null, '2026-12-10'), []);
});

test('ruling 10: exportJSON shape and importJSON validation', () => {
  const o = JSON.parse(C.exportJSON({ books: [{ id: 'X' }] }, 12345));
  assert.equal(o.app, 'booknook'); assert.equal(o.version, 1); assert.equal(o.exportedAt, 12345);
  assert.deepEqual(o.sessions, []); assert.deepEqual(o.openSessions, []); assert.deepEqual(o.notes, []);
  assert.equal(o.settings.dailyGoalMin, 20);
  assert.ok(C.exportJSON({}, 1).indexOf('\n') < 0);
  assert.throws(() => C.importJSON('not json'), /Not a Book Nook backup/);
  assert.throws(() => C.importJSON('{"app":"booknook","version":2}'), /Not a Book Nook backup/);
  const imp = C.importJSON('{"app":"booknook","version":1,"books":[{"id":"X","status":"bogus"}]}');
  assert.equal(imp.books[0].status, 'want'); assert.deepEqual(imp.sessions, []); assert.equal(imp.settings.dayEndsHour, 0);
});

test('ruling 11: CSV columns for sessions and notes; unknown kind throws', () => {
  const b = C.exportCSV('books', STATE).split('\r\n');
  assert.equal(b[2], 'B,Plain,,want,,200,true,,,,,,,,');
  assert.ok(b[1].startsWith('A,"He said'));
  const s = C.exportCSV('sessions', STATE).split('\r\n');
  assert.equal(s[0], 'id,bookId,start,end,durationMs,fromPos,toPos,unit,source,needsReview');
  assert.equal(s[1], 's1,A,2026-12-02T10:00:00.000Z,2026-12-02T11:00:00.000Z,3600000,0,100,page,timer,false');
  const n = C.exportCSV('notes', STATE).split('\r\n');
  assert.equal(n[0], 'id,bookId,type,text,createdAt,position,tags,color,comment');
  assert.equal(n[1], 'n1,A,quote,"a, b",2026-12-03T00:00:00.000Z,,,,');
  assert.equal(C.exportCSV('books', {}), 'id,title,authors,status,formats,pageCount,owned,tags,collections,rating,spice,spice_before,review,started,finished');
  assert.throws(() => C.exportCSV('pets', STATE), /Unknown export kind/);
});

test('ruling 11: books CSV uses latest read and joins arrays with "; "', () => {
  const row = C.exportCSV('books', STATE).split('\r\n').slice(1).join('\r\n');
  assert.ok(row.indexOf(',Author One; Author Two,read,paperback; kindle,300,true,fiction,,4.5,,,,2026-12-01T00:00:00.000Z,2026-12-05T00:00:00.000Z') >= 0);
});

test('ruling 12: pruneBackups edge cases', () => {
  const keys = ['2026-12-03', 5, '2026-12-01', '2026-12-02', '2026-12-01', null];
  assert.deepEqual(C.pruneBackups(keys, 1), ['2026-12-01', '2026-12-02']);
  assert.deepEqual(C.pruneBackups(keys, 0), ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.deepEqual(C.pruneBackups(keys, 10), []);
  assert.deepEqual(C.pruneBackups(null, 2), []);
  assert.deepEqual(keys, ['2026-12-03', 5, '2026-12-01', '2026-12-02', '2026-12-01', null]);
});

test('stats never mutates its inputs', () => {
  const books = [{ id: 'A', pageCount: 100, reads: [{ readId: 'a', start: 1, finish: T(2026, 1, 1), status: 'read' }] }];
  const sessions = [sess('s1', 'A', T(2026, 11, 2), H, 0, 10)];
  const snap = JSON.stringify([books, sessions]);
  C.stats(books, sessions, {}, null); C.calendarMonth(sessions, {}, null, 2026, 11);
  assert.equal(JSON.stringify([books, sessions]), snap);
});

test('a "__proto__" tag or author is ignored, not written to the prototype', () => {
  const books = [{ id: 'A', authors: ['__proto__'], tags: ['__proto__', 'x'], reads: [{ readId: 'a', finish: T(2026, 1, 1), status: 'read' }] }];
  const st = C.stats(books, [], {}, null);
  assert.deepEqual(Object.keys(st.byTag), ['x']); assert.deepEqual(Object.keys(st.byAuthor), []);
  assert.equal(st.records.topAuthor, null);
});

// --- Fix round 1 ---
test('fix1: import drops junk entries, empty ids and duplicate ids', () => {
  const back = C.importJSON('{"app":"booknook","books":[null,1,"x",[],{"id":""},{"id":"A","title":"first"},{"id":"A","title":"second"}],' +
    '"sessions":[null,{"id":"s1","bookId":"A"},{"id":"s1","bookId":"B"},{"bookId":"A"}],' +
    '"notes":[[],{"id":"n1","text":"t"},{"id":"n1","text":"dup"}],' +
    '"openSessions":[null,[],{"start":5},{"bookId":"A","start":10},{"bookId":"A","start":20}]}');
  assert.deepEqual(back.books.map((b) => b.title), ['first']);
  assert.deepEqual(back.sessions.map((s) => s.bookId), ['A']);
  assert.deepEqual(back.notes.map((n) => n.text), ['t']);
  assert.deepEqual(back.openSessions.map((o) => o.start), [10]);
  const exp = JSON.parse(C.exportJSON({ books: [null, { id: 'A' }, { id: 'A' }], notes: [[]] }, 1));
  assert.equal(exp.books.length, 1); assert.equal(exp.notes.length, 0);
  assert.equal(C.importJSON('{"app":"booknook","books":[null,1,"x"],"notes":[[]]}').books.length, 0);
});

test('fix2: import rejects a backup with no data arrays, top-level arrays and non-numeric versions', () => {
  assert.throws(() => C.importJSON('{"app":"booknook"}'), /Not a Book Nook backup/);
  assert.throws(() => C.importJSON('{"app":"booknook","books":{}}'), /Not a Book Nook backup/);
  assert.throws(() => C.importJSON('[]'), /Not a Book Nook backup/);
  assert.throws(() => C.importJSON('{"app":"booknook","version":"99","books":[]}'), /Not a Book Nook backup/);
  assert.throws(() => C.importJSON('{"app":"booknook","version":null,"books":[]}'), /Not a Book Nook backup/);
  assert.deepEqual(C.importJSON('{"app":"booknook","notes":[]}').books, []);
  assert.equal(C.importJSON('{"app":"booknook","version":1,"sessions":[]}').sessions.length, 0);
});

test('fix3: an undated finished read counts all-time only, without months/records', () => {
  const books = [{ id: 'U', authors: ['Ann'], pageCount: 900, formats: ['hardcover'], tags: ['t'],
    reads: [{ readId: 'u1', start: T(2026, 0, 1), finish: 0, status: 'read', rating: 4 }] }];
  const all = C.stats(books, [], {}, null);
  assert.equal(all.booksFinished, 1);
  assert.deepEqual(all.byFormat, { hardcover: { books: 1, pages: 0, ms: 0 } });
  assert.deepEqual(all.byTag, { t: 1 }); assert.deepEqual(all.byAuthor, { Ann: 1 }); assert.deepEqual(all.ratings, { '4': 1 });
  assert.deepEqual(all.booksPerMonth, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(all.avgDaysPerBook, 0);
  assert.equal(all.records.longestBook, null); assert.equal(all.records.fastestFinish, null);
  assert.deepEqual(all.records.topAuthor, { author: 'Ann', n: 1 });
  assert.equal(C.stats(books, [], {}, {}).booksFinished, 1);
  assert.equal(C.stats(books, [], {}, { from: 0 }).booksFinished, 0);
  assert.equal(C.stats(books, [], {}, { to: T(2030, 0, 1) }).booksFinished, 0);
});
