process.env.TZ = 'UTC';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Evaluates the DOM-free <script id="core"> block of index.html in a bare
// context (no window/document/location) and returns the Core object.
function loadCore() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const blocks = [...html.matchAll(/<script id="core">([\s\S]*?)<\/script>/g)];
  if (blocks.length === 0) throw new Error('index.html has no <script id="core"> block');
  if (blocks.length > 1) throw new Error('index.html has ' + blocks.length + ' <script id="core"> blocks; expected 1');
  const m = blocks[0];
  const context = { console };
  vm.runInNewContext(m[1], context, { filename: 'index.html#core' });
  return context.Core;
}

module.exports = { loadCore };
