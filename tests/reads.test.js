const { loadCore } = require('./load-core');
const { test } = require('node:test'); const assert = require('node:assert');
const C = loadCore();

// Apply a patch the way Store.update does (shallow merge, then normalize).
function apply(book, patch) { return C.normalizeBook(Object.assign({}, book, patch)); }
const T0 = Date.UTC(2026, 11, 1, 12), T1 = Date.UTC(2026, 11, 8, 12), T2 = Date.UTC(2026, 11, 20, 12);
function want(extra) { return C.normalizeBook(Object.assign({ id: 'b1', title: 'Piranesi', authors: ['Susanna Clarke'], pageCount: 400 }, extra)); }

// --- Brief tests ---
test('startReading creates one read and does not duplicate', () => {
  let b = want();
  b = apply(b, C.startReading(b, T0));
  b = apply(b, C.startReading(b, T1));
  assert.equal(b.reads.length, 1);
  assert.equal(b.status, 'reading'); assert.equal(b.reads[0].start, T0); assert.equal(b.lastReadAt, T1);
  assert.ok(b.reads[0].readId);
});
test('finishRead sets status, finish date, rating', () => {
  let b = want();
  b = apply(b, C.startReading(b, T0));
  b = apply(b, C.setPos(b, 120, T0));
  b = apply(b, C.finishRead(b, { rating: 4.5, review: 'Lovely', finish: T1 }, T2));
  assert.equal(b.status, 'read'); assert.equal(b.reads[0].status, 'read');
  assert.equal(b.reads[0].finish, T1); assert.equal(b.reads[0].rating, 4.5); assert.equal(b.reads[0].review, 'Lovely');
  assert.equal(b.currentPos, 400);
});
test('dnf keeps position and does not count as finished', () => {
  let b = want();
  b = apply(b, C.startReading(b, T0));
  b = apply(b, C.setPos(b, 120, T0));
  b = apply(b, C.dnfRead(b, { reason: 'Slow' }, T1));
  assert.equal(b.status, 'dnf'); assert.equal(b.reads[0].status, 'dnf');
  assert.equal(b.reads[0].dnfPos, 120); assert.equal(b.reads[0].dnfReason, 'Slow'); assert.equal(b.currentPos, 120);
  assert.equal(C.timesRead(b), 0);
});
test('readAgain adds a second read from zero', () => {
  let b = want();
  b = apply(b, C.startReading(b, T0));
  b = apply(b, C.finishRead(b, { rating: 4 }, T1));
  b = apply(b, C.readAgain(b, T2));
  assert.equal(b.reads.length, 2); assert.equal(b.currentPos, 0); assert.equal(C.timesRead(b), 1);
  assert.equal(b.status, 'reading'); assert.equal(b.reads[1].status, 'reading'); assert.equal(b.reads[1].start, T2);
  assert.notEqual(b.reads[0].readId, b.reads[1].readId);
});
test('lookupUrls prefer ISBN and encode', () => {
  const u = C.lookupUrls(want({ isbn13: '978-0765387561' }));
  assert.ok(u.goodreads.endsWith('q=9780765387561'));
  assert.ok(u.amazon.startsWith('https://www.amazon.ca/s?k=')); assert.ok(u.amazon.endsWith('k=9780765387561'));
  const t = C.lookupUrls(want({ title: 'Legends & Lattes', authors: ['Travis Baldree'] }));
  assert.equal(t.goodreads, 'https://www.goodreads.com/search?q=' + encodeURIComponent('Legends & Lattes Travis Baldree'));
  assert.equal(t.amazon, 'https://www.amazon.ca/s?k=' + encodeURIComponent('Legends & Lattes Travis Baldree'));
});

// --- Extra coverage ---
test('finishRead with no current read creates a finished read (finish defaults to now)', () => {
  const b0 = want();
  const b = apply(b0, C.finishRead(b0, { rating: 3 }, T1));
  assert.equal(b.reads.length, 1); assert.equal(b.reads[0].status, 'read'); assert.equal(b.reads[0].finish, T1);
  assert.ok(b.reads[0].readId); assert.equal(C.timesRead(b), 1);
});
test('finishRead clamps bad ratings and never stores NaN', () => {
  let b = want();
  b = apply(b, C.startReading(b, T0));
  b = apply(b, C.finishRead(b, { rating: NaN, review: 5, finish: 'x' }, T1));
  assert.equal(b.reads[0].rating, 0); assert.equal(b.reads[0].review, ''); assert.equal(b.reads[0].finish, T1);
});
test('no page count: finishRead keeps a finite position', () => {
  let b = want({ pageCount: 0 });
  b = apply(b, C.startReading(b, T0));
  b = apply(b, C.finishRead(b, {}, T1));
  assert.ok(Number.isFinite(b.currentPos));
});
test('startReading resumes a paused read instead of adding one', () => {
  let b = want();
  b = apply(b, C.startReading(b, T0));
  b = apply(b, C.pauseRead(b, T1));
  assert.equal(b.status, 'paused'); assert.equal(b.reads[0].status, 'paused');
  b = apply(b, C.startReading(b, T2));
  assert.equal(b.reads.length, 1); assert.equal(b.reads[0].status, 'reading'); assert.equal(b.status, 'reading');
});
test('pauseRead and markWant without a current read', () => {
  const b0 = want();
  const p = apply(b0, C.pauseRead(b0, T0));
  assert.equal(p.status, 'paused'); assert.equal(p.reads.length, 1); assert.equal(p.reads[0].status, 'paused');
  const w = apply(p, C.markWant(p));
  assert.equal(w.status, 'want'); assert.equal(w.reads.length, 1);
});
test('setPos clamps to the book total', () => {
  const b = want();
  assert.equal(C.setPos(b, 999, T0).currentPos, 400);
  assert.equal(C.setPos(b, -5, T0).currentPos, 0);
  assert.equal(C.setPos(b, 50, T0).lastReadAt, T0);
});
test('patches never mutate the input book', () => {
  const b = want();
  const snap = JSON.stringify(b);
  C.startReading(b, T0); C.finishRead(b, {}, T0); C.dnfRead(b, {}, T0); C.readAgain(b, T0); C.setPos(b, 3, T0);
  assert.equal(JSON.stringify(b), snap);
});
test('convertPos keeps the fraction when the unit changes', () => {
  const b = want({ currentPos: 100 });
  assert.equal(C.convertPos(b, Object.assign({}, b, { unit: 'percent' })), 25);
  assert.equal(C.convertPos(b, Object.assign({}, b, { pageCount: 200 })), 100);
  const none = want({ pageCount: 0, currentPos: 30 });
  assert.equal(C.convertPos(none, Object.assign({}, none, { unit: 'percent' })), 0);
  // adding a page count in the same edit still converts (30 of a new 200 pages = 15%)
  assert.equal(C.convertPos(none, Object.assign({}, none, { unit: 'percent', pageCount: 200 })), 15);
});
