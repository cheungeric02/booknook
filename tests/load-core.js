process.env.TZ = 'UTC';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Evaluates the DOM-free <script id="core"> block of index.html in a bare
// context (no window/document/location) and returns the Core object.
function loadCore() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = html.match(/<script id="core">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('index.html has no <script id="core"> block');
  const context = {};
  vm.runInNewContext(m[1], context, { filename: 'index.html#core' });
  return context.Core;
}

module.exports = { loadCore };
