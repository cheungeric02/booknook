const { loadCore } = require('./load-core');
const C = loadCore();
const { test } = require('node:test'); const assert = require('node:assert');

const H = 3600e3;
const T = (y, mo, d, h, mi) => Date.UTC(y, mo, d, h || 0, mi || 0);   // TZ is UTC in tests; mo 0-based

// --- statsRange ---
test('statsRange: this month runs from the 1st 00:00 to just after now', () => {
  const now = T(2026, 11, 10, 15);
  assert.deepEqual(C.statsRange('month', now), { from: T(2026, 11, 1), to: now + 1 });
});
test('statsRange: this year from Jan 1, all time has no bounds', () => {
  const now = T(2026, 11, 10, 15);
  assert.deepEqual(C.statsRange('year', now), { from: T(2026, 0, 1), to: now + 1 });
  assert.deepEqual(C.statsRange('all', now), {});
});
test('statsRange: custom is inclusive of the end day and swaps a reversed pair', () => {
  const now = T(2026, 11, 10);
  assert.deepEqual(C.statsRange('custom', now, '2026-03-01', '2026-03-31'), { from: T(2026, 2, 1), to: T(2026, 3, 1) });
  assert.deepEqual(C.statsRange('custom', now, '2026-03-31', '2026-03-01'), { from: T(2026, 2, 1), to: T(2026, 3, 1) });
});
test('statsRange: a bad custom key falls back to this year', () => {
  const now = T(2026, 11, 10);
  assert.deepEqual(C.statsRange('custom', now, '', '2026-02-30'), { from: T(2026, 0, 1), to: now + 1 });
});

// --- pagesApprox ---
test('pagesApprox: true only when a percent/location session is in range', () => {
  const base = { bookId: 'b', durationMs: H, fromPos: 0, toPos: 10, source: 'timer' };
  const sessions = [
    Object.assign({ id: 'a', start: T(2026, 5, 1), end: T(2026, 5, 1) + H, unit: 'page' }, base),
    Object.assign({ id: 'b', start: T(2025, 5, 1), end: T(2025, 5, 1) + H, unit: 'percent' }, base)
  ];
  assert.equal(C.pagesApprox(sessions, { from: T(2026, 0, 1) }), false);
  assert.equal(C.pagesApprox(sessions, {}), true);
  assert.equal(C.pagesApprox([], {}), false);
});
test('pagesApprox: ticks and needsReview sessions do not count', () => {
  const s = { id: 'x', bookId: 'b', start: T(2026, 5, 1), end: T(2026, 5, 1) + H, durationMs: H, unit: 'percent', fromPos: 0, toPos: 5, source: 'timer', needsReview: true };
  assert.equal(C.pagesApprox([s], {}), false);
});

// --- timeSeries ---
test('timeSeries: a month is one point per day, summing msPerDay', () => {
  const r = C.timeSeries({ '2026-12-01': H, '2026-12-05': 2 * H, '2026-11-30': 5 * H }, '2026-12-01', '2026-12-31', 0);
  assert.equal(r.unit, 'day');
  assert.equal(r.points.length, 31);
  assert.equal(r.points[0].ms, H);
  assert.equal(r.points[4].ms, 2 * H);
  assert.equal(r.points.reduce((a, p) => a + p.ms, 0), 3 * H);
});
test('timeSeries: a year is weekly, buckets start on weekStart', () => {
  const r = C.timeSeries({ '2026-12-07': H, '2026-12-08': H }, '2026-01-01', '2026-12-31', 1);
  assert.equal(r.unit, 'week');
  const wk = r.points.find((p) => p.key === '2026-12-07');   // a Monday
  assert.equal(wk.ms, 2 * H);
  assert.ok(r.points.length >= 52 && r.points.length <= 54);
});
test('timeSeries: longer than 53 weeks is monthly', () => {
  const r = C.timeSeries({ '2025-03-04': H, '2025-03-20': H }, '2024-01-01', '2026-12-10', 0);
  assert.equal(r.unit, 'month');
  assert.equal(r.points.length, 36);
  assert.equal(r.points.find((p) => p.key === '2025-03').ms, 2 * H);
});
test('timeSeries: bad or reversed keys give no points', () => {
  assert.deepEqual(C.timeSeries({}, '', '2026-12-01', 0).points, []);
  assert.deepEqual(C.timeSeries({}, '2026-12-05', '2026-12-01', 0).points, []);
});

// --- goalProjection ---
test('goalProjection: none without a goal or finished books', () => {
  assert.equal(C.goalProjection(0, 20, T(2026, 5, 1)).state, 'none');
  assert.equal(C.goalProjection(5, 0, T(2026, 5, 1)).state, 'none');
});
test('goalProjection: reached when done >= goal', () => {
  assert.deepEqual(C.goalProjection(12, 12, T(2026, 5, 1)), { state: 'reached', done: 12, goal: 12 });
});
test('goalProjection: linear date from the year pace', () => {
  // Jul 1 2026 is day 182; 6 books → goal 12 at day 364 = Dec 30.
  const r = C.goalProjection(6, 12, T(2026, 6, 1, 9));
  assert.equal(r.state, 'date');
  assert.equal(new Date(r.date).getMonth(), 11);
  assert.equal(new Date(r.date).getDate(), 30);
});
test('goalProjection: short of the goal by Dec 31 gives the year-end projection', () => {
  // Jul 1 (day 182), 3 books → 3 × 365/182 = 6.01 → 6 of 12.
  assert.deepEqual(C.goalProjection(3, 12, T(2026, 6, 1)), { state: 'short', projected: 6, goal: 12 });
});

// --- seriesKeys: the time chart's window uses the dayEndsHour day boundary ---
test('seriesKeys: a 01:00 session on Jan 1 (keyed to Dec 31 with dayEndsHour 3) stays in the window', () => {
  const now = T(2026, 11, 10, 15), r = C.statsRange('year', now);
  const k = C.dayKey(T(2026, 0, 1, 1), 3);
  assert.equal(k, '2025-12-31');
  const w = C.seriesKeys(r, { [k]: 30 * 60e3 }, now, 3);
  assert.deepEqual(w, { fromKey: '2025-12-31', toKey: '2026-12-10' });
  const ts = C.timeSeries({ [k]: 30 * 60e3 }, w.fromKey, w.toKey, 0);
  assert.equal(ts.points.reduce((a, p) => a + p.ms, 0), 30 * 60e3);
});
test('seriesKeys: open range uses earliest key to today; no data gives null', () => {
  const now = T(2026, 11, 10, 15);
  assert.deepEqual(C.seriesKeys({}, { '2026-03-02': 1, '2025-07-01': 1 }, now, 0), { fromKey: '2025-07-01', toKey: '2026-12-10' });
  assert.equal(C.seriesKeys({}, {}, now, 0), null);
});
