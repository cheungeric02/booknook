const { test } = require('node:test');
const assert = require('node:assert');
const { loadCore } = require('./load-core');
const C = loadCore();

// Every book, person, number and note below is made up.
const plain = (v) => JSON.parse(JSON.stringify(v));   // vm objects have foreign prototypes
const MIN = 60000;
const at = (d, h, min) => new Date(2026, 4, d, h || 0, min || 0).getTime();   // May 2026, local time
const p2 = (n) => String(n).padStart(2, '0');
const row = (store, key, o) => ({ store: store, key: key, value: JSON.stringify(o), deleted: null });
const K1 = '1700000000000001', K2 = '1700000000000002', K3 = '1700000000000003';
function sheetId(title, authors) {
  return C.mapBookmory([{ name: 'Book list', rows: [['Title', 'Authors', 'Read status'], [title, authors, 'To read']] }]).books[0].id;
}
const LAN = sheetId('The Lantern Keeper', 'Mira Quill'), R1 = LAN + '-1', R2 = LAN + '-2';
const MOON = sheetId('Paper Moons', 'Ada Wren'), QUIET = sheetId('Quiet Rivers', 'Ben Holt');

// ---- the backup ----
const lantern = (o) => Object.assign({ title: 'The Lantern Keeper', author: 'Mira Quill', authors: ['Mira Quill'],
  page_type: 'PAGE', total_page: 300, real_total_page: 300, book_type: 'paperBook', status_list: [], reads: [] }, o);
const moons = (o) => lantern(Object.assign({ title: 'Paper Moons', author: 'Ada Wren', authors: ['Ada Wren'] }, o));
const quiet = (o) => lantern(Object.assign({ title: 'Quiet Rivers', author: 'Ben Holt', authors: ['Ben Holt'] }, o));
const read = (nth, status, o) => Object.assign({ nth: nth, status: status, start: 0, end: 0, star: 0, comment: '', page: 0, page_log_list: [], read_timer_list: [] }, o);
const timer = (start, min) => ({ read_started_at: start, elapsed_sec: min * 60, created_at: start + min * MIN });
const words = (key, book, text, t) => row('notes', key, { bid: book, type: 'THOUGHT', content_quill: [{ insert: text }], created_at: t, page: 0 });
const backupOf = (reads, o, more) => C.mapBackup([row('books', K1, lantern(Object.assign({ reads: reads }, o)))].concat(more || []));
const DONE = (nth, from, to, timers, o) => read(nth, 'DONE', Object.assign({ start: at(from, 9), end: at(to, 21), read_timer_list: timers || [] }, o));

// ---- her library, as the spreadsheet import left it ----
const est = (readId, day, min, o) => C.normalizeSession(Object.assign({ id: readId + '-202605' + p2(day), bookId: LAN, readId: readId,
  start: at(day, 20), end: at(day, 20) + min * MIN, durationMs: min * MIN, unit: 'page', source: 'import' }, o));
const own = (id, start, min, o) => C.normalizeSession(Object.assign({ id: id, bookId: LAN, readId: R1, start: start, end: start + min * MIN,
  durationMs: min * MIN, unit: 'page', source: 'timer' }, o));
const sheetRead = (id, from, to, o) => Object.assign({ readId: id, start: at(from), finish: to ? at(to) : 0, status: to ? 'read' : 'reading' }, o);
const hers = (reads, o) => C.normalizeBook(Object.assign({ id: LAN, title: 'The Lantern Keeper', authors: ['Mira Quill'], status: 'read',
  unit: 'page', pageCount: 300, reads: reads }, o));
const lib = (books, sessions, notes) => ({ books: books || [], sessions: sessions || [], notes: notes || [] });
const ids = (list) => plain(list.map((x) => x.id));
const sum = (list) => list.reduce((n, s) => n + s.durationMs, 0);

// ---- writing a plan, the way the app does it ----
// One function per write: books, patches, sessions, notes, then removals.
const without = (st, id) => Object.assign({}, st, { sessions: st.sessions.filter((s) => s.id !== id) });
function writes(plan, removals) {
  const add = (kind, d) => (st) => Object.assign({}, st, { [kind]: st[kind].concat([d]) });
  return [].concat(
    plan.create.books.map((b) => add('books', b)),
    plan.bookPatches.map((p) => (st) => Object.assign({}, st, { books: st.books.map((b) => b.id === p.id ? Object.assign({}, b, p) : b) })),
    plan.create.sessions.map((s) => add('sessions', s)),
    plan.create.notes.map((n) => add('notes', n)),
    (removals || []).map((id) => (st) => without(st, id)));
}
const run = (list, st) => list.reduce((s, w) => w(s), st);
const left = (plan) => plan.create.books.length + plan.bookPatches.length + plan.create.sessions.length + plan.create.notes.length;
// Every library on the way: after each write, with the removals coming from a fresh plan once the rest is saved.
function path(st, inc) {
  const out = [st];
  writes(C.planImport(st, inc)).forEach((w) => { st = w(st); out.push(st); });
  const again = C.planImport(st, inc);
  assert.equal(left(again), 0, 'nothing is left to write once it is all saved');
  again.remove.forEach((id) => { st = without(st, id); out.push(st); });
  return out;
}
const done = (st, inc) => path(st, inc).pop();
const byId = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const look = (st) => plain({ books: st.books.map(C.normalizeBook).sort(byId), sessions: st.sessions.map(C.normalizeSession).sort(byId), notes: st.notes.map(C.normalizeNote).sort(byId) });
// (The backup's time for a read must be about the spreadsheet's, as it is in real files: with one estimate left, that
// helps tell it was not edited. 'only a few are left' below covers the rest.)
// Stop after every single write, run the import again, and stop that one everywhere too: always the same library.
function everyStop(st, inc) {
  const steps = path(st, inc), end = steps[steps.length - 1], want = look(end), low = Math.min(sum(st.sessions), sum(end.sessions));
  steps.forEach((s, i) => {
    assert.ok(sum(s.sessions) >= low, 'no time missing after write ' + i);
    const second = path(s, inc);
    assert.deepEqual(look(second[second.length - 1]), want, 'stopped after write ' + i);
    second.forEach((t, j) => {
      assert.ok(sum(t.sessions) >= low, 'no time missing after write ' + i + ', then ' + j);
      assert.deepEqual(look(done(t, inc)), want, 'stopped after write ' + i + ', then after ' + j);
    });
  });
  const more = C.planImport(end, inc);
  assert.equal(left(more), 0);
  assert.deepEqual(plain(more.remove), []);
  assert.equal(more.time.before, more.time.after);
  return end;
}

test('isEstimate: only an imported session whose id ends in a day', () => {
  assert.equal(C.isEstimate(est(R1, 1, 60)), true);
  assert.equal(C.isEstimate({ id: R1 + '-20260501', source: 'timer' }), false);
  assert.equal(C.isEstimate({ id: LAN + '-t' + at(1, 10), source: 'import' }), false);
  assert.equal(C.isEstimate({ id: LAN + '-t20260501', source: 'import' }), false);
  assert.equal(C.isEstimate({ id: '20260501', source: 'import' }), false);
  [null, undefined, 'x', {}].forEach((v) => assert.equal(C.isEstimate(v), false));
  const sheet = C.mapBookmory([{ name: 'Book list', rows: [['Title', 'Authors', 'Read status', 'Read period', 'Read time'],
    ['The Lantern Keeper', 'Mira Quill', "I've read it all!", '5/1/2026 ~ 5/3/2026', '3h']] }]);
  assert.equal(sheet.sessions.length, 3);
  sheet.sessions.forEach((s) => assert.equal(C.isEstimate(s), true));
});

const twoReads = () => hers([sheetRead(R1, 1, 3), sheetRead(R2, 11, 12)]);
const twoReadsEst = () => [est(R1, 1, 60), est(R1, 2, 60), est(R1, 3, 60), est(R2, 11, 30), est(R2, 12, 30)];
test("real sessions replace a read's estimates", () => {
  const st = lib([twoReads()], twoReadsEst());
  const inc = backupOf([DONE(1, 1, 3, [timer(at(1, 10), 100), timer(at(3, 9), 82)]), DONE(2, 11, 12)]);
  const p = C.planImport(st, inc);
  // the day without a real session first: the others can still be told from edited ones if this stops halfway
  assert.deepEqual(plain(p.remove), ids([est(R1, 2, 60), est(R1, 1, 60), est(R1, 3, 60)]));
  assert.deepEqual(ids(p.create.sessions), [LAN + '-t' + at(1, 10), LAN + '-t' + at(3, 9)]);
  assert.deepEqual(plain(p.time), { before: 240 * MIN, after: 242 * MIN });
  assert.deepEqual([p.create.books.length, p.bookPatches.length, p.skip.books.length], [0, 0, 1]);
  const end = everyStop(st, inc);
  assert.equal(sum(end.sessions), p.time.after);
  assert.equal(C.planImport(end, inc).time.before, p.time.after);
});
test('a real session at the very minute of an estimate still replaces it', () => {
  const st = lib([hers([sheetRead(R1, 1, 1)])], [est(R1, 1, 45)]);
  const inc = backupOf([DONE(1, 1, 1, [timer(at(1, 20), 44)])]);
  const p = C.planImport(st, inc);
  assert.deepEqual(ids(p.create.sessions), [LAN + '-t' + at(1, 20)]);
  assert.deepEqual(plain(p.remove), [est(R1, 1, 45).id]);
  assert.equal(sum(everyStop(st, inc).sessions), 44 * MIN);
});
test('a read with no timers keeps its estimates', () => {
  const st = lib([hers([sheetRead(R1, 1, 2)])], [est(R1, 1, 60), est(R1, 2, 60)]);
  const p = C.planImport(st, backupOf([DONE(1, 1, 2)]));
  assert.deepEqual(plain(p.remove), []);
  assert.deepEqual(plain(p.time), { before: 120 * MIN, after: 120 * MIN });
  // each read answers for itself
  const q = C.planImport(lib([twoReads()], twoReadsEst()), backupOf([DONE(1, 1, 3), DONE(2, 11, 12, [timer(at(11, 8), 70)])]));
  assert.deepEqual(plain(q.remove).sort(), ids(twoReadsEst().slice(3)));
});

const fourDays = [timer(at(1, 10), 50), timer(at(2, 10), 70), timer(at(3, 10), 55), timer(at(4, 10), 65)];   // 240 minutes
test('an estimate she edited stays, and a real session that day is skipped', () => {
  const inc = backupOf([DONE(1, 1, 4, fourDays)]);
  // a different length on day 2
  let st = lib([hers([sheetRead(R1, 1, 4)])], [est(R1, 1, 60), est(R1, 2, 90), est(R1, 3, 60), est(R1, 4, 60)]);
  let p = C.planImport(st, inc);
  assert.deepEqual(plain(p.remove), ids([est(R1, 1, 60), est(R1, 3, 60), est(R1, 4, 60)]));
  assert.deepEqual(ids(p.skip.sessions), [LAN + '-t' + at(2, 10)]);
  assert.equal(p.create.sessions.length, 3);
  assert.equal(p.time.after, (50 + 55 + 65 + 90) * MIN);
  everyStop(st, inc);
  // the same length, but with pages
  st = lib([hers([sheetRead(R1, 1, 4)])], [est(R1, 1, 60), est(R1, 2, 60, { fromPos: 10, toPos: 40 }), est(R1, 3, 60), est(R1, 4, 60)]);
  p = C.planImport(st, inc);
  assert.deepEqual(ids(p.skip.sessions), [LAN + '-t' + at(2, 10)]);
  assert.ok(p.remove.indexOf(est(R1, 2, 60).id) < 0);
  everyStop(st, inc);
  // opened and saved unchanged: rounded to a whole minute, which is no edit
  const odd = 60 * MIN + 20000;
  st = lib([hers([sheetRead(R1, 1, 4)])], [1, 2, 3, 4].map((d) => est(R1, d, 60, { durationMs: d === 2 ? 60 * MIN : odd })));
  assert.equal(C.planImport(st, inc).remove.length, 4);
  everyStop(st, inc);
  // no length is the most common one: they all stay, and so nothing real is added on those days
  st = lib([hers([sheetRead(R1, 1, 4)])], [est(R1, 1, 60), est(R1, 2, 90), est(R1, 3, 60), est(R1, 4, 90)]);
  p = C.planImport(st, inc);
  assert.deepEqual([p.remove.length, p.create.sessions.length, p.skip.sessions.length], [0, 0, 4]);
  everyStop(st, inc);
});
test('an edited estimate is not removed because only a few are left', () => {
  const inc = backupOf([DONE(1, 1, 4, fourDays)]);
  const all = [est(R1, 1, 60), est(R1, 2, 60), est(R1, 3, 60), est(R1, 4, 90)];
  const start = lib([hers([sheetRead(R1, 1, 4)])], all), saved = run(writes(C.planImport(start, inc)), start);
  // whichever of the others an interrupted import had already removed
  for (let mask = 0; mask < 8; mask++) {
    const gone = ids(all.slice(0, 3).filter((s, i) => mask & (1 << i)));
    const st = gone.reduce(without, saved);
    const p = C.planImport(st, inc);
    assert.deepEqual(plain(p.remove), ids(all.slice(0, 3)).filter((id) => gone.indexOf(id) < 0), 'mask ' + mask);
    assert.equal(p.create.sessions.length, 0);
    assert.ok(done(st, inc).sessions.some((s) => s.id === all[3].id));
  }
  // With other times in the backup than in the spreadsheet the lengths alone must tell. One left over may stay;
  // the one she edited always does.
  const other = backupOf([DONE(1, 1, 4, [timer(at(1, 10), 50), timer(at(2, 10), 300), timer(at(3, 10), 55)])]);
  for (let mask = 0; mask < 8; mask++) {
    const st = lib([hers([sheetRead(R1, 1, 4)])], all.filter((s, i) => !(mask & (1 << i))).concat(other.sessions));
    const p = C.planImport(st, other);
    assert.ok(p.remove.indexOf(all[3].id) < 0, 'mask ' + mask);
    if ([0, 1, 2, 4].indexOf(mask) >= 0) assert.equal(p.remove.length, mask ? 2 : 3, 'mask ' + mask);
  }
  // Day 1 edited to what she really read that day, every other estimate gone, and the read rated since.
  const rated = hers([sheetRead(R1, 1, 4, { finish: at(4, 12), rating: 4 })]);
  const p = C.planImport(lib([rated], [est(R1, 1, 50)].concat(inc.sessions.slice(1))), inc);
  assert.deepEqual([p.remove.length, p.create.sessions.length], [0, 0]);
  assert.equal(ids(p.skip.sessions).indexOf(LAN + '-t' + at(1, 10)), 0);
});
test('a read still open in the spreadsheet had one estimate, which goes however far the import got', () => {
  const timers = [timer(at(1, 10), 50), timer(at(1, 22), 20), timer(at(2, 10), 30), timer(at(6, 10), 45)];
  const openRead = () => hers([sheetRead(R1, 1, 0)], { status: 'reading' });
  // still being read in both
  let inc = backupOf([read(1, 'READING', { start: at(1, 9), read_timer_list: timers })]);
  assert.equal(C.planImport(lib([openRead()], [est(R1, 1, 100)]), inc).remove.length, 1);
  everyStop(lib([openRead()], [est(R1, 1, 100)]), inc);
  // finished in Book Nook since
  const over = C.finishRead(openRead(), { finish: at(8, 12) }, at(8, 12));
  assert.equal(sum(everyStop(lib([hers(over.reads)], [est(R1, 1, 100)]), inc).sessions), 145 * MIN);
  // finished in Bookmory since: the estimate is the time read so far when the spreadsheet was saved
  inc = backupOf([DONE(1, 1, 7, timers)]);
  assert.equal(sum(everyStop(lib([openRead()], [est(R1, 1, 100)]), inc).sessions), 145 * MIN);
  assert.equal(sum(everyStop(lib([hers(over.reads)], [est(R1, 1, 70)]), inc).sessions), 145 * MIN);
});

test('the last estimates left go only when a saved real session and the length both say they were not edited', () => {
  // open in the spreadsheet with 70 min so far, finished in both apps since; one of its timers was deleted in Bookmory
  const book = hers([sheetRead(R1, 1)], { status: 'reading', currentPos: 40 });
  const now = Object.assign({}, book, C.finishRead(book, { finish: at(4, 13) }, at(4, 13)));
  const inc = backupOf([DONE(1, 1, 4, [timer(at(1, 10), 30), timer(at(2, 10), 25), timer(at(4, 10), 45)])]);
  const st = lib([now], [est(R1, 1, 70)]), p = C.planImport(st, inc);
  assert.deepEqual(plain(p.remove), [est(R1, 1, 70).id]);
  assert.equal(sum(everyStop(st, inc).sessions), p.time.after);
  // Two of three already gone: the last goes when its length fits the backup's time as well, so not when she edited it
  // between two tries, and not when the real session of its day was skipped because of it.
  const all = backupOf([DONE(1, 1, 3, [timer(at(1, 10), 50), timer(at(2, 10), 75), timer(at(3, 10), 55)])]);
  const last = (sessions, min) => C.planImport(lib([hers([sheetRead(R1, 1, 3)])], sessions.concat([est(R1, 3, min)])), all);
  assert.deepEqual(plain(last(all.sessions, 60).remove), [est(R1, 3, 60).id]);
  assert.deepEqual(plain(last(all.sessions, 90).remove), []);
  const kept = last(all.sessions.slice(0, 2), 60);
  assert.deepEqual([kept.remove.length, kept.create.sessions.length], [0, 0]);
});
test('her own timer session is never removed, and an overlapping real one is skipped', () => {
  const mine = own('s-own', at(2, 9, 30), 60);
  const st = lib([hers([sheetRead(R1, 1, 3)])], [est(R1, 1, 60), est(R1, 2, 60), est(R1, 3, 60), mine]);
  const inc = backupOf([DONE(1, 1, 3, [timer(at(1, 10), 60), timer(at(2, 10), 45), timer(at(2, 10, 50), 15), timer(at(3, 9), 60)])]);
  const p = C.planImport(st, inc);
  assert.deepEqual(ids(p.skip.sessions), [LAN + '-t' + at(2, 10)]);
  assert.deepEqual(plain(p.remove), ids([est(R1, 1, 60), est(R1, 2, 60), est(R1, 3, 60)]));
  const end = everyStop(st, inc);
  assert.deepEqual(plain(end.sessions.find((s) => s.id === 's-own')), plain(mine));
  assert.equal(sum(end.sessions), (60 + 60 + 15 + 60) * MIN);
  // ending exactly when the next one starts is no overlap, and a one-tap session has no length to overlap
  const touch = lib([hers([])], [own('a', at(2, 9), 60), own('b', at(2, 10, 20), 0, { source: 'tick' })]);
  assert.equal(C.planImport(touch, backupOf([DONE(1, 1, 3, [timer(at(2, 10), 45)])])).create.sessions.length, 1);
  // a manual one counts as hers too; another book's doesn't
  const manual = lib([hers([])], [own('a', at(2, 9), 90, { source: 'manual' }), own('c', at(3, 9), 90, { bookId: 'other' })]);
  assert.deepEqual(ids(C.planImport(manual, backupOf([DONE(1, 1, 3, [timer(at(2, 10), 45), timer(at(3, 9), 40)])])).create.sessions), [LAN + '-t' + at(3, 9)]);
});
test('estimates still go when every real session overlapped hers', () => {
  const st = lib([hers([sheetRead(R1, 1, 2)])], [est(R1, 1, 60), est(R1, 2, 60), own('s1', at(1, 9), 70), own('s2', at(2, 9), 50)]);
  const inc = backupOf([DONE(1, 1, 2, [timer(at(1, 9, 5), 65), timer(at(2, 9, 5), 45)])]);
  const p = C.planImport(st, inc);
  assert.deepEqual([p.create.sessions.length, p.skip.sessions.length, p.remove.length], [0, 2, 2]);
  assert.deepEqual(plain(p.time), { before: 240 * MIN, after: 120 * MIN });
  assert.deepEqual(ids(everyStop(st, inc).sessions), ['s1', 's2']);
});
test('estimates stay when the only real session is on the day of the one she edited', () => {
  const st = lib([hers([sheetRead(R1, 1, 3)])], [est(R1, 1, 60), est(R1, 2, 25), est(R1, 3, 60)]);
  const inc = backupOf([DONE(1, 1, 3, [timer(at(2, 10), 180)])]);
  const p = C.planImport(st, inc);
  assert.deepEqual([p.create.sessions.length, p.skip.sessions.length, p.remove.length], [0, 1, 0]);
  everyStop(st, inc);
});

test('nothing she entered changes', () => {
  const book = hers([sheetRead(R1, 1, 3, { rating: 2, review: 'Hers' })], { status: 'paused', unit: 'percent', currentPos: 12, tags: ['Mine'],
    owned: true, series: 'My own shelf', seriesNumber: 4, cover: 'https://example.com/a.jpg' });
  const st = lib([book], [est(R1, 1, 60), est(R1, 2, 60), est(R1, 3, 60), own('s1', at(9, 9), 30, { needsReview: true })],
    [C.normalizeNote({ id: 'n1', bookId: LAN, text: 'Her words', createdAt: at(2, 10), source: 'manual' })]);
  const inc = backupOf([DONE(1, 1, 3, [timer(at(1, 10), 180)], { star: 5, comment: 'Theirs' }), DONE(2, 5, 6, [timer(at(5, 10), 40)])],
    { title: 'the lantern keeper', tags: '#New', cur_page: 200, series_key: '55', series_number: 1, publisher: 'Theirs' }, [row('series', '55', { name: 'Harbour Lights' })]);
  inc.books[0].cover = 'data:image/jpeg;base64,AAAA';
  const beforeSt = plain(st), beforeInc = plain(inc);
  const p = C.planImport(st, inc);
  assert.deepEqual(plain(p.bookPatches.map((x) => Object.keys(x).sort())), [['id', 'reads']]);
  assert.deepEqual(plain(p.bookPatches[0].reads[1]), plain(book.reads[0]));
  assert.deepEqual([plain(st), plain(inc)], [beforeSt, beforeInc]);         // neither side is touched
  const end = everyStop(st, inc);
  ['status', 'unit', 'currentPos', 'tags', 'owned', 'series', 'seriesNumber', 'cover', 'title', 'publisher'].forEach((k) => assert.deepEqual(plain(end.books[0])[k], plain(book)[k], k));
  assert.deepEqual(plain(end.notes), plain(st.notes));
  assert.deepEqual(plain(end.sessions.find((s) => s.id === 's1')), plain(st.sessions[3]));
});
test('blank series and cover are filled; existing ones are kept', () => {
  const more = [row('series', '55', { name: 'harbour lights' })], o = { series_key: '55', series_number: 2, series_number_decimal: 0.5 };
  const inc = backupOf([], o, more), pic = 'data:image/jpeg;base64,AAAA';
  inc.books[0].cover = pic;
  const patches = (books, i) => plain(C.planImport(lib(books), i || inc).bookPatches);
  assert.deepEqual(patches([hers([])]), [{ id: LAN, series: 'harbour lights', seriesNumber: 2.5, cover: pic }]);
  // her own spelling of the same series wins, for a new book too
  const other = hers([], { id: 'other', title: 'Something Else', series: 'Harbour Lights', seriesNumber: 1 });
  assert.equal(patches([hers([]), other])[0].series, 'Harbour Lights');
  assert.equal(C.planImport(lib([other]), inc).create.books[0].series, 'Harbour Lights');
  // only what is blank: a series of her own keeps its missing number, a cover of her own stays
  assert.deepEqual(patches([hers([], { series: 'Mine' })]), [{ id: LAN, cover: pic }]);
  assert.deepEqual(patches([hers([], { cover: 'https://example.com/a.jpg' })]), [{ id: LAN, series: 'harbour lights', seriesNumber: 2.5 }]);
  // nothing to fill from: no patch at all; no number: only the name
  assert.deepEqual(patches([hers([])], backupOf([])), []);
  assert.deepEqual(patches([hers([])], backupOf([], { series_key: '55' }, more)), [{ id: LAN, series: 'harbour lights' }]);
  everyStop(lib([hers([]), other]), inc);
});

test("a finished read matches hers by the same finish day, and its sessions move to her read's ID", () => {
  const st = lib([hers([{ readId: 'mine', start: at(1), finish: at(3, 23), status: 'read', rating: 4 }], { id: 'her-book' })]);
  const inc = backupOf([DONE(1, 1, 3, [timer(at(2, 10), 45)], { end: at(3, 1) })], {}, [words('9', K1, 'A thought', at(2, 11))]);
  const p = C.planImport(st, inc);
  assert.deepEqual(plain(p.bookPatches), []);
  assert.deepEqual(plain(p.create.sessions.map((s) => [s.id, s.bookId, s.readId])), [[LAN + '-t' + at(2, 10), 'her-book', 'mine']]);
  assert.deepEqual(plain(p.create.notes.map((n) => n.bookId)), ['her-book']);
  everyStop(st, inc);
  // a day later is another read; so is one she has not finished
  const reads = (r, i) => C.planImport(lib([hers([r])]), i || inc).bookPatches[0].reads.length;
  assert.equal(reads({ readId: 'mine', finish: at(4, 1), status: 'read' }), 2);
  assert.equal(reads({ readId: 'mine', start: at(1), status: 'reading' }), 2);
  // two reads without a finish day are not "the same day"
  assert.equal(reads({ readId: 'mine', status: 'read' }, backupOf([DONE(1, 1, 3, [], { end: 0 })])), 2);
});
test("estimates on the read a real one lands on go too, even under another book's id", () => {
  // The spreadsheet knew the book by another title, so its ids differ; the ISBN is the same.
  const OLD = 'bm-old', old = (d) => est(OLD + '-1', d, 60, { bookId: OLD });
  const st = lib([hers([sheetRead(OLD + '-1', 1, 2)], { id: OLD, title: 'Lantern Keeper, The', isbn13: '9781234567897' })], [old(1), old(2)]);
  const inc = backupOf([DONE(1, 1, 2, [timer(at(1, 10), 70), timer(at(2, 10), 50)])], { isbn: '9781234567897' });
  const p = C.planImport(st, inc);
  assert.deepEqual([p.remove.length, p.create.books.length, p.bookPatches.length], [2, 0, 0]);
  assert.ok(p.create.sessions.every((s) => s.bookId === OLD && s.readId === OLD + '-1'));
  everyStop(st, inc);
});
test('sessions of an old read stay off her current re-read', () => {
  const st = lib([hers([{ readId: 'again', start: at(20), status: 'reading' }], { status: 'reading' })]);
  const inc = backupOf([DONE(1, 1, 3, [timer(at(2, 10), 45)]), read(2, 'GIVE_UP', { start: at(5), end: at(6), read_timer_list: [timer(at(5, 10), 20)] })]);
  const p = C.planImport(st, inc);
  assert.deepEqual(plain(p.create.sessions.map((s) => s.readId)), [R1, R2]);
  assert.deepEqual(plain(p.bookPatches[0].reads.map((r) => r.readId)), [R1, R2, 'again']);
  everyStop(st, inc);
});
test("an in-progress read: sessions go to her read covering the date, else her current read, else readId ''", () => {
  const inc = backupOf([DONE(1, 1, 3), read(2, 'READING', { start: at(3), read_timer_list: [timer(at(3, 22), 10), timer(at(7, 10), 45), timer(at(12, 10), 30)] })]);
  const land = (reads) => {
    const st = lib([hers(reads)]);
    everyStop(st, inc);
    return plain(C.planImport(st, inc).create.sessions.map((s) => s.readId));
  };
  assert.deepEqual(land([]), ['', '', '']);
  assert.deepEqual(land([{ readId: 'cur', start: at(20), status: 'paused' }]), ['cur', 'cur', 'cur']);
  assert.deepEqual(land([{ readId: 'a', start: at(5), finish: at(7, 9), status: 'read' }, { readId: 'cur', start: at(20), status: 'reading' }]), ['cur', 'a', 'cur']);
  assert.deepEqual(land([{ readId: 'a', start: at(5), finish: at(8), status: 'dnf' }]), ['', 'a', '']);
  // Read 1 is the finished one in the backup, so nothing of read 2 goes there, not even on its last day.
  assert.deepEqual(land([{ readId: R1, start: at(1), finish: at(3), status: 'read' }, { readId: 'cur', start: at(4), status: 'reading' }]), ['cur', 'cur', 'cur']);
  // her read under the same id
  assert.deepEqual(land([{ readId: R2, start: at(3), finish: at(5), status: 'read' }, { readId: 'cur', start: at(20), status: 'reading' }]), [R2, R2, R2]);
  assert.equal(C.planImport(lib([hers([])]), inc).bookPatches[0].reads.length, 1);          // the unfinished one is not added
});

test('percent sessions on her 300-page book become pages', () => {
  const inc = backupOf([DONE(1, 1, 3, [timer(at(2, 10), 45), timer(at(3, 10), 30)], { page_log_list: [{ page: 50, created_at: at(2, 10, 45) }, { page: 100, created_at: at(3, 10, 30) }] }),
    read(2, 'GIVE_UP', { start: at(5), end: at(6), page: 20 })], { page_type: 'PERCENT', real_total_page: 480, total_page: 100 });
  assert.deepEqual(plain(inc.sessions.map((s) => [s.unit, s.fromPos, s.toPos])), [['percent', 0, 50], ['percent', 50, 100]]);
  const onto = (o) => {
    const p = C.planImport(lib([hers([], o)]), inc);
    assert.deepEqual(plain(p.bookPatches.map((x) => Object.keys(x))), [['id', 'reads']]);
    return plain(p.create.sessions.map((s) => [s.unit, s.fromPos, s.toPos]).concat([p.bookPatches[0].reads[1].dnfPos]));
  };
  assert.deepEqual(onto({ pageCount: 300 }), [['page', 0, 150], ['page', 150, 300], 60]);
  assert.deepEqual(onto({ pageCount: 0 }), [['page', 0, 0], ['page', 0, 0], 0]);
  assert.deepEqual(onto({ unit: 'percent' }), [['percent', 0, 50], ['percent', 50, 100], 20]);
  everyStop(lib([hers([], { pageCount: 300 })]), inc);
});
test('a session from 23:50 to 00:20 counts on the first day', () => {
  const inc = backupOf([DONE(1, 1, 4, [timer(at(1, 23, 50), 30), timer(at(3, 10), 30), timer(at(4, 10), 180)])]);
  const reads = [sheetRead(R1, 1, 4)], days = (edited) => [1, 2, 3, 4].map((d) => est(R1, d, d === edited ? 90 : 60));
  assert.deepEqual(ids(C.planImport(lib([hers(reads)], days(1)), inc).skip.sessions), [LAN + '-t' + at(1, 23, 50)]);
  assert.deepEqual(ids(C.planImport(lib([hers(reads)], days(2)), inc).skip.sessions), []);
});
test('days are local days, also when the clocks change', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/Toronto';                        // clocks go forward on 8 March 2026, back on 1 November
  try {
    const t = (m, d, h, min) => new Date(2026, m - 1, d, h || 0, min || 0).getTime();
    assert.equal(t(11, 2) - t(11, 1), 25 * 3600000, 'the time zone took effect');
    [[10, 31], [3, 7]].forEach(([m, d]) => {
      const day = (k, h, min) => new Date(2026, m - 1, d + k, h || 0, min || 0).getTime();
      const key = (k) => { const x = new Date(day(k)); return '2026' + p2(x.getMonth() + 1) + p2(x.getDate()); };
      const guess = [0, 1, 2, 3].map((k) => est(R1, 1, k === 1 ? 90 : 60, { id: R1 + '-' + key(k), start: day(k, 20), end: day(k, 21) }));
      // 23:50 on the evening before the edited day, and 00:10 and 23:55 on it, which is 23 or 25 hours long
      const inc = backupOf([read(1, 'DONE', { start: day(0), end: day(3), read_timer_list: [timer(day(0, 23, 50), 15), timer(day(1, 0, 10), 60), timer(day(1, 23, 55), 60), timer(day(2, 9), 105)] })]);
      const st = lib([hers([{ readId: R1, start: day(0), finish: day(3), status: 'read' }])], guess);
      const p = C.planImport(st, inc);
      assert.deepEqual(ids(p.skip.sessions), [LAN + '-t' + day(1, 0, 10), LAN + '-t' + day(1, 23, 55)]);
      assert.equal(p.remove.length, 3);
      everyStop(st, inc);
    });
  } finally { process.env.TZ = tz; }
  assert.equal(new Date(2026, 6, 1).getTime(), Date.UTC(2026, 6, 1));
});

test('a note with the same words within 24 hours is skipped, ignoring spacing; 25 hours apart is added', () => {
  const inc = backupOf([], {}, [words('9', K1, 'She wrote\nit  down. ', at(2, 11))]);
  const plan = (text, t, o) => C.planImport(lib([hers([])], [], [C.normalizeNote(Object.assign({ id: 'n', bookId: LAN, text: text, createdAt: t, source: 'manual' }, o))]), inc);
  assert.equal(plan(' She  wrote it down.', at(3, 11)).create.notes.length, 0);
  assert.equal(plan(' She  wrote it down.', at(1, 11)).skip.notes.length, 1);
  assert.equal(plan('She wrote it down.', at(3, 12)).create.notes.length, 1);
  assert.equal(plan('She wrote it down!', at(2, 11)).create.notes.length, 1);
  assert.equal(plan('She wrote it down.', at(2, 11), { bookId: 'other' }).create.notes.length, 1);
  // two notes with the same words in the backup are both hers to keep, also when only one got saved
  const twice = backupOf([], {}, [words('9', K1, 'Again', at(2, 11)), words('10', K1, 'Again', at(2, 12))]);
  assert.equal(everyStop(lib([hers([])]), twice).notes.length, 2);
});

// A library with a bit of everything, and a backup that touches all of it.
function everything() {
  const books = [
    hers([sheetRead(R1, 1, 4, { rating: 3 }), sheetRead(R2, 11, 0)], { status: 'reading', currentPos: 40 }),
    hers([{ readId: 'm-old', start: at(1), finish: at(5, 12), status: 'read', prevPos: 80 }, { readId: 'm-now', start: at(15), status: 'reading' }],
      { id: 'her-moons', title: 'Paper moons', authors: ['Ada Wren'], pageCount: 200 }),
    hers([], { id: 'her-own', title: 'Something Else', authors: ['Ida Holm'], series: 'Harbour Lights' })
  ];
  const sessions = [est(R1, 1, 60), est(R1, 2, 60), est(R1, 3, 90), est(R1, 4, 60), est(R2, 11, 75),
    own('o1', at(12, 9), 60, { readId: R2 }), own('o2', at(16, 9), 20, { bookId: 'her-moons', readId: 'm-now' })];
  const notes = [C.normalizeNote({ id: 'hn', bookId: 'her-moons', text: 'Loved  this', createdAt: at(4, 9), source: 'manual' })];
  const inc = C.mapBackup([
    row('books', K1, lantern({ reads: [DONE(1, 1, 4, fourDays, { page_log_list: [{ page: 80, created_at: at(1, 10, 50) }] }),
      read(2, 'READING', { start: at(11), read_timer_list: [timer(at(11, 8), 40), timer(at(11, 21), 35), timer(at(12, 9, 30), 60), timer(at(13, 9), 25)] })] })),
    row('books', K2, moons({ page_type: 'PERCENT', real_total_page: 400, series_key: '55', series_number: 3, isbn: '9781234567897', reads: [
      DONE(1, 1, 5, [timer(at(2, 10), 30)]), DONE(2, 7, 9, [timer(at(8, 10), 30)]), read(3, 'PAUSE', { start: at(14), read_timer_list: [timer(at(14, 10), 15), timer(at(16, 9, 10), 15)] })] })),
    row('books', K3, quiet({ series_key: '55', series_number: 1, isbn: '9781234567897', reads: [DONE(1, 6, 7, [timer(at(6, 10), 90)])] })),
    row('series', '55', { name: 'HARBOUR LIGHTS' }),
    words('21', K2, 'Loved this', at(4, 20)), words('22', K2, 'Twice', at(4, 21)), words('23', K2, 'Twice', at(4, 22)), words('24', K3, 'New', at(6, 11))
  ]);
  inc.books.forEach((b) => { b.cover = 'data:image/jpeg;base64,AAAA'; });
  return { st: lib(books, sessions, notes), inc: inc };
}
test('running twice gives an empty plan', () => {
  const { st, inc } = everything();
  const p = C.planImport(st, inc);
  assert.deepEqual(ids(p.create.books), [QUIET]);
  const fields = {}; p.bookPatches.forEach((x) => { fields[x.id] = Object.keys(x).sort().join(); });
  assert.deepEqual(fields, { [LAN]: 'cover,id', 'her-moons': 'cover,id,reads,series,seriesNumber' });
  assert.deepEqual(plain(p.remove), ids([est(R1, 1, 60), est(R1, 2, 60), est(R1, 4, 60), est(R2, 11, 75)]));
  // skipped: the edited day, and one on each book during a session of her own
  assert.deepEqual(ids(p.skip.sessions).sort(), [LAN + '-t' + at(3, 10), LAN + '-t' + at(12, 9, 30), MOON + '-t' + at(16, 9, 10)].sort());
  assert.deepEqual(plain(p.skip.notes.map((n) => n.text)), ['Loved this']);
  const end = run(writes(p, p.remove), st), again = C.planImport(end, inc);
  assert.equal(left(again), 0);
  assert.deepEqual(plain(again.remove), []);
  assert.equal(again.skip.books.length, 3);
  assert.deepEqual(plain(again.time), { before: p.time.after, after: p.time.after });
  assert.equal(p.time.before, sum(st.sessions));
  assert.equal(p.time.after, sum(end.sessions));
  assert.deepEqual([...new Set(end.books.map((b) => b.series).filter(Boolean))], ['Harbour Lights']);
});
test('stopping after any write and running again ends the same', () => {
  const { st, inc } = everything(), p = C.planImport(st, inc);
  const end = everyStop(st, inc);
  assert.deepEqual(look(run(writes(p, p.remove), st)), look(end));          // the first plan's own removals are the same ones
  // from nothing at all: two new books with one ISBN stay two books
  assert.equal(everyStop(lib(), inc).books.length, 3);
});

// ---- the spreadsheet import afterwards ----
const sheetOf = (rows, notes) => C.mapBookmory([{ name: 'Book list', rows: [['Title', 'Authors', 'Read status', 'Read period', 'Read time', 'Read period', 'Read time']].concat(rows) }].concat(notes || []));
const SHEET_NOTES = { name: 'Notes (The Lantern Keeper)', rows: [['Date', 'Page', 'Note type', 'Contents'], ['5/2/2026 11:00 AM', 'p. 1', 'Thought', 'A  thought']] };
const bothReads = () => sheetOf([['The Lantern Keeper', 'Mira Quill', "I've read it all!", '5/1/2026 ~ 5/3/2026', '3h', '5/11/2026 ~ 5/12/2026', '1h']], [SHEET_NOTES]);
// read 1 has real sessions, read 2 has none
const sameBackup = () => backupOf([DONE(1, 1, 3, [timer(at(1, 10), 170)]), DONE(2, 11, 12)], {}, [words('9', K1, 'A thought', at(2, 11) + 25000)]);
test('spreadsheet after backup', () => {
  const sheet = bothReads(), inc = sameBackup();
  assert.deepEqual([sheet.sessions.length, sheet.notes.length], [5, 1]);
  const plan = (st) => { const p = C.planImport(st, sheet); assert.deepEqual(plain(p.remove), []); return p; };
  let p = plan(done(lib(), inc));
  assert.deepEqual(ids(p.create.sessions), [R2 + '-20260511', R2 + '-20260512']);
  assert.deepEqual([p.skip.sessions.length, p.create.notes.length, p.skip.notes.length, p.bookPatches.length], [3, 0, 1, 0]);
  assert.deepEqual(plain(p.time), { before: 170 * MIN, after: 230 * MIN });
  // the same through a book and reads of her own
  const mine = done(lib([hers([{ readId: 'a', start: at(1), finish: at(3, 12), status: 'read' }, { readId: 'b', finish: at(12, 12), status: 'read' }], { id: 'her-book' })]), inc);
  p = plan(mine);
  assert.deepEqual(plain(p.create.sessions.map((s) => [s.bookId, s.readId])), [['her-book', 'b'], ['her-book', 'b']]);
  assert.deepEqual([p.create.notes.length, p.bookPatches.length], [0, 0]);
  assert.equal(left(C.planImport(run(writes(p), mine), sheet)), 0);
  // all the real ones were skipped for sessions of her own: the estimates don't come back either
  p = plan(done(lib([twoReads()], [own('s1', at(1, 9), 240)]), inc));
  assert.deepEqual(ids(p.create.sessions), [R2 + '-20260511', R2 + '-20260512']);
  // a read still in progress, whose sessions went to her current read or to none
  const open = sheetOf([['The Lantern Keeper', 'Mira Quill', 'Reading', '5/11/2026 ~ ', '1h']]);
  const reading = backupOf([read(1, 'READING', { start: at(11), read_timer_list: [timer(at(11, 10), 60)] })]);
  [[], [{ readId: 'cur', start: at(20), status: 'reading' }]].forEach((reads) => {
    const st = lib([hers(reads, { id: 'her-book' })]);
    assert.equal(C.planImport(st, open).create.sessions.length, 1);
    assert.equal(C.planImport(done(st, reading), open).create.sessions.length, 0);
  });
});
test('spreadsheet and backup in either order end with the same reading time', () => {
  const sheet = bothReads(), inc = sameBackup();
  const a = done(done(lib(), sheet), inc), b = done(done(lib(), inc), sheet);
  assert.deepEqual(look(a).sessions, look(b).sessions);
  assert.deepEqual([a.notes.length, b.notes.length, sum(a.sessions)], [1, 1, 230 * MIN]);
  assert.equal(left(C.planImport(a, sheet)), 0);
  assert.equal(left(C.planImport(b, inc)), 0);
});
test('a spreadsheet plan fills no blanks, removes nothing and keeps its shape', () => {
  const sheet = sheetOf([['The Lantern Keeper', 'Mira Quill', "I've read it all!", '5/1/2026 ~ 5/3/2026', '3h']]);
  sheet.books[0].series = 'Harbour Lights'; sheet.books[0].cover = 'x';
  const p = C.planImport(lib([hers([{ readId: 'cur', start: at(20), status: 'reading' }])], [own('s1', at(1, 19, 30), 60, { readId: 'cur' })]), sheet);
  assert.deepEqual(plain(p.bookPatches.map((x) => Object.keys(x))), [['id', 'reads']]);
  assert.deepEqual(plain(p.remove), []);
  assert.equal(p.create.sessions.length, 3);                 // her session overlaps one, which only matters for a backup
  assert.deepEqual(plain(p.time), { before: 60 * MIN, after: 240 * MIN });
});
test('planImport: junk in, an empty plan out', () => {
  [[null, null], [{}, { backup: true }], [{ sessions: 'x' }, { backup: true, books: 'x', sessions: 'x', notes: null }]].forEach(([st, inc]) => {
    const p = C.planImport(st, inc);
    assert.deepEqual(plain([p.remove, p.time, p.bookPatches, p.create]), [[], { before: 0, after: 0 }, [], { books: [], sessions: [], notes: [] }]);
  });
});
test('time counts what the app counts: not a session still waiting for review', () => {
  const st = lib([hers([])], [own('a', at(1, 9), 30), own('b', at(2, 9), 600, { needsReview: true })]);
  assert.deepEqual(plain(C.planImport(st, backupOf([DONE(1, 1, 3, [timer(at(3, 9), 20)])])).time), { before: 30 * MIN, after: 50 * MIN });
});
