const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadCore } = require('./load-core');
const C = loadCore();
process.env.TZ = 'America/Toronto';   // a zone with daylight saving: Mar 14 and Nov 7 in 2027

// Made-up books only. Core runs in a vm context, so round-trip through JSON before deep compares.
const plain = (x) => JSON.parse(JSON.stringify(x));
const at = (key, h, m, s, ms) => { const [y, mo, d] = key.split('-').map(Number); return new Date(y, mo - 1, d, h === undefined ? 12 : h, m || 0, s || 0, ms || 0).getTime(); };
let nRead = 0;
const rd = (finish, status) => ({ readId: 'r' + (++nRead), status: status || 'read', start: 0, finish: typeof finish === 'string' ? at(finish) : finish || 0 });
const bk = (id, reads, more) => Object.assign({ id, title: 'Book ' + id, authors: [], tags: [], collections: [], formats: [], status: (reads || []).length ? 'read' : 'want', reads: reads || [] }, more);
const ch = (more) => Object.assign({ name: '', kind: 'books', by: 'any', value: '', target: 12, from: '2027-01-01', to: '2027-12-31', createdAt: 1 }, more);
const ids = (items) => plain(items).map((x) => x.bookId || x.id);
const count = (c, books, info) => C.challengeBooks(c, books, info).length;
const items = (n) => Array.from({ length: n }, (_, i) => ({ bookId: 'b' + i, at: i }));
const unchanged = (value, run) => { const was = JSON.stringify(value); run(); assert.equal(JSON.stringify(value), was); };

// ---- the entry ----
test('normalizeSettings: good challenges stay, repairable ones are repaired, junk is dropped', () => {
  const good = ch({ by: 'tag', value: 'Fantasy', name: 'My year' });
  const st = C.normalizeSettings({ challenges: {
    good, tidy: ch({ by: 'author', value: '  June Abbott ', name: '  A   long  name ', extra: 1, createdAt: 'x' }),
    swap: ch({ from: '2027-05-01', to: '2027-04-01' }), oneday: ch({ from: '2027-05-01', to: '2027-05-01', target: 999 }),
    series: ch({ kind: 'series', by: 'tag', value: 'Fantasy', target: 1 }), any: ch({ value: 'left over' }),
    col: ch({ by: 'collection', value: 'c:beach' }), fmt: ch({ by: 'format', value: 'kindle' }), longName: ch({ name: '\u{1F4DA}'.repeat(61) }), noName: ch({ name: 7 }),
    gone: null, text: 'x', list: [], kind: ch({ kind: 'pages' }), by: ch({ by: 'mood', value: 'x' }), noTag: ch({ by: 'tag', value: '  ' }), tagType: ch({ by: 'tag', value: 4 }),
    badCol: ch({ by: 'collection', value: 'Beach' }), blankCol: ch({ by: 'collection', value: 'c:' }), badFmt: ch({ by: 'format', value: 'scroll' }),
    t0: ch({ target: 0 }), t1000: ch({ target: 1000 }), tHalf: ch({ target: 1.5 }), tText: ch({ target: '5' }),
    noDay: ch({ from: '2027-02-29' }), noTo: ch({ to: undefined }), '': ch()
  } }).challenges;
  assert.deepEqual(plain(st), {
    good, tidy: ch({ by: 'author', value: 'June Abbott', name: 'A long name', createdAt: 0 }),
    swap: ch({ from: '2027-04-01', to: '2027-05-01' }), oneday: ch({ from: '2027-05-01', to: '2027-05-01', target: 999 }),
    series: ch({ kind: 'series', target: 1 }), any: ch(), col: ch({ by: 'collection', value: 'c:beach' }), fmt: ch({ by: 'format', value: 'kindle' }),
    longName: ch({ name: '\u{1F4DA}'.repeat(60) }), noName: ch()
  });
  assert.deepEqual(plain(C.normalizeSettings({ challenges: st }).challenges), plain(st));
  [undefined, null, 'x', [ch()]].forEach((v) => assert.deepEqual(plain(C.normalizeSettings({ challenges: v }).challenges), {}));
});
test('normalizeSettings: ids that are special in JavaScript do no harm', () => {
  const raw = JSON.parse('{"__proto__":' + JSON.stringify(ch()) + ',"constructor":' + JSON.stringify(ch()) + '}');
  const out = C.normalizeSettings({ challenges: raw }).challenges;
  assert.deepEqual(Object.keys(out), ['constructor']); assert.equal(out.target, undefined);
});
test('normalizeChallenge: one entry or null, never the object it was given', () => {
  const c = ch(), out = C.normalizeChallenge(c);
  assert.deepEqual(plain(out), c); assert.notEqual(out, c);
  [null, undefined, 4, [], {}].forEach((v) => assert.equal(C.normalizeChallenge(v), null));
});

// ---- counting books ----
test('challengeBooks: both end days count whole, to the millisecond at local midnight', () => {
  const c = ch({ from: '2027-03-14', to: '2027-11-07' });   // both are clock-change days
  const books = [bk('before', [rd(at('2027-03-14', 0) - 1)]), bk('first', [rd(at('2027-03-14', 0))]),
    bk('last', [rd(at('2027-11-08', 0) - 1)]), bk('after', [rd(at('2027-11-08', 0))])];
  assert.deepEqual(ids(C.challengeBooks(c, books)), ['first', 'last']);
  assert.equal(at('2027-11-08', 0) - at('2027-11-07', 0), 25 * 36e5, 'the test zone has the change');
  assert.equal(count(ch({ from: '2027-11-07', to: '2027-11-07' }), books), 1);
  const leap = [bk('l', [rd('2028-02-29')])];
  assert.equal(count(ch({ from: '2028-02-29', to: '2028-02-29' }), leap), 1); assert.equal(count(ch({ from: '2028-03-01', to: '2028-03-31' }), leap), 0);
});
test('challengeBooks: a day that has no midnight still starts at its first moment', () => {
  process.env.TZ = 'America/Sao_Paulo';
  try {
    const first = new Date(2018, 10, 4, 1).getTime();   // 00:00 became 01:00
    const books = [bk('a', [rd(first - 1)]), bk('b', [rd(first)])];
    assert.deepEqual(ids(C.challengeBooks(ch({ from: '2018-11-04', to: '2018-11-04' }), books)), ['b']);
    assert.deepEqual(ids(C.challengeBooks(ch({ from: '2018-11-03', to: '2018-11-03' }), books)), ['a']);
  } finally { process.env.TZ = 'America/Toronto'; }
});
test('challengeBooks: a reread counts once, at its earliest finish inside the dates', () => {
  const b = bk('a', [rd('2026-05-01'), rd('2027-09-01'), rd('2027-04-01'), rd('2028-01-01')]);
  assert.deepEqual(plain(C.challengeBooks(ch(), [b])), [{ bookId: 'a', at: at('2027-04-01') }]);
  assert.equal(count(ch({ from: '2027-05-01', to: '2027-06-01' }), [b]), 0);
  assert.equal(count(ch(), [b, b]), 1, 'the same book twice in the list');
});
test('challengeBooks: did-not-finish, undated, and still-reading reads do not count', () => {
  const books = [bk('dnf', [rd('2027-02-01', 'dnf')]), bk('undated', [rd(0)]), bk('now', [rd('2027-02-01', 'reading')]), bk('noreads', [], { status: 'read' }),
    bk('neg', [rd(-5)]), bk('text', [Object.assign(rd(), { finish: '2027-02-01' })]), bk('again', [rd('2027-02-01'), rd(0, 'reading')], { status: 'reading' })];
  assert.deepEqual(ids(C.challengeBooks(ch(), books)), ['again']);
});
test('challengeBooks: sorted by finish, then id; counts past the target', () => {
  const books = [bk('c', [rd('2027-03-01')]), bk('b', [rd('2027-01-05')]), bk('d', [rd('2027-02-01')]), bk('a', [rd('2027-03-01')])];
  unchanged(books, () => assert.deepEqual(ids(C.challengeBooks(ch({ target: 2 }), books)), ['b', 'd', 'a', 'c']));
});
test('challengeBooks: each filter, names in any case and spacing', () => {
  const r = () => [rd('2027-02-01')];
  const books = [bk('t', r(), { tags: ['Cosy', ' FANTASY '] }), bk('t2', r(), { tags: ['Fantasy romance'] }), bk('a', r(), { authors: ['Odile Venn', 'June Abbott'] }),
    bk('s', r(), { series: ' moth hours ', seriesNumber: 1 }), bk('f', r(), { formats: ['paperback', 'kindle'] }), bk('c', r(), { collections: ['Beach  Reads', 'beach reads '] })];
  const by = (b, value) => ids(C.challengeBooks(ch({ by: b, value }), books));
  assert.deepEqual(by('tag', 'fantasy'), ['t']); assert.deepEqual(by('author', 'JUNE ABBOTT'), ['a']); assert.deepEqual(by('series', 'Moth Hours'), ['s']);
  assert.deepEqual(by('format', 'kindle'), ['f']); assert.deepEqual(by('collection', 'c:beach reads'), ['c']); assert.equal(by('any', '').length, 6);
  ['tag', 'author', 'series', 'format', 'collection'].forEach((b) => assert.deepEqual(by(b, ''), [], b + ' blank'));
  assert.deepEqual(by('mood', 'x'), []);
});
test('challengeBooks: junk in, nothing out; odd names are ordinary', () => {
  const odd = ['__proto__', 'constructor', 'toString'];
  odd.forEach((n) => {
    const books = [null, 7, 'x', [], {}, { id: 'j', reads: 'no' }, { id: 'k', reads: [null, 4], tags: 'no' }, bk('a', [rd('2027-02-01')], { tags: [n], collections: [n], series: n, seriesNumber: 1, authors: [n] })];
    ['tag', 'author', 'series'].forEach((by) => assert.deepEqual(ids(C.challengeBooks(ch({ by, value: n }), books)), ['a']));
    assert.equal(count(ch({ by: 'collection', value: 'c:' + n.toLowerCase() }), books), 1);
    assert.equal(count(ch({ kind: 'series' }), books, {}), 0);
    assert.equal(count(ch({ kind: 'series' }), books, JSON.parse('{"' + n.toLowerCase() + '":{"total":1}}')), 1);
  });
  [null, undefined, {}, 'x'].forEach((c) => assert.deepEqual(plain(C.challengeBooks(c, [bk('a', [rd('2027-02-01')])])), []));
  [null, undefined, {}, 'x'].forEach((b) => { assert.deepEqual(plain(C.challengeBooks(ch(), b, null)), []); assert.deepEqual(plain(C.challengeBooks(ch({ kind: 'series' }), b, null)), []); });
  assert.equal(count(ch({ from: '2027-12-31', to: '2027-01-01' }), [bk('a', [rd('2027-02-01')])]), 0);
  assert.equal(count(ch({ target: 0 }), [bk('a', [rd('2027-02-01')])]), 1, 'a half-filled form can already be counted');
});

// ---- counting series ----
const S3 = ch({ kind: 'series', target: 2 }), INFO = { moths: { total: 3 } };
const sb = (id, n, reads, more) => bk(id, reads, Object.assign({ series: 'Moths', seriesNumber: n }, more));
test('series: every number read counts it once, on the day the last needed one was first finished', () => {
  const books = [sb('m3', 3, [rd('2027-02-01')]), sb('m1', 1, [rd('2026-01-01'), rd('2027-08-01')], { series: ' moths' }), sb('m2', 2, [rd('2027-05-01'), rd('2027-09-01')])];
  unchanged(books, () => assert.deepEqual(plain(C.challengeBooks(S3, books, INFO)), [{ bookId: 'm2', at: at('2027-05-01'), series: 'Moths' }]));
  assert.equal(count(ch({ kind: 'series', from: '2027-05-02' }), books, INFO), 0, 'finished before the dates; rereads do not finish it again');
  assert.equal(count(S3, books, {}), 0, 'no total'); assert.equal(count(S3, books), 0);
  [0, -1, 2.5, '3', null].forEach((total) => assert.equal(count(S3, books, { moths: { total } }), 0));
});
test('series: gaps, half numbers, duplicates and unnumbered extras', () => {
  const r = (d) => [rd(d)], one = sb('m1', 1, r('2027-01-10')), two = sb('m2', 2, r('2027-02-10')), three = sb('m3', 3, r('2027-03-10'));
  assert.equal(count(S3, [one, three], INFO), 0, 'number 2 is not in the library');
  assert.equal(count(S3, [one, three, sb('m2', 2, [])], INFO), 0, 'number 2 is not read');
  assert.equal(count(S3, [one, two, sb('half', 2.5, r('2027-02-20'))], INFO), 0, '2.5 does not stand in for 3');
  assert.equal(count(S3, [one, two, sb('two', 2, r('2027-02-20'))], INFO), 0, 'a second copy does not stand in for 3');
  assert.equal(count(S3, [one, two, sb('none', null, r('2027-02-20'))], INFO), 0, 'one without a number does not either');
  const all = [one, two, three, sb('m4', 4, []), sb('m0', 0, []), sb('half', 2.5, r('2027-11-11')), sb('none', null, r('2027-12-12')), sb('two', 2, r('2027-12-20'))];
  assert.deepEqual(plain(C.challengeBooks(S3, all, INFO)), [{ bookId: 'm3', at: at('2027-03-10'), series: 'Moths' }], 'extras neither block nor move it');
  const copy = [one, three, sb('late', 2, r('2027-06-01')), sb('early', 2, r('2027-05-01'))];
  assert.deepEqual(ids(C.challengeBooks(S3, copy, INFO)), ['early']);
});
test('series: with no numbers at all, enough read books will do', () => {
  const u = (id, d) => sb(id, null, d === undefined ? [] : [rd(d)]);
  const books = [u('a', '2027-01-01'), u('b', '2027-06-01'), u('c', '2027-03-01'), u('d')];
  assert.deepEqual(plain(C.challengeBooks(S3, books, INFO)), [{ bookId: 'b', at: at('2027-06-01'), series: 'Moths' }]);
  assert.equal(count(S3, books.slice(0, 2), INFO), 0);
  assert.deepEqual(ids(C.challengeBooks(S3, books.concat(u('e', '2027-08-01')), INFO)), ['b'], 'the third one finished it, a fourth does not move it');
  assert.deepEqual(ids(C.challengeBooks(S3, [u('a', 0), u('b', '2027-06-01'), u('c', '2027-03-01'), u('e', '2027-08-01')], INFO)), ['b'], 'an undated one came first');
});
test('series: an undated read counts as read but gives no date', () => {
  const books = [sb('m1', 1, [rd(0)]), sb('m2', 2, [], { status: 'read' }), sb('m3', 3, [rd('2027-02-01')])];
  assert.deepEqual(ids(C.challengeBooks(S3, books, INFO)), ['m3']);
  assert.equal(count(S3, books.slice(0, 2).concat(sb('m3', 3, [rd(0)])), INFO), 0, 'no date at all');
  assert.equal(count(S3, [0, 0, 0].map((d, i) => sb('u' + i, null, [rd(d)])), INFO), 0);
  assert.equal(count(S3, books.slice(0, 2).concat(sb('m3', 3, [rd('2027-02-01', 'dnf')], { status: 'dnf' })), INFO), 0);
  assert.equal(count(S3, books.slice(0, 2).concat(sb('m3', 3, [rd('2027-02-01'), rd(0, 'reading')], { status: 'reading' })), INFO), 1, 'reading it again');
});
test('series: several, sorted by date', () => {
  const books = [sb('m1', 1, [rd('2027-08-01')]), bk('p', [rd('2027-02-01')], { series: 'Pond', seriesNumber: 1 }), bk('q', [rd('2027-02-01')], { series: 'Quiet' })];
  assert.deepEqual(plain(C.challengeBooks(S3, books, { moths: { total: 1 }, pond: { total: 1 } })).map((x) => x.series), ['Pond', 'Moths']);
});

// ---- state ----
const state = (c, n, today) => plain(C.challengeState(c, items(n), today));
test('challengeState: soon, on, done, past', () => {
  const c = ch({ target: 12 });
  assert.deepEqual(state(c, 0, '2026-12-25'), { count: 0, target: 12, state: 'soon', togo: 12, daysLeft: 365, daysToStart: 7, delta: 0 });
  assert.deepEqual(state(c, 1, '2027-01-01'), { count: 1, target: 12, state: 'on', togo: 11, daysLeft: 365, daysToStart: 0, delta: 1 });
  assert.deepEqual(state(c, 9, '2027-12-31'), { count: 9, target: 12, state: 'on', togo: 3, daysLeft: 1, daysToStart: 0, delta: -3 });
  assert.deepEqual(state(c, 9, '2028-01-01'), { count: 9, target: 12, state: 'past', togo: 3, daysLeft: 0, daysToStart: 0, delta: -3 });
  assert.equal(state(c, 12, '2027-06-01').state, 'done'); assert.equal(state(c, 12, '2028-06-01').state, 'done');
  assert.deepEqual(state(c, 14, '2027-12-31'), { count: 14, target: 12, state: 'done', togo: 0, daysLeft: 1, daysToStart: 0, delta: 2 });
});
test('challengeState: days hold over clock changes and leap years', () => {
  const spring = ch({ from: '2027-03-13', to: '2027-03-16', target: 4 });
  ['2027-03-13', '2027-03-14', '2027-03-15', '2027-03-16'].forEach((d, i) => { const s = state(spring, 0, d); assert.deepEqual([s.daysLeft, s.delta], [4 - i, 0 - (i + 1)], d); });
  const fall = ch({ from: '2027-11-06', to: '2027-11-09', target: 4 });
  ['2027-11-06', '2027-11-07', '2027-11-08', '2027-11-09'].forEach((d, i) => { const s = state(fall, 0, d); assert.deepEqual([s.daysLeft, s.delta], [4 - i, 0 - (i + 1)], d); });
  assert.equal(state(ch({ from: '2027-11-08', to: '2027-11-09' }), 0, '2027-11-06').daysToStart, 2);
  const leap = ch({ from: '2028-01-01', to: '2028-12-31', target: 366 });
  assert.equal(state(leap, 0, '2028-01-01').daysLeft, 366); assert.equal(state(leap, 60, '2028-02-29').delta, 0); assert.equal(state(leap, 61, '2028-03-01').delta, 0);
  assert.equal(state(ch({ from: '2028-02-28', to: '2028-03-01' }), 0, '2028-02-28').daysLeft, 3);
  assert.equal(state(ch({ from: '2027-02-28', to: '2027-03-01' }), 0, '2027-02-28').daysLeft, 2);
  assert.equal(state(ch({ target: 12 }), 5, '2027-06-30').delta, 0, 'floor(12 x 181 / 365) = 5');
});
test('challengeState: junk gives an empty past one, not an error', () => {
  const none = { count: 0, target: 0, state: 'past', togo: 0, daysLeft: 0, daysToStart: 0, delta: 0 };
  [null, undefined, {}, 'x', ch({ target: 'x' })].forEach((c) => assert.deepEqual(plain(C.challengeState(c, null, '2027-01-01')), none));
  assert.equal(typeof C.challengeState(ch(), [], undefined).daysLeft, 'number');
});

// ---- what could count next ----
test('challengeNext: reading, then paused, then want in Up next order; nothing finished, dropped or unreleased', () => {
  const f = (id, status, more) => bk(id, [], Object.assign({ status, tags: ['Fantasy'] }, more));
  const books = [f('w2', 'want', { order: 2 }), f('w1', 'want', { order: 1 }), f('pin', 'want', { pinned: true, order: 9 }), f('soon', 'want', { publishedDate: '2027-09-01' }),
    f('out', 'want', { publishedDate: '2027-03-01', order: 3 }), f('p', 'paused'), f('r1', 'reading', { lastReadAt: 5 }), f('r2', 'reading', { lastReadAt: 9 }), f('dnf', 'dnf'), f('done', 'read'),
    f('again', 'reading', { reads: [rd('2026-01-01'), rd(0, 'reading')] }), f('other', 'reading', { tags: ['Cosy'] }), null, 4];
  const c = ch({ by: 'tag', value: 'fantasy' });
  unchanged(books, () => assert.deepEqual(ids(C.challengeNext(c, books, '2027-03-05')), ['r2', 'r1', 'again', 'p', 'pin', 'w1', 'w2', 'out']));
  assert.equal(C.challengeNext(ch(), Array.from({ length: 30 }, (_, i) => f('x' + i, 'want')), '2027-03-05').length, 20);
  assert.deepEqual(plain(C.challengeNext(ch({ kind: 'series' }), books, '2027-03-05')), []); assert.deepEqual(plain(C.challengeNext(null, null)), []);
});
test('challengeNext: a reread in progress counts next, unless the book counts in this challenge already', () => {
  const again = (id, status, finish) => bk(id, [rd(finish), rd(0, status)], { status, tags: ['Fantasy'] });
  const books = [again('old', 'reading', '2026-12-31'), again('pold', 'paused', '2025-05-01'), again('in', 'reading', '2027-01-01'), again('last', 'paused', '2027-12-31'),
    again('undated', 'reading', 0), again('back', 'want', '2026-01-01'), again('stop', 'dnf', '2026-01-01'), bk('done', [rd('2026-01-01')], { tags: ['Fantasy'] })];
  const c = ch({ by: 'tag', value: 'fantasy' }), next = (x) => ids(C.challengeNext(x, books, '2027-03-05')).sort();
  assert.deepEqual(next(c), ['old', 'pold', 'undated']);
  assert.deepEqual(next(ch({ from: '2027-02-01', to: '2027-02-28' })), ['in', 'last', 'old', 'pold', 'undated'], 'its own dates decide');
  assert.deepEqual(ids(C.challengeBooks(c, books, {})), ['in', 'last'], 'never in both');
});
test('challengeSeries: started and unfinished; nearest the end first, then those without a total', () => {
  const s = (id, series, n, status) => bk(id, status === 'read' ? [rd('2027-01-01')] : [], { series, seriesNumber: n, status });
  const books = [s('a1', 'Ash', 1, 'read'), s('a2', 'Ash', 2, 'want'), s('b1', 'Birch', 1, 'read'), s('b1b', 'birch ', 1, 'read'), s('b25', 'Birch', 2.5, 'read'), s('c1', 'Cedar', 1, 'read'), s('c2', 'Cedar', 2, 'read'),
    s('d1', 'Dune grass', 1, 'want'), s('e1', 'Elm', 1, 'read'), s('f1', 'Fern', 1, 'reading'), s('g1', 'Gorse', null, 'read'), s('g2', 'Gorse', null, 'read'), null, s('n', '  ', 1, 'read')];
  const info = { ash: { total: 3 }, birch: { total: 3 }, cedar: { total: 2 }, 'dune grass': { total: 4 }, fern: { total: 2 }, gorse: { total: 3 } };
  unchanged(books, () => assert.deepEqual(plain(C.challengeSeries(books, info)), [
    { key: 'gorse', name: 'Gorse', read: 2, total: 3 }, { key: 'ash', name: 'Ash', read: 1, total: 3 }, { key: 'birch', name: 'Birch', read: 1, total: 3 },
    { key: 'fern', name: 'Fern', read: 0, total: 2 }, { key: 'elm', name: 'Elm', read: 1, total: null }]));
  assert.deepEqual(plain(C.challengeSeries(null, null)), []);
});

// ---- names ----
test('challengeName: the suggested name, one and several', () => {
  const n = (more, cols) => C.challengeName(ch(more), cols), days = { to: '2027-12-30' };
  assert.equal(n({ by: 'tag', value: 'fantasy' }), '12 fantasy books in 2027');
  assert.equal(n({ by: 'tag', value: 'YA Fantasy', target: 1, ...days }), '1 YA Fantasy book');
  assert.equal(n({}), '12 books in 2027'); assert.equal(n({ target: 1, ...days }), '1 book');
  assert.equal(n({ by: 'author', value: 'June Abbott', ...days }), '12 books by June Abbott'); assert.equal(n({ by: 'author', value: 'June Abbott', target: 1 }), '1 book by June Abbott in 2027');
  assert.equal(n({ by: 'series', value: 'Moths', ...days }), '12 books from Moths');
  assert.equal(n({ by: 'format', value: 'kindle', ...days }), '12 Kindle books'); assert.equal(n({ by: 'format', value: 'kindle', target: 1 }), '1 Kindle book in 2027');
  assert.equal(n({ by: 'format', value: 'audiobook', target: 4, ...days }), '4 audiobooks'); assert.equal(n({ by: 'format', value: 'audiobook', target: 1, ...days }), '1 audiobook');
  assert.equal(n({ by: 'format', value: 'paperback', ...days }), '12 paperback books'); assert.equal(n({ by: 'format', value: 'hardcover', target: 1, ...days }), '1 hardcover book');
  assert.equal(n({ kind: 'series', target: 3 }), 'Finish 3 series in 2027'); assert.equal(n({ kind: 'series', target: 1, ...days }), 'Finish 1 series');
  assert.equal(n({ from: '2026-01-01' }), '12 books', 'two years'); assert.equal(n({ from: '2027-01-02' }), '12 books');
});
test('challengeName: a collection by her spelling, from the settings or from the books; else its key', () => {
  const c = ch({ by: 'collection', value: 'c:beach reads', to: '2027-06-30' }), books = [bk('a', [], { collections: ['Beach READS'] })];
  assert.equal(C.challengeName(c, { 'c:beach reads': { name: 'Beach Reads', sort: 'new', order: [] } }), '12 books from Beach Reads');
  assert.equal(C.challengeName(c, C.collectionList(books, {})), '12 books from Beach READS');
  [undefined, null, {}, [], [null]].forEach((v) => assert.equal(C.challengeName(c, v), '12 books from beach reads'));
  assert.equal(C.challengeName(ch({ by: 'collection', value: 'c:constructor', to: '2027-06-30' }), {}), '12 books from constructor');
});
test('challengeTitle: her own name, else the suggested one', () => {
  assert.equal(C.challengeTitle(ch({ name: 'My year' })), 'My year'); assert.equal(C.challengeTitle(ch()), '12 books in 2027'); assert.equal(C.challengeTitle(ch({ name: '  ' })), '12 books in 2027');
  assert.equal(C.challengeName(ch({ name: 'My year' })), '12 books in 2027'); assert.equal(typeof C.challengeTitle(null), 'string');
});

// ---- renames ----
test('challengeRename: a tag, any case; several merged into one; only the ones that change', () => {
  const all = { a: ch({ by: 'tag', value: 'Fantasy', name: 'Mine' }), b: ch({ by: 'tag', value: 'high fantasy' }), c: ch({ by: 'tag', value: 'Epic' }), d: ch({ by: 'author', value: 'Fantasy' }), e: ch({ by: 'tag', value: 'Cosy' }), f: ch(), g: null, h: ch({ kind: 'series' }) };
  unchanged(all, () => assert.deepEqual(plain(C.challengeRename(all, 'tag', ['FANTASY', ' High Fantasy ', 'epic'], ' Epic ')), { a: ch({ by: 'tag', value: 'Epic', name: 'Mine' }), b: ch({ by: 'tag', value: 'Epic' }) }));
  assert.deepEqual(plain(C.challengeRename(all, 'tag', ['cosy'], 'COSY')), { e: ch({ by: 'tag', value: 'COSY' }) }, 'only the capitals');
  [['tag', ['gone'], 'x'], ['tag', ['cosy'], '  '], ['tag', ['cosy'], null], ['tag', null, 'x'], ['tag', [null, ''], 'x'], ['any', [''], 'x'], ['format', ['kindle'], 'audiobook'], [null, null, null]].forEach((x) => assert.deepEqual(plain(C.challengeRename(all, ...x)), {}));
  assert.deepEqual(plain(C.challengeRename(null, 'tag', ['a'], 'b')), {});
});
test('challengeRename: a series, an author, and a collection by its key', () => {
  const all = { s: ch({ by: 'series', value: 'Moths' }), t: ch({ by: 'tag', value: 'Moths' }), c: ch({ by: 'collection', value: 'c:beach' }), a: ch({ by: 'author', value: 'J. Abbott' }) };
  assert.deepEqual(plain(C.challengeRename(all, 'series', ['moths'], 'Moth Hours')), { s: ch({ by: 'series', value: 'Moth Hours' }) });
  assert.deepEqual(plain(C.challengeRename(all, 'author', ['j. abbott'], 'June Abbott')), { a: ch({ by: 'author', value: 'June Abbott' }) });
  assert.deepEqual(plain(C.challengeRename(all, 'collection', ['c:beach'], C.collectionKey('Vacation Reads'))), { c: ch({ by: 'collection', value: 'c:vacation reads' }) });
  assert.deepEqual(plain(C.challengeRename(all, 'collection', ['c:beach'], C.collectionKey('BEACH'))), {}, 'same key');
  assert.deepEqual(plain(C.challengeRename(all, 'collection', ['c:beach'], 'Not a key')), {});
});
test('challengeRename follows what retagBooks and seriesRenamePlan do, so nothing goes missing', () => {
  const books = [bk('a', [rd('2027-02-01')], { tags: ['Fantasy'], series: 'Moths' })];
  const tags = C.retagBooks(books, { fantasy: 'Magic' }), names = C.seriesRenamePlan(books, { moths: 'Moth Hours' });
  const after = [Object.assign({}, books[0], { tags: tags.a, series: names.a })];
  const all = { t: ch({ by: 'tag', value: 'fantasy' }), s: ch({ by: 'series', value: 'MOTHS' }) };
  assert.ok(C.challengeMissing(all.t, after, {})); assert.ok(C.challengeMissing(all.s, after, {}));
  const t = C.challengeRename(all, 'tag', ['fantasy'], 'Magic').t, s = C.challengeRename(all, 'series', ['moths'], 'Moth Hours').s;
  [t, s].forEach((c) => { assert.equal(C.challengeMissing(c, after, {}), false); assert.equal(count(c, after), 1); });
});
test('challengeMissing: gone from every book; an empty collection is still there', () => {
  const books = [null, bk('a', [], { tags: ['Fantasy'], series: 'Moths', authors: ['June Abbott'], collections: ['Beach'] })];
  const m = (by, value, cols) => C.challengeMissing(ch({ by, value }), books, cols);
  assert.deepEqual([m('tag', ' fantasy'), m('series', 'MOTHS'), m('author', 'june abbott'), m('collection', 'c:beach'), m('any', ''), m('format', 'audiobook')], [false, false, false, false, false, false]);
  assert.deepEqual([m('tag', 'Epic'), m('series', 'Pond'), m('author', 'X'), m('collection', 'c:gone', {}), m('collection', 'c:constructor', {})], [true, true, true, true, true]);
  assert.equal(m('collection', 'c:empty', { 'c:empty': { name: 'Empty', sort: 'new', order: [] } }), false);
  assert.equal(m('collection', 'c:empty', C.collectionList(books, { 'c:empty': { name: 'Empty' } })), false);
  assert.equal(C.challengeMissing(ch({ kind: 'series' }), [], {}), false); assert.equal(C.challengeMissing(null, null, null), false);
});

// ---- completing one ----
test('challengeCompleted: only those that went from below the target to it or over, soonest end first', () => {
  const before = [sb('m1', 1, [rd('2027-01-05')]), sb('m2', 2, [])], after = [before[0], sb('m2', 2, [rd('2027-02-01')], { tags: ['Cosy'] })];
  const all = { year: ch({ target: 2 }), had: ch({ target: 1 }), more: ch({ target: 3 }), series: ch({ kind: 'series', target: 1, to: '2027-03-01' }), other: ch({ by: 'tag', value: 'Epic', target: 1 }), cosy: ch({ by: 'tag', value: 'cosy', target: 1, to: '2027-02-01' }), junk: null };
  unchanged([all, before, after], () => assert.deepEqual(plain(C.challengeCompleted(all, before, after, { moths: { total: 2 } })), ['cosy', 'series', 'year']));
  assert.deepEqual(plain(C.challengeCompleted(all, after, after, { moths: { total: 2 } })), []); assert.deepEqual(plain(C.challengeCompleted(all, after, before, {})), []);
  assert.deepEqual(plain(C.challengeCompleted(null, null, null)), []);
});

// ---- speed ----
test('1,000 books and 10 challenges are counted well inside one redraw', () => {
  const books = Array.from({ length: 1000 }, (_, i) => C.normalizeBook(bk('b' + i, [rd('2026-02-01'), rd(at('2027-01-01') + (i % 400) * 864e5)], {
    tags: ['Tag ' + (i % 20), 'Cosy', 'Fantasy', 'Slow burn'], authors: ['Author ' + (i % 90)], series: 'Series ' + (i % 150), seriesNumber: (i / 150 | 0) + 1, collections: ['Shelf ' + (i % 12)], formats: ['kindle'] })));
  const info = {}; for (let i = 0; i < 150; i++) info['series ' + i] = { total: 5 };
  const cs = [ch(), ch({ by: 'tag', value: 'fantasy' }), ch({ by: 'tag', value: 'Tag 3' }), ch({ by: 'author', value: 'Author 4' }), ch({ by: 'series', value: 'Series 7' }), ch({ by: 'format', value: 'kindle' }),
    ch({ by: 'collection', value: 'c:shelf 2' }), ch({ kind: 'series' }), ch({ kind: 'series', target: 3 }), ch({ by: 'tag', value: 'Cosy' })];
  const times = [];
  for (let k = 0; k < 15; k++) { const t0 = performance.now(); cs.forEach((c) => C.challengeState(c, C.challengeBooks(c, books, info), '2027-06-01')); times.push(performance.now() - t0); }
  const mid = times.slice().sort((a, b) => a - b)[7];
  console.log('challenges: 1000 books x 10: first ' + times[0].toFixed(1) + ' ms, median ' + mid.toFixed(1) + ' ms');
  const best = Math.min(...times);
  assert.ok(best < 60, 'best ' + best + ' ms');   // the aim is 15 in the page (about 4); this vm is slower and the test machine may be busy
});

// ---- backup and restore ----
const LIVE = () => ({ books: [bk('a', [rd(at('2027-02-01'))])], sessions: [], openSessions: [], notes: [],
  settings: { challenges: { one: ch({ by: 'tag', value: 'Fantasy' }), two: ch({ kind: 'series', target: 3, name: 'Three' }), junk: null } } });
test('JSON export, cloud backup and restore keep the challenges', () => {
  const want = { one: ch({ by: 'tag', value: 'Fantasy' }), two: ch({ kind: 'series', target: 3, name: 'Three' }) }, now = at('2027-03-01');
  const cloud = C.makeBackup('2027-03-01', LIVE(), now, 50);
  [C.exportJSON(LIVE(), now), C.joinBackup(cloud.head, cloud.parts.map((p) => p.doc))].forEach((text) => {
    const back = C.importJSON(text); assert.deepEqual(plain(back.settings.challenges), want);
    const cur = LIVE(); cur.settings = { challenges: { later: ch() } };
    assert.deepEqual(plain(C.restorePlan(cur, back).settings.challenges), want);
  });
  const old = LIVE(); old.settings = {};   // a backup from before this feature
  assert.deepEqual(plain(C.restorePlan(LIVE(), C.importJSON(C.exportJSON(old, now))).settings.challenges), {});
});

// ---- the stores ----
// The page's store block over a made-up localStorage and a made-up Firestore, which follows the real one's rules for setDoc:
// {merge:true} writes each innermost value (null included) and keeps the rest, {mergeFields} replaces the named fields whole.
function stores() {
  const t = { disk: {}, docs: {}, listeners: [] }, isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const merge = (into, from) => { Object.keys(from).forEach((k) => { if (isMap(from[k]) && Object.keys(from[k]).length) { if (!isMap(into[k])) into[k] = {}; merge(into[k], from[k]); } else into[k] = from[k]; }); };
  const snap = (ref) => ({ exists: () => ref in t.docs, data: () => plain(t.docs[ref]), metadata: {} });
  const F = {
    initializeFirestore: () => 'db', persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}), doc: (db, ...parts) => parts.join('/'),
    onSnapshot: (ref, cb) => { t.listeners.push({ ref, cb }); cb(snap(ref)); return () => {}; },
    setDoc: (ref, d, opt) => {
      const v = plain(d); t.docs[ref] = t.docs[ref] || {};
      if (opt && opt.merge) merge(t.docs[ref], v); else if (opt && opt.mergeFields) opt.mergeFields.forEach((k) => { t.docs[ref][k] = v[k]; }); else t.docs[ref] = v;
      t.listeners.filter((l) => l.ref === ref).forEach((l) => l.cb(snap(ref))); return Promise.resolve();
    }
  };
  const mods = { app: { initializeApp: () => ({}) }, firestore: F, auth: { getAuth: () => ({}), getRedirectResult: () => Promise.resolve(null), onAuthStateChanged: (a, cb) => cb({ uid: 'u1' }) } };
  const ctx = {
    Core: C, TEST_MODE: false, BN_FB_CONFIG: {}, navigator: { onLine: true }, toast: (m) => { throw new Error(m); }, console, setTimeout, clearTimeout,
    window: { addEventListener: () => {} }, localStorage: { getItem: (k) => (k in t.disk ? t.disk[k] : null), setItem: (k, v) => { t.disk[k] = v; } },
    fakeImport: (url) => Promise.resolve(mods[url.match(/firebase-(\w+)\.js$/)[1]])
  };
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const src = html.match(/<script id="store">([\s\S]*?)<\/script>/)[1].replace(/\bimport\(/g, 'fakeImport(');
  vm.runInNewContext(src + '\n;globalThis.stores = { LocalStore, FireStore };', ctx, { filename: 'index.html#store' });
  return Object.assign(t, ctx.stores);
}
const settle = () => new Promise((r) => setImmediate(r));
const DISK = 'booknook-test:settings', DOC = 'users/u1/meta/settings';
for (const which of ['LocalStore', 'FireStore']) {
  const local = which === 'LocalStore';
  const open = async () => {
    const t = stores(), S = t[which]; let last = null;
    await S.init(); S.watchSettings((s) => { last = plain(s); }); await settle();
    // Another device: writes the stored settings without this page hearing of it.
    const other = (change) => { const d = local ? JSON.parse(t.disk[DISK] || '{}') : t.docs[DOC] || {}; change(d); if (local) t.disk[DISK] = JSON.stringify(d); else t.docs[DOC] = d; };
    return { S, other, now: () => last };
  };
  test(which + ': one challenge is written, changed and deleted without touching the others or other settings', async () => {
    const o = await open(), a = ch({ by: 'tag', value: 'Fantasy', name: 'Mine' }), b = ch({ kind: 'series', target: 3 }), theirs = ch({ target: 40 });
    await o.S.updateSettings({ theme: 'dark', seriesInfo: { moths: { total: 3 } } });
    await o.S.mergeSetting('challenges', 'aa', a); await settle(); assert.deepEqual(o.now().challenges, { aa: a });
    o.other((d) => { d.challenges.cc = theirs; });
    await o.S.mergeSetting('challenges', 'bb', b); await settle(); assert.deepEqual(o.now().challenges, { aa: a, bb: b, cc: theirs });
    const changed = ch({ target: 5 });   // name back to '' and another filter: every field of the entry is replaced
    await o.S.mergeSetting('challenges', 'aa', changed); await settle(); assert.deepEqual(o.now().challenges, { aa: changed, bb: b, cc: theirs });
    await o.S.mergeSetting('challenges', 'aa', null); await settle(); assert.deepEqual(o.now().challenges, { bb: b, cc: theirs });
    await o.S.mergeSetting('challenges', 'never', null); await settle(); assert.deepEqual(o.now().challenges, { bb: b, cc: theirs });
    await o.S.mergeSetting('challenges', 'aa', a); await settle(); assert.deepEqual(o.now().challenges, { aa: a, bb: b, cc: theirs });
    assert.equal(o.now().theme, 'dark'); assert.deepEqual(o.now().seriesInfo, { moths: { total: 3 } });
  });
  test(which + ': a restore replaces them all', async () => {
    const o = await open(), back = C.importJSON(C.exportJSON(LIVE(), 1));
    await o.S.mergeSetting('challenges', 'later', ch());
    await o.S.updateSettings(plain(C.restorePlan({ books: [], settings: o.now() }, back).settings)); await settle();
    assert.deepEqual(Object.keys(o.now().challenges).sort(), ['one', 'two']);
  });
}
