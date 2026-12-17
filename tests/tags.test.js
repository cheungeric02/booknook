const { loadCore } = require('./load-core');
const { test } = require('node:test'); const assert = require('node:assert/strict');
const C = loadCore();

// Made-up books only. Core runs in a vm context, so round-trip through JSON
// before deep compares to avoid cross-realm prototype mismatches.
const plain = (x) => JSON.parse(JSON.stringify(x));
const BOOKS = [
  { id: 'a', tags: ['ReverseHarem', 'YA'] },
  { id: 'b', tags: ['reverseharem', 'Romance'] },
  { id: 'c', tags: ['Romance'] }
];

// ---- tagCounts ----
test('tagCounts: groups case-insensitively, first spelling wins, sorted A-Z', () => {
  assert.deepEqual(plain(C.tagCounts(BOOKS)), [
    { tag: 'ReverseHarem', count: 2 }, { tag: 'Romance', count: 2 }, { tag: 'YA', count: 1 }
  ]);
});
test('tagCounts: empty or missing tags give []', () => {
  assert.deepEqual(plain(C.tagCounts([])), []);
  assert.deepEqual(plain(C.tagCounts([{ id: 'x' }, { id: 'y', tags: [] }])), []);
  assert.deepEqual(plain(C.tagCounts(undefined)), []);
});
test('tagCounts: a tag repeated on one book counts that book once', () => {
  assert.deepEqual(plain(C.tagCounts([{ id: 'x', tags: ['Cozy', 'cozy'] }])), [{ tag: 'Cozy', count: 1 }]);
});

// ---- splitJoinedTag ----
test('splitJoinedTag: spaces joined-up words', () => {
  assert.equal(C.splitJoinedTag('ReverseHarem'), 'Reverse Harem');
  assert.equal(C.splitJoinedTag('WhyChoose'), 'Why Choose');
  assert.equal(C.splitJoinedTag('LGBTQRomance'), 'LGBTQ Romance');
  assert.equal(C.splitJoinedTag('MMRomance'), 'MM Romance');
  assert.equal(C.splitJoinedTag('DarkRomance '), 'Dark Romance');
});
test('splitJoinedTag: leaves all-caps, one-word and already-spaced tags alone', () => {
  ['YA', 'LGBTQ', 'MM', 'Romance', 'Sci-Fi', 'Reverse Harem', 'Enemies to Lovers', 'romance'].forEach((t) => {
    assert.equal(C.splitJoinedTag(t), t);
  });
});

test('splitJoinedTag: plural acronyms stay whole', () => {
  ['ARCs', 'TBRs', 'OTPs'].forEach((t) => assert.equal(C.splitJoinedTag(t), t));
});

// ---- tagSplitPlan ----
test('tagSplitPlan: lists only tags that would change, with book counts', () => {
  assert.deepEqual(plain(C.tagSplitPlan(BOOKS)), [{ from: 'ReverseHarem', to: 'Reverse Harem', count: 2 }]);
  assert.deepEqual(plain(C.tagSplitPlan([{ id: 'c', tags: ['YA', 'Sci-Fi'] }])), []);
});

// ---- retagBooks ----
test('retagBooks: rename touches only books carrying the tag', () => {
  assert.deepEqual(plain(C.retagBooks(BOOKS, { reverseharem: 'Reverse Harem' })), {
    a: ['Reverse Harem', 'YA'], b: ['Reverse Harem', 'Romance']
  });
});
test('retagBooks: renaming onto an existing tag merges, never duplicates', () => {
  assert.deepEqual(plain(C.retagBooks([{ id: 'd', tags: ['Romance', 'romcom'] }], { romcom: 'Romance' })), { d: ['Romance'] });
  // Target spelled differently on the book: the book's first spelling is kept.
  assert.deepEqual(plain(C.retagBooks([{ id: 'e', tags: ['romance', 'RomCom'] }], { romcom: 'Romance' })), { e: ['romance'] });
  assert.deepEqual(plain(C.retagBooks([{ id: 'f', tags: ['RomCom', 'romance'] }], { romcom: 'Romance' })), { f: ['Romance'] });
});
test('retagBooks: delete drops the tag only where present', () => {
  assert.deepEqual(plain(C.retagBooks(BOOKS, { ya: '' })), { a: ['ReverseHarem'] });
});
test('retagBooks: no changes gives {} and inputs are not mutated', () => {
  const copy = plain(BOOKS);
  const changes = { reverseharem: 'Reverse Harem', ya: '' };
  assert.deepEqual(plain(C.retagBooks(BOOKS, {})), {});
  C.retagBooks(BOOKS, changes);
  assert.deepEqual(plain(BOOKS), copy);
  assert.deepEqual(changes, { reverseharem: 'Reverse Harem', ya: '' });
});

test('retagBooks: a book without a changed tag is left alone even if its own tags are messy', () => {
  const books = [{ id: 'm', tags: ['Fantasy ', 'fantasy'] }, { id: 'n', tags: ['RomCom', 'Fantasy ', 'fantasy'] }];
  assert.deepEqual(plain(C.retagBooks(books, { romcom: 'Romance' })), { n: ['Romance', 'Fantasy'] });
});

// ---- findTags (the Tags screen's "Find a tag" box) ----
const COUNTS = [{ tag: 'Cozy', count: 2 }, { tag: 'ReverseHarem', count: 2 }, { tag: 'Romance', count: 3 }, { tag: 'YA', count: 1 }];
test('findTags: case-insensitive contains, order kept', () => {
  assert.deepEqual(plain(C.findTags(COUNTS, 'RO')), [{ tag: 'Romance', count: 3 }]);
  assert.deepEqual(plain(C.findTags(COUNTS, ' re ')).map((c) => c.tag), ['ReverseHarem']);
  assert.deepEqual(plain(C.findTags(COUNTS, 'a')).map((c) => c.tag), ['ReverseHarem', 'Romance', 'YA']);
});
test('findTags: empty text gives every tag; no match gives []', () => {
  assert.deepEqual(plain(C.findTags(COUNTS, '')).length, 4);
  assert.deepEqual(plain(C.findTags(COUNTS, undefined)).length, 4);
  assert.deepEqual(plain(C.findTags(COUNTS, 'zzz')), []);
  assert.deepEqual(plain(C.findTags(undefined, 'a')), []);
});

// ---- tagRenameName (the Rename/Merge sheet's Save) ----
test('tagRenameName: trims; empty or comma names are refused', () => {
  assert.deepEqual(plain(C.tagRenameName(COUNTS, ['ya'], '  Young Adult ')), { name: 'Young Adult', err: '' });
  assert.deepEqual(plain(C.tagRenameName(COUNTS, ['ya'], '   ')), { name: '', err: 'empty' });
  assert.deepEqual(plain(C.tagRenameName(COUNTS, ['ya'], 'Cozy, Fun')), { name: '', err: 'comma' });
});
test('tagRenameName: an existing tag that is not selected keeps its spelling', () => {
  assert.deepEqual(plain(C.tagRenameName(COUNTS, ['ya'], 'romance')), { name: 'Romance', err: '' });
  // A selected tag can change its own case.
  assert.deepEqual(plain(C.tagRenameName(COUNTS, ['romance'], 'ROMANCE')), { name: 'ROMANCE', err: '' });
});

// ---- tagSuggestions / tagFillLast (type-to-search on Edit book / manual Add) ----
const TAGS = ['Dark Romance', 'Fantasy', 'Historical Romance', 'Romance', 'Romantasy', 'Sci-Fi', 'YA'];
test('tagSuggestions: matches the part after the last comma, prefix matches first', () => {
  assert.deepEqual(plain(C.tagSuggestions(TAGS, 'ro')), ['Romance', 'Romantasy', 'Dark Romance', 'Historical Romance']);
  assert.deepEqual(plain(C.tagSuggestions(TAGS, 'Fantasy, RO')), ['Romance', 'Romantasy', 'Dark Romance', 'Historical Romance']);
});
test('tagSuggestions: empty or blank last part gives none', () => {
  assert.deepEqual(plain(C.tagSuggestions(TAGS, '')), []);
  assert.deepEqual(plain(C.tagSuggestions(TAGS, 'Fantasy, ')), []);
  assert.deepEqual(plain(C.tagSuggestions(TAGS, undefined)), []);
});
test('tagSuggestions: leaves out tags already in the field (any case)', () => {
  assert.deepEqual(plain(C.tagSuggestions(TAGS, 'romance, dark romance, ro')), ['Romantasy', 'Historical Romance']);
});
test('tagSuggestions: at most 8 by default, max can be set', () => {
  const many = Array.from({ length: 12 }, (_, i) => 'Tag ' + i);
  assert.equal(C.tagSuggestions(many, 'tag').length, 8);
  assert.equal(C.tagSuggestions(many, 'tag', 3).length, 3);
});
test('tagSuggestions: same tag in two spellings is offered once, first spelling', () => {
  assert.deepEqual(plain(C.tagSuggestions(['Cozy', 'cozy'], 'co')), ['Cozy']);
});
test('tagFillLast: replaces the partial last part and adds ", "', () => {
  assert.equal(C.tagFillLast('ro', 'Romance'), 'Romance, ');
  assert.equal(C.tagFillLast('Fantasy, ro', 'Romance'), 'Fantasy, Romance, ');
  assert.equal(C.tagFillLast('Fantasy,ro', 'Romance'), 'Fantasy, Romance, ');
  assert.equal(C.tagFillLast('', 'Romance'), 'Romance, ');
});

// Polish 2: an All tags chip replaces a half-typed tag, as a suggestion does.
test('tagToggle: replaces the partial word, adds, or removes', () => {
  assert.equal(C.tagToggle('YA, fan', 'Fantasy', TAGS), 'YA, Fantasy, ');
  assert.equal(C.tagToggle('rom', 'Romantasy', TAGS), 'Romantasy, ');
  assert.equal(C.tagToggle('YA, Romance', 'Fantasy', TAGS), 'YA, Romance, Fantasy', 'whole tag last: added');
  assert.equal(C.tagToggle('YA, Romance', 'Historical Romance', TAGS), 'YA, Romance, Historical Romance', 'a known tag is never replaced');
  assert.equal(C.tagToggle('YA, zzz', 'Fantasy', TAGS), 'YA, zzz, Fantasy', 'not part of the tag: added');
  assert.equal(C.tagToggle('YA, ', 'Fantasy', TAGS), 'YA, Fantasy');
  assert.equal(C.tagToggle('', 'Fantasy', TAGS), 'Fantasy');
  assert.equal(C.tagToggle('YA, fantasy, Romance', 'Fantasy', TAGS), 'YA, Romance', 'already there: removed');
  assert.equal(C.tagToggle('YA, fantasy, fan', 'Fantasy', TAGS), 'YA, fan', 'removal wins over the partial');
  assert.equal(C.tagToggle('YA', '', TAGS), 'YA');
});

// Polish 6: the Delete tags confirm names the tags.
test('nameList: up to 3 names, then "and N more"', () => {
  assert.equal(C.nameList(['Cozy']), '"Cozy"');
  assert.equal(C.nameList(['Cozy', 'YA']), '"Cozy" and "YA"');
  assert.equal(C.nameList(['Cozy', 'YA', 'Romance']), '"Cozy", "YA" and "Romance"');
  assert.equal(C.nameList(['Cozy', 'YA', 'Romance', 'Dark']), '"Cozy", "YA", "Romance" and 1 more');
  assert.equal(C.nameList(['a', 'b', 'c', 'd', 'e'], 3), '"a", "b", "c" and 2 more');
  assert.equal(C.nameList([]), '');
});
