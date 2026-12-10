const { loadCore } = require('./load-core');
const C = loadCore();
const { test } = require('node:test'); const assert = require('node:assert');

const M = 60000, H = 3600e3, DAY = 86400000;
const book = C.normalizeBook({ id: 'A', pageCount: 400, currentPos: 200, reads: [{ readId: 'r1', status: 'reading' }] });
const open = { bookId: 'A', readId: 'r1', start: 1000, pauses: [], running: true };
const snap = (v) => JSON.stringify(v);
// Session builder: `from`/`to` positions, `dur` ms, ends at `end`.
function sess(bookId, from, to, dur, end, extra) {
  return Object.assign({ id: bookId + '_' + (end - dur), bookId, readId: 'r', start: end - dur, end,
    durationMs: dur, fromPos: from, toPos: to, unit: 'page', source: 'timer' }, extra || {});
}

// --- Brief tests ---
test('starting B pauses A and keeps its time', () => {
  let o = C.startOrResume([], 'A','r1', 0);
  o = C.startOrResume(o, 'B','r2', 600000);
  const a = o.find(x=>x.bookId==='A'), b = o.find(x=>x.bookId==='B');
  assert.equal(a.running,false); assert.equal(b.running,true);
  assert.equal(C.elapsedMs(a, 9e6), 600000);
  assert.equal(o.filter(x=>x.running).length, 1);
});
test('resuming A continues the same session', () => {
  /* A 0–10min, B 10–25min, back to A at 25min, now 30min */
  let o = C.startOrResume([], 'A', 'r1', 0);
  o = C.startOrResume(o, 'B', 'r2', 10 * M);
  o = C.startOrResume(o, 'A', 'r1', 25 * M);
  const a = o.find(x => x.bookId === 'A'), b = o.find(x => x.bookId === 'B');
  assert.equal(o.filter(x => x.bookId === 'A').length, 1);
  assert.equal(a.running, true); assert.equal(b.running, false);
  assert.equal(C.elapsedMs(b, 30 * M), 15 * M);
  assert.equal(C.elapsedMs(a, 30*60000), 15*60000);
  assert.equal(a.start, 0);
});
test('forgotten-timer thresholds count running time only', () => {
  const st = C.normalizeSettings({});
  const run = {bookId:'A',readId:'r',start:0,pauses:[],running:true};
  assert.equal(C.timerState(run, 5.9*3600e3, st),'ok');
  assert.equal(C.timerState(run, 6*3600e3, st),'ask');
  assert.equal(C.timerState(run, 8*3600e3, st),'autostop');
  const paused = {...run, pauses:[{from:3600e3,to:null}], running:false};
  assert.equal(C.timerState(paused, 20*3600e3, st),'ok');
});
test('autoStop ends at the limit and needs review', () => {
  const s = C.autoStop({bookId:'A',readId:'r',start:0,pauses:[],running:true}, book, C.normalizeSettings({}));
  assert.equal(s.durationMs, 8*3600e3); assert.equal(s.needsReview, true); assert.equal(s.toPos, book.currentPos);
});
test('stopping the same timer twice gives the same session id', () => {
  assert.equal(C.closeSession(open,book,120,5e6,{device:'phone'}).id, C.closeSession(open,book,125,6e6,{device:'desktop'}).id);
});
test('stop position past the end clamps; backwards counts no pages', () => {
  /* book 400 pages at 200 */
  assert.equal(book.pageCount, 400); assert.equal(book.currentPos, 200);
  assert.equal(C.closeSession(open,book,999,1e6,{}).toPos, 400);
  const back = C.closeSession(open,book,150,1e6,{}); assert.equal(C.equivPages(book, back.fromPos, back.toPos), 0);
});
test('pace: 30 pages in 1 h → 30 pph; none → null', () => {
  const books = { A: book };
  assert.equal(C.pagesPerHour([sess('A', 200, 230, H, 5 * H)], books, 'A'), 30);
  assert.equal(C.pagesPerHour([], books, 'A'), null);
});
test('paceLooksForgotten', () => {
  /* usual 40 pph; 3 h session, 10 pages → true; 20 min session → false; usual null → false */
  const long = C.normalizeSession(sess('A', 200, 210, 3 * H, 10 * H));
  const short = C.normalizeSession(sess('A', 200, 210, 20 * M, 10 * H));
  assert.equal(C.paceLooksForgotten(long, book, 40), true);
  assert.equal(C.paceLooksForgotten(short, book, 40), false);
  assert.equal(C.paceLooksForgotten(long, book, null), false);
});
const st = C.normalizeSettings({});
const now = Date.UTC(2026, 11, 10, 20);       // 2026-12-10 20:00 (TZ=UTC)
const P = C.normalizeBook({ id: 'P', pageCount: 450, currentPos: 350, unit: 'page' });
// Seven 1 h sessions of 50 pages on the last 7 days: 50 pph, 7 h over 14 days = 30 min/day.
const pSessions = [0, 1, 2, 3, 4, 5, 6].map(k => sess('P', k * 50, k * 50 + 50, H, now - k * DAY - H));
test('predict returns null without a page count or pace', () => {
  const noPages = C.normalizeBook({ id: 'N', currentPos: 10 });
  assert.equal(C.predict(noPages, [], {}, st, now), null);
  assert.equal(C.predict(P, [], { P }, st, now), null);       // no pace
});
test('predict: 100 pages left at 50 pph, 30 min/day average → 2 h left, 4 days', () => {
  const r = C.predict(P, pSessions, { P }, st, now);
  assert.equal(r.msLeft, 2 * H);
  assert.equal(r.finishDate, now + 4 * DAY);
});

// --- Rulings ---
test('R1 startOrResume: creates with the given fields, appended, list order kept', () => {
  const o = C.startOrResume([{ bookId: 'X', readId: 'rx', start: 5, pauses: [{ from: 6, to: null }], running: false }], 'A', 'r1', 100);
  assert.deepEqual(o.map(x => x.bookId), ['X', 'A']);
  assert.deepEqual(o[1], { bookId: 'A', readId: 'r1', start: 100, pauses: [], running: true });
  assert.deepEqual(o[0].pauses, [{ from: 6, to: null }]);   // already paused: untouched
});
test('R1 startOrResume: an already running target is left alone', () => {
  const run = { bookId: 'A', readId: 'r1', start: 0, pauses: [{ from: 10, to: 20 }], running: true };
  const o = C.startOrResume([run], 'A', 'other', 50);
  assert.deepEqual(o, [run]);
});
test('R1 startOrResume: duplicates collapse to the earliest start', () => {
  const o = C.startOrResume([
    { bookId: 'A', readId: 'late', start: 500, pauses: [], running: false },
    { bookId: 'B', readId: 'b', start: 100, pauses: [], running: true },
    { bookId: 'A', readId: 'early', start: 200, pauses: [], running: false }
  ], 'B', 'b', 900);
  assert.deepEqual(o.map(x => x.bookId), ['A', 'B']);
  assert.equal(o[0].readId, 'early'); assert.equal(o[0].start, 200);
});
test('R1 startOrResume and pause do not mutate their input', () => {
  const input = [
    { bookId: 'A', readId: 'r1', start: 0, pauses: [{ from: 10, to: null }], running: false },
    { bookId: 'B', readId: 'r2', start: 5, pauses: [], running: true }
  ];
  const before = snap(input);
  C.startOrResume(input, 'A', 'r1', 50);
  C.startOrResume(input, 'C', 'r3', 60);
  C.pause(input, 'B', 70);
  assert.equal(snap(input), before);
});
test('R1 pausing then resuming the same book twice', () => {
  let o = C.startOrResume([], 'A', 'r1', 0);
  o = C.pause(o, 'A', 10 * M);
  o = C.startOrResume(o, 'A', 'r1', 20 * M);
  o = C.pause(o, 'A', 30 * M);
  o = C.startOrResume(o, 'A', 'r1', 40 * M);
  assert.equal(o.length, 1);
  assert.deepEqual(o[0].pauses, [{ from: 10 * M, to: 20 * M }, { from: 30 * M, to: 40 * M }]);
  assert.equal(o[0].running, true);
  assert.equal(C.elapsedMs(o[0], 50 * M), 30 * M);
});
test('R1 null/garbage lists are tolerated', () => {
  assert.deepEqual(C.startOrResume(null, 'A', 'r', 1), [{ bookId: 'A', readId: 'r', start: 1, pauses: [], running: true }]);
  assert.deepEqual(C.pause(undefined, 'A', 1), []);
});
test('R2 pause: running → paused; otherwise an unchanged copy', () => {
  const run = { bookId: 'A', readId: 'r', start: 0, pauses: [], running: true };
  const p = C.pause([run], 'A', 100);
  assert.deepEqual(p, [{ bookId: 'A', readId: 'r', start: 0, pauses: [{ from: 100, to: null }], running: false }]);
  const again = C.pause(p, 'A', 200);
  assert.deepEqual(again, p);
  assert.deepEqual(C.pause([run], 'Z', 100), [run]);
});
test('R3 elapsedMs: clipping, never negative, 0 for invalid', () => {
  // A pause that started before `start` only counts from `start`.
  assert.equal(C.elapsedMs({ bookId: 'A', start: 1000, pauses: [{ from: 0, to: 1500 }] }, 3000), 1500);
  // A pause that runs past `now` only counts up to `now`.
  assert.equal(C.elapsedMs({ bookId: 'A', start: 0, pauses: [{ from: 1000, to: 9000 }] }, 2000), 1000);
  assert.equal(C.elapsedMs({ bookId: 'A', start: 5000, pauses: [] }, 1000), 0);
  assert.equal(C.elapsedMs(null, 1000), 0);
  assert.equal(C.elapsedMs(undefined, 1000), 0);
  assert.equal(C.elapsedMs({ bookId: 'A', start: NaN }, 1000), 0);
  // Overlapping pauses are not subtracted twice.
  assert.equal(C.elapsedMs({ bookId: 'A', start: 0, pauses: [{ from: 100, to: 300 }, { from: 200, to: 400 }] }, 1000), 700);
});
test('R4 timerState honours custom hours', () => {
  const s = C.normalizeSettings({ timerAskHours: 1, timerAutoStopHours: 2 });
  const run = { bookId: 'A', start: 0, pauses: [], running: true };
  assert.equal(C.timerState(run, 0.5 * H, s), 'ok');
  assert.equal(C.timerState(run, 1 * H, s), 'ask');
  assert.equal(C.timerState(run, 2 * H, s), 'autostop');
  assert.equal(C.timerState(null, 9 * H, s), 'ok');
});
test('R5 autoStop with a mid-session pause lands at the right wall-clock end', () => {
  // Runs 0–2 h, paused 2–5 h, running since: 8 h of running time is reached at 11 h.
  const o = { bookId: 'A', readId: 'r1', start: 0, pauses: [{ from: 2 * H, to: 5 * H }], running: true };
  const s = C.autoStop(o, book, st);
  assert.equal(s.end, 11 * H); assert.equal(s.durationMs, 8 * H); assert.equal(s.pausedMs, 3 * H);
  assert.equal(s.needsReview, true); assert.equal(s.fromPos, 200); assert.equal(s.toPos, 200);
  assert.equal(s.id, 'A_0');
});
test('R5 autoStop when paused before the limit ends at the open pause', () => {
  const o = { bookId: 'A', readId: 'r1', start: 0, pauses: [{ from: 3 * H, to: null }], running: false };
  const s = C.autoStop(o, book, st);
  assert.equal(s.end, 3 * H); assert.equal(s.durationMs, 3 * H); assert.equal(s.pausedMs, 0);
});
test('R6 closeSession fields', () => {
  const o = { bookId: 'A', readId: 'r1', start: 1000, pauses: [{ from: 2000, to: 3000 }], running: true };
  const s = C.closeSession(o, book, 230, 11000, { device: 'phone' });
  assert.deepEqual(s, { id: 'A_1000', bookId: 'A', readId: 'r1', start: 1000, end: 11000, pausedMs: 1000,
    durationMs: 9000, fromPos: 200, toPos: 230, unit: 'page', device: 'phone', source: 'timer', needsReview: false });
  const e = C.closeSession(o, book, 230, 99999, { endAt: 4000, needsReview: true });
  assert.equal(e.end, 4000); assert.equal(e.durationMs, 2000); assert.equal(e.needsReview, true); assert.equal(e.device, '');
  const n = C.closeSession(o, book, 230, 11000);              // opts omitted
  assert.equal(n.needsReview, false); assert.equal(n.device, '');
  assert.equal(C.closeSession(o, book, 230, 11000, { needsReview: 'yes' }).needsReview, false);
});
test('R6 closeSession does not mutate open or book', () => {
  const o = { bookId: 'A', readId: 'r1', start: 1000, pauses: [{ from: 2000, to: null }], running: false };
  const ob = snap(o), bb = snap(book);
  C.closeSession(o, book, 300, 5000, {});
  assert.equal(snap(o), ob); assert.equal(snap(book), bb);
});
test('R7 pagesPerHour: aggregate, not an average of rates', () => {
  const books = { A: book };
  const s = [sess('A', 200, 260, H, 2 * H), sess('A', 260, 270, H, 4 * H)];
  assert.equal(C.pagesPerHour(s, books, 'A'), 35);
});
test('R7 pagesPerHour: falls back to other books, excludes bad sessions', () => {
  const B = C.normalizeBook({ id: 'B', pageCount: 300 });
  const books = { A: book, B };
  const s = [
    sess('A', 200, 260, H, 2 * H), sess('A', 260, 270, H, 4 * H),
    sess('A', 270, 400, H, 5 * H, { needsReview: true }),    // excluded: needs review
    sess('A', 270, 400, 0, 6 * H),                           // excluded: no duration
    sess('A', 270, 270, H, 7 * H),                           // excluded: no pages
    sess('Gone', 0, 100, H, 8 * H)                           // excluded: book missing
  ];
  assert.equal(C.pagesPerHour(s, books, 'B'), 35);
  assert.equal(C.pagesPerHour(s, books, 'A'), 35);
  assert.equal(C.pagesPerHour(null, null, 'A'), null);
});
test('R7 pagesPerHour: last 10 of the book, last 20 overall, by end', () => {
  const big = C.normalizeBook({ id: 'A', pageCount: 10000 });
  const B = C.normalizeBook({ id: 'B', pageCount: 300 });
  // 10 recent sessions at 20 pph + 1 old one at 1000 pph (ignored); listed out of order.
  const s = [sess('A', 0, 1000, H, 1 * H)];
  for (let i = 0; i < 10; i++) s.unshift(sess('A', 0, 20, H, (10 + i) * H));
  assert.equal(C.pagesPerHour(s, { A: big, B }, 'A'), 20);
  assert.equal(C.pagesPerHour(s, { A: big, B }, 'B'), (200 + 1000) / 11);
  // 20 recent sessions at 20 pph + 1 old at 1000 pph across books → book C falls back to 20.
  const t = [sess('A', 0, 1000, H, 1 * H)];
  for (let i = 0; i < 20; i++) t.push(sess(i % 2 ? 'A' : 'B', 0, 20, H, (10 + i) * H));
  assert.equal(C.pagesPerHour(t, { A: big, B }, 'C'), 20);
});
test('R8 paceLooksForgotten edges', () => {
  const s30 = C.normalizeSession(sess('A', 200, 204, 30 * M, 10 * H));   // 8 pph
  assert.equal(C.paceLooksForgotten(s30, book, 40), true);              // 8 < 10
  const s29 = C.normalizeSession(sess('A', 200, 204, 29 * M, 10 * H));
  assert.equal(C.paceLooksForgotten(s29, book, 40), false);
  const atLimit = C.normalizeSession(sess('A', 200, 210, H, 10 * H));    // 10 pph = 0.25 × 40
  assert.equal(C.paceLooksForgotten(atLimit, book, 40), false);
  assert.equal(C.paceLooksForgotten(s30, book, 0), false);
  assert.equal(C.paceLooksForgotten(s30, book, NaN), false);
  assert.equal(C.paceLooksForgotten(null, null, 40), false);
});
test('R9 predict: 14-day window excludes older sessions and ignores needsReview', () => {
  const extra = [
    sess('P', 0, 0, 10 * H, now - 15 * DAY),                                // 15 days ago: outside
    sess('P', 0, 0, 10 * H, now - 14 * DAY),                                // 14 days ago: outside
    sess('P', 0, 100, 10 * H, now - H, { needsReview: true }),              // ignored
    sess(null, 0, 0, 0, now - 2 * H, { source: 'tick' })                    // adds 0
  ];
  const r = C.predict(P, pSessions.concat(extra), { P }, st, now);
  assert.equal(r.msLeft, 2 * H); assert.equal(r.finishDate, now + 4 * DAY);
  // 13 days ago is inside the window: 7 h more → 1 h/day → 2 days.
  const r2 = C.predict(P, pSessions.concat([sess('P', 0, 0, 7 * H, now - 13 * DAY)]), { P }, st, now);
  assert.equal(r2.finishDate, now + 2 * DAY);
});
test('R9 predict: finished, no recent reading, percent books, own book used', () => {
  const done = C.normalizeBook({ id: 'P', pageCount: 450, currentPos: 450 });
  assert.deepEqual(C.predict(done, pSessions, { P: done }, st, now), { msLeft: 0, finishDate: now });
  // Only old sessions: pace is known but the daily average is 0.
  const old = pSessions.map(s => Object.assign({}, s, { start: s.start - 30 * DAY, end: s.end - 30 * DAY }));
  assert.equal(C.predict(P, old, { P }, st, now), null);
  // Percent book: 300 pages, at 50 % → 150 pages left at 50 pph = 3 h; 30 min/day → 6 days.
  const pct = C.normalizeBook({ id: 'P', pageCount: 300, unit: 'percent', currentPos: 50 });
  const pctSessions = pSessions.map(s => Object.assign({}, s, { fromPos: 0, toPos: 50 / 3 }));
  const r = C.predict(pct, pctSessions, { P: pct }, st, now);
  assert.equal(Math.round(r.msLeft), 3 * H); assert.equal(r.finishDate, now + 6 * DAY);
  // booksById missing the book itself still uses the book passed in.
  assert.equal(C.predict(P, pSessions, {}, st, now).finishDate, now + 4 * DAY);
  assert.equal(C.predict(null, null, null, null, now), null);
});
test('R10 manualSession with end or durationMs', () => {
  const a = C.manualSession(book, { start: 1000, end: 4000, toPos: 999 });
  assert.deepEqual(a, { id: 'A_1000', bookId: 'A', readId: 'r1', start: 1000, end: 4000, pausedMs: 0,
    durationMs: 3000, fromPos: 200, toPos: 400, unit: 'page', device: '', source: 'manual', needsReview: false });
  const b = C.manualSession(book, { start: 1000, durationMs: 500, fromPos: 10, toPos: 20 });
  assert.equal(b.end, 1500); assert.equal(b.durationMs, 500); assert.equal(b.fromPos, 10); assert.equal(b.toPos, 20);
  assert.equal(C.manualSession(book, { start: 5000, end: 1000 }).durationMs, 0);
  const noRead = C.manualSession(C.normalizeBook({ id: 'Q', pageCount: 100 }), { start: 1, durationMs: 1 });
  assert.equal(noRead.readId, '');
});
test('R11 tickSession', () => {
  assert.deepEqual(C.tickSession(5000), { id: 'tick_5000', bookId: null, readId: '', start: 5000, end: 5000, pausedMs: 0,
    durationMs: 0, fromPos: 0, toPos: 0, unit: 'page', device: '', source: 'tick', needsReview: false });
});
test('sessionId', () => {
  assert.equal(C.sessionId('A', 123), 'A_123');
});
test('never NaN on garbage input', () => {
  const vals = [
    C.elapsedMs({}, NaN), C.pagesPerHour([{}], {}, 'A'),
    C.closeSession(null, null, NaN, 1000, null).durationMs,
    C.manualSession(null, null).durationMs
  ];
  vals.forEach(v => assert.ok(v === null || Number.isFinite(v), String(v)));
});

// --- Task 10 helpers ---
test('editSession: duration moves end, positions clamp in the session unit, review flag', () => {
  const s = sess('A', 100, 150, 2 * H, 10 * H, { pausedMs: 5 * M, needsReview: true });
  const e = C.editSession(s, book, { durationMs: 30 * M });
  assert.equal(e.durationMs, 30 * M); assert.equal(e.start, s.start); assert.equal(e.end, s.start + 5 * M + 30 * M);
  assert.equal(e.id, s.id); assert.equal(e.needsReview, true); assert.equal(e.toPos, 150);
  const p = C.editSession(s, book, { fromPos: -3, toPos: 9999, needsReview: false });
  assert.equal(p.fromPos, 0); assert.equal(p.toPos, 400); assert.equal(p.needsReview, false); assert.equal(p.durationMs, 2 * H);
  assert.equal(C.editSession(s, book, { durationMs: -5 }).durationMs, 0);
  const pctBook = C.normalizeBook({ id: 'A', unit: 'percent', pageCount: 400 });
  assert.equal(C.editSession(s, pctBook, { toPos: 300 }).toPos, 300);   // session is in pages: clamp to 400
  assert.equal(snap(C.editSession(s, book, {})), snap(C.normalizeSession(s)));
});
test('fmtClock', () => {
  assert.equal(C.fmtClock(0), '0:00');
  assert.equal(C.fmtClock(65 * 1000 + 999), '1:05');
  assert.equal(C.fmtClock(H + 2 * M + 3000), '1:02:03');
  assert.equal(C.fmtClock(NaN), '0:00'); assert.equal(C.fmtClock(-5), '0:00');
});
test('forgottenTimers groups opens by timerState', () => {
  const st = C.normalizeSettings({});
  const opens = [
    { bookId: 'A', readId: 'r', start: 0, pauses: [], running: true },
    { bookId: 'B', readId: 'r', start: 2 * H, pauses: [], running: true },
    { bookId: 'C', readId: 'r', start: 8 * H, pauses: [], running: true },
    { bookId: 'D', readId: 'r', start: 0, pauses: [{ from: H, to: null }], running: false }
  ];
  const f = C.forgottenTimers(opens, 9 * H, st);
  assert.deepEqual(f.autostop.map(o => o.bookId), ['A']);
  assert.deepEqual(f.ask.map(o => o.bookId), ['B']);
  assert.deepEqual(C.forgottenTimers(null, 1, st), { autostop: [], ask: [] });
});
test('clockTimeIn picks the latest matching moment in [start, now]', () => {
  const day = Date.UTC(2026, 11, 10);
  assert.equal(C.clockTimeIn('14:30', day + 14 * H, day + 16 * H), day + 14 * H + 30 * M);
  assert.equal(C.clockTimeIn('23:30', day + 23 * H, day + DAY + H), day + 23 * H + 30 * M);   // across midnight
  assert.equal(C.clockTimeIn('00:30', day + 23 * H, day + DAY + H), day + DAY + 30 * M);
  assert.equal(C.clockTimeIn('13:00', day + 14 * H, day + 16 * H), null);   // before start
  assert.equal(C.clockTimeIn('17:00', day + 14 * H, day + 16 * H), null);   // after now
  assert.equal(C.clockTimeIn('25:00', day, day + H), null);
  assert.equal(C.clockTimeIn('bad', day, day + H), null);
});

// --- Task 10 fix round 1 ---
test('pagesPerHour ignores sessions shorter than 60 seconds', () => {
  const books = { A: book };
  const s = [sess('A', 200, 260, H, 2 * H), sess('A', 260, 300, 20 * 1000, 3 * H), sess('A', 300, 301, 59999, 4 * H)];
  assert.equal(C.pagesPerHour(s, books, 'A'), 60);
  assert.equal(C.pagesPerHour([sess('A', 200, 230, 60000, H)], books, 'A'), 1800);   // exactly a minute counts
  assert.equal(C.pagesPerHour([sess('A', 200, 230, 30000, H)], books, 'A'), null);
});
test('openWrites: only the started book and the timer it paused', () => {
  const prev = [
    { bookId: 'A', readId: 'r', start: 1000, pauses: [], running: true },
    { bookId: 'B', readId: 'r', start: 500, pauses: [{ from: 800, to: null }], running: false },
    { bookId: 'C', readId: 'r', start: 400, pauses: [{ from: 600, to: null }], running: false }
  ];
  const next = C.startOrResume(prev, 'B', 'r', 2000);
  assert.deepEqual(C.openWrites(prev, next, 'B').map(o => o.bookId).sort(), ['A', 'B']);
  const next2 = C.startOrResume(prev, 'D', 'r', 2000);
  assert.deepEqual(C.openWrites(prev, next2, 'D').map(o => o.bookId).sort(), ['A', 'D']);
  assert.deepEqual(C.openWrites(null, C.startOrResume(null, 'A', 'r', 1), 'A').map(o => o.bookId), ['A']);
});
test('paceLooksForgotten: a long session with no pages read is forgotten', () => {
  const twoH0 = sess('A', 200, 200, 2 * H, 3 * H);
  assert.equal(C.equivPages(book, 200, 200), 0);
  assert.ok(C.equivPages(book, 0, C.total(book)) > 0);   // the book's length is known, so the Stop sheet asks
  assert.equal(C.paceLooksForgotten(twoH0, book, 40), true);
  assert.equal(C.paceLooksForgotten(sess('A', 200, 200, 29 * M, 3 * H), book, 40), false);   // under 30 min: never
});
