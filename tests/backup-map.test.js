const { test } = require('node:test'); const assert = require('node:assert');
const { loadCore } = require('./load-core');
const C = loadCore();
const plain = (v) => JSON.parse(JSON.stringify(v));
const MIN = 60000;
const at = (d, h, min) => new Date(2026, 4, d, h || 0, min || 0).getTime();   // May 2026, local time

// ---- made-up Bookmory backup rows: {store, key, value: JSON text, deleted} ----
const row = (store, key, o, deleted) => ({ store: store, key: key, value: JSON.stringify(o), deleted: deleted === undefined ? null : deleted });
const K1 = '1700000000000001', K2 = '1700000000000002', K3 = '1700000000000003';
const lantern = (o) => Object.assign({ title: 'The Lantern Keeper', author: 'Mira Quill', authors: ['Mira Quill', 'Otto Fenn'],
  page_type: 'PAGE', total_page: 320.0, real_total_page: 320.0, book_type: 'paperBook', status_list: [], reads: [] }, o);
const read = (nth, status, o) => Object.assign({ nth: nth, status: status, start: 0, end: 0, star: 0.0, comment: '', page: 0.0,
  page_log_list: [], read_timer_list: [] }, o);
const timer = (start, min) => ({ read_started_at: start, elapsed_sec: min * 60, created_at: start + min * MIN });
const entry = (page, t) => ({ page: page, created_at: t });
const one = (o) => C.mapBackup([row('books', K1, lantern(o))]);
const pages = (m) => m.sessions.map((s) => [s.fromPos, s.toPos]);
// The id the spreadsheet import gives the same title and author.
function sheetId(title, authors) {
  return C.mapBookmory([{ name: 'Book list', rows: [['Title', 'Authors', 'Read status'], [title, authors, 'To read']] }]).books[0].id;
}
const LID = sheetId('The Lantern Keeper', 'Mira Quill, Otto Fenn');

// ---- a hand-built ZIP: files = [{name, data: Buffer, method, usize}]; data is written as it is ----
function zip(files, comment) {
  const parts = [], dir = []; let pos = 0;
  files.forEach((f) => {
    const name = Buffer.from(f.name), extra = Buffer.from(f.extra || ''), m = f.method || 0, u = f.usize === undefined ? f.data.length : f.usize;
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(m, 8); l.writeUInt32LE(f.data.length, 18);
    l.writeUInt32LE(u, 22); l.writeUInt16LE(name.length, 26); l.writeUInt16LE(extra.length, 28);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(m, 10); c.writeUInt32LE(f.data.length, 20);
    c.writeUInt32LE(u, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(f.at === undefined ? pos : f.at, 42);
    parts.push(l, name, extra, f.data); dir.push(c, name);
    pos += 30 + name.length + extra.length + f.data.length;
  });
  const cd = Buffer.concat(dir), note = Buffer.from(comment || ''), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10);
  e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(pos, 16); e.writeUInt16LE(note.length, 20);
  return new Uint8Array(Buffer.concat(parts.concat(cd, e, note)));
}
const kindOf = (fn) => { try { fn(); } catch (e) { return e.kind; } return 'no error'; };

// ---- zipEntries ----
test('zipEntries lists stored and deflated entries', () => {
  const packed = require('node:zlib').deflateRawSync(Buffer.from('hello hello hello hello'));
  const z = zip([{ name: 'new_bookmory.db', data: Buffer.from('DATA'), extra: 'xx' }, { name: 'images/books/bóok_1.jpg', data: packed, method: 8, usize: 23 }], 'a comment');
  const list = C.zipEntries(z);
  assert.deepEqual(plain(list).map((e) => [e.name, e.method, e.csize, e.usize]),
    [['new_bookmory.db', 0, 4, 4], ['images/books/bóok_1.jpg', 8, packed.length, 23]]);
  const data = (e) => Buffer.from(z.slice(e.offset, e.offset + e.csize));
  assert.equal(data(list[0]).toString(), 'DATA');
  assert.equal(require('node:zlib').inflateRawSync(data(list[1])).toString(), 'hello hello hello hello');
  assert.deepEqual(plain(C.zipEntries(zip([]))), []);
});
test('zipEntries: a non-ZIP is notbackup, a cut-off ZIP is damaged', () => {
  [new Uint8Array(0), new Uint8Array([0x50, 0x4b]), new Uint8Array(Buffer.from('\xff\xd8\xff\xe0 a photo, renamed', 'latin1')), null].forEach((b) =>
    assert.equal(kindOf(() => C.zipEntries(b)), 'notbackup'));
  const z = zip([{ name: 'a.txt', data: Buffer.from('one') }, { name: 'b.txt', data: Buffer.from('two') }]);
  for (let n = 4; n < z.length; n++) assert.equal(kindOf(() => C.zipEntries(z.slice(0, n))), 'damaged', 'cut at ' + n);
  assert.equal(kindOf(() => C.zipEntries(zip([{ name: 'a', data: Buffer.from('x'), method: 12 }]))), 'damaged');
  assert.equal(kindOf(() => C.zipEntries(zip([{ name: 'a', data: Buffer.from('x'), at: 9999 }]))), 'damaged');
  assert.equal(kindOf(() => { const y = z.slice(); y[z.length - 22 - 51 - 51 + 20] = 200; C.zipEntries(y); }), 'damaged');   // first entry runs past the data
});

// ---- books ----
test('book fields', () => {
  const m = C.mapBackup([
    row('collections', 7, { name: 'Book club' }), row('collections', '8', { name: 'Comfort' }),
    row('books', K1, lantern({ publisher: ' Hollow Press ', isbn: '978-1-23456-789-7', publication_date: '2019/04/07', language: 'English',
      description: 'A keeper.', book_type: 'eBook', tags: '#Cozy#Slow Burn', collection_keys: ['7', 8, 'gone'], created_at: at(1) })),
    row('books', K2, { title: 'Paper Moons', author: 'Ada Wren', book_type: 'paperBook', isbn: '0-306-40615-2', publication_date: '2021', page_type: 'PAGE', total_page: 676.0 })
  ]);
  const b = m.books[0], p = m.books[1];
  assert.equal(b.id, LID); assert.equal(p.id, sheetId('Paper Moons', 'Ada Wren'));
  assert.equal(b.title, 'The Lantern Keeper'); assert.deepEqual(plain(b.authors), ['Mira Quill', 'Otto Fenn']); assert.deepEqual(plain(p.authors), ['Ada Wren']);
  assert.equal(b.importedFrom, 'bookmory'); assert.equal(b.owned, false);
  assert.deepEqual(plain(b.formats), ['kindle']); assert.equal(b.source, 'ku');
  assert.deepEqual(plain(p.formats), ['paperback']); assert.equal(p.source, 'owned'); assert.equal(p.owned, false);
  assert.deepEqual(plain(b.tags), ['Cozy', 'Slow Burn', 'Book club', 'Comfort']); assert.deepEqual(plain(b.collections), ['Book club', 'Comfort']);
  assert.equal(b.publisher, 'Hollow Press'); assert.equal(b.publishedDate, '2019-04-07'); assert.equal(p.publishedDate, '2021');
  assert.equal(b.language, 'en'); assert.equal(b.description, 'A keeper.');
  assert.equal(b.isbn13, '9781234567897'); assert.equal(b.isbn10, ''); assert.equal(p.isbn10, '0306406152');
  assert.equal(b.unit, 'page'); assert.equal(b.pageCount, 320); assert.equal(p.pageCount, 676);
  assert.equal(m.backup, true); assert.equal(m.merged, 0); assert.deepEqual(plain(m.unmatched), []);
  m.books.forEach((x) => assert.deepEqual(plain(x), plain(C.normalizeBook(x))));
});
test('a wishlist book with no reads is want and not owned', () => {
  const b = one({ wishlist: true, status_list: ['NOT_STARTED'] }).books[0];
  assert.equal(b.status, 'want'); assert.equal(b.owned, false); assert.deepEqual(plain(b.reads), []); assert.deepEqual(plain(b.tags), []);
});
test('series number 2 + 0.5 is 2.5, and 0 + 0 is null', () => {
  const get = (o) => { const b = C.mapBackup([row('series', '55', { name: 'Harbour Lights' }), row('books', K1, lantern(o))]).books[0]; return [b.series, b.seriesNumber]; };
  assert.deepEqual(get({ series_key: '55', series_number: 2, series_number_decimal: 0.5 }), ['Harbour Lights', 2.5]);
  assert.deepEqual(get({ series_key: 55, series_number: 3, series_number_decimal: 0 }), ['Harbour Lights', 3]);
  assert.deepEqual(get({ series_key: '55', series_number: 0, series_number_decimal: 0.0 }), ['Harbour Lights', null]);
  assert.deepEqual(get({ series_key: '', series_number: 2 }), ['', null]);
  assert.deepEqual(get({ series_key: 'gone', series_number: 2 }), ['', null]);
});
test('images: an https picture goes to cover, an embedded one to images', () => {
  const m = C.mapBackup([
    row('books', K1, lantern({ image: 'https://covers.example/l.jpg' })),
    row('books', K2, { title: 'Paper Moons', author: 'Ada Wren', image: 'bookmory_data/images/books/book_' + K2 + '.jpg' }),
    row('books', K3, { title: 'Quiet Rivers', author: 'Ben Holt', image: 'http://covers.example/images/books/q.jpg' })
  ]);
  assert.deepEqual(m.books.map((b) => b.cover), ['https://covers.example/l.jpg', '', '']);
  assert.deepEqual(plain(m.images), { [m.books[1].id]: 'book_' + K2 + '.jpg' });
});

// ---- reads ----
test('status: DONE read, GIVE_UP dnf with dnfPos = page, READING reading, PAUSE paused', () => {
  const get = (status) => one({ cur_page: 120.0, reads: [read(1, status, { start: at(1), end: at(3), page: 120.0 })] }).books[0];
  const done = get('DONE'), gave = get('GIVE_UP'), reading = get('READING'), paused = get('PAUSE');
  assert.deepEqual([done, gave, reading, paused].map((b) => [b.status, b.reads[0].status, b.reads[0].dnfPos]),
    [['read', 'read', 0], ['dnf', 'dnf', 120], ['reading', 'reading', 0], ['paused', 'paused', 0]]);
  assert.deepEqual([done, gave, reading, paused].map((b) => b.reads[0].finish), [at(3), at(3), 0, 0]);
  assert.equal(reading.currentPos, 120);
  // the latest read decides, whatever order the list is in
  const b = one({ reads: [read(2, 'PAUSE'), read(1, 'DONE')] }).books[0];
  assert.equal(b.status, 'paused'); assert.deepEqual(plain(b.reads).map((r) => r.status), ['read', 'paused']);
});
test('DONE + NOT_STARTED adds the tag Read again', () => {
  const b = one({ status_list: ['DONE', 'NOT_STARTED'], tags: 'Cozy', reads: [read(1, 'DONE')] }).books[0];
  assert.deepEqual(plain(b.tags), ['Cozy', 'Read again']); assert.equal(b.status, 'read');
  assert.deepEqual(plain(one({ status_list: ['DONE'], reads: [read(1, 'DONE')] }).books[0].tags), []);
});
test('read ID is bm-<key>-<nth>; star is the rating; comment is the review', () => {
  const b = one({ reads: [read(1, 'DONE', { start: at(1, 9), end: at(2, 21), star: 4.5, comment: 'Lovely' }), read(3, 'DONE', { star: 0.0 })] }).books[0];
  assert.deepEqual(plain(b.reads), [
    { readId: LID + '-1', start: at(1, 9), finish: at(2, 21), status: 'read', rating: 4.5, review: 'Lovely', dnfReason: '', dnfPos: 0, prevPos: null },
    { readId: LID + '-3', start: 0, finish: 0, status: 'read', rating: 0, review: '', dnfReason: '', dnfPos: 0, prevPos: null }
  ]);
  // a missing or repeated nth still gets an id of its own
  assert.deepEqual(plain(one({ reads: [read(1, 'DONE'), read(1, 'DONE'), read(undefined, 'READING')] }).books[0].reads).map((r) => r.readId), [LID + '-1', LID + '-2', LID + '-3']);
});

// ---- sessions ----
test('one session per timer', () => {
  const m = one({ reads: [read(1, 'READING', { read_timer_list: [timer(at(2, 20), 30), timer(at(1, 20), 45), timer(at(3, 20), 0)] })] });
  assert.deepEqual(plain(m.sessions), [[at(1, 20), 45], [at(2, 20), 30]].map((x) => ({
    id: LID + '-t' + x[0], bookId: LID, readId: LID + '-1', start: x[0], end: x[0] + x[1] * MIN, pausedMs: 0, durationMs: x[1] * MIN,
    fromPos: 0, toPos: 0, unit: 'page', device: '', source: 'import', needsReview: false })));
  assert.equal(m.books[0].lastReadAt, at(2, 20));
  assert.equal(one({ reads: [read(1, 'READING', { read_timer_list: [{ read_started_at: at(1), elapsed_sec: 95 }] })] }).sessions[0].durationMs, 95000);
});
test('two timers with one start time: the longer one is kept', () => {
  const m = one({ reads: [read(1, 'DONE', { read_timer_list: [timer(at(1, 20), 10)] }), read(2, 'DONE', { read_timer_list: [timer(at(1, 20), 25)] })] });
  assert.deepEqual(m.sessions.map((s) => [s.durationMs, s.readId]), [[25 * MIN, LID + '-2']]);
});
test('pages: each session ends at the entry nearest its end, within 15 minutes, used once', () => {
  const two = [timer(at(1, 20), 30), timer(at(2, 20), 30)];
  const run = (log, timers) => pages(one({ reads: [read(1, 'READING', { read_timer_list: timers || two, page_log_list: log })] }));
  assert.deepEqual(run([entry(40.0, at(1, 20, 31)), entry(65.0, at(2, 20, 30))]), [[0, 40], [40, 65]]);
  assert.deepEqual(run([entry(65.0, at(2, 20, 30)), entry(40.0, at(1, 20, 31))]), [[0, 40], [40, 65]]);   // any list order
  assert.deepEqual(run([entry(40, at(1, 20, 30)), entry(65, at(2, 20, 46))]), [[0, 40], [40, 40]]);      // 16 minutes late
  assert.deepEqual(run([entry(40, at(1, 20, 30)), entry(65, at(2, 20, 45))]), [[0, 40], [40, 65]]);      // 15 minutes late
  // back to back, one entry: the session that ended nearest gets it
  assert.deepEqual(run([entry(50, at(1, 20, 21))], [timer(at(1, 20), 10), timer(at(1, 20, 11), 9)]), [[0, 0], [0, 50]]);
  // the first entry was typed after the next session had started; the start page still follows on
  assert.deepEqual(run([entry(50, at(1, 20, 12)), entry(70, at(1, 20, 40))], [timer(at(1, 20), 10), timer(at(1, 20, 11), 29)]), [[0, 50], [50, 70]]);
  // an entry from before the first session is where it started, not where it ended
  assert.deepEqual(run([entry(30, at(1, 19, 58))], [timer(at(1, 20), 5)]), [[30, 30]]);
  assert.deepEqual(run([entry(30, at(1, 19, 58)), entry(44, at(1, 20, 15))], [timer(at(1, 20), 5)]), [[30, 44]]);
});
test('a backwards entry counts no pages, and the next session starts there', () => {
  const m = one({ reads: [read(1, 'READING', { read_timer_list: [1, 2, 3].map((d) => timer(at(d, 20), 30)),
    page_log_list: [entry(65, at(1, 20, 30)), entry(50, at(2, 20, 30)), entry(80, at(3, 20, 30))] })] });
  assert.deepEqual(pages(m), [[0, 65], [65, 65], [50, 80]]);
  assert.equal(m.sessions[1].durationMs, 30 * MIN);
});
test('each read keeps its own positions', () => {
  const r = (n, d, p) => read(n, 'DONE', { read_timer_list: [timer(at(d, 20), 30)], page_log_list: [entry(p, at(d, 20, 30))] });
  assert.deepEqual(pages(one({ reads: [r(1, 1, 320), r(2, 9, 25)] })), [[0, 320], [0, 25]]);
});
test('percent book', () => {
  const m = one({ page_type: 'PERCENT', total_page: 100.0, real_total_page: 412.0, cur_page: 45.5, reads: [read(1, 'READING', { page_type: 'PERCENT',
    read_timer_list: [timer(at(1, 20), 30)], page_log_list: [entry(45.5, at(1, 20, 30))] })] });
  assert.equal(m.books[0].unit, 'percent'); assert.equal(m.books[0].pageCount, 412); assert.equal(m.books[0].currentPos, 45.5);
  assert.deepEqual(plain(m.sessions).map((s) => [s.fromPos, s.toPos, s.unit]), [[0, 45.5, 'percent']]);
  // an older read kept in pages is given in the book's unit
  const g = one({ page_type: 'PERCENT', total_page: 100, real_total_page: 400, reads: [read(1, 'GIVE_UP', { page_type: 'PAGE', page: 100,
    read_timer_list: [timer(at(1, 20), 30)], page_log_list: [entry(100, at(1, 20, 30))] })] });
  assert.equal(g.books[0].reads[0].dnfPos, 25); assert.deepEqual([g.sessions[0].toPos, g.sessions[0].unit], [25, 'percent']);
});
test('no estimated sessions are ever made', () => {
  const m = one({ reads: [read(1, 'DONE', { start: at(1), end: at(5), page_log_list: [entry(320, at(5))] })] });
  assert.deepEqual(plain(m.sessions), []); assert.equal(m.books[0].reads.length, 1);
});

// ---- two rows for one book ----
const TWO = [
  row('books', K1, lantern({ title: 'THE LANTERN  KEEPER', authors: ['mira quill'], tags: '#Mystery', reads: [
    read(1, 'READING', { star: 2, read_timer_list: [timer(at(1, 20), 10), timer(at(6, 20), 5)], page_log_list: [entry(20, at(1, 20, 10))] })] })),
  row('books', K2, lantern({ tags: '#Cozy', reads: [read(1, 'DONE', { star: 3 }),
    read(2, 'DONE', { star: 5, read_timer_list: [timer(at(6, 20), 40)], page_log_list: [entry(90, at(6, 20, 40))] })] })),
  row('books', K3, { title: 'Paper Moons', author: 'Ada Wren' }),
  row('notes', '91', { bid: K1, type: 'THOUGHT', page: 5, content_quill: '[{"insert":"from the other row\\n"}]', created_at: at(1) })
];
test('two rows for one book', () => {
  const m = C.mapBackup(TWO), b = m.books[0];
  assert.equal(m.merged, 1); assert.equal(m.books.length, 2);
  assert.equal(b.id, LID); assert.equal(b.title, 'The Lantern Keeper'); assert.equal(b.status, 'read');
  assert.deepEqual(plain(b.tags), ['Cozy', 'Mystery']);
  // the winner's reads keep their numbers, the other row's get the next free one; the latest read stays last
  assert.deepEqual(plain(b.reads).map((r) => [r.readId, r.status, r.rating]).sort(), [[LID + '-1', 'read', 3], [LID + '-2', 'read', 5], [LID + '-3', 'reading', 2]]);
  assert.equal(b.reads[b.reads.length - 1].readId, LID + '-2');
  const ids = b.reads.map((r) => r.readId);
  m.sessions.forEach((s) => { assert.equal(s.bookId, LID); assert.ok(ids.includes(s.readId)); });
  assert.equal(new Set(m.sessions.map((s) => s.id)).size, m.sessions.length);
  assert.deepEqual(plain(m.sessions).map((s) => [s.start, s.durationMs, s.readId, s.toPos]).sort(), [
    [at(1, 20), 10 * MIN, LID + '-3', 20], [at(6, 20), 40 * MIN, LID + '-2', 90]]);
  assert.deepEqual(m.notes.map((n) => n.bookId), [LID]);
});
test('the order of the rows makes no difference', () => {
  const tie = TWO.concat([row('books', '1700000000000000', lantern({ publisher: 'First', reads: [read(1, 'DONE', { star: 1, end: at(2) })] }))]);
  const want = plain(C.mapBackup(tie));
  assert.deepEqual(plain(C.mapBackup(tie.slice().reverse())), want);
  assert.deepEqual(plain(C.mapBackup([2, 4, 0, 3, 1].map((i) => tie[i]))), want);
  assert.equal(want.books[0].publisher, 'First');   // equally far along: the older row wins
});

// ---- notes ----
test('notes', () => {
  const q = (ops) => JSON.stringify(ops);
  const note = (key, type, ops, o) => row('notes', key, Object.assign({ bid: K1, type: type, page: 0, content_quill: q(ops), created_at: at(2, 21), updated_at: at(2, 22) }, o));
  const m = C.mapBackup([row('books', K1, lantern()),
    note('1', 'BOOK_CONTENT', [{ insert: 'A line\nwith ' }, { insert: 'a break', attributes: { bold: true } }, { insert: '\n' }], { page: 12.0 }),
    note(2, 'THOUGHT', [{ insert: { image: 'x.jpg' } }, { insert: 'My thought\n' }]),
    note('3', 'SUMMARY', { ops: [{ insert: 'Sum' }] }),
    note('4', 'THOUGHT', [{ insert: '\n' }]),
    note('5', 'THOUGHT', [{ insert: 'lost' }], { bid: 'gone' }),
    note('6', 'THOUGHT', [], { content_quill: '[{"insert":"cut' })
  ]);
  assert.deepEqual(plain(m.notes).map((n) => [n.id, n.type, n.text, n.position]), [
    [LID + '-n1', 'quote', 'A line\nwith a break', 12], [LID + '-n2', 'note', 'My thought', null], [LID + '-n3', 'note', 'Sum', null]]);
  m.notes.forEach((n) => { assert.equal(n.bookId, LID); assert.equal(n.createdAt, at(2, 21)); assert.equal(n.source, 'bookmory'); assert.equal(n.unit, 'page'); });
  assert.deepEqual(plain(m.unmatched), ['Note 5', 'Note 6']);
});

// ---- bad rows ----
test('deleted null is kept, deleted 1 is skipped', () => {
  const m = C.mapBackup([row('books', K1, lantern(), null), row('books', K2, { title: 'Paper Moons' }, 1), row('books', K3, { title: 'Quiet Rivers' }, 0)]);
  assert.deepEqual(m.books.map((b) => b.title), ['The Lantern Keeper', 'Quiet Rivers']); assert.deepEqual(plain(m.unmatched), []);
});
test('a row with broken JSON goes to unmatched and the rest still map', () => {
  const m = C.mapBackup([{ store: 'books', key: K2, value: '{"title":"Pap', deleted: null }, { store: 'books', key: K3, value: 'null', deleted: null },
    { store: 'settings', key: 'x', value: '{oops', deleted: null }, row('books', K1, lantern()), row('books', '9', { author: 'No Title' }), null]);
  assert.deepEqual(m.books.map((b) => b.title), ['The Lantern Keeper']);
  assert.deepEqual(plain(m.unmatched), ['Book 9', 'Book ' + K2, 'Book ' + K3]);
});
test('missing or wrong-typed fields never stop the import', () => {
  const junk = [null, undefined, 'x', 7, [], {}, true, [null, 'x', {}]];
  Object.keys(lantern({ series_key: 0, collection_keys: 0, tags: 0, image: 0, isbn: 0, cur_page: 0, author: 0 })).filter((k) => k !== 'title').forEach((k) => junk.forEach((v) => {
    assert.equal(one({ [k]: v }).books.length, 1, k);
  }));
  Object.keys(read(1, 'DONE')).forEach((k) => junk.forEach((v) => {
    const m = one({ reads: [read(1, 'DONE', { [k]: v })] });
    assert.equal(m.books.length, 1, k); m.sessions.forEach((s) => assert.ok(s.durationMs > 0));
  }));
  assert.equal(one({ reads: [read(1, 'READING', { read_timer_list: [null, 'x', {}, { read_started_at: at(1), elapsed_sec: 60 }], page_log_list: [null, {}, { page: 'x', created_at: at(1) }] })] }).sessions.length, 1);
  assert.deepEqual(plain(C.mapBackup(null)), { backup: true, books: [], sessions: [], notes: [], unmatched: [], merged: 0, images: {} });
});
