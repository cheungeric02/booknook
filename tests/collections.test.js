const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadCore } = require('./load-core');
const C = loadCore();

// Made-up books only. Core runs in a vm context, so round-trip through JSON before deep compares.
const plain = (x) => JSON.parse(JSON.stringify(x));
const ids = (list) => plain(list.map((b) => b.id));
const bk = (id, collections, collectionAt, more) => Object.assign({ id, title: 'Book ' + id, collections, collectionAt }, more);
const T1 = 1700000000000, T2 = T1 + 1000, T3 = T1 + 2000, NOW = T1 + 9000;
// Runs the calls and checks that what was given to them did not change.
const unchanged = (value, run) => { const was = JSON.stringify(value); run(); assert.equal(JSON.stringify(value), was); };

// ---- the key ----
test('collectionKey: c: + trimmed lower case, blank = none', () => {
  assert.equal(C.collectionKey('  Comfort Rereads '), 'c:comfort rereads');
  assert.equal(C.collectionKey('__proto__'), 'c:__proto__');
  assert.equal(C.collectionKey('A.B/C'), 'c:a.b/c');
  ['', '   ', undefined, null, 7].forEach((v) => assert.equal(C.collectionKey(v), ''));
});

// ---- normalizeBook.collectionAt ----
test('normalizeBook: a book saved before this feature reads as {} and keeps its collections', () => {
  const b = C.normalizeBook({ id: 'a', collections: ['Comfort'] });
  assert.deepEqual(plain(b.collectionAt), {}); assert.deepEqual(plain(b.collections), ['Comfort']);
  assert.deepEqual(plain(C.normalizeBook({}).collectionAt), {});
});
test('normalizeBook: collectionAt keeps only good stamps of collections the book is in', () => {
  const b = C.normalizeBook(bk('a', ['Comfort', ' Beach ', 'Zero', 'Neg', 'Text', 'Inf'], {
    'c:comfort': T1, 'c:beach': T2, 'c:gone': T1, comfort: T3, 'c:zero': 0, 'c:neg': -4, 'c:text': '5', 'c:inf': Infinity, '': 3 }));
  assert.deepEqual(plain(b.collectionAt), { 'c:comfort': T1, 'c:beach': T2 });
  [null, 'x', 4, [1]].forEach((v) => assert.deepEqual(plain(C.normalizeBook(bk('a', ['Comfort'], v)).collectionAt), {}));
  assert.deepEqual(plain(C.normalizeBook(bk('a', ['constructor'], {})).collectionAt), {});
  const odd = C.normalizeBook(bk('a', ['__proto__'], { 'c:__proto__': T1 }));
  assert.deepEqual(plain(odd.collectionAt), { 'c:__proto__': T1 });
});
test('normalizeBook: the stamp order in the stored map does not matter (restore compares text)', () => {
  const one = C.normalizeBook(bk('a', ['B', 'A'], { 'c:a': T1, 'c:b': T2 })), two = C.normalizeBook(bk('a', ['B', 'A'], { 'c:b': T2, 'c:a': T1 }));
  assert.equal(JSON.stringify(one), JSON.stringify(two));
  assert.equal(JSON.stringify(C.normalizeBook(one)), JSON.stringify(one));
});

// ---- normalizeSettings.collections ----
test('normalizeSettings: collections entries are repaired, junk is dropped', () => {
  const st = C.normalizeSettings({ collections: {
    'c:comfort': { name: ' Comfort ', sort: 'mine', order: ['a', '', 'b', 'a', 7, null], extra: 1 },
    'c:beach': { name: 'Beach', sort: 'sideways', order: 'no' }, 'c:bare': { name: 'Bare' },
    'c:gone': null, 'c:text': 'x', 'c:list': [], 'c:blank': { name: '  ' }, 'c:noname': { sort: 'mine' },
    'c:other': { name: 'Another name' }, comfort: { name: 'Comfort' }, '': { name: '' }
  } });
  assert.deepEqual(plain(st.collections), {
    'c:comfort': { name: 'Comfort', sort: 'mine', order: ['a', 'b'] },
    'c:beach': { name: 'Beach', sort: 'new', order: [] }, 'c:bare': { name: 'Bare', sort: 'new', order: [] }
  });
  [undefined, null, 'x', [1]].forEach((v) => assert.deepEqual(plain(C.normalizeSettings({ collections: v }).collections), {}));
  const long = 'Long '.repeat(30).trim();   // an old Bookmory name can be longer than the 60 a new one may have
  assert.equal(C.normalizeSettings({ collections: { ['c:' + long.toLowerCase()]: { name: long } } }).collections['c:' + long.toLowerCase()].name, long);
});

// ---- collectionBooks ----
test('collectionBooks new: newest added first, no stamp last, ties by title then id', () => {
  const books = [
    bk('n2', ['Comfort'], undefined, { title: 'beta' }), bk('n1', ['Comfort'], {}, { title: 'Alpha' }),
    bk('s1', ['Comfort'], { 'c:comfort': T1 }), bk('s3', [' comfort'], { 'c:comfort': T3 }),
    bk('t2', ['Comfort'], { 'c:comfort': T2 }, { title: 'Same' }), bk('t1', ['Comfort'], { 'c:comfort': T2 }, { title: 'same' }),
    bk('x', ['Beach'], { 'c:beach': T3 }), bk('none', undefined)
  ];
  const want = ['s3', 't1', 't2', 's1', 'n1', 'n2'];
  unchanged(books, () => {
    assert.deepEqual(ids(C.collectionBooks(books, 'c:comfort')), want);
    assert.deepEqual(ids(C.collectionBooks(books, 'c:comfort', { name: 'Comfort', sort: 'new', order: ['n2'] })), want);
    assert.deepEqual(ids(C.collectionBooks(books, 'c:comfort', null)), want);
  });
  assert.deepEqual(ids(C.collectionBooks(books, '')), []); assert.deepEqual(ids(C.collectionBooks(books, 'c:nope')), []);
  assert.deepEqual(ids(C.collectionBooks(undefined, 'c:comfort')), []);
});
test('collectionBooks mine: her order, then the rest oldest first (no stamp = older than any stamp)', () => {
  const books = [
    bk('late', ['Comfort'], { 'c:comfort': T3 }), bk('early', ['Comfort'], { 'c:comfort': T1 }),
    bk('oz', ['Comfort'], {}, { title: 'Zed' }), bk('oa', ['Comfort'], {}, { title: 'Ant' }),
    bk('p', ['Comfort'], { 'c:comfort': T2 }), bk('q', ['Comfort'], {}), bk('left', ['Beach'], {})
  ];
  const entry = { name: 'Comfort', sort: 'mine', order: ['q', 'left', 'deleted', 'p', 'q'] };
  unchanged([books, entry], () => assert.deepEqual(ids(C.collectionBooks(books, 'c:comfort', entry)), ['q', 'p', 'oa', 'oz', 'early', 'late']));
  assert.deepEqual(ids(C.collectionBooks(books, 'c:comfort', { sort: 'mine' })), ['oa', 'q', 'oz', 'early', 'p', 'late']);
});

// ---- collectionList ----
test('collectionList: entries and names on books together, compared any case, by name', () => {
  const books = [
    bk('a', ['comfort', 'Beach'], { 'c:comfort': T1 }, { status: 'read' }), bk('b', ['COMFORT', 'Comfort'], { 'c:comfort': T2 }, { status: 'dnf' }),
    bk('c', ['beach', ' ']), bk('d')
  ];
  const info = { 'c:comfort': { name: 'Comfort', sort: 'mine', order: ['a'] }, 'c:an empty one': { name: 'an empty one', sort: 'new', order: [] }, 'c:junk': null };
  unchanged([books, info], () => {
    const list = C.collectionList(books, info);
    assert.deepEqual(plain(list.map((c) => [c.key, c.name, c.sort, ids(c.books), c.count, c.read])), [
      ['c:an empty one', 'an empty one', 'new', [], 0, 0],
      ['c:beach', 'Beach', 'new', ['a', 'c'], 2, 1],
      ['c:comfort', 'Comfort', 'mine', ['a', 'b'], 2, 1]
    ]);
    assert.deepEqual(Object.keys(list[0]), ['key', 'name', 'sort', 'books', 'count', 'read']);
    assert.equal(list[1].books[0], books[0], 'the books themselves, not copies');
  });
  assert.deepEqual(plain(C.collectionList([], {})), []); assert.deepEqual(plain(C.collectionList(undefined, undefined)), []);
});
test('collectionList: names that are special in JavaScript are ordinary collections', () => {
  const list = C.collectionList([bk('a', ['__proto__', 'constructor', '__x__'])], {});
  assert.deepEqual(plain(list.map((c) => c.key)).sort(), ['c:__proto__', 'c:__x__', 'c:constructor']);
  list.forEach((c) => assert.equal(c.count, 1));
});
test('collectionList and collectionBooks agree', () => {
  const books = [bk('a', ['X'], { 'c:x': T1 }), bk('b', ['x'], { 'c:x': T3 }), bk('c', ['X'], {})];
  ['new', 'mine'].forEach((sort) => {
    const info = { 'c:x': { name: 'X', sort, order: ['c'] } };
    assert.deepEqual(ids(C.collectionList(books, info)[0].books), ids(C.collectionBooks(books, 'c:x', info['c:x'])));
  });
});

// ---- collectionPatch ----
test('collectionPatch: adds with a stamp and keeps the other names and stamps', () => {
  const b = bk('a', ['Beach', 'Old'], { 'c:beach': T1 });
  unchanged(b, () => assert.deepEqual(plain(C.collectionPatch(b, [' Comfort '], [], NOW)),
    { collections: ['Beach', 'Old', 'Comfort'], collectionAt: { 'c:beach': T1, 'c:comfort': NOW } }));
  assert.deepEqual(plain(C.collectionPatch({ id: 'n' }, ['A', 'a', 'B', ' '], undefined, NOW)), { collections: ['A', 'B'], collectionAt: { 'c:a': NOW, 'c:b': NOW } });
});
test('collectionPatch: removes any spelling, and its stamp', () => {
  const b = bk('a', ['Beach', 'comfort', 'COMFORT'], { 'c:beach': T1, 'c:comfort': T2 });
  assert.deepEqual(plain(C.collectionPatch(b, [], ['c:comfort'], NOW)), { collections: ['Beach'], collectionAt: { 'c:beach': T1 } });
  assert.deepEqual(plain(C.collectionPatch(b, ['New'], ['c:comfort', 'c:nope'], NOW)), { collections: ['Beach', 'New'], collectionAt: { 'c:beach': T1, 'c:new': NOW } });
  assert.deepEqual(plain(C.collectionPatch(bk('a', ['Only'], { 'c:only': T1 }), [], ['c:only'], NOW)), { collections: [], collectionAt: {} });
});
test('collectionPatch: null when nothing changes; never doubles or restamps', () => {
  const b = bk('a', ['Beach', 'Old'], { 'c:beach': T1 });
  [[[], []], [undefined, undefined], [['BEACH', ' old '], []], [[], ['c:nope', '']], [[''], []]].forEach((x) => assert.equal(C.collectionPatch(b, x[0], x[1], NOW), null));
  assert.deepEqual(plain(C.collectionPatch(b, ['beach', 'New'], [], NOW)), { collections: ['Beach', 'Old', 'New'], collectionAt: { 'c:beach': T1, 'c:new': NOW } });
});
test('collectionPatch: an old name with odd spacing is added to that collection, not to a new one', () => {
  const old = bk('a', ['My  list']), c = C.collectionList([old], {})[0];
  const p = C.collectionPatch(bk('b'), [c.name], [], NOW);
  assert.equal(C.collectionList([old, bk('b', plain(p.collections))], {}).length, 1);
});

// ---- rename and remove ----
test('collectionRenamePlan: every spelling follows, each stamp moves to the new key', () => {
  const books = [bk('a', ['Beach', 'comfort'], { 'c:beach': T1, 'c:comfort': T2 }), bk('b', ['Comfort', 'COMFORT']), bk('c', ['Beach'], { 'c:beach': T1 }), bk('d')];
  unchanged(books, () => assert.deepEqual(plain(C.collectionRenamePlan(books, 'c:comfort', ' Cosy   rereads ')), {
    a: { collections: ['Beach', 'Cosy rereads'], collectionAt: { 'c:beach': T1, 'c:cosy rereads': T2 } },
    b: { collections: ['Cosy rereads'], collectionAt: {} }
  }));
});
test('collectionRenamePlan: only the capitals change; nothing to do; blank', () => {
  const books = [bk('a', ['comfort'], { 'c:comfort': T2 }), bk('b', ['Comfort'], { 'c:comfort': T1 })];
  assert.deepEqual(plain(C.collectionRenamePlan(books, 'c:comfort', 'Comfort')), { a: { collections: ['Comfort'], collectionAt: { 'c:comfort': T2 } } });
  ['', '  ', undefined].forEach((v) => assert.deepEqual(plain(C.collectionRenamePlan(books, 'c:comfort', v)), {}));
  assert.deepEqual(plain(C.collectionRenamePlan(books, 'c:nope', 'X')), {}); assert.deepEqual(plain(C.collectionRenamePlan(books, '', 'X')), {});
});
test('collectionRenamePlan: a book already in the new one is never in it twice', () => {
  const books = [bk('a', ['Comfort', 'x', 'cosy'], { 'c:comfort': T2, 'c:cosy': T1 })];
  assert.deepEqual(plain(C.collectionRenamePlan(books, 'c:comfort', 'Cosy')), { a: { collections: ['Cosy', 'x'], collectionAt: { 'c:cosy': T1 } } });
});
test('collectionRenamePlan run again after half was saved finishes the job', () => {
  const books = [bk('a', ['Comfort'], { 'c:comfort': T1 }), bk('b', ['Comfort'], { 'c:comfort': T2 })];
  Object.assign(books[0], plain(C.collectionRenamePlan(books, 'c:comfort', 'Cosy')).a);
  assert.deepEqual(plain(C.collectionRenamePlan(books, 'c:comfort', 'Cosy')), { b: { collections: ['Cosy'], collectionAt: { 'c:cosy': T2 } } });
});
test('collectionRemovePlan: only the books in it, only that name; tags stay out of it', () => {
  const books = [bk('a', ['Beach', 'comfort'], { 'c:beach': T1, 'c:comfort': T2 }, { tags: ['Comfort'] }), bk('b', ['Comfort']), bk('c', ['Beach'])];
  unchanged(books, () => assert.deepEqual(plain(C.collectionRemovePlan(books, 'c:comfort')), {
    a: { collections: ['Beach'], collectionAt: { 'c:beach': T1 } }, b: { collections: [], collectionAt: {} } }));
  assert.deepEqual(plain(C.collectionRemovePlan(books, '')), {});
});

// ---- names ----
test('collectionName: cleaned, 1 to 60 characters, not the name of another one', () => {
  const list = C.collectionList([bk('a', ['Comfort', 'My  list'])], { 'c:empty': { name: 'Empty' } });
  const check = (raw, key) => plain(C.collectionName(list, raw, key));
  assert.deepEqual(check('  Beach \n  reads '), { name: 'Beach reads', err: '' });
  ['', '   ', undefined].forEach((v) => assert.deepEqual(check(v), { name: '', err: 'empty' }));
  assert.equal(check('x'.repeat(60)).err, ''); assert.equal(check('x'.repeat(61)).err, 'long');
  assert.equal(check('\u{1F4DA}'.repeat(60)).err, '', 'an emoji is one character');
  assert.equal(check('COMFORT').err, 'taken'); assert.equal(check('empty').err, 'taken'); assert.equal(check('my list').err, 'taken');
  assert.deepEqual(check('COMFORT', 'c:comfort'), { name: 'COMFORT', err: '' });
  assert.equal(check('Empty', 'c:comfort').err, 'taken');
  assert.deepEqual(check('My list', 'c:my  list'), { name: 'My list', err: '' });
});

// ---- library filter ----
test('filterBooks: collection is a key, blank = any, and works with the other filters', () => {
  const books = [bk('a', ['comfort'], {}, { status: 'read' }), bk('b', ['Comfort']), bk('c', ['Beach'])];
  const f = (filter) => ids(C.filterBooks(books, filter, 'title'));
  assert.deepEqual(f({ collection: 'c:comfort' }), ['a', 'b']); assert.deepEqual(f({ collection: 'c:comfort', status: 'read' }), ['a']);
  assert.deepEqual(f({ collection: '' }), ['a', 'b', 'c']); assert.deepEqual(f({}), ['a', 'b', 'c']); assert.deepEqual(f({ collection: 'c:gone' }), []);
});

// ---- export, backup, restore, import ----
const STATE = () => ({
  books: [bk('a', ['Comfort', 'Beach'], { 'c:beach': T2, 'c:comfort': T1 }), bk('b', ['Comfort'])], sessions: [], openSessions: [], notes: [],
  settings: { collections: { 'c:comfort': { name: 'Comfort', sort: 'mine', order: ['b', 'a'] }, 'c:gone': null } }
});
const ENTRY = { 'c:comfort': { name: 'Comfort', sort: 'mine', order: ['b', 'a'] } };
test('JSON export and the cloud backup carry both; a removed entry does not come back', () => {
  const cloud = C.makeBackup('2026-12-25', STATE(), NOW, 50);
  [C.exportJSON(STATE(), NOW), C.joinBackup(cloud.head, cloud.parts.map((p) => p.doc))].forEach((text) => {
    const back = C.importJSON(text);
    assert.deepEqual(plain(back.books[0].collectionAt), { 'c:comfort': T1, 'c:beach': T2 }); assert.deepEqual(plain(back.books[1].collectionAt), {});
    assert.deepEqual(plain(back.settings.collections), ENTRY);
  });
});
test('restorePlan: puts back lists and settings, and leaves equal books alone', () => {
  const now = STATE(); now.books[0] = bk('a', []); now.books[1].collectionAt = {}; now.settings = { collections: { 'c:later': { name: 'Later' } } };
  const plan = C.restorePlan(now, STATE());
  assert.deepEqual(ids(plan.books.set), ['a']); assert.deepEqual(plain(plan.books.set[0].collectionAt), { 'c:comfort': T1, 'c:beach': T2 });
  assert.deepEqual(plain(plan.settings.collections), ENTRY);
  const old = STATE(); old.settings = {};                                    // a backup from before this feature
  assert.deepEqual(plain(C.restorePlan(now, old).settings.collections), {});
});
test('planImport: a new book keeps its collections, a book she has keeps hers', () => {
  const mine = bk('m', ['Comfort'], { 'c:comfort': T1 }, { title: 'Ember Tide', authors: ['A. Writer'] });
  const incoming = [bk('i', ['Book club'], {}, { title: 'Ember Tide', authors: ['A. Writer'], series: 'Moths', reads: [{ readId: 'r', status: 'read', start: T1, finish: T2 }] }),
    bk('n', ['Book club'], { 'c:book club': T3 }, { title: 'New one', series: 'Moths' })];
  [true, false].forEach((backup) => {
    const plan = C.planImport({ books: [mine], sessions: [], notes: [] }, { books: incoming, sessions: [], notes: [], backup });
    assert.deepEqual(ids(plan.create.books), ['n']);
    assert.deepEqual(plain([plan.create.books[0].collections, plan.create.books[0].collectionAt]), [['Book club'], { 'c:book club': T3 }]);
    assert.equal(plan.bookPatches.length, 1); assert.ok(!('collections' in plan.bookPatches[0]) && !('collectionAt' in plan.bookPatches[0]));
  });
});
test('books CSV: collections comes right after tags, joined with "; "', () => {
  const rows = C.exportCSV('books', { books: [bk('a', ['Comfort', 'Beach'], {}, { tags: ['Cosy'] }), bk('b', ['=Odd']), bk('c')] }).split('\r\n');
  const i = rows[0].split(',').indexOf('collections');
  assert.equal(rows[0].split(',')[i - 1], 'tags'); assert.equal(rows[0].split(',')[i + 1], 'rating');
  assert.deepEqual(rows.slice(1).map((r) => r.split(',').slice(i - 1, i + 1)), [['Cosy', 'Comfort; Beach'], ['', "'=Odd"], ['', '']]);
  rows.forEach((r) => assert.equal(r.split(',').length, rows[0].split(',').length));
});

// ---- the stores ----
// The page's store block over a made-up localStorage and a made-up Firestore. The made-up Firestore follows the real
// one's rules for setDoc: {merge:true} writes each innermost value (lists and null included) and keeps the rest,
// {mergeFields} replaces the named fields whole, and an empty or __reserved__ field name is refused.
function stores() {
  const t = { disk: {}, docs: {}, listeners: [] }, isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const checkNames = (v) => { if (isMap(v)) Object.keys(v).forEach((k) => { if (!k || /^__.*__$/.test(k)) throw new Error('Bad field name: ' + k); checkNames(v[k]); }); };
  const merge = (into, from) => { Object.keys(from).forEach((k) => { if (isMap(from[k]) && Object.keys(from[k]).length) { if (!isMap(into[k])) into[k] = {}; merge(into[k], from[k]); } else into[k] = from[k]; }); };
  const snap = (ref) => ({ exists: () => ref in t.docs, data: () => plain(t.docs[ref]), metadata: {} });
  const tell = (ref) => t.listeners.filter((l) => l.ref === ref).forEach((l) => l.cb(snap(ref)));
  const F = {
    initializeFirestore: () => 'db', persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}),
    doc: (db, ...parts) => parts.join('/'),
    onSnapshot: (ref, cb) => { const l = { ref, cb }; t.listeners.push(l); cb(snap(ref)); return () => {}; },
    setDoc: (ref, d, opt) => {
      const v = plain(d); checkNames(v);
      if (opt && opt.merge) { t.docs[ref] = t.docs[ref] || {}; merge(t.docs[ref], v); }
      else if (opt && opt.mergeFields) { t.docs[ref] = t.docs[ref] || {}; opt.mergeFields.forEach((k) => { t.docs[ref][k] = v[k]; }); }
      else t.docs[ref] = v;
      tell(ref); return Promise.resolve();
    },
    updateDoc: (ref, d) => { checkNames(d); Object.assign(t.docs[ref], plain(d)); tell(ref); return Promise.resolve(); }
  };
  const mods = { app: { initializeApp: () => ({}) }, firestore: F,
    auth: { getAuth: () => ({}), getRedirectResult: () => Promise.resolve(null), onAuthStateChanged: (a, cb) => cb({ uid: 'u1' }) } };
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
const ODD = ['Comfort', 'a.b.c', 'Sci-fi / fantasy', '__proto__', '__x__', '`quoted` [1] *~', '\u65e5\u672c\u8a9e \u{1F4DA}', 'constructor', "Mum's \"best\" \\ list"];
for (const which of ['LocalStore', 'FireStore']) {
  const open = async (raw) => {
    const t = stores(), S = t[which]; let last = null;
    if (raw) { t.disk['booknook-test:settings'] = JSON.stringify(raw); t.docs['users/u1/meta/settings'] = plain(raw); }
    await S.init(); S.watchSettings((s) => { last = plain(s); }); await settle();
    return { S, t, now: () => last, stored: () => (which === 'LocalStore' ? JSON.parse(t.disk['booknook-test:settings']) : t.docs['users/u1/meta/settings']) };
  };
  test(which + ': mergeSetting writes one collection entry, whatever its name, and null takes it out', async () => {
    const o = await open({ theme: 'dark', seriesInfo: { moths: { total: 3 } } }), want = {};
    for (const name of ODD) {
      const key = C.collectionKey(name), entry = { name, sort: 'mine', order: ['x', 'y'] };
      await o.S.mergeSetting('collections', key, entry); await settle();
      want[key] = entry; assert.deepEqual(o.now().collections, want, name);
    }
    const first = C.collectionKey(ODD[0]);
    await o.S.mergeSetting('collections', first, { name: ODD[0], sort: 'new', order: [] }); await settle();
    want[first] = { name: ODD[0], sort: 'new', order: [] }; assert.deepEqual(o.now().collections, want, 'an order can be emptied');
    for (const name of ODD) {
      const key = C.collectionKey(name);
      await o.S.mergeSetting('collections', key, null); await settle();
      delete want[key]; assert.deepEqual(o.now().collections, want, name + ' removed');
    }
    assert.equal(o.now().theme, 'dark'); assert.deepEqual(o.now().seriesInfo, { moths: { total: 3 } });
  });
  test(which + ': a removed entry can be made again, removing a missing one is harmless, updateSettings leaves no null', async () => {
    const o = await open();
    await o.S.mergeSetting('collections', 'c:never', null); await settle(); assert.deepEqual(o.now().collections, {});
    await o.S.mergeSetting('collections', 'c:a', { name: 'A', sort: 'mine', order: ['x'] });
    await o.S.mergeSetting('collections', 'c:a', null);
    await o.S.mergeSetting('collections', 'c:a', { name: 'a', sort: 'new', order: [] }); await settle();
    assert.deepEqual(o.now().collections, { 'c:a': { name: 'a', sort: 'new', order: [] } });
    await o.S.updateSettings({ collections: o.now().collections }); await settle();
    assert.deepEqual(plain(o.stored().collections), { 'c:a': { name: 'a', sort: 'new', order: [] } });
    await o.S.updateSettings({ collections: undefined }); await settle(); assert.deepEqual(o.now().collections, {});
  });
  test(which + ': a book patch replaces its stamps whole, so a removed one is gone', async () => {
    const o = await open(), id = 'a', b = bk(id, ODD.slice(), {});
    await o.S.set('books', id, b);
    const added = C.collectionPatch(b, ['New.one/two'], [], NOW);
    await o.S.update('books', id, added);
    await o.S.update('books', id, C.collectionPatch(Object.assign({}, b, added), ['Next'], ['c:new.one/two', 'c:comfort'], NOW)); await settle();
    const raw = which === 'LocalStore' ? JSON.parse(o.t.disk['booknook-test:books'])[id] : o.t.docs['users/u1/books/a'];
    assert.deepEqual(plain(raw.collectionAt), { 'c:next': NOW }); assert.deepEqual(plain(raw.collections), ODD.slice(1).concat('Next'));
  });
}
