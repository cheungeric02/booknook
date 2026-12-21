// 2.3 Coming soon: release dates, the Coming soon shelf, Out now! cards and the guards around Up next.
// Core logic runs through tests/load-core.js (TZ=UTC); a few UI helpers render in Node with small stubs.
const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm');
const { loadCore } = require('./load-core');
const Core = loadCore();
const html = fs.readFileSync('index.html', 'utf8');

const T = '2026-12-17';   // "today" for the Core tests (a Thursday)
const rel = function (d, today) { return Core.releaseInfo(d, today || T); };
const bk = function (id, o) { return Object.assign({ id: id, title: id, status: 'want', createdAt: 1 }, o || {}); };
const ids = function (list) { return list.map(function (b) { return b.id; }); };
// Calendar-key arithmetic for the render tests (they use the real "today").
function addDays(key, n) { const d = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10) + n)); return d.toISOString().slice(0, 10); }

// ---- releaseInfo: formats ----
test('releaseInfo: YYYY-MM-DD, 1-digit month/day and spaces around it', () => {
  const r = rel('2027-01-08');
  assert.equal(r.kind, 'day'); assert.equal(r.startKey, '2027-01-08'); assert.equal(r.outKey, '2027-01-08');
  assert.equal(r.soon, true); assert.equal(r.daysUntil, 22); assert.equal(r.label, 'Fri, Jan 8, 2027');
  assert.deepEqual(rel(' 2027-1-8 '), r);
  assert.equal(rel('2027-01-8').startKey, '2027-01-08');
});
test('releaseInfo: YYYY-MM is a month, YYYY a year', () => {
  const m = rel('2027-05');
  assert.equal(m.kind, 'month'); assert.equal(m.startKey, '2027-05-01'); assert.equal(m.outKey, '2027-05-01'); assert.equal(m.label, 'May 2027');
  assert.equal(rel('2027-5').startKey, '2027-05-01');
  const y = rel('2027');
  assert.equal(y.kind, 'year'); assert.equal(y.startKey, '2027-01-01'); assert.equal(y.outKey, '2027-01-01'); assert.equal(y.label, 'Sometime in 2027');
});
test('releaseInfo: junk and impossible dates are ignored', () => {
  ['Spring 2020', '', '   ', '2027-13-01', '2027-02-30', '2027-00', '2027-1-', '27-13-08', '2027/01/32', 'soon', null, undefined, 2027].forEach(function (v) {
    assert.equal(rel(v), null, String(v));
  });
  assert.equal(Core.releaseInfo('2027-01-08', 'not-a-key'), null);
});

// ---- releaseInfo: soon or out ----
test('releaseInfo: exact date tomorrow / today / yesterday', () => {
  const tom = rel('2026-12-18');
  assert.equal(tom.soon, true); assert.equal(tom.daysUntil, 1); assert.equal(tom.short, 'Tomorrow');
  const today = rel('2026-12-17');
  assert.equal(today.soon, false); assert.equal(today.daysOut, 0);
  const yest = rel('2026-12-16');
  assert.equal(yest.soon, false); assert.equal(yest.daysOut, 1);
});
test('releaseInfo: a month is soon through the day before it starts, out on its 1st', () => {
  const apr30 = rel('2027-05', '2027-04-30');
  assert.equal(apr30.soon, true); assert.equal(apr30.daysUntil, 1);
  const may1 = rel('2027-05', '2027-05-01');
  assert.equal(may1.soon, false); assert.equal(may1.daysOut, 0);
  assert.equal(rel('2027-05', '2027-05-31').soon, false);
  assert.equal(rel('2027-01', '2026-12-31').soon, true);
  assert.equal(rel('2027-01', '2027-01-01').daysOut, 0);
});
test('releaseInfo: a year is soon through Dec 31 of the year before, out on its Jan 1', () => {
  assert.equal(rel('2027', '2026-12-31').soon, true);
  const jan1 = rel('2027', '2027-01-01');
  assert.equal(jan1.soon, false); assert.equal(jan1.daysOut, 0);
  assert.equal(rel('2027', '2027-12-31').soon, false);
  assert.equal(rel('2025', T).soon, false);
});
test('releaseInfo: the current year or month is already out ("2026" / "2026-12" on 2026-12-17)', () => {
  assert.equal(rel('2026', T).soon, false);
  assert.equal(rel('2026-12', T).soon, false);
  assert.equal(Core.isComingSoon(bk('y', { publishedDate: '2026' }), T), false);
  assert.equal(Core.isComingSoon(bk('m', { publishedDate: '2026-12' }), T), false);
  assert.deepEqual(ids(Core.comingSoon([bk('y', { publishedDate: '2026' }), bk('m', { publishedDate: '2026-12' })], T)), []);
});

// ---- ribbon text ----
test('ribbon: Tomorrow, in N days up to 60, then the date (with the year past 12 months)', () => {
  assert.equal(rel('2026-12-18').short, 'Tomorrow');
  assert.equal(rel('2026-12-19').short, 'in 2 days');
  assert.equal(rel(addDays(T, 60)).short, 'in 60 days');
  assert.equal(rel(addDays(T, 61)).short, 'Feb 16');
  assert.equal(rel('2027-12-16').short, 'Dec 16');            // still within the next 12 months
  assert.equal(rel('2027-12-17').short, 'Dec 17, 2027');      // a year away
  assert.equal(rel('2028-01-08').short, 'Jan 8, 2028');
  assert.equal(rel('2027-05').short, 'May 2027');
  assert.equal(rel('2027').short, '2027');
});
test('labels for the book page, the Out now card and the library', () => {
  assert.equal(rel('2027-01-08').pageLine, 'Comes out Fri, Jan 8, 2027 · in 22 days');
  assert.equal(rel('2026-12-18').pageLine, 'Comes out Fri, Dec 18, 2026 · tomorrow');
  assert.equal(rel('2027-05').pageLine, 'Comes out in May 2027');
  assert.equal(rel('2027').pageLine, 'Comes out sometime in 2027');
  assert.equal(rel('2027-01-08', '2027-01-08').cameLabel, 'Came out Fri, Jan 8');
  assert.equal(rel('2027-05', '2027-05-03').cameLabel, 'Due out this month');
  assert.equal(rel('2027', '2027-01-02').cameLabel, 'Due out this year');
  assert.equal(rel('2027-01-08').outLabel, 'Out Jan 8');
  assert.equal(rel('2028-01-08').outLabel, 'Out Jan 8, 2028');
  assert.equal(rel('2027-05').outLabel, 'Out May 2027');
  assert.equal(rel('2027').outLabel, 'Out 2027');
});
test('See all groups: month label, year-only after that year\'s months, date tile parts', () => {
  const d = rel('2027-01-08');
  assert.equal(d.groupLabel, 'January 2027'); assert.equal(d.day, '8'); assert.equal(d.mon, 'Jan');
  const m = rel('2027-05');
  assert.equal(m.groupLabel, 'May 2027'); assert.equal(m.day, ''); assert.equal(m.mon, '');
  const y = rel('2027');
  assert.equal(y.groupLabel, 'Sometime in 2027');
  assert.ok(rel('2027-12-31').groupKey < y.groupKey && y.groupKey < rel('2028-01-01').groupKey);
});

// ---- comingSoon ----
test('comingSoon: only want books with a future date', () => {
  const books = [
    bk('w', { publishedDate: '2027-02-01' }),
    bk('reading', { status: 'reading', publishedDate: '2027-02-01' }),
    bk('read', { status: 'read', publishedDate: '2027-02-01' }),
    bk('dnf', { status: 'dnf', publishedDate: '2027-02-01' }),
    bk('past', { publishedDate: '2020-09-15' }),
    bk('today', { publishedDate: T }),
    bk('junk', { publishedDate: 'Sept 2020' }),
    bk('none')
  ];
  assert.deepEqual(ids(Core.comingSoon(books, T)), ['w']);
  assert.equal(Core.isComingSoon(books[0], T), true);
  assert.equal(Core.isComingSoon(books[1], T), false);
  assert.equal(Core.isComingSoon(books[4], T), false);
  assert.deepEqual(Core.comingSoon(null, T), []);
});
test('comingSoon: soonest first; a month-only book after that month\'s dates; year-only after its months; then title', () => {
  const books = [
    bk('y27', { title: 'Year book', publishedDate: '2027' }),
    bk('dec27', { title: 'December', publishedDate: '2027-12-02' }),
    bk('may', { title: 'May vague', publishedDate: '2027-05' }),
    bk('may1', { title: 'May first', publishedDate: '2027-05-01' }),
    bk('may20', { title: 'May late', publishedDate: '2027-05-20' }),
    bk('jan8b', { title: 'B book', publishedDate: '2027-01-08' }),
    bk('jan8a', { title: 'a book', publishedDate: '2027-01-08' }),
    bk('jan28', { title: 'Next year', publishedDate: '2028-01-03' }),
    bk('pinned', { title: 'Pinned', publishedDate: '2026-12-20', pinned: true })
  ];
  assert.deepEqual(ids(Core.comingSoon(books, T)), ['pinned', 'jan8a', 'jan8b', 'may1', 'may20', 'may', 'dec27', 'y27', 'jan28']);
});

// ---- outNow ----
test('outNow: release day is day 0, shows through day 13, gone on day 14', () => {
  const b = [bk('x', { publishedDate: '2027-01-08' })];
  assert.deepEqual(ids(Core.outNow(b, '2027-01-07')), []);
  assert.deepEqual(ids(Core.outNow(b, '2027-01-08')), ['x']);
  assert.deepEqual(ids(Core.outNow(b, '2027-01-21')), ['x']);
  assert.deepEqual(ids(Core.outNow(b, '2027-01-22')), []);
  const m = [bk('m', { publishedDate: '2027-05' })];
  assert.deepEqual(ids(Core.outNow(m, '2027-04-30')), []);
  assert.deepEqual(ids(Core.outNow(m, '2027-05-01')), ['m']);
  assert.deepEqual(ids(Core.outNow(m, '2027-05-14')), ['m']);
  assert.deepEqual(ids(Core.outNow(m, '2027-05-15')), []);
  const y = [bk('y', { publishedDate: '2027' })];
  assert.deepEqual(ids(Core.outNow(y, '2026-12-31')), []);
  assert.deepEqual(ids(Core.outNow(y, '2027-01-01')), ['y']);
});
test('outNow: dismissed via releaseSeen; a changed date brings it back', () => {
  const seen = bk('x', { publishedDate: '2027-01-08', releaseSeen: '2027-01-08' });
  assert.deepEqual(ids(Core.outNow([seen], '2027-01-09')), []);
  const moved = Object.assign({}, seen, { publishedDate: '2027-01-09' });
  assert.deepEqual(ids(Core.outNow([moved], '2027-01-10')), ['x']);
});
test('outNow: pinned and non-want books are left out; at most 2, soonest released first', () => {
  const books = [
    bk('pinned', { publishedDate: '2027-01-08', pinned: true }),
    bk('read', { status: 'read', publishedDate: '2027-01-08' }),
    bk('c', { publishedDate: '2027-01-12' }),
    bk('a', { publishedDate: '2027-01-08' }),
    bk('b', { publishedDate: '2027-01-10' })
  ];
  assert.deepEqual(ids(Core.outNow(books, '2027-01-12')), ['a', 'b']);
  assert.deepEqual(ids(Core.outNow(null, '2027-01-12')), []);
});

// ---- normalizeBook ----
test('normalizeBook keeps releaseSeen and defaults it to an empty string', () => {
  assert.equal(Core.normalizeBook({ id: 'x', releaseSeen: '2027-01-08' }).releaseSeen, '2027-01-08');
  assert.equal(Core.normalizeBook({ id: 'x' }).releaseSeen, '');
  assert.equal(Core.normalizeBook({ id: 'x', releaseSeen: 5 }).releaseSeen, '');
});

// ---- UI: render with the real helpers and small stubs ----
function uiFn(name) {
  const i = html.indexOf('\nfunction ' + name + '(');
  assert.ok(i >= 0, 'found function ' + name);
  const eol = html.indexOf('\n', i + 1), line = html.slice(i + 1, eol);
  if (/\}\s*$/.test(line)) return line + '\n';
  return html.slice(i + 1, html.indexOf('\n}\n', i) + 2);
}
function uiAssign(name) {   // SCREENS.x = function () { ... };
  const i = html.indexOf('\nSCREENS.' + name + ' = function');
  assert.ok(i >= 0, 'found SCREENS.' + name);
  return html.slice(i + 1, html.indexOf('\n};\n', i) + 4);
}
function ui(books, code) {
  const byId = {};
  books.forEach(function (b) { byId[b.id] = Core.normalizeBook(b); });
  const ctx = {
    Core: Core, MAX_PINS: 2, SCREENS: {}, TITLES: { soon: 'Coming soon' },
    S: { books: Object.keys(byId).map(function (k) { return byId[k]; }), booksById: byId, settings: { dayEndsHour: 3 }, user: { uid: 'u' } },
    ART: { ivy: '', pipRead: '', pipWater: '', plant: '', pipEdge: '' },
    readingByRecent: function () { return []; }, openFor: function () { return null; },
    coverEl: function (b) { return '<i class="cv" data-c="' + b.id + '"></i>'; },
    icon: function (n) { return '<svg data-icon="' + n + '"></svg>'; },
    busyAttr: function () { return ''; },
    backHeader: function (t) { return '<h1>' + t + '</h1>'; },
    pipEmpty: function (a, t) { return '<div class="empty">' + t + '</div>'; }
  };
  vm.runInNewContext(['esc', 'bookLabel', 'todayKeyNow', 'soonInfo', 'shelfHead', 'shelfItem', 'bagBadge', 'homeShelves', 'homeOutNow'].map(uiFn).join('\n')
    + '\nconst NOT_OUT_MSG = "x";\n' + uiAssign('soon') + '\nthis.out = (' + code + ')();', ctx);
  return ctx.out;
}
const TODAY = Core.dayKey(Date.now(), 3);
function shelf(page, name) {
  const i = page.indexOf('<h3>' + name);
  return i < 0 ? '' : page.slice(i, page.indexOf('</section>', i));
}

test('home: Coming soon shelf below Want to read, ribbons, not draggable; Want shelf without them, See all counts the Library list it opens', () => {
  const page = ui([
    bk('w1', { title: 'Out already', publishedDate: '2020-09-15' }),
    bk('w2', { title: 'No date' }),
    bk('s1', { title: 'Tomorrow book', publishedDate: addDays(TODAY, 1) }),
    bk('s2', { title: 'Vague book', publishedDate: String(+TODAY.slice(0, 4) + 1) }),
    bk('pin', { title: 'Pinned soon', publishedDate: addDays(TODAY, 5), pinned: true, order: 1 })
  ], 'function () { return homeShelves({ book: null }, Date.now()); }');
  const order = ['<h3>Up next', '<h3>Want to read', '<h3>Coming soon'].map(function (s) { return page.indexOf(s); });
  order.forEach(function (i) { assert.ok(i >= 0); });
  assert.deepEqual(order.slice().sort(function (a, b) { return a - b; }), order);
  const want = shelf(page, 'Want to read'), next = shelf(page, 'Up next'), soon = shelf(page, 'Coming soon');
  assert.match(want, /See all 5 →/);   // the Library Want to read list it opens: w1, w2, s1, s2 and pin (polish 16)
  assert.match(want, /data-id="w1"/); assert.match(want, /data-id="w2"/);
  assert.doesNotMatch(want, /data-id="s1"|data-id="s2"|data-id="pin"/);
  assert.match(next, /data-id="pin" data-drag="1"/);                 // an old pin stays in Up next
  assert.match(soon, /data-go="soon">See all 3 →/);
  assert.doesNotMatch(soon, /data-drag/);
  assert.match(soon, /data-id="s1"[\s\S]*class="ribbon" aria-hidden="true">Tomorrow</);
  assert.match(soon, /data-id="pin"[\s\S]*>in 5 days</);
  assert.match(soon, new RegExp('class="ribbon" aria-hidden="true">' + (+TODAY.slice(0, 4) + 1) + '<'));
  assert.ok(soon.indexOf('data-id="s1"') < soon.indexOf('data-id="pin"'));
  assert.match(soon, /aria-label="Tomorrow book, [A-Z][a-z]{2}, /);
});
test('home: every want book coming soon -> no Up next / Want shelves, Coming soon still shows; none -> no shelf', () => {
  const only = ui([bk('s1', { publishedDate: addDays(TODAY, 3) })], 'function () { return homeShelves({ book: null }, Date.now()); }');
  assert.doesNotMatch(only, /<h3>Up next|<h3>Want to read/);
  assert.match(only, /<h3>Coming soon<\/h3>/);
  const none = ui([bk('w1')], 'function () { return homeShelves({ book: null }, Date.now()); }');
  assert.match(none, /<h3>Want to read/);
  assert.doesNotMatch(none, /Coming soon/);
});
test('home: Out now! card, Move to Up next uses book-pin, Dismiss button; dismissed or pinned books get none', () => {
  const page = ui([
    bk('o1', { title: 'Fresh', authors: ['A. Writer'], publishedDate: addDays(TODAY, -2) }),
    bk('o2', { title: 'Vague', publishedDate: addDays(TODAY, -3).slice(0, 7) === TODAY.slice(0, 7) ? '1999' : addDays(TODAY, -3).slice(0, 7) }),
    bk('seen', { publishedDate: addDays(TODAY, -1), releaseSeen: addDays(TODAY, -1) }),
    bk('pinned', { publishedDate: addDays(TODAY, -1), pinned: true })
  ], 'function () { return homeOutNow(todayKeyNow()); }');
  assert.match(page, /<section class="card outnow" data-o="outnow" aria-label="Out now: Fresh">/);
  assert.match(page, /<p class="on-kick">Out now!<\/p>/);
  assert.match(page, /A\. Writer/);
  assert.match(page, /Came out [A-Z][a-z]{2}, [A-Z][a-z]{2} \d+/);
  assert.match(page, /data-act="book-pin" data-id="o1"[^>]*>Move to Up next</);
  assert.match(page, /data-act="out-dismiss" data-id="o1" data-focus-key="out-x-o1" aria-label="Dismiss"/);
  assert.doesNotMatch(page, /data-id="seen"|data-id="pinned"/);
  assert.ok((page.match(/class="card outnow"/g) || []).length <= 2);
});
test('Coming soon page: month headings, date tiles, year-only group, footer; empty state', () => {
  const y1 = +TODAY.slice(0, 4) + 1, y2 = y1 + 1;
  const page = ui([
    bk('a', { title: 'Alpha', authors: ['Ann'], publishedDate: y1 + '-03-08' }),
    bk('b', { title: 'Beta', publishedDate: y1 + '-03' }),
    bk('c', { title: 'Gamma', publishedDate: String(y1) }),
    bk('d', { title: 'Delta', publishedDate: y2 + '-01-02' })
  ], 'function () { return SCREENS.soon(); }');
  assert.match(page, /^<h1>Coming soon<\/h1>/);
  const heads = (page.match(/<h3 class="tl-month">[^<]*<\/h3>/g) || []).map(function (h) { return h.replace(/<[^>]+>/g, ''); });
  assert.deepEqual(heads, ['March ' + y1, 'Sometime in ' + y1, 'January ' + y2]);
  assert.match(page, /data-go="book" data-id="a"[^>]*><span class="tl-date" aria-hidden="true"><b>8<\/b><span>Mar<\/span><\/span>/);
  assert.match(page, /data-id="b"[^>]*><span class="tl-date" aria-hidden="true"><b>—<\/b><\/span>/);
  assert.match(page, /<span class="t">Alpha<\/span><span class="sub">Ann<\/span>/);
  assert.ok(page.indexOf('data-id="a"') < page.indexOf('data-id="b"'));   // March 8 before "March"
  assert.match(page, /<p class="sub tl-foot">Books move to Want to read on the day they come out\.<\/p>$/);
  const empty = ui([bk('w')], 'function () { return SCREENS.soon(); }');
  assert.match(empty, /Nothing coming soon/);
});

// ---- wiring ----
test('wiring: route, pin guards, book page line, date picker, library', () => {
  assert.match(html, /const ROUTES = \[[^\]]*'soon'\]/);
  assert.match(html, /soon: 'Coming soon' \};/);
  assert.match(html, /const NOT_OUT_MSG = 'It\\'s not out yet\. You can add it to Up next once it\\'s out\.';/);
  assert.match(html, /'book-pin': function \(el\) \{[\s\S]*?if \(pin && soonInfo\(b\)\) \{ toast\(NOT_OUT_MSG\); return; \}/);
  assert.match(html, /'next-pin': function \(el\) \{[\s\S]*?if \(soonInfo\(b\)\) \{ toast\(NOT_OUT_MSG\); return; \}/);
  assert.match(html, /'series-pin': function \(el\) \{[\s\S]*?return ACTIONS\['book-pin'\]\(el\);/);
  assert.match(uiFn('dragShelfBooks'), /!b\.pinned && !soonInfo\(b\)/);
  assert.match(uiFn('dragMove'), /soonInfo\(S\.booksById\[d\.id\]\)\) \{\n\s*if \(!d\.warned\) \{ d\.warned = true; toast\(NOT_OUT_MSG\); \}/);
  assert.match(html, /\(rel \? '<p class="bk-soon">' \+ esc\(rel\.pageLine\) \+ '<\/p>' : ''\)\n\s*\+ '<div class="chips wrap"/);
  assert.match(html, /b\.status === 'want' && rel && !b\.pinned \? '<p class="sub">You can add it to Up next once it\\'s out\.<\/p>'/);
  assert.equal(html.split("'<div class=\"date-field\">' + f('publishedDate', 'Published', ' autocomplete=\"off\" placeholder=\"Oct 16, 2026\"') + dateBtn() + '</div>'").length - 1, 2);
  assert.match(uiFn('dateBtn'), /class="date-btn" data-act="pick-date" aria-label="Pick a date"/);
  assert.match(uiFn('dateBtn'), /<input type="date" class="date-native" tabindex="-1" aria-hidden="true">/);
  assert.match(html, /\.date-btn,\.date-native\{position:absolute;right:2px;bottom:2px;width:44px;height:44px\}/);
  assert.match(html, /if \(t\.classList && t\.classList\.contains\('date-native'\)\) \{ setPickedDate\(t\); leaveDateNative\(t\); return; \}/);
  assert.match(uiFn('libListHtml'), /'<span class="lib-out">' \+ esc\(rel\.outLabel\) \+ '<\/span>'/);
  assert.match(html, /\+ homeOutNow\(todayKey\) \+ homeHero\(h, now\)/);
});
test('date picker: the picked date goes into the text field and its draft', () => {
  const fired = [];
  const txt = { value: '2027', dispatchEvent: function (e) { fired.push(e.type); } };
  const nat = { value: '2027-03-04', closest: function () { return { querySelector: function () { return txt; } }; } };
  const ctx = { Event: function (type) { this.type = type; }, Core: Core };
  vm.runInNewContext(uiFn('setPickedDate') + '\nsetPickedDate(nat);', Object.assign(ctx, { nat: nat }));
  assert.equal(txt.value, 'Mar 4, 2027'); assert.deepEqual(fired, ['input']);
  nat.value = ''; txt.value = '2027';
  vm.runInNewContext(uiFn('setPickedDate') + '\nsetPickedDate(nat);', Object.assign(ctx, { nat: nat }));
  assert.equal(txt.value, '2027');
});
test('every inline <script> block parses', () => {
  const blocks = [...html.matchAll(/<script id="([^"]+)">([\s\S]*?)<\/script>/g)];
  assert.ok(blocks.length >= 6);
  blocks.forEach(function (m) { assert.doesNotThrow(function () { new vm.Script(m[2], { filename: m[1] }); }, m[1]); });
});

// ---- review fixes ----
test('outNow: only books added before their release day (createdAt as a day key with dayEndsHour)', () => {
  const at = function (iso) { return Date.parse(iso); };
  const day = '2027-01-12';
  const before = bk('before', { publishedDate: '2027-01-08', createdAt: at('2027-01-07T12:00:00Z') });
  const onDay = bk('onday', { publishedDate: '2027-01-08', createdAt: at('2027-01-08T12:00:00Z') });
  const after = bk('after', { publishedDate: '2027-01-08', createdAt: at('2027-01-10T12:00:00Z') });
  assert.deepEqual(ids(Core.outNow([before, onDay, after], day, 0)), ['before']);
  // A missing or 0 createdAt counts as added before, so older books still get the card.
  const none = bk('none', { publishedDate: '2027-01-08' }); delete none.createdAt;
  const zero = bk('zero', { publishedDate: '2027-01-09', createdAt: 0 });
  assert.deepEqual(ids(Core.outNow([none, zero], day, 0)), ['none', 'zero']);
  // 2 a.m. on release day still belongs to the day before when the day ends at 3.
  const late = bk('late', { publishedDate: '2027-01-08', createdAt: at('2027-01-08T02:00:00Z') });
  assert.deepEqual(ids(Core.outNow([late], day, 3)), ['late']);
  assert.deepEqual(ids(Core.outNow([late], day, 0)), []);
  // A vague date is out on the 1st of its month: added before then counts, added on or after it does not.
  const m = bk('m', { publishedDate: '2027-05', createdAt: at('2027-04-20T12:00:00Z') });
  assert.deepEqual(ids(Core.outNow([m], '2027-05-02', 0)), ['m']);
  const m2 = bk('m2', { publishedDate: '2027-05', createdAt: at('2027-05-01T12:00:00Z') });
  assert.deepEqual(ids(Core.outNow([m2], '2027-05-02', 0)), []);
});
function nextCtx(books) {
  const byId = {};
  books.forEach(function (b) { byId[b.id] = Core.normalizeBook(b); });
  const ctx = {
    Core: Core, S: { books: Object.keys(byId).map(function (k) { return byId[k]; }), booksById: byId, settings: { dayEndsHour: 3 } },
    NEXT_PICK: { maxPages: 0, format: '', tag: '', resultId: '' }, FORMAT_ORDER: [], FORMAT_LABELS: {},
    chip: function () { return ''; }, coverEl: function () { return ''; }, icon: function () { return ''; }, fmtNum: String
  };
  vm.runInNewContext(['esc', 'todayKeyNow', 'soonInfo', 'nextSheetHtml', 'runNextPick'].map(uiFn).join('\n'), ctx);
  return ctx;
}
test('What should I read next? never offers a coming-soon book', () => {
  const ctx = nextCtx([bk('out', { publishedDate: '2020-09-15' }), bk('soon1', { publishedDate: addDays(TODAY, 3) }), bk('soon2', { publishedDate: String(+TODAY.slice(0, 4) + 1) })]);
  for (let i = 0; i < 30; i++) { ctx.NEXT_PICK.resultId = ''; ctx.runNextPick(); assert.equal(ctx.NEXT_PICK.resultId, 'out'); }
  const only = nextCtx([bk('soon1', { publishedDate: addDays(TODAY, 3) })]);
  only.runNextPick(); assert.equal(only.NEXT_PICK.resultId, '-');
  only.NEXT_PICK.resultId = '';
  const sheetHtml = only.nextSheetHtml();
  assert.match(sheetHtml, /Add books to Want to read first/);
  assert.doesNotMatch(sheetHtml, /data-act="nxt-go"/);
});
test('series: a coming-soon next book shows "Comes out" instead of Move to Up next (Series page and Finished sheet)', () => {
  const y = +TODAY.slice(0, 4) + 1;
  function run(book, code, extra) {
    const b = Core.normalizeBook(book), ctx = Object.assign({
      Core: Core, S: { books: [b], booksById: { [b.id]: b }, settings: { dayEndsHour: 3 } }, MAX_PINS: 2,
      STATUS_LABELS: { want: 'Want to read' }, busyAttr: function () { return ''; }, pinnedWantCount: function () { return 0; }
    }, extra || {});
    vm.runInNewContext(['esc', 'todayKeyNow', 'soonInfo', 'comesOutText', 'seriesNextHtml', 'nextInSeriesHtml'].map(uiFn).join('\n') + '\nthis.out = (' + code + ')();', ctx);
    return ctx.out;
  }
  const soon = bk('s', { title: 'Book 3', publishedDate: y + '-05' });
  const page = run(soon, 'function () { return seriesNextHtml({ next: { number: 3, book: S.books[0] } }); }');
  assert.match(page, /<span class="sub">Comes out May \d{4}<\/span>/);
  assert.doesNotMatch(page, /series-pin/);
  const sh = run(soon, 'function () { return nextInSeriesHtml(); }', { NEXT: { bookId: 's', number: 3, name: 'Saga', stopped: false } });
  assert.match(sh, /<p class="sub">Comes out May \d{4}<\/p>/);
  assert.doesNotMatch(sh, /next-pin/);
  const yr = run(bk('y', { publishedDate: String(y) }), 'function () { return seriesNextHtml({ next: { number: 3, book: S.books[0] } }); }');
  assert.match(yr, /Comes out sometime in \d{4}/);
  const pinned = run(bk('p', { publishedDate: y + '-05', pinned: true }), 'function () { return seriesNextHtml({ next: { number: 3, book: S.books[0] } }); }');
  assert.match(pinned, /In Up next/);
  const out = run(bk('o', { publishedDate: '2020-09-15' }), 'function () { return seriesNextHtml({ next: { number: 3, book: S.books[0] } }); }');
  assert.match(out, /data-act="series-pin"/);
});
test('home: only pinned coming-soon want books -> Up next shows, no empty Want to read shelf', () => {
  const page = ui([bk('pin', { publishedDate: addDays(TODAY, 5), pinned: true, order: 1 })], 'function () { return homeShelves({ book: null }, Date.now()); }');
  assert.match(page, /<h3>Up next/);
  assert.doesNotMatch(page, /<h3>Want to read/);
  const mixed = ui([bk('pin', { publishedDate: addDays(TODAY, 5), pinned: true, order: 1 }), bk('w')], 'function () { return homeShelves({ book: null }, Date.now()); }');
  assert.match(mixed, /<h3>Want to read/);
});
test('wiring: Out now focus keys, narrow Published row, picker fallback', () => {
  const page = ui([bk('o1', { publishedDate: addDays(TODAY, -2) })], 'function () { return homeOutNow(todayKeyNow()); }');
  assert.match(page, /data-act="book-pin" data-id="o1" data-focus-key="out-pin-o1"/);
  assert.match(page, /data-act="out-dismiss" data-id="o1" data-focus-key="out-x-o1"/);
  assert.match(uiFn('homeHero'), /data-act="home-picker" data-v="now" data-focus-key="hero-main"/);
  assert.match(uiFn('homeHero'), /data-act="home-start" data-id="' \+ id \+ '" data-focus-key="hero-main"/);
  assert.match(uiFn('outNowFocus'), /holdFocus\(btn \? btn\.getAttribute\('data-focus-key'\) : 'hero-main', p\)/);
  assert.match(html, /'out-dismiss': function \(el\) \{[\s\S]*?outNowFocus\(el, p\);\n\s*return p;/);
  assert.match(html, /'book-pin': function \(el\) \{[\s\S]*?outNowFocus\(el, p\);\n\s*return p;/);
  assert.match(uiFn('render'), /restoreHeldFocus\(app\);/);
  assert.equal(html.split('\'<div class="row2 pub-row">\' + f(\'publisher\'').length - 1, 2);
  assert.match(html, /@media \(max-width:399\.98px\)\{ \.row2\.pub-row\{grid-template-columns:1fr\} \}/);
  const pick = html.slice(html.indexOf("'pick-date': function"), html.indexOf("'home-start': function"));
  assert.match(pick, /txt\.focus\(\);/);
  assert.doesNotMatch(pick, /nat\.focus\(\)|nat\.click\(\)/);
  assert.match(html, /setPickedDate\(t\); leaveDateNative\(t\); return;/);
});
