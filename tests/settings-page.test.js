// 2.2: the tidier Settings page. settingsScreen() is rendered in Node with the real row helpers
// and small stubs for the store and the rest of the app.
const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
// One top-level function: a one-liner, or from `function name(` to the first `}` at column 0.
function uiFn(name) {
  const i = html.indexOf('\nfunction ' + name + '(');
  assert.ok(i >= 0, 'found function ' + name);
  const eol = html.indexOf('\n', i + 1), line = html.slice(i + 1, eol);
  if (/\}\s*$/.test(line)) return line + '\n';
  return html.slice(i + 1, html.indexOf('\n}\n', i) + 2);
}

function renderSettings(o) {
  o = o || {};
  const ctx = {
    SET: { d: {}, err: {}, note: {}, fold: o.fold || {} }, SPICE_UI: { wait: {} },
    S: { settings: { dailyGoalMin: 20, yearlyGoals: {}, dayEndsHour: 3, weekStart: 1, timerAskHours: 3, timerAutoStopHours: 6,
      showLocations: false, backupNudge: true, lastBackupDownload: 0, startingStreak: null, geminiKey: 'made-up-key' },
      books: [{ id: 'b1', tags: ['Cosy'], series: 'Moon Saga', spice: o.spice === undefined ? null : o.spice }], user: { name: 'Test Reader' } },
    Core: { importedRemoval: function () { return { books: ['b1'], sessions: [], notes: [] }; },
      importedKindleBought: function () { return ['b1']; }, importedKindleKu: function () { return []; },
      tagCounts: function () { return [['Cosy', 1]]; }, seriesKey: function (s) { return String(s || '').toLowerCase(); } },
    PATCH_NOTES: [{ v: 18, ver: '2.2', date: '2026-12-16', title: 'Tell Eric', notes: ['A made-up note.'] }],
    APP_DISPLAY: '2.2', APP_VERSION: 18, TEST_MODE: !!o.testMode,
    HOUR_NAMES: ['Midnight', '1 am', '2 am', '3 am', '4 am', '5 am'],
    DAY_NAMES: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    TITLES: { settings: 'Settings' },
    themePref: function () { return 'system'; }, localKey: function () { return '2026-12-16'; },
    liveState: function () { return {}; }, busyAttr: function () { return ''; },
    missingCoversRow: function () { return '<div id="missing-covers"></div>'; },
    header: function (t) { return '<h1>' + t + '</h1>'; },
    icon: function (n) { return '<svg data-icon="' + n + '"></svg>'; },
    pushCard: function () { return ''; },   // 2.14: Notifications, see reminders.test.js
    hasProp: function (x, k) { return Object.prototype.hasOwnProperty.call(x, k); },
  };
  vm.runInNewContext(['esc', 'setVal', 'setMsg', 'setRow', 'setSwitch', 'setFold', 'setNum', 'setSelect', 'dayLabel',
    'patchNotesHtml', 'nounCount', 'spiceNow', 'spiceTodoCount', 'settingsScreen'].map(uiFn).join('\n') + '\nthis.out = settingsScreen();', ctx);
  return ctx.out;
}

test('settings: cards in order Reading, Your library, Backups & export, App, Moved from Bookmory', () => {
  const page = renderSettings();
  const titles = (page.match(/<h3>[^<]*<\/h3>/g) || []).map(function (h) { return h.replace(/<\/?h3>/g, ''); });
  assert.deepEqual(titles, ['Reading', 'Your library', 'Backups &amp; export', 'App', 'Moved from Bookmory']);
  const withTest = renderSettings({ testMode: true });
  assert.deepEqual((withTest.match(/<h3>[^<]*<\/h3>/g) || []).slice(-2), ['<h3>Moved from Bookmory</h3>', '<h3>Test data</h3>']);
  assert.match(withTest, /<h3>App<\/h3>.*Test mode: data stays on this device/);
  assert.doesNotMatch(withTest, /data-act="set-signout"/);
  assert.match(page, /data-act="set-signout"/);
});

test('settings: Reading card holds goals, day, the Kindle switch, a Timer label and timer rows', () => {
  const page = renderSettings();
  const reading = page.slice(page.indexOf('<h3>Reading</h3>'), page.indexOf('<h3>Your library</h3>'));
  const order = ['id="set-goal"', 'id="set-year"', 'id="set-dayend"', 'id="set-week"', 'data-key="showLocations"',
    '<h4 class="label">Timer</h4>', 'id="set-ask"', 'id="set-auto"'].map(function (s) { return reading.indexOf(s); });
  order.forEach(function (i) { assert.ok(i >= 0); });
  assert.deepEqual(order.slice().sort(function (a, b) { return a - b; }), order);
});

test('settings: no Gemini row and no patch-notes list on the page; version line with a What\'s new button', () => {
  const page = renderSettings();
  assert.doesNotMatch(page, /Gemini|set-gemini|made-up-key/);
  assert.doesNotMatch(page, /class="pn"|Patch notes|A made-up note/);
  assert.match(page, /<span class="set-ver">Book Nook 2\.2 · build 18<\/span>/);
  assert.match(page, /data-act="set-whatsnew">What's new<\/button>/);
  assert.match(html, /'set-whatsnew': function \(\) \{\n\s*sheet\('<h3>What\\'s new<\/h3>' \+ patchNotesHtml\(PATCH_NOTES\)/);
});

test('settings: both folds are closed by default and stay open from SET.fold', () => {
  const page = renderSettings();
  assert.match(page, /<details class="set-fold" data-fold="export"><summary data-focus-key="set-fold-export"><span>More ways to export<\/span>/);
  assert.match(page, /<details class="set-fold" data-fold="bm"><summary data-focus-key="set-fold-bm"><h3>Moved from Bookmory<\/h3>/);
  // CSV row sits in the export fold; Bookmory tools and the streak carry-over sit in the Bookmory fold.
  const exp = page.slice(page.indexOf('data-fold="export"'), page.indexOf('</details>', page.indexOf('data-fold="export"')));
  assert.match(exp, /Spreadsheets \(CSV\)/);
  const bm = page.slice(page.indexOf('data-fold="bm"'));
  ['bm-file-in', 'missing-covers', 'data-act="bm-ku"', 'data-act="bm-remove"', 'id="set-scount"', 'id="set-sasof"'].forEach(function (s) {
    assert.ok(bm.indexOf(s) >= 0, s + ' in the Bookmory fold');
  });
  const open = renderSettings({ fold: { export: true, bm: true } });
  assert.match(open, /data-fold="export" open>/);
  assert.match(open, /data-fold="bm" open>/);
  // Open flags are recorded at click time, backed up by the toggle event, and reset on each visit to Settings.
  assert.match(html, /contains\('set-fold'\) && d\.isConnected\) SET\.fold\[d\.getAttribute\('data-fold'\)\] = d\.open;/);
  assert.match(html, /\nfunction resetSettingsDrafts\(\) \{[^\n]*SET\.fold = \{\}; \}\n/);
});

test('settings: a fold tap is recorded at click time, so a redraw before the toggle event keeps it', () => {
  const i = html.indexOf("\ndocument.addEventListener('click', function (e) {\n  const sm =");
  assert.ok(i >= 0, 'found the fold click listener');
  const src = html.slice(i + 1, html.indexOf('\n}, true);\n', i) + 10);
  const listeners = {};
  const ctx = { SET: { fold: {} }, document: { addEventListener: function (t, fn, cap) { assert.equal(cap, true); listeners[t] = fn; } } };
  vm.runInNewContext(src, ctx);
  function fold(key, open) {
    const d = { open: open, classList: { contains: function (c) { return c === 'set-fold'; } }, getAttribute: function () { return key; } };
    const sm = { parentElement: d, closest: function () { return sm; } };
    d.firstElementChild = sm;
    return { d: d, sm: sm, h3: { closest: function (q) { return q === 'summary' ? sm : null; } } };
  }
  const bm = fold('bm', false);
  listeners.click({ target: bm.h3 });          // tap on the title inside the summary of a closed fold
  assert.equal(ctx.SET.fold.bm, true);
  bm.d.open = true;
  listeners.click({ target: bm.sm });          // tap again to close
  assert.equal(ctx.SET.fold.bm, false);
  // A click outside any summary leaves SET.fold alone.
  listeners.click({ target: { closest: function () { return null; } } });
  assert.deepEqual(Object.keys(ctx.SET.fold), ['bm']);
});

test('settings: Your library card has Tags and Series rows with counts', () => {
  const page = renderSettings();
  assert.match(page, /<span>Tags<\/span><span class="sub">1 tag across your books<\/span>.*data-act="tags-open"/);
  assert.match(page, /<span>Spice levels<\/span><span class="sub">1 book without a spice level<\/span>.*data-act="spice-open"/);
  assert.match(renderSettings({ spice: 0 }), /<span>Spice levels<\/span><span class="sub">Every book has a spice level\.<\/span>.*data-act="spice-open"/);
  assert.match(page, /<span>Series<\/span><span class="sub">1 series across your books<\/span>.*data-act="seriesmgr-open"/);
});
