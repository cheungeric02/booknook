const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs');
const Core = require('./load-core').loadCore();
const html = fs.readFileSync('index.html', 'utf8');

test('normPubDate: any typed date becomes YYYY-MM-DD / YYYY-MM / YYYY', () => {
  const cases = {
    'Oct 16, 2026': '2026-10-16', 'October 16 2026': '2026-10-16', '16 October 2026': '2026-10-16',
    '16th Oct 2026': '2026-10-16', 'oct. 16, 2026': '2026-10-16', 'Sept 3, 2025': '2025-09-03',
    '10/16/2026': '2026-10-16', '16/10/2026': '2026-10-16', '10-16-2026': '2026-10-16', '3/4/2026': '2026-03-04',
    '2026/10/16': '2026-10-16', '2026-10-16': '2026-10-16', '2026-1-5': '2026-01-05', '2026.10.16': '2026-10-16',
    '10/16/26': '2026-10-16', 'Oct 2026': '2026-10', 'October, 2026': '2026-10', '10/2026': '2026-10',
    '2026-10': '2026-10', '2026': '2026', ' 2026 ': '2026', '': '',
  };
  for (const [k, v] of Object.entries(cases)) assert.equal(Core.normPubDate(k), v, k);
});
test('normPubDate: text it cannot read is kept as typed (trimmed)', () => {
  for (const k of ['Spring 2027', 'TBA', '2026-13-01', 'Feb 30, 2026', '13/13/2026', 'Oc 16 2026', 'Oct Nov 2026', 'circa 1999'])
    assert.equal(Core.normPubDate(' ' + k + ' '), k, k);
});
test('fmtPubDate: shows Oct 16, 2026 / Oct 2026 / 2026', () => {
  assert.equal(Core.fmtPubDate('2026-10-16'), 'Oct 16, 2026');
  assert.equal(Core.fmtPubDate('2026-1-5'), 'Jan 5, 2026');
  assert.equal(Core.fmtPubDate('16/10/2026'), 'Oct 16, 2026');
  assert.equal(Core.fmtPubDate('2026-10'), 'Oct 2026');
  assert.equal(Core.fmtPubDate('2026'), '2026');
  assert.equal(Core.fmtPubDate('TBA'), 'TBA');
  assert.equal(Core.fmtPubDate(''), '');
  assert.equal(Core.fmtPubDate(undefined), '');
});
test('releaseInfo reads dates in any format, the same as the tidy form', () => {
  const a = Core.releaseInfo('Oct 16, 2027', '2026-12-21'), b = Core.releaseInfo('2027-10-16', '2026-12-21');
  assert.ok(a && a.soon); assert.equal(a.outKey, b.outKey); assert.equal(a.kind, 'day');
  assert.equal(Core.releaseInfo('May 2027', '2026-12-21').kind, 'month');
});
test('UI wiring: saves the tidy form, edits show the display form, scrim tap no longer closes', () => {
  assert.equal((html.match(/publishedDate: Core\.normPubDate\(m\.publishedDate\)/g) || []).length, 2);
  assert.match(html, /publishedDate: Core\.fmtPubDate\(b\.publishedDate\)/);
  assert.match(html, /esc\(\[b\.publisher, Core\.fmtPubDate\(b\.publishedDate\)\]/);
  assert.match(html, /scrim: function \(el, e\) \{[^\n]*\n\s*if \(e\.target !== el\) return;/);
  assert.doesNotMatch(html, /scrim: function \(el, e\) \{ if \(e\.target === el\) closeSheet\(\); \}/);
});
