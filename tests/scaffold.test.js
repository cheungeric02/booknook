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
  // 2.0 / build 14 is now on top, then 1.4; the 1.3 note follows 1.4.
  assert.match(html, /const APP_VERSION = 14;/);
  assert.match(html, /const PATCH_NOTES = \[\n  \{v:14, ver:'2\.0', date:'2026-12-14', title:'Series'/);
  assert.match(html, /title:'Series'[^\n]*\]\},\n  \{v:13, ver:'1\.4', date:'2026-12-14', title:'Smoother moves'/);
  assert.match(html, /title:'Smoother moves'[^\n]*\]\},\n  \{v:12, ver:'1\.3', date:'2026-12-14', title:'Tidier tags'/);
  assert.match(fs.readFileSync('sw.js','utf8'), /const CACHE = 'booknook-v14';/);
  assert.match(html, /data-act="book-pin" data-id="' \+ id \+ '"[^\n]*\n\s*\+ busyAttr\('book-pin:' \+ b\.id\)/);
  assert.match(html, /'book-pin': function \(el\) \{[\s\S]*?pinnedWantCount\(\) >= MAX_PINS\) \{ toast\('Up next holds ' \+ MAX_PINS \+ ' books\. Take one off first\.'\); return; \}/);
  assert.match(html, /const patch = pin \? \{ pinned: true, order: Core\.pinOrder\(S\.books, b\.id\) \} : \{ pinned: false \};\n\s*return Store\.update\('books', b\.id, patch\)/);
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
  assert.match(html, /head \+ about \+ progress \+ status \+ details/);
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
  assert.match(helper, /await holdLibrary\([\s\S]*if \(!\(await backupFirst\(\)\)\) \{ outcome = 'nobackup'; return; \}[\s\S]*makePlan\(liveState\(\)\.books\)[\s\S]*renderEvery = 500;[\s\S]*await runPool\(ids, 8,[\s\S]*finally \{ renderEvery = 0; \}/);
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
