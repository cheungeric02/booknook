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
