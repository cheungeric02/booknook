// 2.12: the Challenges screens: the card on Home, the row on Stats, the list, one opened, setting one up, renames, "Challenge complete".
// The page's own functions, routes, sheets and history run on a tiny DOM with a made-up library, clock and store. Every book here is made up.
const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm');
const { loadCore } = require('./load-core');
const tinyDom = require('./tiny-dom');
const C = loadCore();
const html = fs.readFileSync('index.html', 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));   // vm objects have their own prototypes
const D = 864e5, JUNE = Date.UTC(2026, 5, 15, 12), DEC = Date.UTC(2026, 11, 25, 12);   // June 15 is day 166 of 365
const RETRY = "Couldn't save. Try again.";

function uiFn(name) {
  const m = new RegExp('\\n(?:async )?function ' + name.replace('$', '\\$') + '\\(').exec(html);
  assert.ok(m, 'found function ' + name);
  const line = html.slice(m.index + 1, html.indexOf('\n', m.index + 1));
  if (/\}\s*(?:\/\/.*)?$/.test(line)) return line + '\n';
  return html.slice(m.index + 1, html.indexOf('\n}\n', m.index) + 2) + '\n';
}
function uiConst(name) {
  const i = html.search(new RegExp('\\n(?:const|let) ' + name + ' = '));
  assert.ok(i >= 0, 'found ' + name);
  return html.slice(i + 1, html.slice(i).search(/;(?:\s*\/\/.*)?\n/) + i + 1).replace(/^(const|let) /, 'var ') + '\n';
}
function uiAction(name) {
  const i = html.indexOf("\n  '" + name + "': "), from = i + ("\n  '" + name + "': ").length;
  assert.ok(i >= 0, 'found action ' + name);
  const line = html.slice(from, html.indexOf('\n', from));
  return /\},?$/.test(line) ? line.replace(/,$/, '') : html.slice(from, html.indexOf('\n  }', from) + 4);
}
const between = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return html.slice(i, j); };
const SECTION = between('// ---- Challenges (2.12): reading goals she sets herself ----', '// ---- watchers -> S ----').replace(/^(const|let) /gm, 'var ');
const POP = between("window.addEventListener('popstate', function (e) {\n  const fwd", '\n});\n') + '\n});\n';
const INPUT = html.split('\n').filter((l) => /^  if \(\/\^ch-\(q\|/.test(l)).join('\n');
const FNS = ['esc', '$', 'nounCount', 'hasProp', 'lower', 'busyAttr', 'isBusy', 'busyKey', 'runAction', 'bookFromEl', 'backHeader', 'header', 'coverEl', 'hashStr', 'icon', 'chip', 'bookLabel', 'pipEmpty', 'render', 'holdFocus',
  'restoreHeldFocus', 'paintPart', 'sameRoute', 'cleanRoute', 'go', 'showRoute', 'histPush', 'histReplace', 'popOwnEntry', 'flushHistory', 'afterHistory', 'sheet', 'hideSheet', 'closeSheet', 'sheetOpen', 'resolvePending',
  'confirmSheet', 'settleConfirm', 'toast', 'shortDate', 'localKey', 'keyToTs', 'todayKeyNow', 'soonInfo', 'openNextInSeries', 'nextInSeriesHtml', 'fbWhere', 'writeTagChanges', 'mapPlan', 'saveSmRename'];
const CONSTS = ['ROUTES', 'TITLES', 'TABS', 'STATUS_LABELS', 'FORMAT_ORDER', 'FORMAT_LABELS', 'PATHS', 'CLOTH', 'AFTER_RENDER', 'PATCH_RENDER', 'NEXT'];
const ACTS = ['sheet-cancel', 'confirm-yes', 'confirm-no', 'fin-save', 'next-done', 'next-series'];

const read = (at, id) => ({ readId: id || 'r' + at, start: at - D, finish: at, status: 'read' });
// at: when it was finished (ms), 0 = not read
const bk = (id, at, o) => C.normalizeBook(Object.assign({ id: id, title: 'Book ' + id, authors: ['Rowan Ash'], status: at ? 'read' : 'want', formats: ['kindle'], pageCount: 300, updatedAt: JUNE - D, createdAt: JUNE - D, reads: at ? [read(at)] : [] }, o || {}));
const lots = (n, at, o) => { const out = []; for (let i = 0; i < n; i++) out.push(bk('b' + i, at ? at + i * 1000 : 0, o)); return out; };
const ch = (o) => Object.assign({ name: '', kind: 'books', by: 'any', value: '', target: 12, from: '2026-01-01', to: '2026-12-31', createdAt: 1 }, o || {});

// t.failSet / t.failBook: those saves are refused; t.hold: every save, and the library's news of it, waits for t.free().
function page(books, challenges, o) {
  const x = o || {}, dom = tinyDom(), t = { sets: [], updates: [], whole: 0, failSet: false, failBook: false, hold: false, waiting: [], now: x.now || JUNE, clock: 0, timers: [], stored: Object.assign({ challenges: challenges || {} }, x.settings) };
  dom.root.innerHTML = '<main id="app"></main><div id="sheet"></div><div id="toast" class="toast"></div>';
  const app = dom.document.getElementById('app'), host = dom.document.getElementById('sheet');
  const put = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(app), 'innerHTML');
  Object.defineProperty(app, 'innerHTML', { get: function () { return put.get.call(app); }, set: function (h) { t.whole++; put.set.call(app, h); } });
  const S = { user: { uid: 'u1' }, books: [], booksById: {}, sessions: [], opens: [], notes: [], settings: C.normalizeSettings(t.stored) };
  t.library = (list) => { S.books = list.map(C.normalizeBook); S.booksById = {}; S.books.forEach((b) => { S.booksById[b.id] = b; }); };
  t.library(books);
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(t.now); } static now() { return t.now; } }
  const later = (write) => (t.hold ? new Promise((res, rej) => t.waiting.push(() => { try { write(); res(); } catch (e) { rej(e); } })) : Promise.resolve().then(write));
  const win = {}, past = { list: [{}], at: 0 };
  const ctx = {
    Core: C, S: S, GATE: { mode: null }, route: { name: 'home' }, dataReady: true, fadeTimer: null, navPending: false, navVT: null, renderDirty: false, renderDay: '', editGroup: null, FOCUS_HOLD: '', sheetResolve: null, sheetEntry: false,
    ignorePop: 0, afterPop: [], popSafety: null, histIdx: 0, goPart: '', scrollPos: new Map(), timerDetails: false, SERIES_UI: {}, COL_UI: {}, IMP: null, KIN: null, POS: null, FIN: null, DNF: null, TD: null, NOTE: null, COL_NAME: null, COL_PUT: null,
    MAX_PINS: 5, pinnedWantCount: () => 0, ART: { pipRead: '<i>Pip</i>', pipNap: '', pipEdge: '' }, TAGS_UI: { sel: [] }, SM_UI: { sel: [] }, FB: {},
    SCREENS: { home: () => '<h1>Home</h1>' + ctx.homeChallenges(), stats: () => '<h1>Stats</h1>' + ctx.chStatsCard(), book: () => '<h1>' + ctx.esc((S.booksById[ctx.route.id] || {}).title) + '</h1>', series: () => '<h1>Series</h1>' }, ACTIONS: {}, busy: new Set(),
    CSS: { escape: (v) => v }, document: dom.document, Date: FakeDate, console: { error: () => { t.logged = true; } },
    setTimeout: (f, ms) => { const id = { f: f, at: t.clock + (ms || 0) }; t.timers.push(id); return id; }, clearTimeout: (id) => { t.timers = t.timers.filter((q) => q !== id); },
    window: { addEventListener: (n, f) => { win[n] = f; }, scrollTo: () => {} }, reduceMQ: null, durMs: () => 0, updateNav: () => {}, stopNav: () => {}, keepScroll: () => {}, routeKey: () => '', enterStagger: () => {}, canGlide: () => false, stopScan: () => {}, searchTimer: null,
    resetColAdd: () => {}, resetSpiceUi: () => {}, resetSettingsDrafts: () => {}, dropImport: () => {}, dropKindle: () => {}, abortCoverSearch: () => {}, dropKinFix: () => {}, endStagger: () => {}, stopTick: () => {}, startTick: () => {}, isWide: () => false, wakeRelease: () => {},
    feedbackBtn: () => '', haptic: () => {}, seriesNow: () => ({}), yearShown: () => 2026, colNow: () => null, colList: () => C.collectionList(S.books, S.settings.collections), stopOpenForStatus: async () => false, requestRender: () => ctx.render(),
    history: {
      pushState: (s) => { past.list = past.list.slice(0, past.at + 1).concat(plain(s)); past.at++; }, replaceState: (s) => { past.list[past.at] = plain(s); },
      back: () => { ctx.setTimeout(() => { if (!past.at) return; past.at--; win.popstate({ state: past.list[past.at] }); }, 0); }
    },
    Store: {
      update: (col, id, patch) => { t.updates.push([id, plain(patch)]); return later(() => {
        if (t.failBook) throw new Error('refused');
        t.library(S.books.map((b) => (b.id === id ? Object.assign({}, b, patch) : b))); ctx.render();   // the watcher
      }); },
      mergeSetting: (key, sub, v) => { t.sets.push([key, sub, plain(v)]); return later(() => {
        if (t.failSet) throw new Error('refused');
        t.sync({ [key]: Object.assign({}, t.stored[key], { [sub]: v }) });
      }); }
    }
  };
  // Settings arrive: from this device's own save or another one's.
  t.sync = (patch) => { t.stored = plain(C.normalizeSettings(Object.assign({}, t.stored, patch))); S.settings = C.normalizeSettings(t.stored); ctx.chAll(); ctx.render(); };
  vm.runInNewContext(CONSTS.map(uiConst).join('') + FNS.map(uiFn).join('') + SECTION + ACTS.map((a) => 'ACTIONS[' + JSON.stringify(a) + '] = ' + uiAction(a) + ';\n').join('') + POP
    + 'function typed(t) {\n' + INPUT + '\n}', ctx, { filename: 'index.html#challenges' });
  t.ctx = ctx; t.S = S; t.app = app; t.host = host;
  t.$ = (s) => dom.document.querySelector(s); t.$$ = (s) => dom.document.querySelectorAll(s);
  t.focus = () => dom.document.activeElement;
  // Runs what is waiting: promises, and timers that are due (ms: let that much time pass first).
  t.tick = async (ms) => {
    t.clock += ms || 0;
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setImmediate(r));
      const due = t.timers.filter((q) => q.at <= t.clock);
      t.timers = t.timers.filter((q) => q.at > t.clock);
      due.forEach((q) => q.f());
    }
  };
  t.click = (el) => {   // what the page's click handler does
    assert.ok(el, 'something to tap'); if (el.disabled) return; el.focus();
    const g = el.getAttribute('data-go'); if (g) ctx.go({ name: g, id: el.getAttribute('data-id') || undefined }); else ctx.runAction(el.getAttribute('data-act'), el, {});
  };
  t.act = (name) => t.$('#sheet [data-act="' + name + '"]');
  t.on = (name, v) => t.$('#app [data-act="' + name + '"]' + (v === undefined ? '' : '[data-v="' + v + '"]'));
  t.type = (id, v) => { const el = dom.document.getElementById(id); assert.ok(el, 'field ' + id); el.focus(); el.value = v; ctx.typed(el); };
  t.field = (id) => dom.document.getElementById(id);
  t.back = async () => { ctx.history.back(); await t.tick(); };
  t.at = () => ctx.route.name + (ctx.route.id ? ' ' + ctx.route.id : '');
  t.h1 = () => t.$('#app h1').textContent;
  t.toast = () => (t.$('#toast').classList.contains('show') ? t.$('#toast').textContent : '');
  t.won = () => { const n = t.field('ch-won'); return n ? n.textContent : ''; };
  t.free = async () => { const w = t.waiting; t.waiting = []; w.forEach((f) => f()); await t.tick(); };
  t.names = (q) => t.$$(q).map((n) => n.textContent);
  ctx.render(); t.whole = 0;
  return t;
}
const open = (books, c, o) => { const t = page(books, { c1: c }, o); t.ctx.go({ name: 'challenges' }); t.click(t.$('.ch-tile')); return t; };
const form = async (books, o) => { const t = page(books, {}, o); t.ctx.go({ name: 'challenges' }); t.click(t.on('ch-new')); await t.tick(); return t; };
const hint = (t) => t.field('ch-name').getAttribute('placeholder'), foot = (t) => t.field('ch-foot').textContent;
const chips = (t) => t.$$('#ch-chips .chip').map((n) => n.textContent), picked = (t) => t.$$('#ch-chips .on').map((n) => n.textContent).join();

// ---- Home and Stats ----
test('Home: exactly as before without an active challenge', () => {
  const src = between('SCREENS.home = function () {', '\n};\n') + '\n};\n';
  assert.equal(src.split(' + homeChallenges()').length, 2);
  const draw = (code, challenges) => {
    const t = page([bk('a', JUNE)], challenges);
    Object.assign(t.ctx, { homeReview: () => '', homeNudge: () => '', homeOutNow: () => '', homeHero: () => '<p>hero</p>', homeShelves: () => '', homeTiles: () => '<div data-o="tiles">tiles</div>', homeWeek: () => '<p>week</p>', homeHighlights: () => '', ICON_GEAR: '' });
    vm.runInContext(code, t.ctx); t.ctx.render();
    return t.app.innerHTML;
  };
  const none = { soon: ch({ from: '2026-07-01' }), done: ch({ target: 1 }), past: ch({ from: '2026-01-01', to: '2026-02-01' }) }, was = src.replace(' + homeChallenges()', '');
  assert.equal(draw(src, none), draw(was, none)); assert.equal(draw(src, {}), draw(was, {}));
  assert.match(draw(src, { on: ch() }), /tiles<\/div><section class="card ch-home" data-o="tiles">[\s\S]*<\/section><p>week<\/p>/);
});
test('Home: up to three that are going, the soonest end first; a book shape per spot, a bar over 25; a row opens it and Back comes home', async () => {
  const t = page(lots(9, JUNE - 20 * D), { a: ch({ target: 12 }), b: ch({ target: 25, to: '2026-08-31', name: 'Summer' }), c: ch({ target: 26, to: '2026-09-30', name: 'Autumn' }), d: ch({ target: 30, to: '2027-01-01', name: 'Not shown' }), e: ch({ target: 9, to: '2026-06-30', name: 'Done' }) });
  const rows = t.$$('.ch-row');
  assert.deepEqual(t.names('.ch-row b'), ['Summer', 'Autumn', '12 books in 2026']); assert.deepEqual(t.names('.ch-row .ch-n'), ['9 of 25', '9 of 26', '9 of 12']);
  assert.deepEqual(rows.map((r) => r.querySelectorAll('.ch-mini span').length), [25, 0, 12]); assert.deepEqual(rows.map((r) => r.querySelectorAll('.ch-mini .on').length), [9, 0, 9]);
  assert.equal(rows[1].querySelector('.ch-bar').children[0].getAttribute('style'), 'width:34.6%'); assert.equal(rows[2].querySelector('.ch-bar'), null);
  assert.equal(rows[2].getAttribute('aria-label'), '12 books in 2026, 9 of 12 books');
  t.click(rows[2]); assert.equal(t.at(), 'challenge a'); assert.equal(t.h1(), '12 books in 2026'); await t.back(); assert.equal(t.at(), 'home');
  t.click(t.$('.ch-home [data-go="challenges"]')); assert.equal(t.at(), 'challenges'); await t.back(); assert.equal(t.at(), 'home');
});
test('Stats: the row under Year in Books, on the empty and nothing-in-range pages too', () => {
  const row = (list) => { const t = page(lots(2, JUNE), list); t.ctx.go({ name: 'stats' }); return t.$('.yib-card .sub').textContent; };
  assert.equal(row({}), 'Set your own reading goals'); assert.equal(row({ a: ch(), b: ch({ target: 5 }), c: ch({ target: 1 }), d: ch({ from: '2026-07-01' }) }), '2 going'); assert.equal(row({ d: ch({ from: '2026-07-01' }) }), '1 coming up'); assert.equal(row({ c: ch({ target: 1 }) }), 'Set your own reading goals');
  const s = between('SCREENS.stats = function', '\n};\n');
  assert.match(s, /return header\(TITLES\.stats\) \+ chStatsCard\(\) \+ pipEmpty\(ART\.pipNap/); assert.match(s, /const top = header\(TITLES\.stats\) \+ statsRangeHtml\(\) \+ yearStatsCard\(\) \+ chStatsCard\(\);/); assert.match(s, /return top \+ \(STATS_UI/);
});

// ---- the list ----
test('the list: active, Coming up, Completed, Past; the line under each; ring colours and labels', () => {
  const t = page(lots(4, JUNE - 9 * D), { on: ch({ target: 12, to: '2026-06-21', name: 'Behind' }), ahead: ch({ target: 5, name: 'Ahead' }), track: ch({ target: 9, name: 'Even' }), last: ch({ target: 5, from: '2026-06-01', to: '2026-06-15', name: 'Last' }),
    soon: ch({ from: '2026-06-22', name: 'Later' }), morrow: ch({ from: '2026-06-16', name: 'Tomorrow' }), done: ch({ target: 3, name: 'Three' }), past: ch({ from: '2026-01-01', to: '2026-05-31', name: 'Spring' }) });
  t.ctx.go({ name: 'challenges' });
  assert.deepEqual(t.names('.ch-h'), ['Coming up', 'Completed', 'Past']); assert.deepEqual(t.$$('.ch-tiles').map((n) => n.children.length), [4, 2, 1, 1]); assert.equal(t.h1(), 'Challenges');
  const line = {}; t.$$('.ch-tile').forEach((n) => { line[n.querySelector('b').textContent] = n.querySelector('.sub').textContent; });
  assert.deepEqual(line, { Last: '1 behind · Last day', Behind: '7 behind · 7 days left', Ahead: '2 ahead · 200 days left', Even: 'On track · 200 days left', Later: 'Starts in 7 days', Tomorrow: 'Starts in 1 day', Three: 'Complete', Spring: 'Ended May 31' });
  assert.equal(t.$$('.ch-tile')[1].getAttribute('aria-label'), 'Behind, 4 of 12 books, 7 behind · 7 days left');
  const arc = (id) => t.$('[data-id="' + id + '"] svg').children.map((c) => c.getAttribute('stroke'));
  assert.deepEqual(arc('on'), ['var(--surface2)', 'var(--green)']); assert.deepEqual(arc('done'), ['var(--surface2)', 'var(--brass)']); assert.deepEqual(arc('soon'), ['var(--surface2)']);
  assert.equal(t.$('[data-id="on"] .ch-ring').getAttribute('aria-label'), '4 of 12 books'); assert.equal(t.$('[data-id="on"] .ch-ring').textContent, '4of 12');
});
test('no challenges yet: Pip, a line and the button; nothing is written by looking', async () => {
  const t = page([bk('a', JUNE)]); t.ctx.go({ name: 'challenges' });
  assert.equal(t.$('.empty h2').textContent, 'No challenges yet'); assert.match(t.$('.empty').textContent, /^Pip/); assert.equal(t.$$('#app [data-act="ch-new"]').length, 1);
  t.click(t.on('ch-new')); assert.equal(t.at(), 'chedit'); await t.back(); await t.back(); assert.equal(t.at(), 'home'); assert.deepEqual([t.sets, t.updates], [[], []]);
});

// ---- one opened ----
const tiles = (t) => t.$$('.tile').map((n) => n.querySelector('b').textContent + '/' + n.querySelector('.sub').textContent);
test('one opened: the ring, three tiles, the shelf with covers that open the book and a gap per spot', async () => {
  const t = open(lots(5, JUNE - 9 * D), ch({ target: 12 }));
  assert.equal(t.$('.ch-hero .ch-ring').getAttribute('aria-label'), '5 of 12 books'); assert.deepEqual(tiles(t), ['7/to go', 'On track/pace', '200/days left']);
  const spots = t.$('.ch-shelf').children;
  assert.equal(spots.length, 12); assert.equal(t.$$('.ch-gap').length, 7); assert.equal(t.$$('.ch-plank').length, 12); assert.equal(t.$('.ch-more'), null);
  assert.deepEqual(t.$$('.ch-shelf [data-go="book"]').map((n) => n.getAttribute('data-id')), ['b0', 'b1', 'b2', 'b3', 'b4']); assert.equal(spots[0].getAttribute('aria-label'), 'Book b0 by Rowan Ash'); assert.equal(spots[5].getAttribute('aria-hidden'), 'true');
  t.click(spots[2]); assert.equal(t.at(), 'book b2'); await t.back(); assert.equal(t.at(), 'challenge c1'); await t.back(); assert.equal(t.at(), 'challenges');
});
test('the shelf: every counted book, gaps to 12 spots or the end of the row, then how many more; never 999 shapes', () => {
  const see = (n, target) => { const t = open(lots(n, JUNE - 9 * D), ch({ target: target })); const all = t.$('.ch-shelf').children; return [all.filter((x) => x.tagName === 'BUTTON').length, t.$$('.ch-gap').length, (t.$('.ch-more') || { textContent: '' }).textContent,
    all.filter((x) => !x.classList.contains('not4')).length % 4, all.filter((x) => !x.classList.contains('not6')).length % 6]; };   // both widths: full rows
  assert.deepEqual(see(0, 50), [0, 12, 'and 38 more to go', 0, 0]); assert.deepEqual(see(13, 50), [13, 3, 'and 34 more to go', 0, 0]); assert.deepEqual(see(14, 12), [14, 0, '', 0, 0]);
  assert.deepEqual(see(40, 60), [40, 0, 'and 20 more to go', 0, 0]); assert.deepEqual(see(2, 5), [2, 3, '', 0, 0]); assert.deepEqual(see(1, 1), [1, 0, '', 0, 0]); assert.deepEqual(see(3, 999), [3, 9, 'and 987 more to go', 0, 0]);
});
test('coming up, complete and ended ones; Try again fills the form in with new dates and leaves the old one', async () => {
  const soon = open(lots(3, JUNE), ch({ from: '2026-06-22' })); assert.deepEqual(tiles(soon), ['12/to go', '–/pace', '7/days to start']); assert.equal(soon.$$('.ch-gap').length, 12); assert.equal(soon.on('ch-again'), null);
  const one = open([], ch({ from: '2026-06-16', to: '2026-06-20' })); assert.equal(tiles(one)[2], '1/day to start');
  const done = open(lots(3, JUNE).concat(bk('w')), ch({ target: 3 })); assert.deepEqual(tiles(done), ['0/to go', 'Done/pace', '200/days left']); assert.match(done.app.textContent, /Could count next/);
  const t = open(lots(3, JUNE - 60 * D).concat(bk('w')), ch({ from: '2026-04-01', to: '2026-04-30', name: 'April', target: 4 }));
  assert.deepEqual(tiles(t), ['1/to go', '–/pace', 'Ended/Apr 30']); assert.doesNotMatch(t.app.textContent, /Could count next/);
  t.click(t.on('ch-again')); assert.equal(t.at(), 'chedit'); assert.equal(t.h1(), 'New challenge'); assert.equal(t.field('ch-number').value, '4'); assert.deepEqual([t.field('ch-from').value, t.field('ch-to').value], ['2026-06-15', '2026-07-14'], '30 days from today'); assert.equal(t.field('ch-name').value, '');
  t.click(t.on('ch-save')); await t.tick(); assert.equal(t.sets.length, 1); assert.notEqual(t.sets[0][1], 'c1'); assert.ok(t.stored.challenges.c1); assert.equal(t.at(), 'challenge ' + t.sets[0][1]); await t.back(); assert.equal(t.at(), 'challenge c1');
  const y = open([], ch({ from: '2024-01-01', to: '2024-12-31', kind: 'series', target: 2 })); y.click(y.on('ch-again')); assert.equal(hint(y), 'Finish 2 series in 2026'); assert.ok(y.on('ch-when', 'this').classList.contains('on'));
});
test('Could count next: her unread books that match, being read first; hidden when there are none', () => {
  const f = { tags: ['Fantasy'] };
  const t = open([bk('r', JUNE - 9 * D, f), bk('w', 0, f), bk('n', 0, Object.assign({ status: 'reading' }, f)), bk('x')], ch({ by: 'tag', value: 'Fantasy' }));
  assert.equal(t.h1(), '12 Fantasy books in 2026'); assert.deepEqual(t.names('.ch-strip .t'), ['Book n', 'Book w']); t.click(t.$('.ch-strip').children[1]); assert.equal(t.at(), 'book w');
  assert.equal(open([bk('r', JUNE - 9 * D, f), bk('x')], ch({ by: 'tag', value: 'Fantasy' })).$('.ch-strip'), null);
});
test('a series challenge: what counted with its series, started ones open their page, Add saves a missing total', async () => {
  const sr = (id, at, s, n) => bk(id, at, { series: s, seriesNumber: n });
  const t = open([sr('m1', JUNE - 9 * D, 'Moon Court', 1), sr('m2', JUNE - 8 * D, 'Moon Court', 2), sr('g1', JUNE - 7 * D, 'Glass Tide', 1), sr('a1', JUNE - 6 * D, 'Ash & Salt', 1), sr('z', 0, 'Not started', 1)], ch({ kind: 'series', target: 3 }), { settings: { seriesInfo: { 'moon court': { total: 2 }, 'glass tide': { total: 3 } } } });
  assert.equal(t.$('.ch-hero .ch-ring').getAttribute('aria-label'), '1 of 3 series'); assert.equal(t.$('.ch-shelf [data-go="book"]').getAttribute('aria-label'), 'Moon Court, finished with Book m2 by Rowan Ash'); assert.deepEqual(t.names('.ch-cap').filter(Boolean), ['Moon Court']);
  assert.deepEqual(t.names('.ch-ser-go'), ['Glass Tide1 of 3 read', 'Ash & Salt1 read · add the number of books so it can count']); assert.equal(t.$$('.ch-ser .btn').length, 1); assert.doesNotMatch(t.app.textContent, /Could count next/);
  t.click(t.on('ch-total')); assert.equal(t.$('#sheet h3').textContent, 'Ash & Salt'); assert.ok(t.focus() === t.field('ch-total'));
  for (const bad of ['', '0', '1.5', '1000']) { t.field('ch-total').value = bad; t.click(t.act('ch-total-save')); await t.tick(); assert.equal(t.field('ch-total-err').textContent, 'Type a whole number from 1 to 999'); }
  assert.deepEqual(t.sets, []); t.field('ch-total').value = '1'; t.failSet = true; t.click(t.act('ch-total-save')); await t.tick(); assert.equal(t.toast(), RETRY); assert.ok(t.ctx.sheetOpen()); assert.equal(t.field('ch-total').value, '1'); assert.equal(t.field('ch-total-go').disabled, false);
  t.failSet = false; t.sets = []; t.click(t.act('ch-total-save')); t.click(t.act('ch-total-save')); await t.tick(); assert.deepEqual(t.sets, [['seriesInfo', 'ash & salt', { total: 1 }]]); assert.equal(t.ctx.sheetOpen(), false);
  assert.equal(t.$('.ch-hero .ch-ring').getAttribute('aria-label'), '2 of 3 series'); assert.deepEqual(t.names('.ch-ser-go'), ['Glass Tide1 of 3 read']); assert.deepEqual(plain(t.S.settings.seriesInfo['glass tide']), { total: 3 }); assert.equal(t.won(), '');
  t.click(t.$('.ch-ser-go')); assert.equal(t.at(), 'series glass tide'); await t.back(); assert.equal(t.at(), 'challenge c1');
});
test('its tag, author, series or collection is gone: a line and Pick another; an unknown one: a way back', async () => {
  const miss = (o) => { const t = open([bk('a', JUNE)], ch(o)); return [t.$('.ch-miss p').textContent, t]; };
  assert.equal(miss({ by: 'author', value: 'Ivy Lane' })[0], "The author Ivy Lane isn't on any of your books any more."); assert.equal(miss({ by: 'collection', value: 'c:cosy ones' })[0], "The collection cosy ones isn't on any of your books any more."); assert.equal(miss({ by: 'series', value: 'Moon' })[0], "The series Moon isn't on any of your books any more.");
  const t = miss({ by: 'tag', value: 'Fantasy' })[1]; assert.equal(t.$('.ch-miss p').textContent, "The tag Fantasy isn't on any of your books any more.");
  t.click(t.$('.ch-miss .btn')); assert.equal(t.at(), 'chedit c1'); assert.equal(t.h1(), 'Change challenge'); assert.equal(picked(t), 'Fantasy');
  assert.equal(open([bk('a', JUNE, { tags: ['fantasy'] })], ch({ by: 'tag', value: 'Fantasy' })).$('.ch-miss'), null);
  const u = page([bk('a')]); u.ctx.go({ name: 'challenge', id: 'nope' }); assert.match(u.app.textContent, /This challenge isn't here any more\./); u.click(u.$('.empty .btn')); assert.equal(u.at(), 'challenges');
  const e = page([bk('a')]); e.ctx.go({ name: 'chedit', id: 'nope' }); assert.match(e.app.textContent, /This challenge isn't here any more\./);
  e.ctx.dataReady = false; e.ctx.render(); assert.match(e.app.textContent, /Loading…/);
});

// ---- setting one up ----
test('new: this year, in December next year; the suggested name and the count follow; hidden choices; saved, opened, Back to the list', async () => {
  const f = { tags: ['Fantasy', 'Cosy'] }, books = [bk('a', JUNE - D, f), bk('b', JUNE - 2 * D, f), bk('c', JUNE - 3 * D, { tags: ['fantasy'], formats: ['audiobook'] }), bk('d', JUNE - 4 * D, { authors: [], formats: ['audiobook'] })];
  const t = await form(books);
  assert.equal(t.h1(), 'New challenge'); assert.equal(t.field('ch-number').value, '12'); assert.equal(hint(t), '12 books in 2026'); assert.equal(foot(t), '4 already count'); assert.equal(t.field('ch-save').textContent, 'Start this challenge'); assert.equal(t.field('ch-dates').hidden, true);
  assert.deepEqual(t.$$('#app [data-act="ch-by"]').filter((n) => !n.hidden).map((n) => n.textContent), ['Any book', 'A tag', 'An author', 'A format'], 'no collections or series'); assert.equal(t.field('ch-vals').hidden, true);
  t.click(t.on('ch-by', 'tag')); assert.deepEqual(chips(t), ['Fantasy', 'Cosy'], 'most books first'); assert.equal(picked(t), 'Fantasy'); assert.equal(t.field('ch-find').hidden, true); assert.equal(hint(t), '12 Fantasy books in 2026'); assert.equal(foot(t), '3 already count');
  t.click(t.on('ch-val', 'Cosy')); assert.equal(picked(t), 'Cosy'); assert.equal(foot(t), '2 already count'); assert.equal(t.focus().textContent, 'Cosy'); assert.equal(t.focus().getAttribute('aria-pressed'), 'true');
  t.click(t.on('ch-by', 'format')); assert.deepEqual(chips(t), ['Kindle', 'Audiobook']); t.click(t.on('ch-val', 'audiobook')); assert.equal(hint(t), '12 audiobooks in 2026');
  t.click(t.on('ch-by', 'tag')); assert.equal(picked(t), 'Cosy', 'kept');
  t.click(t.on('ch-kind', 'series')); assert.equal(t.field('ch-which').hidden, true); assert.equal(t.field('ch-number').value, '3'); assert.equal(hint(t), 'Finish 3 series in 2026'); assert.equal(foot(t), 'Nothing counts yet'); t.click(t.on('ch-kind', 'books')); assert.equal(t.field('ch-number').value, '12');
  t.click(t.on('ch-when', 'next')); assert.equal(foot(t), 'Starts Jan 1'); assert.equal(hint(t), '12 Cosy books in 2027'); t.click(t.on('ch-when', 'this'));
  t.click(t.on('ch-plus')); t.click(t.on('ch-plus')); assert.equal(t.field('ch-number').value, '14'); t.click(t.on('ch-less')); assert.equal(t.field('ch-number').value, '13'); assert.equal(t.field('ch-say').textContent, '13');
  t.type('ch-number', '1'); assert.equal(hint(t), '1 Cosy book in 2026'); t.click(t.on('ch-less')); assert.equal(t.field('ch-number').value, '1'); assert.deepEqual(t.sets, []); assert.equal(t.whole, 2, 'drawn whole once: the list, then the form');
  t.click(t.on('ch-save')); t.click(t.on('ch-save')); await t.tick();
  assert.equal(t.sets.length, 1, 'once'); const id = t.sets[0][1]; assert.deepEqual(t.sets[0], ['challenges', id, { name: '', kind: 'books', by: 'tag', value: 'Cosy', target: 1, from: '2026-01-01', to: '2026-12-31', createdAt: JUNE }]);
  assert.equal(t.toast(), 'Challenge started'); assert.equal(t.at(), 'challenge ' + id); assert.equal(t.h1(), '1 Cosy book in 2026'); await t.tick(20000); assert.equal(t.won(), '', 'made complete: no message');
  await t.back(); assert.equal(t.at(), 'challenges'); await t.back(); assert.equal(t.at(), 'home');
  const d = await form(books, { now: DEC }); assert.equal(hint(d), '12 books in 2027'); assert.ok(d.on('ch-when', 'next').classList.contains('on')); assert.equal(foot(d), 'Starts Jan 1');
});
test('a bad number, dates missing or the wrong way round: a clear message at the field, nothing saved', async () => {
  const t = await form([bk('a', JUNE)]), save = async () => { t.click(t.on('ch-save')); await t.tick(); };
  for (const bad of ['', '0', 'ab', '1.5']) { t.type('ch-number', bad); assert.equal(t.field('ch-number-err').textContent, ''); await save(); assert.equal(t.field('ch-number-err').textContent, 'Type a whole number from 1 to 999'); assert.ok(t.focus() === t.field('ch-number')); assert.equal(hint(t), '12 books in 2026'); }
  t.click(t.on('ch-plus')); assert.equal(t.field('ch-number').value, '2'); assert.equal(t.field('ch-number-err').textContent, '');
  t.click(t.on('ch-when', 'own')); assert.equal(t.field('ch-dates').hidden, false); assert.deepEqual([t.field('ch-from').value, t.field('ch-to').value], ['2026-01-01', '2026-12-31']);
  t.type('ch-from', '2026-08-01'); assert.equal(hint(t), '2 books'); assert.equal(foot(t), 'Starts Aug 1'); t.type('ch-to', '2026-07-01'); assert.equal(foot(t), 'Nothing counts yet'); await save(); assert.equal(t.field('ch-dates-err').textContent, 'The end date needs to be after the start'); assert.ok(t.focus() === t.field('ch-to'));
  t.type('ch-to', ''); assert.equal(t.field('ch-dates-err').textContent, ''); await save(); assert.equal(t.field('ch-dates-err').textContent, 'Pick both dates'); assert.deepEqual(t.sets, []); assert.equal(t.at(), 'chedit');
  t.type('ch-to', '2026-08-01'); await save(); assert.deepEqual([t.sets[0][2].from, t.sets[0][2].to, t.sets[0][2].target], ['2026-08-01', '2026-08-01', 2], 'one day is fine');
});
test('100+ tags: a search box, the first 12 by how many books, the picked one always there', async () => {
  const books = []; for (let i = 0; i < 120; i++) books.push(bk('t' + i, 0, { tags: ['Tag ' + String(i).padStart(3, '0')].concat(i % 2 ? ['Odd'] : [], i % 3 ? [] : ['Third']) }));
  const t = await form(books); t.click(t.on('ch-by', 'tag'));
  assert.equal(chips(t).length, 12); assert.deepEqual(chips(t).slice(0, 3), ['Odd', 'Third', 'Tag 000']); assert.equal(t.field('ch-find').hidden, false); assert.equal(t.field('ch-q').getAttribute('placeholder'), 'Search your tags');
  const box = t.field('ch-q'); t.type('ch-q', 'tag 11'); assert.deepEqual(chips(t), ['Odd'].concat([110, 111, 112, 113, 114, 115, 116, 117, 118, 119].map((n) => 'Tag ' + n))); assert.ok(t.field('ch-q') === box && t.focus() === box);
  t.click(t.on('ch-val', 'Tag 117')); assert.equal(picked(t), 'Tag 117'); t.type('ch-q', ''); assert.equal(chips(t).length, 13); assert.equal(chips(t)[0], 'Tag 117'); assert.equal(picked(t), 'Tag 117');
  t.type('ch-q', 'zzz'); assert.deepEqual(chips(t), ['Tag 117']); assert.match(t.field('ch-chips').textContent, /No tags match\./); t.click(t.on('ch-by', 'author')); assert.equal(t.field('ch-q').value, ''); assert.equal(t.field('ch-find').hidden, true); assert.deepEqual(chips(t), ['Rowan Ash']);
  t.click(t.on('ch-by', 'tag')); t.type('ch-q', 'zzz'); t.library([bk('a', 0, { tags: ['Cosy', 'Tag 117'] })]); t.ctx.render(); assert.deepEqual(chips(t), ['Cosy', 'Tag 117'], 'no box any more: nothing is filtered');
});
test('typing while the library changes: the same fields, text, focus and scroll; only the count follows', async () => {
  const t = await form([bk('a', JUNE, { tags: ['Cosy'] })]); t.click(t.on('ch-by', 'tag')); t.type('ch-name', 'My cosy ye'); t.type('ch-number', '7'); t.field('ch-name').focus();
  const whole = t.whole, name = t.field('ch-name'), num = t.field('ch-number'); let sets = 0;
  Object.defineProperty(name, 'value', { get: () => 'My cosy ye', set: () => { sets++; } });   // a set, even to the same text, would move the caret
  t.library([bk('a', JUNE, { tags: ['Cosy'] }), bk('b', JUNE, { tags: ['Cosy', 'New'] })]); t.ctx.render(); t.sync({ challenges: { other: ch() } });
  assert.equal(t.whole, whole); assert.ok(t.field('ch-name') === name && t.field('ch-number') === num && t.focus() === name); assert.equal(sets, 0); assert.equal(num.value, '7'); assert.equal(foot(t), '2 already count'); assert.deepEqual(chips(t), ['Cosy', 'New']);
  await t.back(); assert.equal(t.at(), 'challenges'); t.click(t.on('ch-new')); await t.tick(); assert.equal(t.field('ch-name').value, '', 'left: a new one starts fresh, like the Edit form'); assert.deepEqual(t.sets, []);
});
test('a refused save: a toast, and the form keeps everything; again works, as the same one; leaving while it saves is fine', async () => {
  const t = await form([bk('a', JUNE)]); t.type('ch-name', '  Spring   reads '); t.failSet = true; t.click(t.on('ch-save')); await t.tick();
  assert.equal(t.toast(), RETRY); assert.equal(t.at(), 'chedit'); assert.equal(t.field('ch-name').value, '  Spring   reads '); assert.equal(t.field('ch-save').disabled, false); assert.ok(t.focus() === t.field('ch-save')); assert.deepEqual(plain(t.ctx.chAll()), {});
  t.failSet = false; t.click(t.on('ch-save')); await t.tick(); assert.equal(t.sets[0][1], t.sets[1][1]); assert.equal(t.h1(), 'Spring reads'); assert.equal(Object.keys(t.stored.challenges).length, 1);
  const l = await form([bk('a', JUNE)]); l.hold = true; l.click(l.on('ch-save')); await l.tick(); assert.equal(l.field('ch-save').disabled, true); await l.back(); assert.equal(l.at(), 'challenges'); assert.equal(l.$$('.ch-tile').length, 1, 'shown at once'); await l.free(); assert.equal(l.at(), 'challenges'); assert.equal(l.$$('.ch-tile').length, 1);
});
const change = async (t) => { t.click(t.on('ch-menu')); assert.equal(t.$('#sheet h3').textContent, t.h1()); t.click(t.act('ch-change')); await t.tick(); };
test('change one: filled in, only what she changed is saved, Back to its page', async () => {
  const c = ch({ by: 'author', value: 'Rowan Ash', target: 5, from: '2027-01-01', to: '2027-12-31', createdAt: 77 }), t = open([bk('a', JUNE)], c); await change(t);
  assert.equal(t.at(), 'chedit c1'); assert.equal(t.h1(), 'Change challenge'); assert.equal(t.field('ch-save').textContent, 'Save changes'); assert.equal(picked(t), 'Rowan Ash'); assert.equal(t.field('ch-number').value, '5'); assert.ok(t.on('ch-when', 'next').classList.contains('on'));
  t.sync({ challenges: { c1: Object.assign({}, c, { name: 'Ash year', target: 9 }) } });   // changed on another device meanwhile
  t.type('ch-number', '6'); t.click(t.on('ch-save')); await t.tick(); assert.deepEqual(t.sets, [['challenges', 'c1', Object.assign({}, c, { name: 'Ash year', target: 6 })]]); assert.equal(t.toast(), 'Saved'); assert.equal(t.at(), 'challenge c1'); assert.equal(t.h1(), 'Ash year');
  await change(t); t.click(t.on('ch-save')); await t.tick(); assert.equal(t.sets.length, 1, 'nothing changed: nothing written'); assert.equal(t.at(), 'challenge c1'); await t.back(); assert.equal(t.at(), 'challenges');
  const old = open([], ch({ from: '2025-01-01', to: '2025-12-31' })); await change(old); assert.ok(old.on('ch-when', 'own').classList.contains('on')); assert.deepEqual([old.field('ch-from').value, old.field('ch-to').value], ['2025-01-01', '2025-12-31']);
});
test('deleted on another device while open or being changed: a plain line, and saving does not bring it back', async () => {
  const t = open([bk('a')], ch()); t.sync({ challenges: {} }); assert.match(t.app.textContent, /This challenge isn't here any more\./);
  const e = open([bk('a')], ch()); await change(e); const c = e.ctx; c.render = (function (real) { let off = true; e.on2 = () => { off = false; }; return function () { if (!off) real(); }; })(c.render);   // she is typing: the redraw waits
  e.sync({ challenges: {} }); e.type('ch-name', 'x'); e.on2(); e.click(e.on('ch-save')); await e.tick(); assert.deepEqual(e.sets, []); assert.equal(e.toast(), "This challenge isn't here any more."); assert.match(e.app.textContent, /See your challenges/);
});
test('delete: asked first, the page stays until Back has left it; a refused one is still there; from Home it goes home', async () => {
  const t = open([bk('a', JUNE)], ch()), ask = async () => { t.click(t.on('ch-menu')); t.click(t.act('ch-delete')); };
  await ask(); assert.equal(t.$('#sheet .confirm-text').textContent, 'Delete 12 books in 2026? Your books stay exactly as they are.'); t.click(t.act('confirm-no')); await t.tick(); assert.deepEqual(t.sets, []); assert.equal(t.at(), 'challenge c1');
  t.failSet = true; await ask(); t.click(t.act('confirm-yes')); await t.tick(); assert.equal(t.toast(), RETRY); assert.equal(t.at(), 'challenge c1'); assert.equal(t.h1(), '12 books in 2026'); t.failSet = false; t.sets = [];
  t.hold = true; await ask(); t.click(t.act('confirm-yes')); await t.tick(); t.ctx.render(); assert.equal(t.h1(), '12 books in 2026', 'not "gone" for a moment'); await t.free(); assert.deepEqual(t.sets, [['challenges', 'c1', null]]); assert.equal(t.toast(), 'Deleted 12 books in 2026'); assert.equal(t.at(), 'challenges'); assert.equal(t.$('.empty h2').textContent, 'No challenges yet'); assert.deepEqual(t.updates, []);
  const h = page([bk('a', JUNE)], { c1: ch() }); h.click(h.$('.ch-row')); h.click(h.on('ch-menu')); h.click(h.act('ch-delete')); h.click(h.act('confirm-yes')); h.click(h.act('confirm-yes')); await h.tick(); assert.equal(h.at(), 'home'); assert.equal(h.$('.ch-home'), null); assert.equal(h.sets.length, 1);
});

// ---- renames ----
test('renames: a tag, merged tags, Fix spacing, a series; a refused save leaves the challenge as it was', async () => {
  const t = page([bk('a', JUNE, { tags: ['Fantasy'] })], { a: ch({ by: 'tag', value: 'Fantasy' }), b: ch({ by: 'tag', value: 'cosy' }), c: ch({ by: 'tag', value: 'DarkRomance' }), d: ch({ by: 'series', value: 'Moon' }), e: ch({ by: 'tag', value: 'Old' }), f: ch({ by: 'collection', value: 'c:cosy' }) });
  let r = { outcome: 'done', failed: 0, done: 1, todo: 1 }; t.ctx.writeBooksPlan = async () => r;
  await t.ctx.writeTagChanges({ fantasy: 'Magic', cosy: 'Magic', darkromance: 'Dark Romance', old: '' }); await t.tick();
  const val = () => Object.keys(t.stored.challenges).map((k) => t.stored.challenges[k].value); assert.deepEqual(val(), ['Magic', 'Magic', 'Dark Romance', 'Moon', 'Old', 'c:cosy']);
  r = { outcome: 'done', failed: 1, done: 1, todo: 2 }; await t.ctx.writeTagChanges({ magic: 'Other' }); r = { outcome: 'nobackup', failed: 0 }; await t.ctx.writeTagChanges({ magic: 'Other' }); await t.tick(); assert.deepEqual(val()[0], 'Magic', 'only after it worked');
  t.failSet = true; r = { outcome: 'done', failed: 0, done: 1, todo: 1 }; await t.ctx.writeTagChanges({ 'dark romance': 'Dark' }); await t.tick(); assert.equal(plain(t.ctx.chAll()).c.value, 'Dark Romance'); t.failSet = false;
  t.library([bk('m', JUNE, { series: 'Moon' }), bk('n', 0, { series: 'Moon court' })]);
  Object.assign(t.ctx, { smSeries: () => C.seriesList(t.S.books, {}), smSelected: (l) => l.filter((s) => s.key === 'moon'), moveSeriesTotals: () => {}, writeSeriesPlan: async (p, after) => { after(); } }); t.ctx.SM_UI.name = 'MOON COURT';
  t.ctx.saveSmRename(); t.click(t.act('confirm-yes')); await t.tick(); assert.equal(val()[3], 'Moon court', 'the spelling the books end up with');
});

// ---- "Challenge complete" ----
const finish = async (t, id) => { t.ctx.FIN = { bookId: id, rating: 0, spice: null, spiceTouched: false, review: '', finish: C.dayKey(t.now, 0) }; t.ctx.sheet('<h3>Finished!</h3><button type="button" data-act="fin-save">Save</button>'); t.click(t.act('fin-save')); await t.tick(); };
test('complete: after the finish and its toast, with View; not when it was complete before, not for a refused save', async () => {
  const t = page([bk('a', JUNE - D), bk('b'), bk('c')], { c1: ch({ target: 2 }), c2: ch({ target: 5 }) }); t.ctx.go({ name: 'book', id: 'b' });
  t.failBook = true; await finish(t, 'b'); await t.tick(20000); assert.equal(t.won(), ''); t.failBook = false;
  await finish(t, 'b'); assert.equal(t.toast(), 'Finished! Nicely done.'); assert.equal(t.won(), '', 'the toast first'); await t.tick(2400); await t.tick(300); assert.equal(t.toast(), ''); assert.equal(t.won(), 'Challenge complete: 2 books in 2026 🎉View');
  assert.equal(t.field('ch-won').getAttribute('role'), 'status'); t.click(t.field('ch-won').querySelector('[data-act="ch-won"]')); assert.equal(t.won(), ''); assert.equal(t.at(), 'challenge c1'); await t.back(); assert.equal(t.at(), 'book b');
  await finish(t, 'c'); await t.tick(20000); assert.equal(t.won(), '', 'only once');
  const g = page([bk('a')], { c1: ch({ target: 1 }) }); await finish(g, 'a'); await g.tick(3000); assert.notEqual(g.won(), ''); await g.tick(10000); assert.equal(g.won(), '', 'goes by itself');
});
test('complete: waits for the "Next in series" sheet; two at once open the list; never from a sync', async () => {
  const sr = (id, n, at) => bk(id, at || 0, { series: 'Moon Court', seriesNumber: n });
  const t = page([sr('a', 1), sr('b', 2)], { c1: ch({ target: 1 }), c2: ch({ target: 1, by: 'series', value: 'Moon Court' }) }); await finish(t, 'a');
  assert.match(t.host.textContent, /Next in Moon Court: Book 2/); await t.tick(20000); assert.equal(t.won(), '', 'the sheet is still open'); t.click(t.act('next-done')); await t.tick(); assert.equal(t.won(), '2 challenges completeView');
  t.click(t.field('ch-won').querySelector('.btn')); assert.equal(t.at(), 'challenges');
  const b = page([sr('a', 1), sr('b', 2)], { c1: ch({ target: 1 }) }); await finish(b, 'a'); await b.back(); assert.equal(b.ctx.sheetOpen(), false); assert.match(b.won(), /^Challenge complete/, 'closed with Back');
  const s = page([bk('a')], { c1: ch({ target: 1 }) }); s.library([bk('a', JUNE)]); s.ctx.render(); await s.tick(20000); assert.equal(s.won(), '');
  const calls = html.split('chFinished(').length - 1; assert.equal(calls, 2, 'the finish is the one place that asks');
});

// ---- odd names, sign-out, wiring ----
test('long and odd names are escaped everywhere', async () => {
  const bad = '"><img src=x onerror=1>', long = 'x'.repeat(60), f = { title: bad, authors: [bad], tags: [bad, long], series: bad, seriesNumber: 1, collections: [bad] };   // the tiny DOM also refuses broken nesting
  const t = page([bk('x"y', JUNE - D, f), bk('w"', 0, f)], { 'i"d': ch({ name: bad }), t: ch({ by: 'tag', value: bad }), s: ch({ kind: 'series' }), m: ch({ by: 'author', value: bad + '2' }), l: ch({ name: long }) }, { settings: { seriesInfo: {} } });
  const clean = (what) => { assert.equal(t.$$('img').length, 0, what); }; clean('home'); t.ctx.go({ name: 'challenges' }); clean('list'); assert.equal(t.$$('.ch-tile').length, 5);
  for (const id of ['i"d', 't', 's', 'm', 'l']) { t.ctx.go({ name: 'challenge', id: id }); clean(id); t.click(t.on('ch-menu')); clean('menu'); t.click(t.act('ch-delete')); clean('ask'); t.click(t.act('confirm-no')); await t.tick(); assert.match(t.ctx.fbWhere(), /^Challenge · /); }
  t.ctx.go({ name: 'challenge', id: 's' }); t.click(t.on('ch-total')); clean('total'); t.click(t.act('sheet-cancel')); await t.tick();
  t.click(t.on('ch-menu')); t.click(t.act('ch-change')); await t.tick(); assert.equal(t.ctx.fbWhere(), 'Change challenge'); t.click(t.on('ch-kind', 'books')); for (const by of ['tag', 'collection', 'author', 'series', 'format']) { t.click(t.on('ch-by', by)); clean(by); } t.type('ch-name', bad); t.click(t.on('ch-save')); await t.tick(); clean('saved'); assert.equal(t.h1(), bad.trim());
  assert.match(html, /\n\.confirm-text,\.toast,\.ch-name\{overflow-wrap:anywhere\}/); for (const c of ['ch-tile b', 'ch-t b', 'ch-won span', 'ch-ser-go', 'ch-vals .chip', 'ch-miss']) assert.match(html, new RegExp('\\n\\.' + c.replace('.', '\\.') + '\\{[^}]*overflow-wrap:anywhere'), c);
});
test('sign-out drops everything of hers; an answer that comes late changes nothing', async () => {
  assert.match(uiFn('leaveLibrary'), /resetChUi\(\);/); assert.match(uiFn('startWatchers'), /S\.settings = s; colInfo\(\); chAll\(\);/); assert.match(uiFn('showRoute'), /if \(r\.name === 'challenge' && !sameRoute\(r, route\)\) CH_UI\.hold = '';/);
  const t = await form([bk('a')]); t.ctx.CH_UI.won = ['x']; t.type('ch-name', 'Mine'); t.hold = true; t.click(t.on('ch-save')); await t.tick();
  t.S.user = null; t.library([]); t.S.settings = C.normalizeSettings({}); t.ctx.resetChUi(); t.ctx.route = { name: 'home' }; t.app.innerHTML = '<p>gate</p>'; t.ctx.PATCH_RENDER.home = () => true; t.sync = () => {}; await t.free(); await t.tick(20000);
  assert.equal(t.app.innerHTML, '<p>gate</p>'); assert.equal(t.toast(), ''); assert.equal(t.won(), ''); assert.deepEqual(plain([t.ctx.CH_UI.won, t.ctx.CH_UI.hold, t.ctx.CH_FORM, t.ctx.chAll()]), [[], '', null, {}]);
});
test('routes, 44px targets, both widths, version', () => {
  assert.match(html, /const ROUTES = \[[^\]]*'challenges', 'challenge', 'chedit'[^\]]*\]/); assert.match(html, /const TITLES = \{[^\n]*challenges: 'Challenges', challenge: 'Challenge', chedit: 'New challenge'/);
  assert.match(html, /\.ch-row\{[^}]*min-height:48px/); assert.match(html, /\.ch-ser-go\{[^}]*min-height:52px/); assert.match(html, /#ch-form \[hidden\]\{display:none\}/);
  assert.match(html, /@media \(max-width:599\.98px\)\{ \.ch-spot\.not4\{display:none\} \}\n@media \(min-width:600px\)\{\n  \.ch-tiles\{grid-template-columns:repeat\(3,[^\n]*\n  \.ch-shelf\{grid-template-columns:repeat\(6,[^\n]*\n  \.ch-spot\.not6\{display:none\}\n\}/);
  assert.match(html, /const APP_VERSION = 36;/); assert.match(fs.readFileSync('sw.js', 'utf8'), /'booknook-v36'/);
  assert.match(html, /const PATCH_NOTES = \[\n  \{v:36,[^\n]*\]\},\n  \{v:35,[^\n]*\]\},\n  \{v:34,[^\n]*\]\},\n  \{v:33,[^\n]*\]\},\n  \{v:32,[^\n]*\]\},\n  \{v:31, ver:'2\.12', date:'2026-12-25', title:'Reading challenges', notes:\['Set your own reading challenges, like 12 fantasy books in 2027 or finish 3 series\. Find them in Stats → Challenges\.','Books count by themselves from their tags, series, collections, authors and finish dates\.','Open a challenge to see the books that counted and what could count next\.','For a series to count, add how many books it has on its Series page\.'\]\}/);
});
