const { test } = require('node:test'); const assert = require('node:assert');
const { loadCore } = require('./load-core');
const C = loadCore();

const n = C.newNote({ bookId: 'A', type: 'note', text: 'A thought' }, 1000);
const e = C.editNote(n, { text: 'A better thought' }, 5000);
const plain = (v) => JSON.parse(JSON.stringify(v));

// --- Brief tests ---
test('new note is stamped and position stays empty unless given', () => { assert.equal(n.createdAt, 1000); assert.equal(n.position, null); });
test('editing keeps the original time and marks edited', () => { assert.equal(e.createdAt, 1000); assert.equal(e.editedAt, 5000); });
test('search matches text, tag and book title', () => {
  const books = { A: { id: 'A', title: 'Piranesi' }, B: { id: 'B', title: 'Dune' } };
  const notes = [
    C.newNote({ bookId: 'A', text: 'The beauty of the House is immeasurable' }, 1),
    C.newNote({ bookId: 'B', text: 'Fear is the mind-killer', tags: ['Fear'] }, 2),
    C.newNote({ bookId: 'B', text: 'Spice must flow' }, 3)
  ];
  assert.deepEqual(C.searchNotes(notes, books, 'HOUSE').map((x) => x.text), ['The beauty of the House is immeasurable']);
  assert.deepEqual(C.searchNotes(notes, books, 'fear').map((x) => x.bookId), ['B']);
  assert.deepEqual(C.searchNotes(notes, books, 'dune').map((x) => x.text), ['Fear is the mind-killer', 'Spice must flow']);
  assert.equal(C.searchNotes(notes, books, 'zzz').length, 0);
});
test('sort by position puts unplaced notes last', () => {
  const notes = [
    C.newNote({ bookId: 'A', text: 'no page, old' }, 1),
    C.newNote({ bookId: 'A', text: 'p. 50', position: 50 }, 2),
    C.newNote({ bookId: 'A', text: 'p. 10', position: 10 }, 3),
    C.newNote({ bookId: 'A', text: 'no page, new' }, 4)
  ];
  assert.deepEqual(C.sortNotes(notes, 'position').map((x) => x.text), ['p. 10', 'p. 50', 'no page, new', 'no page, old']);
  assert.deepEqual(C.sortNotes(notes, 'date').map((x) => x.text), ['no page, new', 'p. 10', 'p. 50', 'no page, old']);
});
test('shrinkTarget', () => { assert.deepEqual(plain(C.shrinkTarget(4000, 3000)), { w: 800, h: 600 }); assert.deepEqual(plain(C.shrinkTarget(400, 300)), { w: 400, h: 300 }); });

// --- Extra coverage ---
test('newNote: a full note survives normalizeNote unchanged', () => {
  const full = C.newNote({ bookId: 'A', type: 'quote', text: '  It was a pleasure to burn.  ', position: 3, unit: 'page', tags: [' Fire ', 'fire', '', 'books'], photo: 'data:image/jpeg;base64,AAAA' }, 2000);
  assert.ok(full.id.length > 0);
  assert.equal(full.text, 'It was a pleasure to burn.');
  assert.equal(full.position, 3);
  assert.equal(full.type, 'quote');
  assert.equal(full.editedAt, 0);
  assert.deepEqual(plain(full.tags), ['Fire', 'books']);
  assert.deepEqual(plain(C.normalizeNote(full)), plain(full));
});
test('newNote: position 0 is kept, junk positions are empty, ids are unique', () => {
  assert.equal(C.newNote({ bookId: 'A', text: 'x', position: 0 }, 1).position, 0);
  assert.equal(C.newNote({ bookId: 'A', text: 'x', position: NaN }, 1).position, null);
  assert.equal(C.newNote({ bookId: 'A', text: 'x', position: '12' }, 1).position, null);
  assert.notEqual(C.newNote({ text: 'a' }, 1).id, C.newNote({ text: 'a' }, 1).id);
});
test('editNote: keeps id, book and time; changes only what the patch names; input untouched', () => {
  const q = C.newNote({ bookId: 'A', type: 'quote', text: 'old', position: 40, tags: ['a'] }, 1000);
  const before = plain(q);
  const ed = C.editNote(q, { text: 'new', position: null, bookId: 'Z', createdAt: 1, id: 'hack' }, 9000);
  assert.equal(ed.id, q.id); assert.equal(ed.bookId, 'A'); assert.equal(ed.createdAt, 1000);
  assert.equal(ed.text, 'new'); assert.equal(ed.position, null); assert.equal(ed.type, 'quote');
  assert.deepEqual(plain(ed.tags), ['a']);
  assert.equal(ed.editedAt, 9000);
  assert.deepEqual(plain(q), before);
});
test('searchNotes: empty query returns every note; a missing book is fine', () => {
  const notes = [C.newNote({ bookId: 'gone', text: 'x' }, 1), C.newNote({ bookId: 'gone', text: 'y' }, 2)];
  assert.equal(C.searchNotes(notes, {}, '  ').length, 2);
  assert.equal(C.searchNotes(notes, null, 'x').length, 1);
  assert.equal(C.searchNotes(null, {}, 'x').length, 0);
});
test('sortNotes: does not mutate its input', () => {
  const notes = [C.newNote({ text: 'a' }, 1), C.newNote({ text: 'b' }, 2)];
  C.sortNotes(notes, 'date');
  assert.deepEqual(notes.map((x) => x.text), ['a', 'b']);
});
test('shrinkTarget: portrait, custom max, and junk input', () => {
  assert.deepEqual(plain(C.shrinkTarget(3000, 4000)), { w: 600, h: 800 });
  assert.deepEqual(plain(C.shrinkTarget(1200, 900, 600)), { w: 600, h: 450 });
  assert.deepEqual(plain(C.shrinkTarget(800, 800)), { w: 800, h: 800 });
  assert.deepEqual(plain(C.shrinkTarget(0, 100)), { w: 0, h: 0 });
});
