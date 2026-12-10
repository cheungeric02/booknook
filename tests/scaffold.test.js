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
