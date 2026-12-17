const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs');
const { loadCore } = require('./load-core');
const C = loadCore();
const html = fs.readFileSync('index.html', 'utf8');
const sess = (id, start, fromPos, toPos, o) => Object.assign({ id, bookId: 'b1', unit: 'page', start, fromPos, toPos }, o || {});

// 2: edit session can start where the last session ended
test('prevSessionEnd: latest earlier same-book same-unit session gives its toPos', () => {
  const list = [sess('a', 100, 0, 40), sess('b', 300, 40, 112), sess('c', 200, 40, 80), sess('d', 500, 0, 150)];
  assert.equal(C.prevSessionEnd(list, list[3]), 112);
  assert.equal(C.prevSessionEnd(list, list[2]), 40);
});
test('prevSessionEnd: null when nothing started strictly before', () => {
  const list = [sess('a', 100, 0, 40), sess('b', 100, 0, 60)];
  assert.equal(C.prevSessionEnd(list, list[0]), null);
  assert.equal(C.prevSessionEnd(list, list[1]), null);
  assert.equal(C.prevSessionEnd([], sess('x', 5, 0, 1)), null);
  assert.equal(C.prevSessionEnd(undefined, sess('x', 5, 0, 1)), null);
  assert.equal(C.prevSessionEnd([sess('a', 1, 0, 9)], null), null);
});
test('prevSessionEnd: other books and other units are ignored', () => {
  const me = sess('me', 900, 0, 50);
  const list = [sess('o1', 800, 0, 300, { bookId: 'b2' }), sess('o2', 850, 0, 70, { unit: 'percent' }), sess('ok', 100, 0, 33), me];
  assert.equal(C.prevSessionEnd(list, me), 33);
});
test('prevSessionEnd: null when the latest earlier session ended at 0', () => {
  const me = sess('me', 900, 0, 50);
  assert.equal(C.prevSessionEnd([sess('a', 100, 0, 20), sess('z', 800, 0, 0), me], me), null);
});
test('Edit session sheet: pre-fills From when 0 and offers the Start-at button', () => {
  assert.match(html, /const prevEnd = mode === 'edit' \? Core\.prevSessionEnd\(S\.sessions, s\) : null;/);
  assert.match(html, /const from = !\(s\.fromPos > 0\) && prevEnd !== null \? prevEnd : s\.fromPos;/);
  assert.match(html, /data-act="sess-from-prev">Start at ' \+ esc\(posShort\(s\.unit, prevEnd\)\) \+ ' \(where the last session ended\)<\/button>/);
  assert.match(html, /\+ startChip\n\s*\+ '<div class="sheet-actions">/);
  assert.match(html, /'sess-from-prev': function \(\) \{[\s\S]*?TD\.from = posStr\(TD\.prevEnd\);[\s\S]*?getElementById\('td-from'\)[\s\S]*?\},\n  'sess-save': function/);
  // trim mode is unchanged: no prevEnd lookup for it, and the trim branch has no chip
  assert.doesNotMatch(html.slice(html.indexOf("'<h3>Trim session</h3>'"), html.indexOf("'<h3>Edit session</h3>'")), /startChip/);
});

// 1: bigger stars on the book page
test('book page rating uses the 26px md stars; recap favourites stay 12px', () => {
  assert.match(html, /\.stars\.sm\{font-size:16px\}\n\.stars\.md\{font-size:26px\}/);
  assert.match(html, /function starsStatic\(v, size\) \{\n  return '<span class="stars ' \+ \(size === 'md' \? 'md' : 'sm'\) \+ '"/);
  assert.match(html, /r\.rating > 0 \? starsStatic\(r\.rating, 'md'\)/);
  assert.match(html, /\.rc-favs \.stars\{align-self:center;font-size:12px\}/);
  assert.match(html, /\+ starsStatic\(f\.rating\) \+ '<\/li>'/);
});
