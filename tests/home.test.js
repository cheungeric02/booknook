const { test } = require('node:test'); const assert = require('node:assert');
const { loadCore } = require('./load-core');
const C = loadCore();

const bk = (id, o) => Object.assign({ id, title: id, status: 'want', createdAt: 1 }, o || {});
const ids = (list) => list.map((b) => b.id);

test('heroBook: a pinned reading book wins over a more recent one', () => {
  const r = C.heroBook([
    bk('a', { status: 'reading', lastReadAt: 500 }),
    bk('b', { status: 'reading', lastReadAt: 100, pinned: true }),
    bk('w', { status: 'want', pinned: true })
  ]);
  assert.equal(r.mode, 'reading');
  assert.equal(r.book.id, 'b');
});

test('heroBook: otherwise the most recently read reading book', () => {
  const r = C.heroBook([
    bk('a', { status: 'reading', lastReadAt: 100 }),
    bk('b', { status: 'reading', lastReadAt: 900 }),
    bk('c', { status: 'read', lastReadAt: 2000 })
  ]);
  assert.equal(r.mode, 'reading');
  assert.equal(r.book.id, 'b');
});

test('heroBook: with nothing being read, the first pinned Up next book', () => {
  const r = C.heroBook([
    bk('x', { order: 1 }),
    bk('p2', { pinned: true, order: 5 }),
    bk('p1', { pinned: true, order: 3 }),
    bk('r', { status: 'read' })
  ]);
  assert.equal(r.mode, 'upnext');
  assert.equal(r.book.id, 'p1');
});

test('heroBook: empty with no reading and no pinned want books', () => {
  assert.deepEqual(C.heroBook([bk('x'), bk('r', { status: 'read' })]), { book: null, mode: 'empty' });
  assert.deepEqual(C.heroBook([]), { book: null, mode: 'empty' });
  assert.deepEqual(C.heroBook(null), { book: null, mode: 'empty' });
});

test('upNext: want books only, pinned first, then order, unplaced (0) last by added date', () => {
  const list = C.upNext([
    bk('late', { order: 0, createdAt: 50 }),
    bk('early', { order: 0, createdAt: 10 }),
    bk('o3', { order: 3 }),
    bk('o1', { order: 1 }),
    bk('pin', { pinned: true, order: 9 }),
    bk('rd', { status: 'reading', order: 0 })
  ]);
  assert.deepEqual(ids(list), ['pin', 'o1', 'o3', 'early', 'late']);
});

test('reorder: the moved book alone gets a value between its new neighbours', () => {
  const shelf = [bk('a', { order: 1 }), bk('b', { order: 2 }), bk('c', { order: 3 })];
  assert.deepEqual(C.reorder(shelf, 2, 1), { c: 1.5 });      // c between a and b
  assert.deepEqual(C.reorder(shelf, 2, 0), { c: 0.5 });      // to the front
  assert.deepEqual(C.reorder(shelf, 0, 2), { a: 4 });        // to the end
  assert.deepEqual(C.reorder(shelf, 1, 1), {});              // no move
  assert.deepEqual(C.reorder(shelf, 5, 0), {});              // bad index
});

test('reorder: renumbers the shelf when there is no gap (unplaced or equal orders)', () => {
  const shelf = [bk('a', { order: 2 }), bk('b', { order: 0 }), bk('c', { order: 0 })];
  assert.deepEqual(C.reorder(shelf, 2, 1), { a: 1, c: 2, b: 3 });
  const same = [bk('a', { order: 4 }), bk('b', { order: 4 }), bk('c', { order: 7 })];
  assert.deepEqual(C.reorder(same, 2, 1), { a: 1, c: 2, b: 3 });
});

test('reorder: applying the patch gives the dragged order in upNext', () => {
  const books = [bk('a', { order: 1 }), bk('b', { order: 2 }), bk('c', { order: 0, createdAt: 5 }), bk('d', { order: 0, createdAt: 6 })];
  const shelf = C.upNext(books);
  const patch = C.reorder(shelf, 3, 0);   // d to the front
  const next = books.map((b) => (b.id in patch ? Object.assign({}, b, { order: patch[b.id] }) : b));
  assert.deepEqual(ids(C.upNext(next)), ['d', 'a', 'b', 'c']);
});

// 1.3: Move to Up next button puts the book after the ones already pinned.
test('pinOrder: one past the highest pinned want order, else one past its own', () => {
  const books = [bk('a', { pinned: true, order: 3 }), bk('b', { order: 7 }), bk('c', { pinned: true, order: 1 }),
    bk('r', { status: 'reading', pinned: true, order: 50 })];
  assert.equal(C.pinOrder(books, 'b'), 4);              // ignores the pinned reading book
  assert.equal(C.pinOrder([bk('b', { order: 7 })], 'b'), 8);
  assert.equal(C.pinOrder([bk('b')], 'b'), 1);          // never placed, nothing pinned
  assert.equal(C.pinOrder([bk('a', { pinned: true }), bk('b', { order: 5 })], 'b'), 0);   // pinned but unplaced: stay unplaced
  assert.equal(C.pinOrder([bk('b', { pinned: true, order: 9 })], 'b'), 10);  // itself is not counted as "other"
  assert.equal(C.pinOrder(null, 'x'), 1);
});

// Fix round 2: a book pinned before 1.3 (order 0) stays ahead of the one the button pins.
test('pinOrder: with an unplaced pinned book, the new one stays unplaced and sorts after it', () => {
  const old = bk('old', { pinned: true, createdAt: 1 }), placed = bk('p', { pinned: true, order: 4 });
  const nb = bk('new', { order: 2, createdAt: 5 });
  assert.equal(C.pinOrder([old, nb], 'new'), 0);
  assert.equal(C.pinOrder([old, placed, nb], 'new'), 0);
  const shelf = C.upNext([old, Object.assign({}, nb, { pinned: true, order: C.pinOrder([old, nb], 'new') })]);
  assert.deepEqual(shelf.map((b) => b.id), ['old', 'new']);
});

// Polish 14: a coming-soon pinned book is skipped for the hero.
test('heroBook: with a todayKey, a pinned coming-soon book is skipped', () => {
  const books = [
    bk('soon', { pinned: true, order: 1, publishedDate: '2027-03-01' }),
    bk('out', { pinned: true, order: 2, publishedDate: '2020-01-01' })
  ];
  const r = C.heroBook(books, '2026-12-17');
  assert.equal(r.mode, 'upnext');
  assert.equal(r.book.id, 'out');
  assert.deepEqual(C.heroBook([books[0]], '2026-12-17'), { book: null, mode: 'empty' });
  assert.equal(C.heroBook(books).book.id, 'soon', 'no todayKey: unchanged');
  assert.equal(C.heroBook([books[0]], '2027-03-01').book.id, 'soon', 'out on its release day');
});

// Polish 3: back to Want to read never makes a third pin.
test('wantPinPatch: un-pins when max others are already pinned', () => {
  const books = [
    bk('a', { pinned: true }), bk('b', { pinned: true }),
    bk('r', { status: 'reading', pinned: true }), bk('x')
  ];
  assert.deepEqual(C.wantPinPatch(books, 'r', 2), { pinned: false });
  assert.deepEqual(C.wantPinPatch(books.slice(1), 'r', 2), {}, 'one other pinned: stays pinned');
  assert.deepEqual(C.wantPinPatch(books, 'x', 2), {}, 'not pinned: nothing to do');
  assert.deepEqual(C.wantPinPatch(books, 'a', 2), {}, 'itself not counted');
  assert.deepEqual(C.wantPinPatch(books, 'zz', 2), {});
  assert.deepEqual(C.wantPinPatch(null, 'r', 2), {});
});
