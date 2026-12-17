const { loadCore } = require('./load-core');
const { test } = require('node:test'); const assert = require('node:assert/strict');
const C = loadCore();

// Made-up books only. Core runs in a vm context, so round-trip through JSON
// before deep compares to avoid cross-realm prototype mismatches.
const plain = (x) => JSON.parse(JSON.stringify(x));
const T = (y, m, d, h, min) => new Date(y, m, d, h === undefined ? 12 : h, min || 0).getTime();   // local time
const rd = (readId, start, finish, rating, status) => ({ readId, start, finish, rating: rating || 0, status: status || 'read' });
const book = (id, title, reads, extra) =>
  Object.assign({ id, title, authors: ['A. Writer'], status: 'read', pageCount: 300, formats: ['paperback'], tags: [], reads }, extra || {});
const ses = (id, bookId, start, min, extra) => Object.assign({
  id, bookId, start, end: start + min * 60000, durationMs: min * 60000, fromPos: 0, toPos: 30, unit: 'page', source: 'timer'
}, extra || {});
const fin = (s) => plain(s.finished.map((e) => e.bookId));

// ---- normalizeSettings.recapSeen ----
test('normalizeSettings: recapSeen keeps only 4-digit year keys set to exactly true', () => {
  const st = C.normalizeSettings({ recapSeen: { '2026': true, '26': true, '2025': 'yes', x: true, '2024': 1 } });
  assert.deepEqual(plain(st.recapSeen), { '2026': true });
  assert.deepEqual(plain(C.normalizeSettings({}).recapSeen), {});
  assert.deepEqual(plain(C.normalizeSettings({ recapSeen: 'nope' }).recapSeen), {});
  assert.deepEqual(plain(C.normalizeSettings({ recapSeen: [true] }).recapSeen), {});
});

// ---- yearRange ----
test('yearRange: local Jan 1 00:00 to next local Jan 1 00:00', () => {
  assert.deepEqual(plain(C.yearRange(2026)), { from: new Date(2026, 0, 1).getTime(), to: new Date(2027, 0, 1).getTime() });
});

// ---- yearInBooks: finished reads ----
test('yearInBooks: a re-read in the same year counts twice; a re-read in another year counts only there', () => {
  const books = [book('m', 'Moon Test', [
    rd('r1', T(2026, 2, 1), T(2026, 2, 10), 4), rd('r2', T(2026, 8, 1), T(2026, 8, 2), 5), rd('r3', T(2025, 5, 1), T(2025, 5, 3), 3)
  ])];
  const y26 = C.yearInBooks(books, [], [], {}, 2026);
  assert.equal(y26.year, 2026);
  assert.equal(y26.booksFinished, 2);
  assert.deepEqual(fin(y26), ['m', 'm']);
  assert.deepEqual(plain(y26.finished), [
    { bookId: 'm', start: T(2026, 2, 1), finish: T(2026, 2, 10), rating: 4 },
    { bookId: 'm', start: T(2026, 8, 1), finish: T(2026, 8, 2), rating: 5 }
  ]);
  assert.equal(y26.booksFinished, C.stats(books, [], {}, C.yearRange(2026)).booksFinished);
  const y25 = C.yearInBooks(books, [], [], {}, 2025);
  assert.equal(y25.booksFinished, 1);
  assert.equal(y25.finished[0].rating, 3);
  assert.equal(C.yearInBooks(books, [], [], {}, 2024).booksFinished, 0);
});

test('yearInBooks: only dated reads with status read inside the year; edges are [Jan 1, next Jan 1)', () => {
  const books = [
    book('a', 'Edge Start', [rd('r', 0, T(2026, 0, 1, 0))]),
    book('b', 'Edge End', [rd('r', 0, T(2027, 0, 1, 0))]),
    book('c', 'Last Minute', [rd('r', 0, T(2026, 11, 31, 23, 59))]),
    book('d', 'Undated', [rd('r', 0, 0)]),
    book('e', 'Gave Up', [rd('r', 0, T(2026, 4, 1), 0, 'dnf')]),
    book('f', 'Still Going', [rd('r', T(2026, 4, 1), 0, 0, 'reading')])
  ];
  const s = C.yearInBooks(books, [], [], {}, 2026);
  assert.deepEqual(fin(s), ['a', 'c']);
});

test('yearInBooks: finished sorted by finish, ties by title then id; byMonth buckets', () => {
  const same = T(2026, 4, 5);
  const books = [
    book('z', 'Zed Test', [rd('r', 0, T(2026, 0, 20))]),
    book('b2', 'beta Test', [rd('r', 0, same)]),
    book('a1', 'Alpha Test', [rd('r', 0, same)]),
    book('s2', 'Same Test', [rd('r', 0, same)]),
    book('s1', 'Same Test', [rd('r', 0, same)]),
    book('k', 'Kite Test', [rd('r', 0, T(2026, 11, 30))]),
    book('j', 'Jar Test', [rd('r', 0, T(2026, 0, 2))])
  ];
  const s = C.yearInBooks(books, [], [], {}, 2026);
  assert.deepEqual(fin(s), ['j', 'z', 'a1', 'b2', 's1', 's2', 'k']);
  assert.equal(s.byMonth.length, 12);
  assert.deepEqual(plain(s.byMonth.map((m) => m.map((e) => e.bookId))),
    [['j', 'z'], [], [], [], ['a1', 'b2', 's1', 's2'], [], [], [], [], [], [], ['k']]);
  assert.equal(s.first.bookId, 'j');
  assert.equal(s.last.bookId, 'k');
});

// ---- yearInBooks: stats passthrough ----
test('yearInBooks: pages, time, sessions, formats, tags, authors and records come from stats over the year', () => {
  const books = [
    book('m', 'Moon Test', [rd('r', T(2026, 1, 1), T(2026, 1, 20), 4)], { tags: ['cosy', 'fantasy'], formats: ['kindle'] }),
    book('p', 'Pine Test', [rd('r', T(2026, 3, 1), T(2026, 3, 9))], { authors: ['B. Author'], unit: 'percent', tags: ['fantasy'] })
  ];
  const sessions = [
    ses('s1', 'm', T(2026, 1, 2), 30), ses('s2', 'm', T(2025, 11, 30), 45),
    ses('s3', 'p', T(2026, 3, 2), 60, { unit: 'percent', fromPos: 0, toPos: 10 }), ses('t', 'm', T(2026, 1, 3), 0, { source: 'tick' })
  ];
  const s = C.yearInBooks(books, sessions, [], {}, 2026);
  const st = C.stats(books, sessions, {}, C.yearRange(2026));
  assert.equal(s.pages, st.pages);
  assert.equal(s.ms, st.ms);
  assert.equal(s.ms, 90 * 60000);
  assert.equal(s.sessions, 2);
  assert.deepEqual(plain(s.byFormat), plain(st.byFormat));
  assert.deepEqual(plain(s.byTag), { cosy: 1, fantasy: 2 });
  assert.deepEqual(plain(s.byAuthor), plain(st.byAuthor));
  assert.deepEqual(plain(s.records), plain(st.records));
  assert.equal(s.pagesApprox, true);
  assert.equal(C.yearInBooks(books, sessions.filter((x) => x.id !== 's3'), [], {}, 2026).pagesApprox, false);
});

// ---- yearInBooks: days read / best run ----
test('yearInBooks: 1 am on Jan 1 with day ending at 3 am belongs to Dec 31 of the year before', () => {
  const sessions = [ses('a', 'm', T(2026, 11, 29), 20), ses('b', 'm', T(2026, 11, 30), 20), ses('c', 'm', T(2027, 0, 1, 1), 20)];
  const late = { dayEndsHour: 3 };
  const y26 = C.yearInBooks([], sessions, [], late, 2026), y27 = C.yearInBooks([], sessions, [], late, 2027);
  assert.equal(y26.daysRead, 3); assert.equal(y26.bestRun, 3);
  assert.equal(y27.daysRead, 0); assert.equal(y27.bestRun, 0);
  const mid = C.yearInBooks([], sessions, [], {}, 2026), mid27 = C.yearInBooks([], sessions, [], {}, 2027);
  assert.equal(mid.daysRead, 2); assert.equal(mid.bestRun, 2);
  assert.equal(mid27.daysRead, 1); assert.equal(mid27.bestRun, 1);
});

test('yearInBooks: days read counts ticks, skips needsReview, one per day; best run has no rest-day bridging', () => {
  const sessions = [
    ses('a', 'm', T(2026, 2, 1, 9), 20), ses('a2', 'm', T(2026, 2, 1, 20), 20), ses('b', 'm', T(2026, 2, 2), 0, { source: 'tick' }),
    ses('d', 'm', T(2026, 2, 4), 20), ses('e', 'm', T(2026, 2, 5), 20), ses('f', 'm', T(2026, 2, 6), 20),
    ses('g', 'm', T(2026, 2, 7), 20, { needsReview: true })
  ];
  const s = C.yearInBooks([], sessions, [], {}, 2026);
  assert.equal(s.daysRead, 5);
  assert.equal(s.bestRun, 3);
});

test('yearInBooks: a run never reaches across the year boundary', () => {
  const sessions = [ses('a', 'm', T(2025, 11, 30), 20), ses('b', 'm', T(2025, 11, 31), 20), ses('c', 'm', T(2026, 0, 1), 20), ses('d', 'm', T(2026, 0, 2), 20)];
  const s = C.yearInBooks([], sessions, [], {}, 2026);
  assert.equal(s.daysRead, 2); assert.equal(s.bestRun, 2);
  assert.equal(C.yearInBooks([], sessions, [], {}, 2025).bestRun, 2);
});

// ---- yearInBooks: favourites, busiest month, tags, goal, notes ----
test('yearInBooks: favourites are rated reads, best read per book, rating desc then finish desc, up to 5', () => {
  const books = [
    book('a', 'Ash Test', [rd('r1', 0, T(2026, 0, 5), 3), rd('r2', 0, T(2026, 5, 5), 5)]),
    book('b', 'Birch Test', [rd('r', 0, T(2026, 1, 5), 5)]),
    book('c', 'Cedar Test', [rd('r', 0, T(2026, 2, 5), 4.5)]),
    book('d', 'Dune Test', [rd('r', 0, T(2026, 3, 5), 0)]),
    book('e', 'Elm Test', [rd('r', 0, T(2026, 4, 5), 2)]),
    book('f', 'Fir Test', [rd('r', 0, T(2026, 6, 5), 4)]),
    book('g', 'Gum Test', [rd('r', 0, T(2026, 7, 5), 1)])
  ];
  const s = C.yearInBooks(books, [], [], {}, 2026);
  assert.deepEqual(plain(s.favourites.map((e) => [e.bookId, e.rating])), [['a', 5], ['b', 5], ['c', 4.5], ['f', 4], ['e', 2]]);
  assert.equal(s.favourites[0].finish, T(2026, 5, 5));
  assert.deepEqual(plain(C.yearInBooks([book('d', 'Dune Test', [rd('r', 0, T(2026, 3, 5), 0)])], [], [], {}, 2026).favourites), []);
});

test('yearInBooks: busiest month ties go to the earliest and are flagged; null with nothing finished', () => {
  const books = [
    book('a', 'A Test', [rd('r', 0, T(2026, 9, 1))]), book('b', 'B Test', [rd('r', 0, T(2026, 9, 2))]),
    book('c', 'C Test', [rd('r', 0, T(2026, 2, 1))]), book('d', 'D Test', [rd('r', 0, T(2026, 2, 2))]),
    book('e', 'E Test', [rd('r', 0, T(2026, 5, 2))])
  ];
  assert.deepEqual(plain(C.yearInBooks(books, [], [], {}, 2026).busiestMonth), { month: 2, n: 2, tied: true });
  assert.deepEqual(plain(C.yearInBooks(books.slice(1), [], [], {}, 2026).busiestMonth), { month: 2, n: 2, tied: false });
  assert.equal(C.yearInBooks(books, [], [], {}, 2020).busiestMonth, null);
});

test('yearInBooks: top tags up to 3 by count desc then name; top author from records', () => {
  const books = [
    book('a', 'A Test', [rd('r', 0, T(2026, 1, 1))], { tags: ['romance', 'cosy', 'fae', 'zeta'], authors: ['B. Author'] }),
    book('b', 'B Test', [rd('r', 0, T(2026, 1, 2))], { tags: ['romance', 'fae', 'zeta'], authors: ['B. Author'] }),
    book('c', 'C Test', [rd('r', 0, T(2026, 1, 3))], { tags: ['romance', 'cosy'] })
  ];
  const s = C.yearInBooks(books, [], [], {}, 2026);
  assert.deepEqual(plain(s.topTags), [{ name: 'romance', n: 3 }, { name: 'cosy', n: 2 }, { name: 'fae', n: 2 }]);
  assert.deepEqual(plain(s.topAuthor), { author: 'B. Author', n: 2 });
  const none = C.yearInBooks(books, [], [], {}, 2020);
  assert.deepEqual(plain(none.topTags), []);
  assert.equal(none.topAuthor, null);
});

test('yearInBooks: goal from yearlyGoals, null when unset', () => {
  assert.equal(C.yearInBooks([], [], [], { yearlyGoals: { '2026': 40 } }, 2026).goal, 40);
  assert.equal(C.yearInBooks([], [], [], { yearlyGoals: { '2025': 40 } }, 2026).goal, null);
  assert.equal(C.yearInBooks([], [], [], { yearlyGoals: { '2026': 0 } }, 2026).goal, null);
  assert.equal(C.yearInBooks([], [], [], {}, 2026).goal, null);
});

test('yearInBooks: notes counts notes created in the year', () => {
  const notes = [
    { id: 'n1', bookId: 'm', text: 'one', createdAt: T(2026, 0, 1, 0) }, { id: 'n2', bookId: 'm', text: 'two', createdAt: T(2026, 6, 1) },
    { id: 'n3', bookId: 'm', text: 'three', createdAt: T(2027, 0, 1, 0) }, { id: 'n4', bookId: 'm', text: 'four', createdAt: 0 }
  ];
  assert.equal(C.yearInBooks([], [], notes, {}, 2026).notes, 2);
  assert.equal(C.yearInBooks([], [], undefined, {}, 2026).notes, 0);
});

test('yearInBooks: a year with sessions but no finished books', () => {
  const books = [book('m', 'Moon Test', [rd('r', T(2026, 3, 1), 0, 0, 'reading')], { status: 'reading' })];
  const s = C.yearInBooks(books, [ses('a', 'm', T(2026, 3, 2), 40)], [], {}, 2026);
  assert.equal(s.booksFinished, 0);
  assert.deepEqual(plain(s.finished), []);
  assert.equal(s.first, null); assert.equal(s.last, null);
  assert.equal(s.busiestMonth, null);
  assert.deepEqual(plain(s.favourites), []);
  assert.equal(s.daysRead, 1); assert.equal(s.ms, 40 * 60000);
  assert.equal(C.recapDue(books, {}, T(2026, 11, 28)), null);
});

test('yearInBooks: never mutates its inputs', () => {
  const books = [book('m', 'Moon Test', [rd('r1', 0, T(2026, 2, 10), 4), rd('r2', 0, T(2026, 1, 10), 5)], { tags: ['b', 'a'] })];
  const sessions = [ses('a', 'm', T(2026, 3, 2), 40)];
  const notes = [{ id: 'n', bookId: 'm', text: 'x', createdAt: T(2026, 1, 1) }];
  const settings = { dayEndsHour: 2, yearlyGoals: { '2026': 10 }, recapSeen: { '2025': true } };
  const before = JSON.stringify([books, sessions, notes, settings]);
  C.yearInBooks(books, sessions, notes, settings, 2026);
  C.statYears(books, sessions, settings, T(2026, 5, 1));
  C.recapDue(books, settings, T(2026, 11, 27));
  assert.equal(JSON.stringify([books, sessions, notes, settings]), before);
});

// ---- statYears ----
test('statYears: always includes the current year, even with no data', () => {
  assert.deepEqual(plain(C.statYears([], [], {}, T(2026, 5, 1))), [2026]);
});

test('statYears: descending years with dated finished reads or counted non-tick sessions (by day key)', () => {
  const books = [
    book('a', 'A Test', [rd('r1', 0, T(2023, 4, 1)), rd('r2', 0, 0), rd('r3', 0, T(2019, 4, 1), 0, 'dnf')]),
    book('b', 'B Test', [rd('r', 0, T(2023, 7, 1))])
  ];
  const sessions = [
    ses('s1', 'a', T(2021, 0, 1, 1), 20),                    // day key 2020-12-31 with day ending at 3 am
    ses('s2', 'a', T(2018, 3, 1), 0, { source: 'tick' }),     // ticks alone do not add a year
    ses('s3', 'a', T(2017, 3, 1), 30, { needsReview: true }), // not counted
    ses('s4', 'a', T(2024, 3, 1), 30)
  ];
  assert.deepEqual(plain(C.statYears(books, sessions, { dayEndsHour: 3 }, T(2026, 5, 1))), [2026, 2024, 2023, 2020]);
  assert.deepEqual(plain(C.statYears(books, sessions, {}, T(2026, 5, 1))), [2026, 2024, 2023, 2021]);
});

// ---- recapYear ----
test('recapYear: Dec 26-31 -> that year, Jan 1-15 -> the year before, otherwise null', () => {
  assert.equal(C.recapYear(T(2026, 11, 25, 23, 59)), null);
  assert.equal(C.recapYear(T(2026, 11, 26, 0)), 2026);
  assert.equal(C.recapYear(T(2026, 11, 31, 23, 59)), 2026);
  assert.equal(C.recapYear(T(2027, 0, 1, 0)), 2026);
  assert.equal(C.recapYear(T(2027, 0, 15, 23, 59)), 2026);
  assert.equal(C.recapYear(T(2027, 0, 16, 0)), null);
  assert.equal(C.recapYear(T(2026, 5, 15)), null);
});

// ---- recapDue ----
test('recapDue: the recap year when it has a finished book and has not been seen', () => {
  const books = [book('m', 'Moon Test', [rd('r', 0, T(2026, 4, 1))])];
  assert.equal(C.recapDue(books, {}, T(2026, 11, 25)), null);
  assert.equal(C.recapDue(books, {}, T(2026, 11, 26)), 2026);
  assert.equal(C.recapDue(books, {}, T(2027, 0, 15)), 2026);
  assert.equal(C.recapDue(books, {}, T(2027, 0, 16)), null);
  assert.equal(C.recapDue(books, { recapSeen: { '2026': true } }, T(2026, 11, 28)), null);
  assert.equal(C.recapDue(books, { recapSeen: { '2025': true } }, T(2026, 11, 28)), 2026);
  assert.equal(C.recapDue(books, { recapSeen: { '2026': 'yes' } }, T(2026, 11, 28)), 2026);
  assert.equal(C.recapDue(books, {}, T(2027, 11, 28)), null);            // nothing finished in 2027
  assert.equal(C.recapDue([book('u', 'Undated', [rd('r', 0, 0)])], {}, T(2026, 11, 28)), null);
});

test('statYears: a year after now (bad date) is left out', () => {
  const books = [book('a', 'A Test', [rd('r1', 0, T(2031, 4, 1)), rd('r2', 0, T(2025, 4, 1))])];
  const sessions = [ses('s1', 'a', T(2099, 3, 1), 30), ses('s2', 'a', T(2026, 3, 1), 30)];
  assert.deepEqual(plain(C.statYears(books, sessions, {}, T(2026, 5, 1))), [2026, 2025]);
});
