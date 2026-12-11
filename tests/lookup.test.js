const { loadCore } = require('./load-core');
const { test } = require('node:test'); const assert = require('node:assert');
const C = loadCore();

// Small inline fixtures in the shape the real APIs return.
const GOOGLE_ITEM = {
  kind: 'books#volume', id: 'abc123',
  volumeInfo: {
    title: 'Piranesi', subtitle: 'A Novel', authors: ['Susanna Clarke'], publisher: 'Tor Books',
    publishedDate: '2020-09-15', description: 'Piranesi lives in the House.',
    industryIdentifiers: [{ type: 'ISBN_10', identifier: '0765387565' }, { type: 'ISBN_13', identifier: '9780765387561' }],
    pageCount: 0, categories: ['Fiction / Fantasy', 'Fiction & Fantasy'],
    imageLinks: { smallThumbnail: 'http://books.google.com/books/content?id=abc123&zoom=5', thumbnail: 'http://books.google.com/books/content?id=abc123&zoom=1' },
    language: 'en'
  }
};
const OL_DOC = {
  key: '/works/OL20001W', title: 'Piranesi', author_name: ['Susanna Clarke'], number_of_pages_median: 352,
  isbn: ['0765387565', '9781635575637', '9780765387561'], subject: ['Fantasy', 'Labyrinths', 'Fiction', 'Statues', 'Tides', 'Memory'],
  cover_i: 10446581, first_publish_year: 2020
};

test('mapGoogleBook', () => {
  const b = C.mapGoogleBook(GOOGLE_ITEM);
  assert.equal(b.isbn13, '9780765387561'); assert.equal(b.isbn10, '0765387565');
  assert.ok(b.cover.startsWith('https://'));
  assert.deepEqual(b.tags, ['Fiction', 'Fantasy']);
  assert.equal(b.title, 'Piranesi'); assert.equal(b.subtitle, 'A Novel'); assert.deepEqual(b.authors, ['Susanna Clarke']);
  assert.equal(b.publisher, 'Tor Books'); assert.equal(b.publishedDate, '2020-09-15'); assert.equal(b.language, 'en');
  assert.equal(b.pageCount, 0);
});
test('mapGoogleBook survives junk and rejects unsafe covers', () => {
  assert.equal(C.mapGoogleBook(null).title, '');
  assert.deepEqual(C.mapGoogleBook({ volumeInfo: { authors: 'x', categories: 5 } }).authors, []);
  assert.equal(C.mapGoogleBook({ volumeInfo: { imageLinks: { thumbnail: 'javascript:alert(1)' } } }).cover, '');
  assert.equal(C.mapGoogleBook({ volumeInfo: { imageLinks: { smallThumbnail: 'http://x.test/a.jpg' } } }).cover, 'https://x.test/a.jpg');
});
test('mapOpenLibrary', () => {
  const b = C.mapOpenLibrary(OL_DOC);
  assert.equal(b.pageCount, 352);
  assert.equal(b.isbn13, '9781635575637'); assert.equal(b.isbn10, '0765387565');
  assert.deepEqual(b.tags, ['Fantasy', 'Labyrinths', 'Fiction', 'Statues', 'Tides']);
  assert.equal(b.cover, 'https://covers.openlibrary.org/b/id/10446581-L.jpg');
  assert.equal(C.mapOpenLibrary({ title: 'X' }).cover, '');
});
test('mergeLookup fills gaps only', () => {
  const m = C.mergeLookup(C.mapGoogleBook(GOOGLE_ITEM), C.mapOpenLibrary(OL_DOC));
  assert.equal(m.pageCount, 352); assert.equal(m.title, 'Piranesi');
  assert.equal(m.isbn13, '9780765387561');                       // primary kept
  assert.ok(m.cover.indexOf('books.google.com') > 0);
  const m2 = C.mergeLookup({ title: '', authors: [], tags: [] }, { title: 'B', authors: ['A'], tags: ['t'] });
  assert.equal(m2.title, 'B'); assert.deepEqual(m2.authors, ['A']); assert.deepEqual(m2.tags, ['t']);
});
test('isIsbn', () => {
  assert.equal(C.isIsbn('978-0-7653-8756-1'), true); assert.equal(C.isIsbn('piranesi'), false);
  assert.equal(C.isIsbn('0 7653 8756 5'), true); assert.equal(C.isIsbn('080442957X'), true);
  assert.equal(C.isIsbn('97807653875X1'), false); assert.equal(C.isIsbn('12345'), false); assert.equal(C.isIsbn(null), false);
});
test('safeCover', () => {
  assert.equal(C.safeCover('https://a.test/x.jpg'), 'https://a.test/x.jpg');
  assert.equal(C.safeCover('data:image/png;base64,AAA'), 'data:image/png;base64,AAA');
  assert.equal(C.safeCover('http://a.test/x.jpg'), '');
  assert.equal(C.safeCover(' javascript:alert(1)'), '');
  assert.equal(C.safeCover(undefined), '');
});
test('findDuplicate by isbn, then title+author', () => {
  const books = [
    { id: 'a', title: 'Piranesi', authors: ['Susanna Clarke'], isbn13: '9780765387561' },
    { id: 'b', title: 'Babel', authors: ['R. F. Kuang'], isbn10: '0063021420' },
    { id: 'c', title: 'Circe', authors: ['Madeline Miller'] }
  ];
  assert.equal(C.findDuplicate(books, { title: 'Other', isbn13: '978-0765387561' }).id, 'a');
  assert.equal(C.findDuplicate(books, { title: 'Other', isbn10: '0063021420' }).id, 'b');
  assert.equal(C.findDuplicate(books, { title: '  circe ', authors: ['madeline miller'] }).id, 'c');
  assert.equal(C.findDuplicate(books, { title: 'Circe', authors: ['Someone Else'] }), null);
  assert.equal(C.findDuplicate(books, { title: 'New', isbn13: '9780000000002' }), null);
  assert.equal(C.findDuplicate(null, { title: 'Circe' }), null);
});
test('filterBooks search matches title and author, case-insensitive', () => {
  const books = [
    { id: 'a', title: 'Piranesi', authors: ['Susanna Clarke'] },
    { id: 'b', title: 'Babel', authors: ['R. F. Kuang'] },
    { id: 'c', title: 'Jonathan Strange & Mr Norrell', authors: ['Susanna Clarke'] }
  ];
  assert.deepEqual(C.filterBooks(books, { q: 'PIRAN' }, 'title').map(b => b.id), ['a']);
  assert.deepEqual(C.filterBooks(books, { q: 'clarke' }, 'title').map(b => b.id), ['c', 'a']);
  assert.deepEqual(C.filterBooks(books, { q: '' }, 'title').map(b => b.id), ['b', 'c', 'a']);
});
test('filterBooks filters and sorts', () => {
  const Y = (y, m) => Date.UTC(y, m || 0, 15);
  const books = [
    { id: 'a', title: 'B', authors: ['Zed'], status: 'read', formats: ['kindle'], tags: ['Fantasy'], createdAt: 3, lastReadAt: 10,
      reads: [{ readId: 'r1', status: 'read', finish: Y(2024), rating: 3 }, { readId: 'r2', status: 'read', finish: Y(2026), rating: 4.5 }] },
    { id: 'b', title: 'a', authors: ['Amy'], status: 'want', formats: ['paperback'], tags: ['Sci-fi'], createdAt: 1, lastReadAt: 0 },
    { id: 'c', title: 'C', authors: ['Max'], status: 'read', formats: ['paperback', 'kindle'], tags: ['Fantasy'], createdAt: 2, lastReadAt: 50,
      reads: [{ readId: 'r3', status: 'read', finish: Y(2025), rating: 4 }] }
  ];
  const ids = (f, s) => C.filterBooks(books, f, s).map(b => b.id);
  assert.deepEqual(ids({ status: 'read' }, 'title'), ['a', 'c']);
  assert.deepEqual(ids({ format: 'kindle' }, 'title'), ['a', 'c']);
  assert.deepEqual(ids({ tag: 'Fantasy' }, 'title'), ['a', 'c']);
  assert.deepEqual(ids({ rating: 4 }, 'title'), ['a', 'c']);                // at least 4 stars, latest read
  assert.deepEqual(ids({ year: 2026 }, 'title'), ['a']);                    // latest read's finish year
  assert.deepEqual(ids({ year: 2024 }, 'title'), []);
  assert.deepEqual(ids({}, 'author'), ['b', 'c', 'a']);
  assert.deepEqual(ids({}, 'rating'), ['a', 'c', 'b']);
  assert.deepEqual(ids({}, 'added'), ['a', 'c', 'b']);
  assert.deepEqual(ids({}, 'recent'), ['c', 'a', 'b']);
  assert.deepEqual(ids({}, 'bogus'), ['c', 'a', 'b']);                      // unknown sort → recent
  assert.equal(C.filterBooks(null, {}, 'title').length, 0);
});
test('filter helpers: bookRating, bookYear', () => {
  assert.equal(C.bookRating({ status: 'read', reads: [{ readId: 'x', status: 'read', rating: 3.5 }] }), 3.5);
  assert.equal(C.bookYear({ reads: [{ readId: 'x', status: 'read', finish: Date.UTC(2025, 5, 1) }] }), 2025);
  assert.equal(C.bookYear({}), 0);
});

test('mapOpenLibrary drops junk subjects and keeps at most 5', () => {
  const b = C.mapOpenLibrary({ title: 'X', subject: [
    'nyt:combined-print-and-e-book-fiction=2020-10-04', 'form:novel', 'genre:fantasy', 'New York Times bestseller',
    'Fiction, fantasy, general, and a very long subject name', 'Fantasy', 'Mystery', 'Magic', 'Houses', 'Tides', 'Memory'] });
  assert.deepEqual(b.tags, ['Fantasy', 'Mystery', 'Magic', 'Houses', 'Tides']);
});
test('mapOpenLibrary prefers the given ISBNs and leaves the unknown slot empty', () => {
  const b = C.mapOpenLibrary(OL_DOC, ['9780765387561']);
  assert.equal(b.isbn13, '9780765387561'); assert.equal(b.isbn10, '');
  const b10 = C.mapOpenLibrary(OL_DOC, ['0765387565']);
  assert.equal(b10.isbn10, '0765387565'); assert.equal(b10.isbn13, '');
  const none = C.mapOpenLibrary(OL_DOC, ['9999999999999']);        // not in the doc: plain mapping
  assert.equal(none.isbn13, '9781635575637');
});
test('mergeLookup never mixes fallback ISBNs into a primary that has one', () => {
  const g = { title: 'P', authors: [], isbn13: '', isbn10: '0765387565', pageCount: 0 };
  const m = C.mergeLookup(g, C.mapOpenLibrary(OL_DOC));
  assert.equal(m.isbn10, '0765387565'); assert.equal(m.isbn13, '');  // OL's other-edition 13 not taken
  assert.equal(m.pageCount, 352);
  const m2 = C.mergeLookup({ title: 'P', isbn13: '', isbn10: '' }, C.mapOpenLibrary(OL_DOC));
  assert.equal(m2.isbn13, '9781635575637');                         // primary had none: fallback fills
});
test('withIsbn puts the searched ISBN in its slot', () => {
  const b = C.mapOpenLibrary(OL_DOC);
  assert.equal(C.withIsbn(b, '978-0-7653-8756-1').isbn13, '9780765387561');
  assert.equal(C.withIsbn(b, '0765387565').isbn10, '0765387565');
  assert.equal(C.withIsbn(b, 'nope').isbn13, b.isbn13);
});
test('mergeLookup: Google\'s match without a cover keeps its details and takes Open Library\'s cover', () => {
  const g = { title: 'The Lantern Keeper', authors: ['Mira Quill'], cover: '', description: 'From Google.', pageCount: 312, isbn13: '', isbn10: '' };
  const ol = { title: 'Lantern Keeper', authors: ['Mira Quill'], cover: 'https://img.test/ol.jpg', description: '', pageCount: 0 };
  const m = C.mergeLookup(g, ol);
  assert.equal(m.cover, 'https://img.test/ol.jpg');
  assert.equal(m.description, 'From Google.'); assert.equal(m.pageCount, 312); assert.equal(m.title, 'The Lantern Keeper');
});
