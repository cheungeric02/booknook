const { loadCore } = require('./load-core');
const { test } = require('node:test'); const assert = require('node:assert');
const C = loadCore();

// A 10-minute session starting at the given UTC time (tests run with TZ=UTC).
function s(dateStr, extra) {
  const start = Date.parse(dateStr);
  return Object.assign({ start: start, end: start + 6e5, durationMs: 6e5, source: 'timer' }, extra || {});
}
// Sessions at 12:00 UTC on each listed day.
function days(list, extra) { return list.map(function (d) { return s(d + 'T12:00:00Z', extra); }); }
const at = function (d) { return Date.parse(d); };
function rest(r) { return [...r.rest].sort(); }

// --- Brief tests ---
test('dayKey honours day-end hour', () => {
  const t = Date.UTC(2026,11,10,1,30);                 // 01:30 on the 10th
  assert.equal(C.dayKey(t,0),'2026-12-10'); assert.equal(C.dayKey(t,3),'2026-12-09');
});
test('session counts for the day it started', () => {
  const ses=[{start:Date.UTC(2026,11,9,23,50), end:Date.UTC(2026,11,10,0,40), durationMs:3e6}];
  assert.deepEqual([...C.readDays(ses.map(C.normalizeSession), C.normalizeSettings({}))], ['2026-12-09']);
});
test('consecutive days', () => {
  const r = C.streak(days(['2026-12-08','2026-12-09','2026-12-10']), {}, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,3);
});
test('today not read yet does not break', () => {
  const r = C.streak(days(['2026-12-08','2026-12-09']), {}, at('2026-12-10T09:00:00Z'));
  assert.equal(r.current,2);
});
test('one missed day per week is a rest day', () => {
  // Mon 7, Tue 8, (Wed 9 missed), Thu 10 read; weekStart 0
  const r = C.streak(days(['2026-12-07','2026-12-08','2026-12-10']), {weekStart:0}, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,3); assert.ok(r.rest.has('2026-12-09'));
});
test('second missed day in the same week breaks', () => {
  // Sun 6, Mon 7 read, Tue 8 + Wed 9 missed, Thu 10 read
  const r = C.streak(days(['2026-12-06','2026-12-07','2026-12-10']), {weekStart:0}, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,1);
});
test('changing dayEndsHour recalculates from timestamps', () => {
  const ses = [s('2026-12-09T01:00:00Z'), s('2026-12-10T22:00:00Z')];
  const now = at('2026-12-10T23:00:00Z');
  const r0 = C.streak(ses, {dayEndsHour:0}, now);
  assert.equal(r0.current,2); assert.equal(r0.rest.size,0);
  assert.deepEqual([...C.readDays(ses, {dayEndsHour:3})].sort(), ['2026-12-08','2026-12-10']);
  const r3 = C.streak(ses, {dayEndsHour:3}, now);
  assert.equal(r3.current,2); assert.ok(r3.rest.has('2026-12-09'));
});
test('needsReview sessions do not count', () => {
  const r = C.streak(days(['2026-12-09','2026-12-10'], {needsReview:true}), {}, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,0);
});
test('starting streak is added when the chain reaches it', () => {
  const st = {startingStreak:{count:40, asOf:'2026-12-08'}};
  const r = C.streak(days(['2026-12-09','2026-12-10']), st, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,42);
});
test('yearlyProgress', () => {
  const reads = [];
  for (let i = 0; i < 41; i++) reads.push({readId:'r'+i, status:'read', finish:Date.UTC(2026,0,5+i*7)});
  const books = [{id:'b', reads:reads}];
  const y = C.yearlyProgress(books, 2026, 50, at('2026-12-10T12:00:00Z'));
  assert.equal(y.done,41); assert.equal(y.goal,50);
  assert.equal(y.delta, -6);
});

// --- dayKey / weekKey / readDays ---
test('dayKey uses the local date and tolerates bad input', () => {
  assert.equal(C.dayKey(Date.UTC(2026,11,10,23,59),0),'2026-12-10');
  assert.equal(C.dayKey(Date.UTC(2027,0,1,2,0),3),'2026-12-31');
  assert.equal(C.dayKey(NaN,0),''); assert.equal(C.dayKey(undefined),'');
  assert.equal(C.dayKey(Date.UTC(2026,11,10,1,30)),'2026-12-10');   // missing hour = 0
});
test('weekKey with Sunday and Monday week starts', () => {
  assert.equal(C.weekKey('2026-12-10',0),'2026-12-06');   // Thu → Sun 6
  assert.equal(C.weekKey('2026-12-10',1),'2026-12-07');   // Thu → Mon 7
  assert.equal(C.weekKey('2026-12-06',0),'2026-12-06');   // Sun is its own week start
  assert.equal(C.weekKey('2026-12-06',1),'2026-11-30');   // Sun belongs to the Monday week before
  assert.equal(C.weekKey('2026-12-01',1),'2026-11-30');   // crosses a month boundary
  assert.equal(C.weekKey('2027-01-01',0),'2026-12-27');   // crosses a year boundary
  assert.equal(C.weekKey('2026-12-10',6),'2026-12-05');   // Saturday start
  assert.equal(C.weekKey('bogus',0),''); assert.equal(C.weekKey(null,0),'');
});
test('readDays excludes needsReview and zero-start sessions, includes ticks', () => {
  const ses = [s('2026-12-08T10:00:00Z', {source:'tick', durationMs:0}), s('2026-12-09T10:00:00Z', {needsReview:true}),
    {start:0, durationMs:5e5}, {durationMs:5e5}, null, s('2026-12-10T10:00:00Z')];
  assert.deepEqual([...C.readDays(ses, null)].sort(), ['2026-12-08','2026-12-10']);
});
test('readDays tolerates empty input', () => {
  assert.equal(C.readDays(null, null).size, 0); assert.equal(C.readDays(undefined).size, 0);
  assert.equal(C.readDays([], {}).size, 0);
});

// --- streak: empty inputs ---
test('streak with no data is zero, never NaN', () => {
  for (const ses of [null, undefined, []]) {
    const r = C.streak(ses, null, at('2026-12-10T12:00:00Z'));
    assert.equal(r.current,0); assert.equal(r.longest,0); assert.equal(r.rest.size,0);
  }
  const r = C.streak(undefined, undefined, undefined);
  assert.equal(r.current,0); assert.equal(r.longest,0);
});

// --- streak: rest-day rules ---
test('weekStart 1 moves a missed Sunday into the previous week', () => {
  // reads 3,4,5, (Sun 6 missed), 7, (Tue 8 missed), 9, 10
  const ses = days(['2026-12-03','2026-12-04','2026-12-05','2026-12-07','2026-12-09','2026-12-10']);
  const now = at('2026-12-10T20:00:00Z');
  const sun = C.streak(ses, {weekStart:0}, now);    // 6 and 8 share week Dec 6–12 → break at 6
  assert.equal(sun.current,3); assert.deepEqual(rest(sun), ['2026-12-08']);
  const mon = C.streak(ses, {weekStart:1}, now);    // 6 in week Nov 30, 8 in week Dec 7 → both forgiven
  assert.equal(mon.current,6); assert.deepEqual(rest(mon), ['2026-12-06','2026-12-08']);
});
test('a rest day in each of two consecutive weeks keeps the chain', () => {
  const list = [];
  for (let d = Date.UTC(2026,10,29); d <= Date.UTC(2026,11,10); d += 864e5) list.push(new Date(d).toISOString().slice(0,10));
  const ses = days(list.filter(function (k) { return k !== '2026-12-02' && k !== '2026-12-09'; }));
  const r = C.streak(ses, {weekStart:0}, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,10); assert.deepEqual(rest(r), ['2026-12-02','2026-12-09']);
});
test('a 3-week chain with exactly one miss per week', () => {
  const list = [];
  for (let d = Date.UTC(2026,10,15); d <= Date.UTC(2026,11,5); d += 864e5) list.push(new Date(d).toISOString().slice(0,10));
  const missed = ['2026-11-17','2026-11-25','2026-12-01'];
  const ses = days(list.filter(function (k) { return missed.indexOf(k) < 0; }));
  const r = C.streak(ses, {weekStart:0}, at('2026-12-05T20:00:00Z'));
  assert.equal(r.current,18); assert.deepEqual(rest(r), missed);
  assert.equal(r.longest,18);
});
test('chain crosses month and year boundaries', () => {
  const r = C.streak(days(['2026-12-30','2026-12-31','2027-01-01']), {}, at('2027-01-01T20:00:00Z'));
  assert.equal(r.current,3);
  const m = C.streak(days(['2026-11-29','2026-11-30','2026-12-01']), {}, at('2026-12-01T20:00:00Z'));
  assert.equal(m.current,3);
  const leap = C.streak(days(['2028-02-28','2028-02-29','2028-03-01']), {}, at('2028-03-01T20:00:00Z'));
  assert.equal(leap.current,3);
  // a rest day on 31 Dec (week of Sun 27 Dec 2026) bridges into the new year
  const y = C.streak(days(['2026-12-30','2027-01-01']), {weekStart:0}, at('2027-01-01T20:00:00Z'));
  assert.equal(y.current,2); assert.deepEqual(rest(y), ['2026-12-31']);
});

// --- ruling 3: trailing rest days ---
test('trailing rest days are dropped', () => {
  // Thu 10 read, 9 missed (rest), 8 missed → break; 9 is at the old end, so it is dropped
  const r = C.streak(days(['2026-12-05','2026-12-10']), {weekStart:0}, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,1); assert.equal(r.rest.size,0);
});
test('a chain with zero read days and no anchor is zero', () => {
  const r = C.streak(days(['2026-12-01']), {}, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,0); assert.equal(r.rest.size,0); assert.equal(r.longest,1);
});

// --- ruling 4: today pending ---
test('today pending: yesterday may use the week rest day', () => {
  const r = C.streak(days(['2026-12-07','2026-12-08']), {weekStart:0}, at('2026-12-10T09:00:00Z'));
  assert.equal(r.current,2); assert.deepEqual(rest(r), ['2026-12-09']);
});
test('today pending is neither a miss nor a rest day', () => {
  const r = C.streak(days(['2026-12-08','2026-12-09']), {}, at('2026-12-10T09:00:00Z'));
  assert.equal(r.rest.size,0);
  // Today still holds the rest budget: a miss earlier this week can be forgiven.
  const r2 = C.streak(days(['2026-12-06','2026-12-08','2026-12-09']), {weekStart:0}, at('2026-12-10T09:00:00Z'));
  assert.equal(r2.current,3); assert.deepEqual(rest(r2), ['2026-12-07']);
});
test('today read starts the walk from today', () => {
  const r = C.streak(days(['2026-12-10']), {}, at('2026-12-10T09:00:00Z'));
  assert.equal(r.current,1);
});
test('sessions after now are ignored', () => {
  const r = C.streak(days(['2026-12-09','2026-12-12']), {}, at('2026-12-10T09:00:00Z'));
  assert.equal(r.current,1); assert.equal(r.longest,1);
});

// --- ruling 1: starting streak anchor ---
test('starting streak bridged by a rest day', () => {
  const st = {startingStreak:{count:40, asOf:'2026-12-08'}, weekStart:0};
  const r = C.streak(days(['2026-12-10']), st, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,41); assert.deepEqual(rest(r), ['2026-12-09']);
});
test('starting streak not added when the gap cannot be bridged', () => {
  const st = {startingStreak:{count:40, asOf:'2026-12-06'}, weekStart:0};
  const r = C.streak(days(['2026-12-10']), st, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,1); assert.equal(r.rest.size,0);
});
test('days at or before asOf are not counted individually', () => {
  const st = {startingStreak:{count:40, asOf:'2026-12-08'}};
  const r = C.streak(days(['2026-12-05','2026-12-06','2026-12-07','2026-12-08','2026-12-09','2026-12-10']), st, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,42);
});
test('asOf today or later gives exactly the count', () => {
  const now = at('2026-12-10T20:00:00Z');
  const today = C.streak(days(['2026-12-09','2026-12-10']), {startingStreak:{count:40, asOf:'2026-12-10'}}, now);
  assert.equal(today.current,40); assert.equal(today.rest.size,0);
  const later = C.streak(days(['2026-12-09','2026-12-10']), {startingStreak:{count:40, asOf:'2026-12-12'}}, now);
  assert.equal(later.current,40);
  const yest = C.streak([], {startingStreak:{count:40, asOf:'2026-12-09'}}, at('2026-12-10T09:00:00Z'));
  assert.equal(yest.current,40);   // today pending → walk starts at the 9th, which is ≤ asOf
});
test('starting streak with no sessions survives only while reachable', () => {
  const now = at('2026-12-10T09:00:00Z');
  const ok = C.streak([], {startingStreak:{count:40, asOf:'2026-12-08'}, weekStart:0}, now);
  assert.equal(ok.current,40); assert.deepEqual(rest(ok), ['2026-12-09']); assert.equal(ok.longest,40);
  const gone = C.streak(null, {startingStreak:{count:40, asOf:'2026-12-07'}, weekStart:0}, now);
  assert.equal(gone.current,0); assert.equal(gone.rest.size,0);
  assert.equal(gone.longest,40);   // the carried-over streak itself is a chain worth its count
});
test('longest includes a chain that reached the anchor', () => {
  const st = {startingStreak:{count:40, asOf:'2026-12-01'}, weekStart:0};
  const r = C.streak(days(['2026-12-02','2026-12-03','2026-12-09','2026-12-10']), st, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,2); assert.equal(r.longest,42);
});

// --- ruling 6: longest ---
test('longest beats current after a break', () => {
  const list = [];
  for (let d = 1; d <= 10; d++) list.push('2026-11-' + String(d).padStart(2,'0'));
  const r = C.streak(days(list.concat(['2026-12-09','2026-12-10'])), {}, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,2); assert.equal(r.longest,10);
});
test('longest equals current when the best chain is the current one', () => {
  const r = C.streak(days(['2026-12-01','2026-12-08','2026-12-09','2026-12-10']), {}, at('2026-12-10T20:00:00Z'));
  assert.equal(r.current,3); assert.equal(r.longest,3);
});
test('longest evaluates each chain end independently (shared week rest budget)', () => {
  // Week Nov 22–28 all read. Week Nov 29–Dec 5: Tue Dec 1 and Sat Dec 5 missed. Sun Dec 6 read.
  const list = [];
  for (let d = 22; d <= 30; d++) list.push('2026-11-' + d);
  const ses = days(list.concat(['2026-12-02','2026-12-03','2026-12-04','2026-12-06']));
  const r = C.streak(ses, {weekStart:0}, at('2026-12-06T20:00:00Z'));
  // Current: 6, 5 rest, 4, 3, 2, then 1 is a second miss in that week → 4.
  assert.equal(r.current,4); assert.deepEqual(rest(r), ['2026-12-05']);
  // Ending on Dec 4 instead, Dec 1 is the week's rest day and the chain reaches back to Nov 22 → 12.
  assert.equal(r.longest,12);
});

// --- todayMs (ruling 7) ---
test('todayMs sums today only, skipping needsReview, ticks and zero starts', () => {
  const now = at('2026-12-10T20:00:00Z');
  const ses = [s('2026-12-10T08:00:00Z', {durationMs:6e5}), s('2026-12-10T19:00:00Z', {durationMs:9e5}),
    s('2026-12-09T23:50:00Z', {durationMs:3e6}), s('2026-12-10T10:00:00Z', {needsReview:true, durationMs:5e6}),
    s('2026-12-10T11:00:00Z', {source:'tick', durationMs:0}), {start:0, durationMs:7e6}];
  assert.equal(C.todayMs(ses, {}, now), 15e5);
  assert.equal(C.todayMs(null, null, now), 0); assert.equal(C.todayMs([], {}, now), 0);
});
test('todayMs follows dayEndsHour', () => {
  const ses = [s('2026-12-11T01:00:00Z', {durationMs:6e5}), s('2026-12-10T12:00:00Z', {durationMs:6e5})];
  assert.equal(C.todayMs(ses, {dayEndsHour:3}, at('2026-12-11T02:00:00Z')), 12e5);
  assert.equal(C.todayMs(ses, {dayEndsHour:0}, at('2026-12-11T02:00:00Z')), 6e5);
});

// --- yearlyProgress (ruling 8) ---
test('yearlyProgress counts rereads and only read status in that year', () => {
  const books = [
    {id:'a', reads:[{readId:'1', status:'read', finish:Date.UTC(2026,1,1)}, {readId:'2', status:'read', finish:Date.UTC(2026,8,1)}]},
    {id:'b', reads:[{readId:'3', status:'dnf', finish:Date.UTC(2026,2,1)}, {readId:'4', status:'reading'}]},
    {id:'c', reads:[{readId:'5', status:'read', finish:Date.UTC(2025,11,31,23,0)}, {readId:'6', status:'read', finish:0}]},
    null, 'junk'
  ];
  const y = C.yearlyProgress(books, 2026, 0, at('2026-12-10T12:00:00Z'));
  assert.deepEqual([y.done, y.goal, y.delta], [2,0,0]);
});
test('yearlyProgress in a leap year', () => {
  const y = C.yearlyProgress([], 2028, 366, at('2028-03-01T12:00:00Z'));   // day 61 of 366
  assert.deepEqual([y.done, y.goal, y.delta], [0,366,-61]);
  const z = C.yearlyProgress([], 2027, 365, at('2027-03-01T12:00:00Z'));   // day 60 of 365
  assert.equal(z.delta, -60);
  const end = C.yearlyProgress([], 2028, 50, at('2028-12-31T12:00:00Z'));  // day 366 of 366
  assert.equal(end.delta, -50);
});
test('yearlyProgress for past and future years', () => {
  const books = [{id:'a', reads:[{readId:'1', status:'read', finish:Date.UTC(2025,5,1)}]}];
  const past = C.yearlyProgress(books, 2025, 12, at('2026-12-10T12:00:00Z'));
  assert.deepEqual([past.done, past.goal, past.delta], [1,12,-11]);
  const fut = C.yearlyProgress(books, 2027, 12, at('2026-12-10T12:00:00Z'));
  assert.deepEqual([fut.done, fut.goal, fut.delta], [0,12,0]);
});
test('yearlyProgress tolerates missing inputs', () => {
  const y = C.yearlyProgress(null, 2026, undefined, at('2026-12-10T12:00:00Z'));
  assert.deepEqual([y.done, y.goal, y.delta], [0,0,0]);
  const z = C.yearlyProgress(undefined, 2026, 50, at('2026-12-10T12:00:00Z'));
  assert.deepEqual([z.done, z.goal, z.delta], [0,50,-47]);
});
