const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const { loadCore } = require('./load-core');
test('core loads without a DOM', () => { assert.equal(typeof loadCore(), 'object'); });
test('sw cache number equals APP_VERSION', () => {
  const html = fs.readFileSync('index.html','utf8'), sw = fs.readFileSync('sw.js','utf8');
  const v = +html.match(/const APP_VERSION\s*=\s*(\d+)/)[1];
  assert.equal(+sw.match(/booknook-v(\d+)/)[1], v);
});
test('top patch note matches build', () => {
  const C = loadCore();
  assert.equal(C.VERSION_OK(3, [{v:3,ver:'1.0'}]), true);
  assert.equal(C.VERSION_OK(4, [{v:3,ver:'1.0'}]), false);
});
// Fix wave I1/M1/I2: wiring checks in the page script (not loadable without a DOM).
test('update banner: reload without a waiting worker, timeout fallback, hidden on the timer', () => {
  const html = fs.readFileSync('index.html','utf8');
  assert.match(html, /if \(!reg\.waiting\) \{ reloaded = true; location\.reload\(\); return; \}/);
  assert.match(html, /setTimeout\(function \(\) \{ if \(!reloaded\) \{ reloaded = true; location\.reload\(\); \} \}, \d+\)/);
  assert.match(html, /body:has\(\.timer-screen\) \.upd\{display:none\}/);
  assert.match(html, /class="timer-screen"/);
  assert.match(html, /const CLOUD_KEEP = Core\.cloudBackupKeep\(TEST_MODE\)/);
});
// 1.3 / build 12: book page Up next button and visible description.
test('1.3: version, top patch note, Up next button and About card wiring', () => {
  const html = fs.readFileSync('index.html','utf8');
  // 2.17 (build 36) is now on top, then 2.16 (build 35), 2.15 (build 34), 2.14 (build 33), 2.13 (build 32), 2.12 (build 31), 2.11 (build 30), 2.10 (build 29), 2.9 (build 28), 2.8 (build 27), 2.7 (build 26), 2.6 (build 25), 2.5 (build 24), 2.4 (build 23), 2.3 (build 22), then 2.2, 2.1, 2.0 and 1.4; the 1.3 note follows 1.4.
  assert.match(html, /const APP_VERSION = 36;/);
  assert.match(html, /const PATCH_NOTES = \[\n  \{v:36, ver:'2\.17', date:'2027-01-01', title:'Lighter on storage'[^\n]*\]\},\n  \{v:35, ver:'2\.16', date:'2027-01-01', title:'Sign-in from the app'[^\n]*\]\},\n  \{v:34, ver:'2\.15', date:'2027-01-01', title:'Sign-in on iPhone'[^\n]*\]\},\n  \{v:33, ver:'2\.14', date:'2026-12-29', title:'Reminders and a shortcut'[^\n]*\]\},\n  \{v:32, ver:'2\.13', date:'2026-12-29', title:'A layout for your computer'[^\n]*\]\},\n  \{v:31, ver:'2\.12', date:'2026-12-25', title:'Reading challenges'[^\n]*\]\},\n  \{v:30, ver:'2\.11', date:'2026-12-25', title:'Collections'[^\n]*\]\},\n  \{v:29, ver:'2\.10', date:'2026-12-24', title:'Spice levels'[^\n]*\]\},\n  \{v:28, ver:'2\.9', date:'2026-12-24', title:'Kindle highlights'[^\n]*\]\},\n  \{v:27, ver:'2\.8', date:'2026-12-24', title:'Kindle screenshots'[^\n]*\]\},\n  \{v:26, ver:'2\.7', date:'2026-12-24', title:'Spice level'[^\n]*\]\},\n  \{v:25, ver:'2\.6', date:'2026-12-24', title:'One list of notes'[^\n]*\]\},\n  \{v:24, ver:'2\.5', date:'2026-12-21', title:'Your real Bookmory sessions'[^\n]*\]\},\n  \{v:23, ver:'2\.4', date:'2026-12-21', title:'Tidier dates'[^\n]*\]\},\n  \{v:22, ver:'2\.3', date:'2026-12-19', title:'Coming soon'/);
  assert.match(html, /'Pick a release date with the new calendar button\.','Lots of small fixes around tags, series, Up next and the year recap\.','Bigger stars on the book page\.','Editing a session can start from where your last session ended\.','Stopping the timer starts with a blank page box\.'\]\},\n  \{v:18,/);
  assert.match(html, /title:'Coming soon'[^\n]*\]\},\n  \{v:18, ver:'2\.2', date:'2026-12-16', title:'Tell Eric'/);
  assert.match(html, /title:'Tell Eric'[^\n]*\]\},\n  \{v:17, ver:'2\.1', date:'2026-12-15', title:'Year in Books'/);
  assert.match(html, /title:'Year in Books'[^\n]*\]\},\n  \{v:14, ver:'2\.0', date:'2026-12-14', title:'Series'/);
  assert.match(html, /title:'Series'[^\n]*\]\},\n  \{v:13, ver:'1\.4', date:'2026-12-14', title:'Smoother moves'/);
  assert.match(html, /title:'Smoother moves'[^\n]*\]\},\n  \{v:12, ver:'1\.3', date:'2026-12-14', title:'Tidier tags'/);
  assert.match(fs.readFileSync('sw.js','utf8'), /const CACHE = 'booknook-v36';/);
  assert.match(html, /data-act="book-pin" data-id="' \+ id \+ '"[^\n]*\n\s*\+ busyAttr\('book-pin:' \+ b\.id\)/);
  assert.match(html, /'book-pin': function \(el\) \{[\s\S]*?pinnedWantCount\(\) >= MAX_PINS\) \{ toast\('Up next holds ' \+ MAX_PINS \+ ' books\. Take one off first\.'\); return; \}/);
  assert.match(html, /const patch = pin \? \{ pinned: true, order: Core\.pinOrder\(S\.books, b\.id\) \} : \{ pinned: false \};\n\s*const p = Store\.update\('books', b\.id, patch\)/);
  assert.match(html, /<section class="card about"><h3>About this book<\/h3><p class="desc' \+ \(descOpen \? '' : ' clamp'\) \+ '" id="bk-desc">/);
  assert.doesNotMatch(html, /description\.length > 240/);
  // More starts hidden; AFTER_RENDER.book shows it only when the clamped text overflows.
  assert.match(html, /aria-expanded="' \+ descOpen \+ '"' \+ \(descOpen \? '' : ' hidden'\) \+ '>' \+ \(descOpen \? 'Less' : 'More'\)/);
  assert.match(html, /AFTER_RENDER\.book = function \(\) \{[\s\S]*?btn\.hidden = !\(p\.scrollHeight > p\.clientHeight \+ 1\);/);
  assert.match(html, /const descOpen = DESC_OPEN === b\.id;/);
  assert.match(html, /DESC_OPEN = open \? route\.id : null;/);
  assert.match(html, /\.btn\[hidden\]\{display:none\}/);
  assert.match(html, /\.desc\.clamp\{display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden\}/);
  assert.doesNotMatch(html, /<details><summary>About this book/);
  assert.match(html, /head \+ about \+ progress \+ status \+ spice \+ colCard\(b\) \+ details/);
});
// Final fix 1: classic scripts share one global scope, so a second top-level `function x` silently
// replaces the first (the series "Next in" sheet was lost that way). No name may be declared twice.
function uiTopLevelNames(html) {
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  const names = [];
  ui.split('\n').forEach(function (line) {
    let m = line.match(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/);
    if (m) { names.push(m[1]); return; }
    m = line.match(/^(?:let|const|var)\s+(.*)$/);
    if (!m) return;
    // Split the declarators on commas at bracket depth 0, outside strings; stop at the first `;`.
    const rest = m[1]; let depth = 0, q = '', seg = '';
    const segs = [];
    for (let i = 0; i < rest.length; i++) {
      const c = rest[i];
      if (q) { if (c === '\\') { seg += c + (rest[++i] || ''); continue; } if (c === q) q = ''; seg += c; continue; }
      if (c === '/' && rest[i + 1] === '/') break;
      if (c === '\'' || c === '"' || c === '`') { q = c; seg += c; continue; }
      if ('([{'.indexOf(c) >= 0) depth++;
      else if (')]}'.indexOf(c) >= 0) depth--;
      else if (depth === 0 && c === ',') { segs.push(seg); seg = ''; continue; }
      else if (depth === 0 && c === ';') break;
      seg += c;
    }
    segs.push(seg);
    segs.forEach(function (s) { const n = s.match(/^\s*([A-Za-z_$][\w$]*)/); if (n) names.push(n[1]); });
  });
  return { ui: ui, names: names };
}
test('ui script: no top-level function/let/const/var name is declared twice', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const r = uiTopLevelNames(html);
  assert.ok(r.names.length > 300, 'found the top-level names');
  const seen = {}, dup = [];
  r.names.forEach(function (n) { if (seen[n]) dup.push(n); seen[n] = true; });
  assert.deepEqual(dup, []);
  assert.doesNotThrow(function () { new (require('vm').Script)(r.ui, { filename: 'index.html#ui' }); });
  assert.match(html, /function nextInSeriesHtml\(\) \{/);
  assert.equal((html.match(/function nextSheetHtml\(\) \{/g) || []).length, 1);
});
// Pulls one top-level function out of the ui script (from `function name(` to the first `}` at column 0).
function uiFn(html, name) {
  const i = html.indexOf('\nfunction ' + name + '(');
  assert.ok(i >= 0, 'found function ' + name);
  return html.slice(i + 1, html.indexOf('\n}\n', i) + 2);
}
// Final fix 2: typing a number in an Add-the-rest row ticks that row in place.
test('add the rest: typing a number ticks the row in place and refreshes the button', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.match(html, /if \(t\.hasAttribute\('data-sr-add-num'\)\) \{ srAddNumTyped\(t\); return; \}/);
  assert.match(html, /'sr-add-tick': function \(el\) \{[\s\S]*?el\.setAttribute\('aria-pressed', String\(i < 0\)\);\n\s*paintSrAddGo\(\);/);
  const tick = { attrs: { 'aria-pressed': 'false' }, setAttribute: function (k, v) { this.attrs[k] = v; } };
  const btn = { textContent: 'Add 0 books', disabled: true };
  const ctx = {
    SR_ADD: { series: 'Moon Saga', ids: ['b1', 'b2'], ticks: [], nums: {} }, srAddWriting: false, sheetCalls: 0,
    srAddCount: function () { return ctx.SR_ADD.ticks.length; },
    srAddLabel: function (n) { return 'Add ' + n + ' books'; },
    document: { getElementById: function (id) { return id === 'sr-add-go' ? btn : null; } },
    sheet: function () { ctx.sheetCalls++; }, render: function () { ctx.sheetCalls++; },
  };
  const vm = require('vm');
  vm.runInNewContext(uiFn(html, 'paintSrAddGo') + uiFn(html, 'srAddNumTyped')
    + 'this.paintSrAddGo = paintSrAddGo; this.srAddNumTyped = srAddNumTyped;', ctx);
  const input = function (id, value) {
    return { value: value, getAttribute: function () { return id; },
      closest: function () { return { querySelector: function () { return tick; } }; } };
  };
  ctx.srAddNumTyped(input('b1', ''));                 // empty: stored, not ticked
  assert.deepEqual(ctx.SR_ADD.ticks, []); assert.equal(tick.attrs['aria-pressed'], 'false');
  ctx.srAddNumTyped(input('b1', '3'));
  assert.deepEqual(ctx.SR_ADD.ticks, ['b1']); assert.equal(ctx.SR_ADD.nums.b1, '3');
  assert.equal(tick.attrs['aria-pressed'], 'true');
  assert.equal(btn.textContent, 'Add 1 books'); assert.equal(btn.disabled, false);
  ctx.srAddNumTyped(input('b1', '4'));                // already ticked: not pushed twice
  assert.deepEqual(ctx.SR_ADD.ticks, ['b1']); assert.equal(ctx.SR_ADD.nums.b1, '4');
  ctx.srAddWriting = true; tick.attrs['aria-pressed'] = 'false';
  ctx.srAddNumTyped(input('b2', '5'));                // skipped while writing
  assert.deepEqual(ctx.SR_ADD.ticks, ['b1']); assert.equal(tick.attrs['aria-pressed'], 'false');
  assert.equal(ctx.sheetCalls, 0, 'no sheet re-render');
});
// Final fix 3: one spelling per series in Edit, Add a book, and the "Add more to …?" offer.
test('series spelling: edit/add use Core.seriesSpelling; the offer compares by key', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.match(uiFn(html, 'editPatch'), /series: Core\.seriesSpelling\(S\.books, m\.series, b\.id\),/);
  assert.match(uiFn(html, 'manualCandidate'), /series: Core\.seriesSpelling\(S\.books, m\.series\),/);
  assert.match(uiFn(html, 'openSeriesAdd'), /const name = Core\.seriesSpelling\(S\.books, offer\.series\);[\s\S]*SR_ADD = \{ series: name,[\s\S]*esc\('Add more to ' \+ name \+ '\?'\)/);
  const Core = loadCore();
  const bk = (id, series, seriesNumber, authors) => ({ id, title: id, series, seriesNumber, authors: authors || ['A. Writer'], status: 'want' });
  const ctx = { Core: Core, S: { books: [bk('me', ' Moon Court ', 1), bk('x', 'moon court', 2), bk('y', '', null)] } };
  require('vm').runInNewContext(uiFn(html, 'seriesAddOffer') + 'this.seriesAddOffer = seriesAddOffer;', ctx);
  const me = ctx.S.books[0];
  assert.equal(ctx.seriesAddOffer(me, { series: 'Moon Court', seriesNumber: 1 }), null, 'padded stored name, same number: no offer');
  assert.equal(ctx.seriesAddOffer(me, { series: '', seriesNumber: null }), null);
  const offer = ctx.seriesAddOffer(me, { series: 'MOON COURT', seriesNumber: 3 });
  assert.deepEqual(JSON.parse(JSON.stringify(offer)), { series: 'MOON COURT', ids: ['y'] });   // the saved book's own spelling comes first
  ctx.S.books = [bk('a', 'Glass Tide', 1), bk('me', '', null), bk('y', '', null)];
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.seriesAddOffer(ctx.S.books[1], { series: 'glass tide', seriesNumber: 2 }))), { series: 'Glass Tide', ids: ['y'] });
});
// Final fix 4: every bulk book write goes through one backup-first writer.
test('bulk writers: the four writers call writeBooksPlan; it backs up before runPool', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  ['writeTagChanges', 'copySeriesTags', 'addSeriesRest', 'writeSeriesPlan'].forEach(function (name) {
    const src = uiFn(html.replace(/\nasync function /g, '\nfunction '), name);
    assert.match(src, /= await writeBooksPlan\(/, name + ' calls writeBooksPlan');
    assert.doesNotMatch(src, /runPool\(|backupFirst\(|Store\.update\(/, name + ' does not write on its own');
  });
  const helper = uiFn(html.replace(/\nasync function /g, '\nfunction '), 'writeBooksPlan');
  assert.match(helper, /await holdLibrary\([\s\S]*if \(!\(await backupFirst\(why\)\)\) \{ outcome = 'nobackup'; return; \}[\s\S]*makePlan\(liveState\(\)\.books\)[\s\S]*renderEvery = 500;[\s\S]*await runPool\(ids, 8,[\s\S]*finally \{ renderEvery = 0; \}/);
  assert.match(uiFn(html.replace(/\nasync function /g, '\nfunction '), 'writeSeriesPlan'), /if \(!r\.failed\) afterAll\(\);/);
});
test('bulk writers: writeBooksPlan writes nothing without a backup and plans from the live books after it', async () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const i = html.indexOf('\nasync function writeBooksPlan(');
  const src = html.slice(i + 1, html.indexOf('\n}\n', i) + 2);
  const run = async function (backupOk, failIds) {
    const log = [];
    const ctx = {
      renderEvery: 0, console: { error: function () {} },
      holdLibrary: async function (fn) { log.push('hold'); return fn(); },
      backupFirst: async function () { log.push('backup'); return backupOk; },
      liveState: function () { log.push('live'); return { books: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }; },
      runPool: async function (items, n, fn) { log.push('pool:' + n); for (const x of items) await fn(x); },
      Store: { update: function (kind, id, patch) {
        log.push('update:' + kind + ':' + id + ':' + JSON.stringify(patch) + ':every' + ctx.renderEvery);
        return failIds.indexOf(id) >= 0 ? Promise.reject(new Error('no')) : Promise.resolve();
      } }
    };
    require('vm').runInNewContext(src + 'this.writeBooksPlan = writeBooksPlan;', ctx);
    const r = await ctx.writeBooksPlan(function (books) {
      log.push('plan:' + books.map(function (b) { return b.id; }).join(''));
      return { a: { series: 'Moon Saga' }, c: { series: 'Moon Saga' } };
    });
    return { r: JSON.parse(JSON.stringify(r)), log: log, every: ctx.renderEvery };
  };
  const no = await run(false, []);
  assert.deepEqual(no.r, { outcome: 'nobackup', done: 0, failed: 0, todo: 0 });
  assert.deepEqual(no.log, ['hold', 'backup']);
  const ok = await run(true, ['c']);
  assert.deepEqual(ok.r, { outcome: 'done', done: 1, failed: 1, todo: 2 });
  assert.deepEqual(ok.log, ['hold', 'backup', 'live', 'plan:abc', 'pool:8',
    'update:books:a:{"series":"Moon Saga"}:every500', 'update:books:c:{"series":"Moon Saga"}:every500']);
  assert.equal(ok.every, 0, 'renderEvery reset');
});
// Final fixes 5 and 6: placeholders count only books that fill a whole slot; "read" never passes the total.
test('series page: a 2.5 novella does not hide a missing whole-number placeholder', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const ctx = {
    SERIES_MISSING_CAP: 50,
    seriesMissingRow: function (n) { return '[miss ' + n + ']'; },
    seriesBookRow: function (b) { return '[book ' + b.seriesNumber + ']'; }
  };
  require('vm').runInNewContext(uiFn(html, 'seriesListHtml') + 'this.seriesListHtml = seriesListHtml;', ctx);
  const bk = (n) => ({ seriesNumber: n });
  const sum = (nums, total) => ({ books: nums.map(bk), owned: nums.length, total: total });
  assert.equal(ctx.seriesListHtml(sum([1, 2, 2.5], 3)), '<div class="lib-list">[book 1][book 2][book 2.5][miss 3]</div>');
  assert.equal(ctx.seriesListHtml(sum([1, 2, 3], 3)), '<div class="lib-list">[book 1][book 2][book 3]</div>');
  assert.equal(ctx.seriesListHtml(sum([1, null], 3)), '<div class="lib-list">[book 1][miss 2][miss 3][book null]</div>');
  assert.equal(ctx.seriesListHtml(sum([1, 2, null], 3)), '<div class="lib-list">[book 1][book 2][book null]</div>');
  assert.equal(ctx.seriesListHtml(sum([1, 2.5], null)), '<div class="lib-list">[book 1][book 2.5]</div>');
  // Polish 10: only distinct whole numbers from 1 to the total fill a slot.
  assert.equal(ctx.seriesListHtml(sum([0, 1, 2], 3)), '<div class="lib-list">[book 0][book 1][book 2][miss 3]</div>');
  assert.equal(ctx.seriesListHtml(sum([1, 1, 2], 3)), '<div class="lib-list">[book 1][book 1][book 2][miss 3]</div>');
  assert.equal(ctx.seriesListHtml(sum([1, 2, 4], 3)), '<div class="lib-list">[book 1][book 2][miss 3][book 4]</div>');
});
test('series counts: read is capped at the total, shared by the Series page and Library rows', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const ctx = {};
  require('vm').runInNewContext(uiFn(html, 'seriesReadText') + 'this.seriesReadText = seriesReadText;', ctx);
  assert.equal(ctx.seriesReadText({ read: 4, owned: 5, total: 3 }), '3 of 3 read');
  assert.equal(ctx.seriesReadText({ read: 2, owned: 5, total: 3 }), '2 of 3 read');
  assert.equal(ctx.seriesReadText({ read: 2, owned: 5, total: null }), '2 of 5 read');
  assert.match(uiFn(html, 'libSeriesHtml'), /count = seriesReadText\(sr\);/);
  assert.match(html, /const count = seriesReadText\(sum\) \+ \(sum\.total !== null \? '' : ' · you have ' \+ sum\.owned\);/);
});
// Final fixes 7 and 8: route and sheet guards, and sign-out clears the series drafts.
test('edit save: the add-the-rest offer opens only on the saved book\'s page', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.match(html, /'edit-save': async function \(\) \{[\s\S]*?const once = function \(\) \{\n\s*window\.removeEventListener\('popstate', once\);\n\s*setTimeout\(function \(\) \{ if \(route\.name === 'book' && route\.id === id\) openSeriesAdd\(offer\); \}, 0\);/);
});
test('next-pin repaints the series prompt only while it is the open sheet; sign-out nulls NEXT and SR_ADD', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const pin = html.slice(html.indexOf("'next-pin': function (el) {"), html.indexOf("'next-find': function"));
  assert.doesNotMatch(pin, /sheet\(nextInSeriesHtml\(\)\)/);
  assert.equal((pin.match(/repaintNextInSeries\(\);/g) || []).length, 2);
  let painted = 0, open = true, prompt = true;
  const ctx = {
    NEXT: { bookId: 'b1' }, sheetOpen: function () { return open; },
    document: { querySelector: function (s) { return s === '#sheet [data-act="next-done"]' && prompt ? {} : null; } },
    sheet: function () { painted++; }, nextInSeriesHtml: function () { return ''; }
  };
  require('vm').runInNewContext(uiFn(html, 'repaintNextInSeries') + 'this.repaintNextInSeries = repaintNextInSeries;', ctx);
  ctx.repaintNextInSeries(); assert.equal(painted, 1);
  prompt = false; ctx.repaintNextInSeries(); assert.equal(painted, 1, 'another sheet is open');
  prompt = true; open = false; ctx.repaintNextInSeries(); assert.equal(painted, 1, 'no sheet open');
  open = true; ctx.NEXT = null; ctx.repaintNextInSeries(); assert.equal(painted, 1, 'prompt dismissed');
  assert.match(uiFn(html, 'leaveLibrary'), /NEXT = null; SR_ADD = null;/);
});
// 2.1 / build 15: the Year recap. Its slide builder and auto-show run here on made-up books.
function recapCtx(html, books) {
  const { loadCore } = require('./load-core');
  const Core = loadCore();
  const byId = {};
  books.forEach(function (b) { byId[b.id] = b; });
  const ctx = {
    Core: Core, S: { books: books, booksById: byId }, RECAP_SHELF_MAX: 60,
    ART: { pipRead: '<svg class="pip"></svg>' },
    coverEl: function (b) { return '<i data-cv="' + b.id + '"></i>'; }
  };
  const src = ['esc', 'fin', 'fmtNum', 'fmtDur', 'pagesText', 'nounCount', 'hasProp', 'yearBook', 'monthLong', 'svgBars', 'starsHtml', 'starsStatic', 'recapSlides']
    .map(function (n) { return uiFn(html, n); }).join('\n');
  require('vm').runInNewContext(src + '\nthis.recapSlides = recapSlides;', ctx);
  return ctx;
}
const recapRead = function (id, finish, extra) {
  return Object.assign({ id: id, title: 'Made-up ' + id, authors: [], tags: [], pageCount: 0, formats: ['paperback'], status: 'read',
    reads: [{ readId: 'r-' + id, start: 0, finish: finish, rating: 0, status: 'read' }] }, extra || {});
};
test('2.1: recap slides for one finished book with no sessions, ratings, authors or tags', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.match(html, /const RECAP_SHELF_MAX = 60;/);
  const books = [recapRead('b1', new Date(2026, 4, 3, 12).getTime())];
  const ctx = recapCtx(html, books);
  const sum = ctx.Core.yearInBooks(books, [], [], {}, 2026);
  const keys = ctx.recapSlides(sum).map(function (s) { return s.key; });
  assert.equal(keys[0], 'intro');
  assert.equal(keys[keys.length - 1], 'finale');
  assert.ok(keys.indexOf('books') > 0);
  ['time', 'people', 'records', 'favs'].forEach(function (k) { assert.equal(keys.indexOf(k), -1, k + ' has no data'); });
  const slides = ctx.recapSlides(sum);
  assert.match(slides[1].html, /You finished<\/p><b class="rc-big">1<\/b><p class="rc-lead">book<\/p>/);
  assert.match(slides[slides.length - 1].html, /Here&#39;s to 2027\.|Here's to 2027\./);
});
test('2.1: recap leaves out books removed since, and caps the finale shelf at 60 covers', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const books = [];
  for (let i = 0; i < 65; i++) books.push(recapRead('b' + i, new Date(2026, i % 12, 1 + (i % 27), 12).getTime(), { authors: ['A. Writer'], tags: ['Cosy'], pageCount: 100 + i }));
  books[64].reads[0].rating = 5;
  books[64].reads[0].start = books[64].reads[0].finish - 2 * 864e5;
  const ctx = recapCtx(html, books);
  const sum = ctx.Core.yearInBooks(books, [], [], { yearlyGoals: { 2026: 50 } }, 2026);
  let slides = ctx.recapSlides(sum);
  const end = slides[slides.length - 1].html;
  assert.equal((end.match(/data-cv=/g) || []).length, 60);
  assert.match(end, /\+ 5 more/);
  assert.match(slides[1].html, /You beat your goal of 50!/);
  assert.ok(slides.some(function (s) { return s.key === 'people' && /A\. Writer/.test(s.html) && /Cosy/.test(s.html); }));
  assert.ok(slides.some(function (s) { return s.key === 'favs'; }));
  // The longest, fastest and only-rated book is gone: its records and favourite are left out, no "+ k more".
  delete ctx.S.booksById.b64;
  delete ctx.S.booksById.b0;
  slides = ctx.recapSlides(sum);
  const keys = slides.map(function (s) { return s.key; });
  assert.equal(keys.indexOf('favs'), -1);
  assert.equal(keys.indexOf('records'), -1);
  assert.equal((slides[slides.length - 1].html.match(/data-cv=/g) || []).length, 60);
  assert.match(slides[slides.length - 1].html, /\+ 3 more/);
  ctx.S.booksById = {};
  slides = ctx.recapSlides(sum);
  assert.deepEqual(slides.map(function (s) { return s.key; }).filter(function (k) { return k === 'intro' || k === 'finale'; }), ['intro', 'finale']);
  assert.doesNotMatch(slides[slides.length - 1].html, /data-cv=|more/);
});
test('2.1: maybeRecap waits for sheets, What\'s New and the timer; opens only on Home or Stats', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const timers = [], opened = [], seen = [];
  const ctx = {
    GATE: { mode: null }, allLoaded: true, RECAP: null, wnDone: true, route: { name: 'home' }, S: { books: [], settings: {} },
    Core: { recapDue: function () { return ctx.due; } }, due: 2026, open: false,
    sheetOpen: function () { return ctx.open; }, goHolds: function () { return false; },
    setTimeout: function (fn, ms) { timers.push(ms); },
    openRecap: function (y) { opened.push(y); return true; }, markRecapSeen: function (y) { seen.push(y); }
  };
  require('vm').runInNewContext(uiFn(html, 'maybeRecap') + 'this.maybeRecap = maybeRecap;', ctx);
  ctx.open = true; ctx.maybeRecap(); assert.deepEqual(timers, [2000]);
  ctx.open = false; ctx.wnDone = false; ctx.maybeRecap(); assert.equal(timers.length, 2);
  ctx.wnDone = true; ctx.route = { name: 'timer' }; ctx.maybeRecap(); assert.equal(timers.length, 3);
  ctx.maybeRecap(0, 30); assert.equal(timers.length, 3, 'gives up after 30 tries');
  ctx.route = { name: 'library' }; ctx.maybeRecap(); assert.equal(timers.length, 3); assert.deepEqual(opened, []);
  ctx.due = null; ctx.route = { name: 'home' }; ctx.maybeRecap(); assert.deepEqual(opened, []);
  ctx.GATE.mode = 'signin'; ctx.due = 2026; ctx.maybeRecap(); assert.deepEqual(opened, []);
  ctx.GATE.mode = null; ctx.route = { name: 'stats' }; ctx.maybeRecap(); assert.deepEqual(opened, [2026]); assert.deepEqual(seen, [2026]);
});
test('2.1: markRecapSeen merges only this year into recapSeen and only logs a failed save', async () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const { loadCore } = require('./load-core');
  const patches = [], errors = [];
  const ctx = {
    Core: loadCore(), S: { settings: { recapSeen: { 2025: true } } }, Promise: Promise,
    Store: {
      updateSettings: function () { throw new Error('recapSeen must be merged, not replaced'); },
      mergeSetting: function (k, sub, v) { patches.push([k, sub, v]); return ctx.fail ? Promise.reject(new Error('offline')) : Promise.resolve(); }
    },
    console: { error: function (e) { errors.push(e); } }
  };
  require('vm').runInNewContext(uiFn(html, 'markRecapSeen') + 'this.markRecapSeen = markRecapSeen;', ctx);
  ctx.markRecapSeen(2026);
  await new Promise(function (r) { setTimeout(r, 0); });
  assert.deepEqual(patches, [['recapSeen', '2026', true]]);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.S.settings.recapSeen)), { 2025: true, 2026: true });
  ctx.markRecapSeen(2026); assert.equal(patches.length, 1, 'already seen: no write');
  ctx.fail = true; ctx.markRecapSeen(2027);
  await new Promise(function (r) { setTimeout(r, 0); });
  assert.equal(errors.length, 1);
});
test('2.1: recap wiring: dialog, start-up call after What\'s New, Play button, sign-out', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.match(html, /el\.setAttribute\('role', 'dialog'\); el\.setAttribute\('aria-modal', 'true'\); el\.setAttribute\('aria-label', 'Your ' \+ y \+ ' in books'\);/);
  assert.match(html, /aria-label="Close recap"/);
  assert.match(html, /<div class="rc-live" aria-live="polite"><\/div>/);
  assert.match(html, /setTimeout\(maybeWhatsNew, 700\);[^\n]*\n\s*setTimeout\(function \(\) \{ maybeRecap\(\); \}, 1500\);/);
  assert.match(html, /if \(openRecap\(y, el\) && due === y\) markRecapSeen\(y\);/);
  assert.doesNotMatch(html, /toast\('Coming soon'\)/);   // the old Play-button stub is gone (2.3 has a real Coming soon shelf)
  assert.match(uiFn(html, 'leaveLibrary'), /hideRecap\(\); recapEntry = false;/);
  assert.match(uiFn(html, 'maybeWhatsNew'), /wnDone = true;[\s\S]*\{ wnDone = false; setTimeout\(maybeWhatsNew, 2000\); \}/);
  assert.match(html, /\[data-theme=dark\],\.timer-screen,#sheet\.on-timer,\.recap\{/);
});
test('2.1 polish: goal hit vs beaten, and top author copy by book count', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const one = [recapRead('b1', new Date(2026, 2, 5, 12).getTime(), { authors: ['A. Writer'] })];
  let ctx = recapCtx(html, one);
  let slides = ctx.recapSlides(ctx.Core.yearInBooks(one, [], [], { yearlyGoals: { 2026: 1 } }, 2026));
  const get = function (list, k) { const s = list.filter(function (x) { return x.key === k; })[0]; return s ? s.html : ''; };
  assert.match(get(slides, 'books'), /You hit your goal of 1!/);
  assert.doesNotMatch(get(slides, 'books'), /beat/);
  assert.match(get(slides, 'people'), /Your top author was<\/p><p class="rc-name">A\. Writer/);
  assert.doesNotMatch(get(slides, 'people'), /kept coming back/);
  const two = one.concat([recapRead('b2', new Date(2026, 6, 9, 12).getTime(), { authors: ['A. Writer'] })]);
  ctx = recapCtx(html, two);
  slides = ctx.recapSlides(ctx.Core.yearInBooks(two, [], [], { yearlyGoals: { 2026: 3 } }, 2026));
  assert.match(get(slides, 'books'), /2 of your 3 goal/);
  assert.match(get(slides, 'people'), /You kept coming back to<\/p><p class="rc-name">A\. Writer/);
  slides = ctx.recapSlides(ctx.Core.yearInBooks(two, [], [], { yearlyGoals: { 2026: 1 } }, 2026));
  assert.match(get(slides, 'books'), /You beat your goal of 1!/);
  assert.match(html, /\.toast\{[^}]*z-index:80;/);
  assert.match(html, /\.rc-big\{[^}]*overflow-wrap:anywhere;[^}]*font-size:clamp\(44px,19vw,84px\)/);
});
// 2.1 / build 17: Series page "Add books…" button opens the existing Add more tick list.
test('series add: button on the Series page and series-add action', () => {
  const html = fs.readFileSync('index.html','utf8');
  const screen = html.match(/SCREENS\.series = function \(\) \{[\s\S]*?\n\};/)[0];
  assert.match(screen, /data-act="series-add" data-focus-key="series-add"/);
  assert.match(screen, /Core\.seriesAddCandidates\(S\.books, sum\.name\)/);
  assert.match(screen, /SERIES_UI\.writing \|\| srAddWriting \? ' disabled aria-busy="true"'/);
  assert.match(screen, /copyBtn \|\| addBtn \? '<div class="bk-actions sr-copy">' \+ copyBtn \+ addBtn \+ '<\/div>' : ''/);
  assert.match(html, /'series-add': function \(\) \{[\s\S]*?openSeriesAdd\(\{ series: sum\.name, ids: ids \}\)/);
  assert.match(html, /New: an Add books button on each Series page lists the author\\'s other books that aren\\'t in a series yet, so you can add them all at once\.'\]\},\n  \{v:14/);
});
// Polish pass (build 20).
test('polish: Store.mergeSetting keeps the other entries of a map setting (LocalStore) and uses merge:true (FireStore)', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.match(html, /mergeSetting: function \(key, sub, value\) \{[\s\S]*?patch\[key\] = Object\.assign\(\{\}, isObj\(cur\[key\]\) \? cur\[key\] : \{\}\);\n\s*patch\[key\]\[sub\] = value;/);
  assert.match(html, /const p = \{\}; p\[key\] = \{\}; p\[key\]\[sub\] = value;\n\s*issue\(fb\.F\.setDoc\(settingsRef\(\), p, \{ merge: true \}\)\);/);
});
test('polish: sign-out resets the Year page year', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.match(html, /resetTagsUi\(\); resetSeriesMgrUi\(\); YEAR_UI\.y = 0;/);
});
test('polish: tag changes are backed up as "before tag changes"', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.match(uiFn(html.replace(/\nasync function /g, '\nfunction '), 'writeTagChanges'), /return \{ tags: t \}; \}\); \}, 'tags'\);/);
  assert.match(uiFn(html.replace(/\nasync function /g, '\nfunction '), 'backupFirst'), /makeSnapshot\(freshPreRestoreId, why\)/);
  assert.match(uiFn(html.replace(/\nasync function /g, '\nfunction '), 'snapshotNow'), /Core\.makeBackup\(id, liveState\(\), now, undefined, why\)[\s\S]*why: b\.head\.why/);
  assert.match(html, /title = dayLabel\(id, true\) \+ Core\.backupNote\(id, it\.b\.why\);/);
  assert.match(html, /counts: r\.counts, why: r\.why \}/);
});
test('polish: a screen drawn on an earlier day is redrawn on return', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const ctx = { GATE: { mode: null }, S: { user: { uid: 'u' } }, today: '2026-12-17', renders: 0 };
  ctx.todayKeyNow = function () { return ctx.today; };
  ctx.requestRender = function () { ctx.renders++; };
  require('vm').runInNewContext('let renderDay = "2026-12-17";' + uiFn(html, 'refreshIfNewDay')
    + 'this.refreshIfNewDay = refreshIfNewDay; this.setDay = function (d) { renderDay = d; };', ctx);
  ctx.refreshIfNewDay(); assert.equal(ctx.renders, 0, 'same day: nothing');
  ctx.today = '2026-12-18'; ctx.refreshIfNewDay(); assert.equal(ctx.renders, 1);
  ctx.GATE.mode = 'signin'; ctx.refreshIfNewDay(); assert.equal(ctx.renders, 1, 'sign-in screen: nothing');
  ctx.GATE.mode = null; ctx.S.user = null; ctx.refreshIfNewDay(); assert.equal(ctx.renders, 1, 'signed out: nothing');
  ctx.S.user = { uid: 'u' }; ctx.setDay(''); ctx.refreshIfNewDay(); assert.equal(ctx.renders, 1, 'never drawn: nothing');
  assert.match(html, /app\.innerHTML = fn \? fn\(\) : header\(TITLES\[route\.name\] \|\| ''\);\n  renderDay = todayKeyNow\(\);/);
  assert.match(html, /document\.addEventListener\('visibilitychange', function \(\) \{ if \(document\.visibilityState === 'visible'\) refreshIfNewDay\(\); \}\);\nwindow\.addEventListener\('focus', refreshIfNewDay\);/);
});
test('polish: Want to read See all counts the list it opens (coming-soon books included)', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const src = uiFn(html, 'homeShelves');
  assert.match(src, /const nWant = Core\.filterBooks\(S\.books, \{ status: 'want' \}\)\.length;/);
  assert.match(src, /if \(nOut\) out \+= '<section class="shelf want"/);
  assert.match(html, /'home-see': function \(el\) \{[\s\S]*?LIB\.status = el\.getAttribute\('data-v'\)/);
});
test('polish: tags bar, delete confirm, chip tap, pin cap, resize, sheet and history wiring', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  // 5: only selected tags the search shows count, and the bar is repainted with the list.
  assert.match(uiFn(html, 'tagsSelected'), /Core\.findTags\(counts, TAGS_UI\.q\)\.forEach/);
  assert.match(uiFn(html, 'paintTags'), /tagsBarHtml\(tagsSelected\(counts\)\)[\s\S]*bar\.outerHTML = next[\s\S]*bar\.remove\(\)[\s\S]*insertAdjacentHTML\('afterend', next\)/);
  // 6
  assert.match(html, /const text = 'Remove ' \+ Core\.nameList\(sel\.map\(function \(c\) \{ return c\.tag; \}\)\) \+ ' from '/);
  // 2
  assert.match(html, /d\.tags = Core\.tagToggle\(d\.tags, el\.getAttribute\('data-v'\), allTags\(\)\);/);
  // 3
  assert.match(html, /v === 'want' \? Object\.assign\(Core\.markWant\(b\), Core\.wantPinPatch\(S\.books, b\.id, MAX_PINS\)\)/);
  // 4
  assert.match(html, /window\.addEventListener\('resize', function \(\) \{\n  clearTimeout\(descResizeTimer\);\n  descResizeTimer = setTimeout\(function \(\) \{ if \(route\.name === 'book'\) AFTER_RENDER\.book\(\); \}, 150\);/);
  // 8
  assert.match(uiFn(html, 'sheet'), /^function sheet\(html\) \{\n[^\n]*\n[^\n]*\n  if \(navVT\) \{ try \{ navVT\.skipTransition\(\); \} catch \(e\) \{\} \}/);
  // 7: every history write goes through histPush/histReplace (bar the boot URL clean-up), popstate reads the idx.
  assert.equal((html.match(/history\.pushState\(/g) || []).length, 1, 'only histPush pushes');
  assert.equal((html.match(/history\.replaceState\(/g) || []).length, 2, 'histReplace + the boot URL clean-up');
  assert.match(html, /history\.replaceState\(null, '', location\.pathname/);
  assert.match(html, /const fwd = Core\.popForward\(e\.state, histIdx\);\n  if \(e\.state && Number\.isInteger\(e\.state\.idx\)\) histIdx = e\.state\.idx;/);
  assert.match(html, /showRoute\(next, Core\.navKind\(route, next, !fwd\)\);/);
  assert.match(html, /if \(history\.state && Number\.isInteger\(history\.state\.idx\)\) histIdx = history\.state\.idx;/);
});
test('polish: histPush numbers each entry one past the last; histReplace keeps the number', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const calls = [];
  const ctx = { history: {
    pushState: function (s) { calls.push(['push', JSON.parse(JSON.stringify(s))]); },
    replaceState: function (s) { calls.push(['replace', JSON.parse(JSON.stringify(s))]); }
  } };
  const line = (name) => html.match(new RegExp('^function ' + name + '\\(state\\) \\{[^\\n]*\\}$', 'm'))[0] + '\n';   // one-line functions
  require('vm').runInNewContext('let histIdx = 0;' + line('histPush') + line('histReplace')
    + 'this.histPush = histPush; this.histReplace = histReplace; this.idx = function () { return histIdx; };', ctx);
  ctx.histPush({ route: { name: 'book', id: 'a' } });
  ctx.histReplace({ route: { name: 'book', id: 'b' } });
  ctx.histPush({ route: { name: 'notes' } });
  assert.deepEqual(calls, [['push', { route: { name: 'book', id: 'a' }, idx: 1 }], ['replace', { route: { name: 'book', id: 'b' }, idx: 1 }], ['push', { route: { name: 'notes' }, idx: 2 }]]);
  assert.equal(ctx.idx(), 2);
});
