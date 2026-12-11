const { loadCore } = require('./load-core');
const { test } = require('node:test'); const assert = require('node:assert');
const C = loadCore();

// Made-up books only.
const IMP = { title: 'The Lantern Keeper', authors: ['Mira Quill'] };

// ---- lookupAgrees (loosened) ----
test('lookupAgrees: a leading "The"/"A"/"An" may be missing on either side', () => {
  assert.equal(C.lookupAgrees(IMP, { title: 'Lantern Keeper', authors: ['Mira Quill'] }), true);
  assert.equal(C.lookupAgrees({ title: 'Lantern Keeper', authors: ['Mira Quill'] }, { title: 'The Lantern Keeper', authors: ['Quill'] }), true);
  assert.equal(C.lookupAgrees({ title: 'A Salt Road', authors: ['Ivo Brandt'] }, { title: 'Salt Road: A Novel', authors: ['Ivo Brandt'] }), true);
  assert.equal(C.lookupAgrees({ title: 'An Orchard Year', authors: ['Ivo Brandt'] }, { title: 'The Orchard Year', authors: ['Ivo Brandt'] }), true);
  assert.equal(C.lookupAgrees({ title: 'Lantern Keeper (Book 1)', authors: ['Mira Quill'] }, { title: 'The Lantern Keeper', authors: ['Mira Quill'] }), true);
});
test('lookupAgrees: the imported surname may match any found author', () => {
  assert.equal(C.lookupAgrees(IMP, { title: 'The Lantern Keeper', authors: ['Otto Fenwick', 'Mira Quill'] }), true);
  assert.equal(C.lookupAgrees(IMP, { title: 'The Lantern Keeper', authors: ['Otto Fenwick', 'M. QUILL'] }), true);
});
test('lookupAgrees: still rejects a different book by the same author, or the same title by someone else', () => {
  assert.equal(C.lookupAgrees(IMP, { title: 'The Lantern Thief', authors: ['Mira Quill'] }), false);
  assert.equal(C.lookupAgrees(IMP, { title: 'Lantern', authors: ['Mira Quill'] }), false);
  assert.equal(C.lookupAgrees(IMP, { title: 'Keeper', authors: ['Mira Quill'] }), false);
  assert.equal(C.lookupAgrees(IMP, { title: 'The Lantern Keeper', authors: ['Otto Fenwick'] }), false);
  assert.equal(C.lookupAgrees(IMP, { title: 'The Lantern Keeper', authors: ['Otto Fenwick', 'Quill Otto'] }), false);
  assert.equal(C.lookupAgrees(IMP, { title: 'Lantern Keeper', authors: ['Mira Quillson'] }), false);
  assert.equal(C.lookupAgrees({ title: 'The', authors: ['Mira Quill'] }, { title: 'A', authors: ['Mira Quill'] }), false);
  assert.equal(C.lookupAgrees({ title: 'The Lantern Keeper', authors: [] }, { title: 'The Lantern Keeper', authors: ['Mira Quill'] }), false);
  assert.equal(C.lookupAgrees(IMP, { title: 'The Lantern Keeper', authors: 'Mira Quill' }), false);
});

// ---- pickCovered ----
test('pickCovered: skips an agreeing result without a cover and returns the covered one', () => {
  const bare = { title: 'The Lantern Keeper', authors: ['Mira Quill'], cover: '' };
  const wrong = { title: 'The Lantern Thief', authors: ['Mira Quill'], cover: 'https://img.test/thief.jpg' };
  const unsafe = { title: 'Lantern Keeper', authors: ['Mira Quill'], cover: 'http://img.test/plain.jpg' };
  const good = { title: 'Lantern Keeper: A Novel', authors: ['Otto Fenwick', 'Mira Quill'], cover: 'https://img.test/keeper.jpg' };
  assert.equal(C.pickCovered(IMP, [bare, wrong, unsafe, good]), good);
});
test('pickCovered: null when nothing agrees with a cover', () => {
  assert.equal(C.pickCovered(IMP, [{ title: 'The Lantern Keeper', authors: ['Mira Quill'], cover: '' }]), null);
  assert.equal(C.pickCovered(IMP, [{ title: 'Other Book', authors: ['Mira Quill'], cover: 'https://img.test/o.jpg' }]), null);
  assert.equal(C.pickCovered(IMP, []), null);
  assert.equal(C.pickCovered(IMP, null), null);
  assert.equal(C.pickCovered(IMP, [null, 5, 'x']), null);
});

// ---- booksMissingCovers ----
test('booksMissingCovers: ids of books with an empty cover, in library order', () => {
  const state = { books: [
    { id: 'b3', title: 'Third', cover: '' },
    { id: 'b1', title: 'First', cover: 'https://img.test/1.jpg' },
    { id: 'b2', title: 'Second' },
    { id: 'b4', title: 'Fourth', cover: 'data:image/png;base64,AAAA' },
    { id: '', title: 'No id' },
    null
  ] };
  assert.deepEqual(C.booksMissingCovers(state), ['b3', 'b2']);
  assert.deepEqual(C.booksMissingCovers({}), []);
  assert.deepEqual(C.booksMissingCovers(null), []);
});

// ---- coverChoices ----
test('coverChoices: safe covers only, deduped by URL, first max kept', () => {
  const cands = [
    { title: 'Lantern Keeper', authors: ['Mira Quill'], cover: 'https://img.test/a.jpg' },
    { title: 'No cover', authors: ['Mira Quill'], cover: '' },
    { title: 'Unsafe', authors: ['Mira Quill'], cover: 'http://img.test/b.jpg' },
    { title: 'Script', authors: [], cover: 'javascript:alert(1)' },
    { title: 'Same cover', authors: ['Otto Fenwick'], cover: 'https://img.test/a.jpg' },
    { title: 'Another', authors: ['Otto Fenwick'], cover: 'https://img.test/c.jpg' },
    { title: 'Third', cover: 'https://img.test/d.jpg' },
    null
  ];
  assert.deepEqual(C.coverChoices(cands, 10), [
    { cover: 'https://img.test/a.jpg', title: 'Lantern Keeper', authors: ['Mira Quill'] },
    { cover: 'https://img.test/c.jpg', title: 'Another', authors: ['Otto Fenwick'] },
    { cover: 'https://img.test/d.jpg', title: 'Third', authors: [] }
  ]);
  assert.deepEqual(C.coverChoices(cands, 2).map(function (c) { return c.cover; }), ['https://img.test/a.jpg', 'https://img.test/c.jpg']);
  assert.deepEqual(C.coverChoices(cands, 0), []);
  assert.deepEqual(C.coverChoices(null, 5), []);
});

// ---- coverPatch (Edit book → Save) ----
test('coverPatch: an untouched draft writes nothing, so a cover found while Edit was open stays', () => {
  assert.equal(C.coverPatch('', '', 'https://img.test/found.jpg'), undefined);
  assert.equal(C.coverPatch('https://img.test/a.jpg', 'https://img.test/a.jpg', 'https://img.test/b.jpg'), undefined);
  assert.equal(C.coverPatch('', '', ''), undefined);
});
test('coverPatch: a picked or removed cover is written, through safeCover', () => {
  assert.equal(C.coverPatch('', 'https://img.test/pick.jpg', ''), 'https://img.test/pick.jpg');
  assert.equal(C.coverPatch('https://img.test/a.jpg', '', 'https://img.test/a.jpg'), '');
  assert.equal(C.coverPatch('https://img.test/a.jpg', 'https://img.test/pick.jpg', 'https://img.test/b.jpg'), 'https://img.test/pick.jpg');
  assert.equal(C.coverPatch('', 'http://img.test/plain.jpg', 'https://img.test/a.jpg'), '');
  assert.equal(C.coverPatch('', 'javascript:alert(1)', 'https://img.test/a.jpg'), '');
});
test('coverPatch: nothing to write when the choice already matches the stored cover', () => {
  assert.equal(C.coverPatch('', 'https://img.test/a.jpg', 'https://img.test/a.jpg'), undefined);
  assert.equal(C.coverPatch('https://img.test/a.jpg', 'http://img.test/plain.jpg', ''), undefined);   // unsafe → '' = stored
  assert.equal(C.coverPatch(undefined, null, undefined), undefined);
});

// ---- Use a photo (build 11): a cover photo is a JPEG data URL ----
const PHOTO = 'data:image/jpeg;base64,AAAA';
test('use a photo: safeCover keeps a JPEG data URL cover', () => {
  assert.equal(C.safeCover(PHOTO), PHOTO);
  assert.equal(C.normalizeBook({ id: 'p1', title: 'Snapped', cover: PHOTO }).cover, PHOTO);
});
test('use a photo: a book with a photo cover is not missing a cover', () => {
  const state = { books: [{ id: 'p1', title: 'Snapped', cover: PHOTO }, { id: 'p2', title: 'Bare', cover: '' }] };
  assert.deepEqual(C.booksMissingCovers(state), ['p2']);
});
test('use a photo: Save writes the photo cover picked on Edit', () => {
  assert.equal(C.coverPatch('', PHOTO, ''), PHOTO);
  assert.equal(C.coverPatch('https://img.test/old.jpg', PHOTO, 'https://img.test/old.jpg'), PHOTO);
});
test('use a photo: the books CSV has no cover column, so no base64 lands in a cell', () => {
  const csv = C.exportCSV('books', { books: [{ id: 'p1', title: 'Snapped', cover: PHOTO }] });
  assert.equal(csv.indexOf('base64'), -1);
  assert.equal(csv.split('\r\n')[0].split(',').indexOf('cover'), -1);
});
test('use a photo: one file input, images only, no capture attribute (camera and gallery)', () => {
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  const inputs = html.match(/<input type="file" id="cover-file-in"[^>]*>/g) || [];
  assert.equal(inputs.length, 1);
  assert.match(inputs[0], /accept="image\/\*"/);
  assert.doesNotMatch(inputs[0], /capture/);
  assert.match(html, /<label class="btn small tonal" for="cover-file-in">Use a photo<\/label>/);
});
