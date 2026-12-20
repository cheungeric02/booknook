const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const html = fs.readFileSync('index.html', 'utf8');

// Pull single UI helpers out of index.html and run them with small stubs.
function fnSrc(name) {
  const i = html.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' not found');
  let depth = 0, j = html.indexOf('{', i);
  for (; j < html.length; j++) { if (html[j] === '{') depth++; else if (html[j] === '}' && --depth === 0) break; }
  return html.slice(i, j + 1);
}
const ctx = {
  esc: s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  fin: n => (isFinite(n) ? +n : 0),
  Core: { total: b => b.pageCount || 0 },
};
vm.createContext(ctx);
for (const n of ['fmtNum', 'posShort', 'readPos', 'posInput', 'lastPosHint']) vm.runInContext(fnSrc(n), ctx);

test('readPos: a blank box is not a number (no silent fallback to the last page)', () => {
  assert.equal(ctx.readPos(''), null);
  assert.equal(ctx.readPos('   '), null);
  assert.equal(ctx.readPos(undefined), null);
  assert.equal(ctx.readPos('0'), 0);
  assert.equal(ctx.readPos('112'), 112);
});
test('lastPosHint: "Last: p. 112", empty when there is no position yet', () => {
  assert.equal(ctx.lastPosHint({ unit: 'page', currentPos: 112 }), 'Last: p. 112');
  assert.equal(ctx.lastPosHint({ unit: 'location', currentPos: 40 }), 'Last: loc. 40');
  assert.equal(ctx.lastPosHint({ unit: 'percent', currentPos: 61 }), 'Last: 61%');
  assert.equal(ctx.lastPosHint({ unit: 'page', currentPos: 0 }), '');
  assert.equal(ctx.lastPosHint({ unit: 'page' }), '');
});
test('posInput: optional placeholder is escaped; omitted means no placeholder attribute', () => {
  const b = { unit: 'page', pageCount: 300 };
  const withPh = ctx.posInput(b, 'v', '', 'stop-save', 'td-v', 'Page', 'Last: "p." <1>');
  assert.match(withPh, / placeholder="Last: &quot;p\.&quot; &lt;1&gt;" value=""/);
  const noPh = ctx.posInput(b, 'from', '5', 'sess-save', 'td-from', 'From');
  assert.doesNotMatch(noPh, /placeholder/);
  assert.match(noPh, / value="5"/);
  assert.doesNotMatch(ctx.posInput(b, 'v', '', 'x', 'td-v', 'Page', ''), /placeholder/);
});
test('Stop sheet and "When did you stop?" sheet start blank with the last-position hint', () => {
  assert.match(html, /TD = \{ kind: 'stop', bookId: b\.id, start: o\.start, endAt: now, v: '', mins: ''/);
  assert.match(html, /TD = \{ kind: 'ask', bookId: o\.bookId, start: o\.start, v: '', time: '' \};/);
  assert.match(html, /posInput\(b, 'v', TD\.v, 'stop-save', 'td-v', UNIT_WORD\[b\.unit\], lastPosHint\(b\)\)/);
  assert.match(html, /posInput\(b, 'v', TD\.v, 'stopat-save', 'td-v', 'Where did you stop\? ' \+ UNIT_WORD\[b\.unit\], lastPosHint\(b\)\)/);
});
test('Saving a blank stop box toasts and keeps focus on the field', () => {
  const stop = html.slice(html.indexOf("'stop-save': function"), html.indexOf("'stop-save': function") + 800);
  assert.match(stop, /if \(n === null\) \{ toast\('Type a number'\); focusSheetField\('td-v'\); return; \}/);
  const at = html.slice(html.indexOf("'stopat-save': function"), html.indexOf("'stopat-save': function") + 800);
  assert.match(at, /if \(n === null\) \{ toast\('Type a number'\); focusSheetField\('td-v'\); return; \}/);
});
test('Past-session and edit-session sheets keep no placeholder on From/To', () => {
  assert.match(html, /posInput\(b, 'from', TD\.from, 'sess-save', 'td-from', 'From'\) \+ posInput\(b, 'to', TD\.to, 'sess-save', 'td-to', 'To'\)/);
  assert.match(html, /posInput\(b, 'from', TD\.from, 'manual-save', 'td-from', 'From'\) \+ posInput\(b, 'to', TD\.to, 'manual-save', 'td-to', 'To'\)/);
});
