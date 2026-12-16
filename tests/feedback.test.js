const { test } = require('node:test'); const assert = require('node:assert');
const { loadCore } = require('./load-core');
const C = loadCore();
const when = at => 'T' + at;
const plain = v => JSON.parse(JSON.stringify(v));   // vm-context objects -> plain, for deepEqual

test('FEEDBACK_KINDS: the three kinds and their labels', () => {
  assert.deepEqual(plain(C.FEEDBACK_KINDS), { wrong: "Something's wrong", idea: 'Idea', looks: 'Looks off' });
});
test('normalizeFeedback: anything that is not an array gives []', () => {
  for (const v of [undefined, null, 0, 'x', {}, { text: 'a' }, true]) assert.deepEqual(plain(C.normalizeFeedback(v)), []);
});
test('normalizeFeedback: keeps only objects with non-empty text, and fills in defaults', () => {
  const out = C.normalizeFeedback([null, 'text', 5, [], { text: '' }, { text: '   ' }, { text: 7 }, { kind: 'idea' },
    { id: 'a1', kind: 'wrong', text: '  Timer froze  ', where: 'Home', ver: 'Book Nook 2.2 (build 18)', at: 5, sent: true },
    { text: 'Bare note' }]);
  assert.equal(out.length, 2);
  assert.deepEqual(plain(out[0]), { id: 'a1', kind: 'wrong', text: 'Timer froze', where: 'Home', ver: 'Book Nook 2.2 (build 18)', at: 5, sent: true });
  const b = plain(out[1]);
  assert.equal(typeof b.id, 'string'); assert.ok(b.id.length > 0);
  delete b.id;
  assert.deepEqual(b, { kind: 'idea', text: 'Bare note', where: '', ver: '', at: 0, sent: false });
});
test('normalizeFeedback: bad kind, where, ver, at and sent fall back', () => {
  const n = plain(C.normalizeFeedback([{ id: 'x', kind: 'rant', text: 'a', where: 3, ver: null, at: NaN, sent: 'yes' }])[0]);
  assert.deepEqual(n, { id: 'x', kind: 'idea', text: 'a', where: '', ver: '', at: 0, sent: false });
  assert.equal(C.normalizeFeedback([{ id: 'y', kind: 'toString', text: 'a' }])[0].kind, 'idea');
  assert.equal(C.normalizeFeedback([{ id: 'z', kind: 'looks', text: 'a', at: Infinity }])[0].at, 0);
  assert.equal(C.normalizeFeedback([{ id: '', text: 'a' }])[0].id.length > 0, true);
});
test('normalizeFeedback: text is cut at 2000 chars and where at 200', () => {
  const n = C.normalizeFeedback([{ id: 'x', text: 'a'.repeat(2500), where: 'w'.repeat(300) }])[0];
  assert.equal(n.text.length, 2000); assert.equal(n.where.length, 200);
});
test('normalizeFeedback: keeps the 100 newest by time, in their saved order', () => {
  const raw = [];
  for (let i = 0; i < 105; i++) raw.push({ id: 'n' + i, text: 'note ' + i, at: 1000 + i });
  raw.unshift({ id: 'late', text: 'saved first but newest', at: 99999 });   // 106 notes
  const out = C.normalizeFeedback(raw);
  assert.equal(out.length, 100);
  assert.equal(out[0].id, 'late');                 // original order kept
  assert.equal(out[1].id, 'n6');                   // n0..n5 (the 6 oldest) dropped
  assert.equal(out[99].id, 'n104');
  assert.equal(C.normalizeFeedback(raw.slice(0, 100)).length, 100);
});
test('feedbackMessage: exact format for unsent notes, in saved order', () => {
  const notes = [
    { id: 'a', kind: 'idea', text: 'The Series page should show the release date', where: 'Series · Moon Court', ver: 'Book Nook 2.2 (build 18)', at: 1, sent: false },
    { id: 'b', kind: 'wrong', text: 'Already told him', where: 'Home', ver: 'Book Nook 2.2 (build 18)', at: 2, sent: true },
    { id: 'c', kind: 'looks', text: 'Want to read shelf scrolls too fast', where: 'Home', ver: 'Book Nook 2.2 (build 18)', at: 3, sent: false }
  ];
  assert.equal(C.feedbackMessage(notes, when),
    'Book Nook feedback (2)\n'
    + '\n1. [Idea] The Series page should show the release date\n   on Series · Moon Court · Book Nook 2.2 (build 18) · T1\n'
    + '\n2. [Looks off] Want to read shelf scrolls too fast\n   on Home · Book Nook 2.2 (build 18) · T3');
});
test('feedbackMessage: no unsent notes gives an empty string', () => {
  assert.equal(C.feedbackMessage([], when), '');
  assert.equal(C.feedbackMessage(null, when), '');
  assert.equal(C.feedbackMessage([{ id: 'a', text: 'x', sent: true }], when), '');
});
test('feedbackMessage: an empty where is left out', () => {
  assert.equal(C.feedbackMessage([{ id: 'a', kind: 'wrong', text: 'Crash', where: '', ver: 'Book Nook 2.2 (build 18)', at: 9 }], when),
    "Book Nook feedback (1)\n\n1. [Something's wrong] Crash\n   on Book Nook 2.2 (build 18) · T9");
});
test('feedbackMessage: continuation lines of a multi-line note are indented by 3 spaces', () => {
  assert.equal(C.feedbackMessage([{ id: 'a', kind: 'idea', text: 'Line one\nLine two\r\nLine three', where: 'Stats', ver: 'v', at: 4 }], when),
    'Book Nook feedback (1)\n\n1. [Idea] Line one\n   Line two\n   Line three\n   on Stats · v · T4');
});
test('normalizeFeedback: cap drops oldest sent notes first, keeps every unsent, saved order', () => {
  const raw = [];
  for (let i = 0; i < 110; i++) raw.push({ id: 'n' + i, text: 't' + i, at: 1000 + i, sent: i % 2 === 0 });
  // 55 sent (even), 55 unsent (odd) -> make it 60 sent + 50 unsent
  for (let i = 1; i < 10; i += 2) raw[i].sent = true;   // 5 more sent -> 60 sent, 50 unsent
  const out = plain(C.normalizeFeedback(raw));
  assert.equal(out.length, 100);
  assert.equal(out.filter(n => !n.sent).length, 50);
  const sentAts = raw.filter(n => n.sent).map(n => n.at).sort((a, b) => b - a).slice(0, 50);
  assert.deepEqual(out.filter(n => n.sent).map(n => n.at).sort((a, b) => b - a), sentAts);
  const ats = out.map(n => n.at); assert.deepEqual(ats, [...ats].sort((a, b) => a - b));
});
test('normalizeFeedback: 105 unsent keeps the newest 100 unsent', () => {
  const raw = [];
  for (let i = 0; i < 105; i++) raw.push({ id: 'u' + i, text: 't', at: 1000 + i });
  raw.push({ id: 's', text: 't', at: 99999, sent: true });
  const out = plain(C.normalizeFeedback(raw));
  assert.equal(out.length, 100);
  assert.ok(out.every(n => !n.sent));
  assert.deepEqual(out.map(n => n.id), raw.slice(5, 105).map(n => n.id));
});
test('normalizeFeedback: missing id gets the same stable id on every load', () => {
  const raw = [{ text: 'a', at: 5 }, { id: '', text: 'b', at: 5 }];
  const a = plain(C.normalizeFeedback(raw)), b = plain(C.normalizeFeedback(raw));
  assert.deepEqual(a.map(n => n.id), b.map(n => n.id));
  assert.notEqual(a[0].id, a[1].id);
});
