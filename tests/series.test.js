const { loadCore } = require('./load-core');
const { test } = require('node:test'); const assert = require('node:assert/strict');
const C = loadCore();

// Made-up books only. Core runs in a vm context, so round-trip through JSON
// before deep compares to avoid cross-realm prototype mismatches.
const plain = (x) => JSON.parse(JSON.stringify(x));
const ids = (list) => plain(list.map((b) => b.id));
const bk = (id, title, series, seriesNumber, status, authors) =>
  ({ id, title, series, seriesNumber: seriesNumber === undefined ? null : seriesNumber, status: status || 'want', authors: authors || ['A. Writer'] });

// ---- seriesKey ----
test('seriesKey: trimmed and lowercased', () => {
  assert.equal(C.seriesKey('  Moon Court '), 'moon court');
  assert.equal(C.seriesKey(undefined), '');
});

// ---- seriesBooks ----
test('seriesBooks: numbered ascending (decimals between), then unnumbered by title', () => {
  const books = [
    bk('m3', 'Third', 'Moon Court', 3), bk('m1', 'First', ' moon court', 1), bk('m25', 'Novella', 'MOON COURT ', 2.5),
    bk('m2', 'Second', 'Moon Court', 2), bk('mz', 'zeta extra', 'Moon Court', null), bk('ma', 'Alpha extra', 'Moon Court', null),
    bk('g1', 'Other', 'Glass Tide', 1), bk('n', 'Loose', '', null)
  ];
  assert.deepEqual(ids(C.seriesBooks(books, 'Moon Court')), ['m1', 'm2', 'm25', 'm3', 'ma', 'mz']);
  assert.deepEqual(ids(C.seriesBooks(books, '  moon COURT')), ['m1', 'm2', 'm25', 'm3', 'ma', 'mz']);
  assert.deepEqual(ids(C.seriesBooks(books, '')), []);
});
test('seriesBooks: same title unnumbered ties break by id', () => {
  const books = [bk('b', 'Same', 'Glass Tide'), bk('a', 'same', 'Glass Tide')];
  assert.deepEqual(ids(C.seriesBooks(books, 'Glass Tide')), ['a', 'b']);
});

// ---- seriesSummary ----
const MOON = (reads) => [1, 2, 2.5, 3].map((n) => bk('m' + n, 'Moon ' + n, 'Moon Court', n, reads.indexOf(n) >= 0 ? 'read' : 'want'));
test('seriesSummary: read 1, 2, 2.5 -> next is 3 (decimal never next)', () => {
  const books = MOON([1, 2, 2.5]);
  const s = C.seriesSummary(books, 'moon court', {});
  assert.equal(s.name, 'Moon Court'); assert.equal(s.key, 'moon court');
  assert.equal(s.owned, 4); assert.equal(s.read, 3); assert.equal(s.total, null);
  assert.equal(s.next.number, 3); assert.equal(s.next.book.id, 'm3');
  assert.deepEqual(ids(s.books), ['m1', 'm2', 'm2.5', 'm3']);
});
test('seriesSummary: read out of order (1 and 3) -> next 4, not owned', () => {
  const books = [1, 2, 3].map((n) => bk('m' + n, 'Moon ' + n, 'Moon Court', n, n === 2 ? 'want' : 'read'));
  const s = C.seriesSummary(books, 'Moon Court', {});
  assert.deepEqual(plain(s.next), { number: 4, book: null });
});
test('seriesSummary: a duplicate number with one copy read still counts as read', () => {
  const books = [bk('a', 'A', 'Moon Court', 1, 'read'), bk('b', 'B', 'Moon Court', 2, 'want'), bk('c', 'C', 'Moon Court', 2, 'read')];
  // Highest whole read = 2 -> next 3.
  assert.equal(C.seriesSummary(books, 'Moon Court', {}).next.number, 3);
});
test('seriesSummary: total reached -> next is null', () => {
  const books = [1, 2, 3].map((n) => bk('m' + n, 'Moon ' + n, 'Moon Court', n, 'read'));
  const s = C.seriesSummary(books, 'Moon Court', { 'moon court': { total: 3 } });
  assert.equal(s.total, 3); assert.equal(s.next, null);
  assert.equal(C.seriesSummary(books, 'Moon Court', { 'moon court': { total: 4 } }).next.number, 4);
});
test('seriesSummary: no numbered books -> next null; nothing read -> next 1', () => {
  const loose = [bk('x', 'X', 'Glass Tide', null, 'read'), bk('y', 'Y', 'Glass Tide', null)];
  assert.equal(C.seriesSummary(loose, 'Glass Tide', {}).next, null);
  const fresh = [bk('a', 'A', 'Glass Tide', 2), bk('b', 'B', 'Glass Tide', 1), bk('c', 'C', 'Glass Tide', null)];
  const s = C.seriesSummary(fresh, 'Glass Tide', undefined);
  assert.equal(s.read, 0); assert.equal(s.next.number, 1); assert.equal(s.next.book.id, 'b');
});
test('seriesSummary: name is the first spelling seen', () => {
  const books = [bk('a', 'A', 'moon court', 2), bk('b', 'B', 'Moon Court', 1)];
  assert.equal(C.seriesSummary(books, 'MOON COURT', {}).name, 'moon court');
});

// ---- normalizeSettings.seriesInfo ----
test('normalizeSettings: seriesInfo keeps only whole totals 1..999 with a key', () => {
  const st = C.normalizeSettings({ seriesInfo: { 'moon court': { total: 7 }, '': { total: 2 }, x: { total: 0 }, y: { total: 2.5 }, z: 'bad', w: { total: 1000 } } });
  assert.deepEqual(plain(st.seriesInfo), { 'moon court': { total: 7 } });
  assert.deepEqual(plain(C.normalizeSettings({}).seriesInfo), {});
  assert.deepEqual(plain(C.normalizeSettings({ seriesInfo: 'nope' }).seriesInfo), {});
});

// ---- seriesList ----
test('seriesList: one summary per series, blank skipped, sorted by name', () => {
  const books = [bk('a', 'A', 'moon court', 1), bk('b', 'B', 'Glass Tide', 1, 'read'), bk('c', 'C', ' Moon Court', 2), bk('d', 'D', '  ')];
  const list = C.seriesList(books, { 'glass tide': { total: 2 } });
  assert.deepEqual(plain(list.map((s) => s.name)), ['Glass Tide', 'moon court']);
  assert.equal(list[0].total, 2); assert.equal(list[0].next.number, 2);
  assert.equal(list[1].owned, 2);
});

// ---- seriesSuggestions ----
test('seriesSuggestions: contains match, starts-with first, exact excluded, empty -> []', () => {
  const names = ['The Moonlit Sea', 'Glass Tide', 'Moon Court'];
  assert.deepEqual(plain(C.seriesSuggestions(names, 'moon')), ['Moon Court', 'The Moonlit Sea']);
  assert.deepEqual(plain(C.seriesSuggestions(names, ' moon court ')), []);
  assert.deepEqual(plain(C.seriesSuggestions(names, '')), []);
  assert.deepEqual(plain(C.seriesSuggestions(names, '   ')), []);
  assert.equal(C.seriesSuggestions(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'], 'a').length, 6);
  assert.equal(C.seriesSuggestions(['a1', 'a2', 'a3'], 'a', 2).length, 2);
});

// ---- seriesRenamePlan ----
test('seriesRenamePlan: renames, merges into existing spelling, leaves others out', () => {
  const books = [bk('a', 'A', 'Moon Court', 1), bk('b', 'B', 'moon court ', 2), bk('c', 'C', 'Glass Tide', 1), bk('d', 'D', 'Star Road', 1), bk('e', 'E', '', null)];
  assert.deepEqual(plain(C.seriesRenamePlan(books, { 'moon court': 'Moon Courts' })), { a: 'Moon Courts', b: 'Moon Courts' });
  // Merge: "glass tide" typed in different case -> existing spelling, numbers untouched (plan is names only).
  assert.deepEqual(plain(C.seriesRenamePlan(books, { 'moon court': 'GLASS TIDE' })), { a: 'Glass Tide', b: 'Glass Tide' });
  // Merging two selected into one: target is also being renamed, so the typed name is used.
  assert.deepEqual(plain(C.seriesRenamePlan(books, { 'moon court': 'glass tide', 'glass tide': 'glass tide' })),
    { a: 'glass tide', b: 'glass tide', c: 'glass tide' });
  // A book already spelled exactly as the new name is not written.
  assert.deepEqual(plain(C.seriesRenamePlan([bk('a', 'A', 'Moon Court', 1)], { 'moon court': 'Moon Court' })), {});
});

// ---- seriesFromTitle ----
test('seriesFromTitle: recognised patterns', () => {
  assert.deepEqual(plain(C.seriesFromTitle('Iron Wings (The Sky Saga, #2)')), { title: 'Iron Wings', series: 'The Sky Saga', number: 2 });
  assert.deepEqual(plain(C.seriesFromTitle('X (Sky Saga Book 3)')), { title: 'X', series: 'Sky Saga', number: 3 });
  assert.deepEqual(plain(C.seriesFromTitle('X (Sky Saga, book 4)')), { title: 'X', series: 'Sky Saga', number: 4 });
  assert.deepEqual(plain(C.seriesFromTitle('X (Sky Saga, Vol. 1)')), { title: 'X', series: 'Sky Saga', number: 1 });
  assert.deepEqual(plain(C.seriesFromTitle('X (Sky Saga VOLUME 5) ')), { title: 'X', series: 'Sky Saga', number: 5 });
  assert.deepEqual(plain(C.seriesFromTitle('X (Sky Saga #1.5)')), { title: 'X', series: 'Sky Saga', number: 1.5 });
  assert.deepEqual(plain(C.seriesFromTitle('X (Book 2)')), { title: 'X', series: '', number: 2 });
});
test('seriesFromTitle: non-series parentheses and plain titles -> null', () => {
  ['Old Tale (Penguin Classics)', 'Sand (Deluxe Edition)', 'No Parens', '', '(#2)', 'X (, #2)', 'X (Sky Saga #)', 'X (Sky Saga #2) extra']
    .forEach((t) => assert.equal(C.seriesFromTitle(t), null, t));
  assert.equal(C.seriesFromTitle(undefined), null);
});

// ---- seriesTitlePlan ----
test('seriesTitlePlan: only blank-series books with a named series, sorted by series then number', () => {
  const books = [
    bk('a', 'Iron Wings (The Sky Saga, #2)', ''), bk('b', 'Copper Wings (The Sky Saga, #1)', '  '),
    bk('c', 'Deep Water (Glass Tide Book 1)', ''), bk('d', 'Kept (Star Road #1)', 'Star Road', 1),
    bk('e', 'Lonely (Book 2)', ''), bk('f', 'Old Tale (Penguin Classics)', '')
  ];
  assert.deepEqual(plain(C.seriesTitlePlan(books)), [
    { id: 'c', from: 'Deep Water (Glass Tide Book 1)', title: 'Deep Water', series: 'Glass Tide', number: 1 },
    { id: 'b', from: 'Copper Wings (The Sky Saga, #1)', title: 'Copper Wings', series: 'The Sky Saga', number: 1 },
    { id: 'a', from: 'Iron Wings (The Sky Saga, #2)', title: 'Iron Wings', series: 'The Sky Saga', number: 2 }
  ]);
});

// ---- seriesCandidates ----
test('seriesCandidates: blank-series books sharing an author, excluding itself, sorted by title', () => {
  const books = [
    bk('me', 'Moon 1', 'Moon Court', 1, 'read', ['A. Writer', 'B. Pen']),
    bk('x', 'zebra', '', null, 'want', [' b. pen ']), bk('y', 'Apple', '', null, 'want', ['a. writer']),
    bk('z', 'In series', 'Glass Tide', 1, 'want', ['A. Writer']), bk('q', 'Stranger', '', null, 'want', ['C. Ink'])
  ];
  assert.deepEqual(ids(C.seriesCandidates(books, 'me')), ['y', 'x']);
  assert.deepEqual(ids(C.seriesCandidates(books, 'missing')), []);
});

// ---- seriesAddPlan ----
test('seriesAddPlan: ticked blank-series books get the series and a parsed number', () => {
  const books = [bk('me', 'Moon 1', 'Moon Court', 1), bk('a', 'A', ''), bk('b', 'B', '  '), bk('c', 'C', ''), bk('d', 'D', '')];
  const picks = [{ id: 'a', number: '2' }, { id: 'b', number: ' 2.5 ' }, { id: 'c', number: '' }, { id: 'd', number: 'abc' }];
  assert.deepEqual(plain(C.seriesAddPlan(books, ' Moon Court ', picks)), {
    a: { series: 'Moon Court', seriesNumber: 2 },
    b: { series: 'Moon Court', seriesNumber: 2.5 },
    c: { series: 'Moon Court', seriesNumber: null },
    d: { series: 'Moon Court', seriesNumber: null }
  });
});
test('seriesAddPlan: negative or non-finite numbers -> null; 0 is kept', () => {
  const books = [bk('a', 'A', ''), bk('b', 'B', ''), bk('c', 'C', ''), bk('d', 'D', '')];
  assert.deepEqual(plain(C.seriesAddPlan(books, 'Moon Court', [{ id: 'a', number: '-1' }, { id: 'b', number: 'Infinity' }, { id: 'c', number: '0' }, { id: 'd' }])), {
    a: { series: 'Moon Court', seriesNumber: null }, b: { series: 'Moon Court', seriesNumber: null },
    c: { series: 'Moon Court', seriesNumber: 0 }, d: { series: 'Moon Court', seriesNumber: null }
  });
});
test('seriesAddPlan: skips books that now have a series, unknown ids, and repeats; blank name -> {}', () => {
  const books = [bk('a', 'A', ''), bk('x', 'X', 'Glass Tide', 1)];
  const picks = [{ id: 'x', number: '2' }, { id: 'gone', number: '1' }, { id: 'a', number: '3' }, { id: 'a', number: '4' }];
  assert.deepEqual(plain(C.seriesAddPlan(books, 'Moon Court', picks)), { a: { series: 'Moon Court', seriesNumber: 3 } });
  assert.deepEqual(plain(C.seriesAddPlan(books, '   ', [{ id: 'a', number: '1' }])), {});
  assert.deepEqual(plain(C.seriesAddPlan(books, 'Moon Court', undefined)), {});
  assert.deepEqual(plain(C.seriesAddPlan(undefined, 'Moon Court', [{ id: 'a', number: '1' }])), {});
});

// ---- copyTagsPlan ----
const tg = (id, series, tags) => ({ id, title: id, series, seriesNumber: null, status: 'want', authors: ['A. Writer'], tags });
test('copyTagsPlan: appends new tags to other series books; source, unchanged and outside books absent', () => {
  const books = [
    tg('src', 'Moon Court', ['Fantasy', 'Fae']),
    tg('a', ' moon court', ['Romance']),
    tg('b', 'MOON COURT', ['fantasy', 'FAE']),          // already has both (any case) -> unchanged
    tg('c', 'Moon Court', []),
    tg('x', 'Glass Tide', []), tg('y', '', [])
  ];
  assert.deepEqual(plain(C.copyTagsPlan(books, 'Moon Court', 'src', ['Fantasy', 'Fae'])), {
    a: ['Romance', 'Fantasy', 'Fae'],
    c: ['Fantasy', 'Fae']
  });
});
test('copyTagsPlan: case-insensitive dedupe keeps existing spelling and order, appends only missing', () => {
  const books = [tg('src', 'Moon Court', ['Slow Burn', 'Fae']), tg('a', 'Moon Court', ['fae', 'Dragons'])];
  assert.deepEqual(plain(C.copyTagsPlan(books, 'moon court', 'src', ['Slow Burn', 'FAE', ' slow burn ', ''])), { a: ['fae', 'Dragons', 'Slow Burn'] });
});
test('copyTagsPlan: no tags, blank series or no other books -> {}', () => {
  const books = [tg('src', 'Moon Court', ['Fae']), tg('a', 'Moon Court', [])];
  assert.deepEqual(plain(C.copyTagsPlan(books, 'Moon Court', 'src', [])), {});
  assert.deepEqual(plain(C.copyTagsPlan(books, '  ', 'src', ['Fae'])), {});
  assert.deepEqual(plain(C.copyTagsPlan([tg('src', 'Moon Court', ['Fae'])], 'Moon Court', 'src', ['Fae'])), {});
  assert.deepEqual(plain(C.copyTagsPlan(undefined, 'Moon Court', 'src', ['Fae'])), {});
});

// ---- purity ----
test('series helpers do not mutate inputs', () => {
  const books = [bk('a', 'Iron Wings (The Sky Saga, #2)', ''), bk('b', 'B', 'Moon Court', 2, 'read'), bk('c', 'C', 'moon court', 1)];
  const info = { 'moon court': { total: 3 } }, names = ['Moon Court', 'Glass Tide'], changes = { 'moon court': 'Glass Tide' };
  const snap = JSON.stringify([books, info, names, changes]);
  C.seriesBooks(books, 'Moon Court'); C.seriesSummary(books, 'Moon Court', info); C.seriesList(books, info);
  C.seriesSuggestions(names, 'moon'); C.seriesRenamePlan(books, changes); C.seriesTitlePlan(books);
  C.seriesCandidates(books, 'b'); C.normalizeSettings({ seriesInfo: info });
  const picks = [{ id: 'a', number: '2' }], snapP = JSON.stringify(picks);
  C.seriesAddPlan(books, 'Moon Court', picks);
  assert.equal(JSON.stringify(picks), snapP);
  const tagged = [tg('s', 'Moon Court', ['Fae']), tg('t', 'moon court', ['Romance'])], tags = ['Fae'];
  const snap2 = JSON.stringify([tagged, tags]);
  C.copyTagsPlan(tagged, 'Moon Court', 's', tags);
  assert.equal(JSON.stringify([tagged, tags]), snap2);
  assert.equal(JSON.stringify([books, info, names, changes]), snap);
});

// ---- seriesSpelling (final fix 3) ----
test('seriesSpelling: first existing spelling with the same key, else the trimmed name', () => {
  const books = [bk('a', 'A', '  Moon Court '), bk('b', 'B', 'MOON COURT'), bk('c', 'C', 'Glass Tide')];
  assert.equal(C.seriesSpelling(books, ' moon court  '), 'Moon Court');
  assert.equal(C.seriesSpelling(books, 'Star Road '), 'Star Road');
  assert.equal(C.seriesSpelling(books, '   '), '');
  assert.equal(C.seriesSpelling(undefined, ' Glass tide '), 'Glass tide');
});
test('seriesSpelling: exceptId skips that book (the one being edited)', () => {
  const books = [bk('me', 'Me', 'moon court'), bk('b', 'B', 'Moon Court')];
  assert.equal(C.seriesSpelling(books, 'MOON COURT'), 'moon court');
  assert.equal(C.seriesSpelling(books, 'MOON COURT', 'me'), 'Moon Court');
  assert.equal(C.seriesSpelling([bk('me', 'Me', 'moon court')], 'Moon Court', 'me'), 'Moon Court');   // a lone book can change its case
});
test('seriesAddPlan: uses the existing spelling of the series', () => {
  const books = [bk('me', 'Moon 1', 'Moon Court', 1), bk('a', 'A', '')];
  assert.deepEqual(plain(C.seriesAddPlan(books, 'moon COURT', [{ id: 'a', number: '2' }])), { a: { series: 'Moon Court', seriesNumber: 2 } });
});
test('seriesTitlePlan: rows sharing a key share one spelling (existing, else first spotted)', () => {
  const books = [
    bk('x', 'Kept', 'The Sky Saga', 1),
    bk('a', 'Iron Wings (the sky saga, #2)', ''), bk('b', 'Copper Wings (THE SKY SAGA #3)', ''),
    bk('c', 'Deep Water (glass tide Book 1)', ''), bk('d', 'Shallows (Glass Tide Book 2)', '')
  ];
  assert.deepEqual(plain(C.seriesTitlePlan(books)).map((p) => [p.id, p.series]), [
    ['c', 'glass tide'], ['d', 'glass tide'], ['a', 'The Sky Saga'], ['b', 'The Sky Saga']
  ]);
});

// ---- seriesAddCandidates ----
test('seriesAddCandidates: union over the series, deduped, sorted by title', () => {
  const books = [
    bk('s1', 'One', 'Moon Court', 1, 'read', ['A. Writer']), bk('s2', 'Two', 'moon court', 2, 'want', ['B. Other']),
    bk('x', 'Zed', '', null, 'want', ['A. Writer', 'B. Other']), bk('y', 'Apple', '', null, 'want', ['B. Other']),
    bk('z', 'Elsewhere', 'Glass Tide', 1, 'want', ['A. Writer']), bk('w', 'Nobody', '', null, 'want', ['C. Third'])
  ];
  assert.deepEqual(ids(C.seriesAddCandidates(books, 'Moon Court')), ['y', 'x']);
});
test('seriesAddCandidates: empty name, unknown series, authorless books', () => {
  const books = [bk('s1', 'One', 'Moon Court', 1, 'read', ['A. Writer']), bk('x', 'Zed', '', null, 'want', ['A. Writer']),
    bk('n', 'No Author', 'Glass Tide', 1, 'want', [])];
  assert.deepEqual(ids(C.seriesAddCandidates(books, '')), []);
  assert.deepEqual(ids(C.seriesAddCandidates(books, 'Nope')), []);
  assert.deepEqual(ids(C.seriesAddCandidates(books, 'Glass Tide')), []);
});
