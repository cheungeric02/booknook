const { loadCore } = require('./load-core');
const C = loadCore();
const { test } = require('node:test'); const assert = require('node:assert');

const T = (y, mo, d, h, mi) => Date.UTC(y, mo, d, h || 0, mi || 0);   // mo is 0-based (TZ=UTC)

// R1: a daily goal of 0 means "off" and is kept; bad values still fall back to 20.
test('normalizeSettings keeps a daily goal of 0', () => {
  assert.equal(C.normalizeSettings({ dailyGoalMin: 0 }).dailyGoalMin, 0);
  assert.equal(C.normalizeSettings({ dailyGoalMin: 45 }).dailyGoalMin, 45);
  assert.equal(C.normalizeSettings({ dailyGoalMin: -3 }).dailyGoalMin, 20);
  assert.equal(C.normalizeSettings({ dailyGoalMin: NaN }).dailyGoalMin, 20);
  assert.equal(C.normalizeSettings({ dailyGoalMin: '30' }).dailyGoalMin, 20);
  assert.equal(C.normalizeSettings({}).dailyGoalMin, 20);
});

// R3: the Gemini key never leaves in an export or a backup.
test('exportJSON strips the Gemini key', () => {
  const text = C.exportJSON({ settings: { geminiKey: 'secret-key-123', dailyGoalMin: 30 } }, 1);
  assert.ok(text.indexOf('secret-key-123') < 0);
  assert.ok(!('geminiKey' in JSON.parse(text).settings));
  assert.equal(JSON.parse(text).settings.dailyGoalMin, 30);
  assert.equal(C.importJSON(text).settings.geminiKey, '');
  const b = C.makeBackup('2026-12-10', { settings: { geminiKey: 'secret-key-123' } }, 1);
  assert.ok(b.parts.every((p) => p.doc.part.indexOf('secret-key-123') < 0));
});

// R4: rating and review only for a finished book.
test('bookRating and the books CSV show rating/review only for finished books', () => {
  const reading = { id: 'R', title: 'R', status: 'reading', reads: [{ readId: 'r1', status: 'reading', rating: 4, review: 'mid' }] };
  const dnf = { id: 'D', title: 'D', status: 'dnf', reads: [{ readId: 'd1', status: 'dnf', rating: 2, review: 'meh' }] };
  const done = { id: 'F', title: 'F', status: 'read', reads: [{ readId: 'f1', status: 'read', rating: 4.5, review: 'Loved it' }] };
  assert.equal(C.bookRating(reading), 0); assert.equal(C.bookRating(dnf), 0); assert.equal(C.bookRating(done), 4.5);
  const rows = C.exportCSV('books', { books: [reading, dnf, done] }).split('\r\n');
  const cols = rows[0].split(','), ri = cols.indexOf('rating');
  assert.equal(cols[ri + 1], 'spice'); assert.equal(cols[ri + 2], 'spice_before'); assert.equal(cols[ri + 3], 'review');
  assert.deepEqual(rows[1].split(',').slice(ri, ri + 4), ['', '', '', '']);
  assert.deepEqual(rows[2].split(',').slice(ri, ri + 4), ['', '', '', '']);
  assert.deepEqual(rows[3].split(',').slice(ri, ri + 4), ['4.5', '', '', 'Loved it']);
});

// R13: formula-looking text is neutralised in CSVs; numbers are left alone.
test('CSV guards against formula injection', () => {
  const csv = C.exportCSV('notes', { notes: [{ id: 'n1', bookId: 'A', type: 'note', text: '=HYPERLINK("x")', createdAt: 1 },
    { id: 'n2', bookId: 'A', type: 'note', text: '@cmd', createdAt: 1 }] }).split('\r\n');
  assert.ok(csv[1].indexOf('"\'=HYPERLINK(""x"")"') >= 0);
  assert.ok(csv[2].indexOf(",'@cmd,") >= 0);
  const books = C.exportCSV('books', { books: [{ id: 'B', title: '-Minus', pageCount: 5 }] }).split('\r\n');
  assert.ok(books[1].startsWith("B,'-Minus,"));
});

// R5: split / join of backup parts.
test('makeBackup splits into parts and joinBackup reassembles them in any order', () => {
  const state = { books: [{ id: 'A', title: 'x'.repeat(500) }, { id: 'B', title: 'B' }], sessions: [], notes: [{ id: 'n', bookId: 'A', text: 'hi', createdAt: 1 }] };
  const b = C.makeBackup('2026-12-03', state, T(2026, 11, 3, 9), 100);
  assert.ok(b.parts.length > 1);
  assert.equal(b.head.partCount, b.parts.length);
  assert.deepEqual(b.head.counts, { books: 2, sessions: 0, notes: 1 });
  assert.equal(b.head.date, '2026-12-03'); assert.equal(b.head.createdAt, T(2026, 11, 3, 9));
  b.parts.forEach((p, n) => {
    assert.equal(p.id, '2026-12-03_' + n); assert.equal(p.doc.backupId, '2026-12-03'); assert.equal(p.doc.n, n);
    assert.ok(p.doc.part.length <= 100);
  });
  assert.deepEqual(C.backupPartIds('2026-12-03', b.head.partCount), b.parts.map((p) => p.id));
  assert.deepEqual(C.backupPartIds('x', 0), []); assert.deepEqual(C.backupPartIds('x', undefined), []);
  const joined = C.joinBackup(b.head, b.parts.map((p) => p.doc).reverse());
  assert.equal(joined, b.json);
  assert.deepEqual(C.importJSON(joined).books.map((x) => x.id), ['A', 'B']);
  const one = C.makeBackup('2026-12-03', state, 1);
  assert.equal(one.parts.length, 1); assert.equal(C.joinBackup(one.head, [one.parts[0].doc]), one.json);
});

// T14 R10: a default-size part stays under Firestore's 1 MiB doc limit even at 3 UTF-8 bytes a char.
test('default backup parts fit a Firestore doc', () => {
  assert.equal(C.BACKUP_PART_SIZE, 300000);
  assert.ok(C.BACKUP_PART_SIZE * 3 < 1048576 - 1024);
  const text = 'é'.repeat(C.BACKUP_PART_SIZE) + '本'.repeat(C.BACKUP_PART_SIZE + 5);
  const parts = C.splitBackup(text);
  assert.equal(parts.length, 3);
  parts.forEach((p) => {
    assert.ok(p.length <= C.BACKUP_PART_SIZE);
    assert.ok(Buffer.byteLength(p, 'utf8') < 1048576 - 1024);
  });
  assert.equal(parts.join(''), text);
});

// T14 fix I2: a part never ends inside a surrogate pair (Firestore stores UTF-8, a lone surrogate is lost).
test('splitBackup never splits an emoji across parts', () => {
  const wellFormed = (p) => Buffer.from(p, 'utf8').toString('utf8') === p;
  const text = 'abc📚de📚f' + '🙂'.repeat(5) + 'g';   // each emoji is 2 UTF-16 code units
  for (const size of [2, 3, 4, 5, 7]) {
    const parts = C.splitBackup(text, size);
    parts.forEach((p) => {
      assert.ok(wellFormed(p), 'size ' + size + ': part ' + JSON.stringify(p) + ' is not well-formed');
      assert.ok(p.length >= 1 && p.length <= size);
    });
    assert.equal(parts.join(''), text);
  }
  // The emoji straddles the default boundary: that part ends one code unit early.
  const big = 'x'.repeat(C.BACKUP_PART_SIZE - 1) + '📚' + 'y'.repeat(10);
  const parts = C.splitBackup(big);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].length, C.BACKUP_PART_SIZE - 1);
  assert.ok(parts.every(wellFormed));
  assert.equal(parts.join(''), big);
  // Size 1 cannot keep a pair together; it still splits and joins back without looping forever.
  assert.equal(C.splitBackup('📚', 1).join(''), '📚');
  // A backup built from such a text restores exactly.
  const b = C.makeBackup('2026-12-03', { books: [{ id: 'A', title: '📚'.repeat(300) }] }, 1, 101);
  assert.ok(b.parts.every((p) => wellFormed(p.doc.part)));
  assert.equal(C.joinBackup(b.head, b.parts.map((p) => p.doc)), b.json);
});

test('joinBackup throws a clear error when a part is missing', () => {
  const b = C.makeBackup('2026-12-03', { books: [{ id: 'A', title: 'y'.repeat(400) }] }, 1, 100);
  const docs = b.parts.map((p) => p.doc).filter((d) => d.n !== 1);
  assert.throws(() => C.joinBackup(b.head, docs), /missing part 2 of \d+/);
  assert.throws(() => C.joinBackup({}, []), /damaged/);
  assert.deepEqual(C.splitBackup('', 10), ['']);
  assert.deepEqual(C.splitBackup('abcde', 2), ['ab', 'cd', 'e']);
});

// Heads only: parts are deleted by id from each pruned head's partCount, never inferred from a listing.
test('backupPrune keeps the newest N heads and returns only heads', () => {
  const heads = ['2026-12-01', '2026-12-02', '2026-12-02-pre-restore-093000', '2026-12-02-pre-restore-093000-2', '2026-12-03'];
  assert.deepEqual(C.backupPrune(heads, 2).sort(), ['2026-12-01', '2026-12-02', '2026-12-02-pre-restore-093000']);
  assert.deepEqual(C.backupPrune(heads.concat(['2026-11-30_0', '2026-12-01_0']), 30), []);   // stray part ids are ignored
  assert.deepEqual(C.backupPrune(heads.slice(3), 2), []);   // a partial listing only ever deletes less
  assert.equal(C.isBackupHead('2026-12-02-pre-restore-093000-2'), true);
  assert.equal(C.isBackupHead('2026-12-02_0'), false);
});

test('preRestoreId and backupSummary', () => {
  assert.equal(C.preRestoreId(T(2026, 11, 10, 14, 32) + 5000), '2026-12-10-pre-restore-143205');
  assert.equal(C.backupSummary({ books: 312, sessions: 1940, notes: 85 }, '2026-12-03'), '312 books · 1,940 sessions · 85 notes, from 3 Dec');
  assert.equal(C.backupSummary({ books: 1, sessions: 0, notes: 1 }, '2026-01-20-pre-restore-0800'), '1 book · 0 sessions · 1 note, from 20 Jan');
  assert.equal(C.backupSummary(null, ''), '0 books · 0 sessions · 0 notes');
});

// R8: restore replaces everything (removes extras, sets the rest) but keeps the current Gemini key.
test('restorePlan removes docs not in the backup, sets changed ones, keeps the Gemini key', () => {
  const cur = {
    books: [{ id: 'A', title: 'A' }, { id: 'X', title: 'Extra' }],
    sessions: [{ id: 's1', bookId: 'A', start: 1, end: 2, durationMs: 1 }],
    openSessions: [{ bookId: 'X', readId: 'r', start: 5, running: true }],
    notes: [], settings: { geminiKey: 'mine', dayEndsHour: 2 }
  };
  const inc = C.importJSON(C.exportJSON({
    books: [{ id: 'A', title: 'A' }, { id: 'D', title: 'Deleted' }],
    sessions: [{ id: 's1', bookId: 'A', start: 1, end: 2, durationMs: 1 }],
    notes: [{ id: 'n1', bookId: 'D', text: 'hi', createdAt: 3 }], settings: { geminiKey: 'old', dayEndsHour: 4 }
  }));
  const p = C.restorePlan(cur, inc);
  assert.deepEqual(p.books.set.map((d) => d.id), ['D']);
  assert.deepEqual(p.books.remove, ['X']);
  assert.deepEqual(p.sessions, { set: [], remove: [] });
  assert.deepEqual(p.openSessions.remove, ['X']);
  assert.deepEqual(p.notes.set.map((d) => d.id), ['n1']);
  assert.equal(p.settings.dayEndsHour, 4);
  assert.equal(p.settings.geminiKey, 'mine');
});

// I1: two restores in the same second still get different pre-restore ids; none has '_'; they sort in order.
test('preRestoreId never reuses a taken id', () => {
  const t = T(2026, 11, 10, 14, 32) + 5000, a = C.preRestoreId(t, []);
  const b = C.preRestoreId(t, [a]), c = C.preRestoreId(t, [a, b, '2026-12-10']);
  assert.equal(b, '2026-12-10-pre-restore-143205-2'); assert.equal(c, '2026-12-10-pre-restore-143205-3');
  [a, b, c].forEach((id) => { assert.ok(C.isBackupHead(id)); assert.ok(id.indexOf('_') < 0); });
  assert.deepEqual([c, a, b, '2026-12-10', C.preRestoreId(t + 1000, [])].sort(),
    ['2026-12-10', a, b, c, '2026-12-10-pre-restore-143206']);
  assert.deepEqual(C.backupPrune([a, b, c], 2), [a]);
});

// M-f: an old copy must not bring back or switch on the backup reminder.
test('restorePlan keeps the current backup-reminder settings', () => {
  const cur = { settings: { lastBackupDownload: 5000, backupNudge: false, dayEndsHour: 0 } };
  const inc = { settings: { lastBackupDownload: 100, backupNudge: true, dayEndsHour: 3 } };
  const s = C.restorePlan(cur, inc).settings;
  assert.equal(s.lastBackupDownload, 5000); assert.equal(s.backupNudge, false); assert.equal(s.dayEndsHour, 3);
});

// M-c: one rule for rating and review: book status 'read' and a finished latest read.
test('ratedRead is the one rule behind bookRating and the books CSV', () => {
  const mixed = { id: 'M', title: 'M', status: 'reading', reads: [{ readId: 'm1', status: 'read', rating: 5, review: 'x' }] };
  const done = { id: 'F', title: 'F', status: 'read', reads: [{ readId: 'f1', status: 'read', rating: 4, review: 'ok' }] };
  assert.equal(C.ratedRead(mixed), null); assert.equal(C.bookRating(mixed), 0);
  assert.equal(C.ratedRead(done).rating, 4); assert.equal(C.bookRating(done), 4);
  const rows = C.exportCSV('books', { books: [mixed, done] }).split('\r\n'), ri = rows[0].split(',').indexOf('rating');
  assert.deepEqual(rows[1].split(',').slice(ri, ri + 4), ['', '', '', '']);
  assert.deepEqual(rows[2].split(',').slice(ri, ri + 4), ['4', '', '', 'ok']);
});

// M-d: the streak "as of" date must exist.
test('isRealDate rejects impossible dates', () => {
  assert.equal(C.isRealDate('2026-02-28'), true); assert.equal(C.isRealDate('2024-02-29'), true);
  assert.equal(C.isRealDate('2026-02-31'), false); assert.equal(C.isRealDate('2026-13-01'), false);
  assert.equal(C.isRealDate('2026-2-1'), false); assert.equal(C.isRealDate(''), false);
});

// M-e: the backup card waits 30 days from the last download, or from the first book if never downloaded.
test('backupNudgeDue waits 30 days from the last download or the first book', () => {
  const day = 864e5, now = T(2026, 11, 10, 12), on = { backupNudge: true, lastBackupDownload: 0 };
  assert.equal(C.backupNudgeDue(on, [{ id: 'a', createdAt: now - day }], now), false);
  assert.equal(C.backupNudgeDue(on, [{ id: 'a', createdAt: now - day }, { id: 'b', createdAt: now - 31 * day }], now), true);
  assert.equal(C.backupNudgeDue(on, [{ id: 'a', createdAt: 0 }], now), false);
  assert.equal(C.backupNudgeDue(on, [], now), false);
  assert.equal(C.backupNudgeDue({ backupNudge: true, lastBackupDownload: now - 10 * day }, [{ id: 'b', createdAt: now - 99 * day }], now), false);
  assert.equal(C.backupNudgeDue({ backupNudge: true, lastBackupDownload: now - 31 * day }, [{ id: 'b', createdAt: now }], now), true);
  assert.equal(C.backupNudgeDue({ backupNudge: false, lastBackupDownload: 0 }, [{ id: 'b', createdAt: now - 99 * day }], now), false);
});

// R2: auto-stop always above ask, both within 1-24.
test('clampTimerLimits keeps auto-stop above ask', () => {
  assert.deepEqual(C.clampTimerLimits(6, 8), { ask: 6, auto: 8 });
  assert.deepEqual(C.clampTimerLimits(8, 6), { ask: 8, auto: 9 });
  assert.deepEqual(C.clampTimerLimits(8, 8), { ask: 8, auto: 9 });
  assert.deepEqual(C.clampTimerLimits(30, 40), { ask: 23, auto: 24 });
  assert.deepEqual(C.clampTimerLimits(0, 0), { ask: 1, auto: 2 });
  assert.deepEqual(C.clampTimerLimits(NaN, 99), { ask: 1, auto: 24 });
});

// Fix wave I2: in TEST_MODE the "in the app" backups live in localStorage, so keep only 3 there.
test('cloudBackupKeep keeps 3 in TEST_MODE and 30 otherwise', () => {
  assert.equal(C.cloudBackupKeep(true), 3);
  assert.equal(C.cloudBackupKeep(false), 30);
  const heads = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
  assert.deepEqual(C.backupPrune(heads, C.cloudBackupKeep(true)).sort(), ['2026-12-01', '2026-12-02']);   // oldest out
  assert.deepEqual(C.backupPrune(heads, C.cloudBackupKeep(false)), []);
});

// Polish 1: snapshots before tag changes are labelled as such.
test('makeBackup keeps a known why in the head; backupNote names it', () => {
  const st = { books: [], sessions: [], notes: [], settings: {} };
  assert.equal(C.makeBackup('2026-12-17-pre-restore-143205', st, T(2026, 11, 17, 14), undefined, 'tags').head.why, 'tags');
  assert.equal('why' in C.makeBackup('2026-12-17-pre-restore-143205', st, T(2026, 11, 17, 14)).head, false);
  assert.equal('why' in C.makeBackup('2026-12-17', st, T(2026, 11, 17, 14), undefined, 'toString').head, false);
  assert.equal(C.backupNote('2026-12-17-pre-restore-143205', 'tags'), ' · before tag changes at 14:32:05');
  assert.equal(C.backupNote('2026-12-17-pre-restore-143205-2', 'restore'), ' · before a restore at 14:32:05');
  assert.equal(C.backupNote('2026-12-17-pre-restore-1432'), ' · before a restore at 14:32');
  assert.equal(C.backupNote('2026-12-17-pre-restore-1432', 'nope'), ' · before a restore at 14:32');
  assert.equal(C.backupNote('2026-12-17', 'tags'), '');
});
