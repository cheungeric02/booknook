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
