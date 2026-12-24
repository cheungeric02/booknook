// Kindle highlights → notes (2.9): the rules in Core, and the page's own functions with a made-up library and store.
// Every title, name and quote here is made up.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadCore } = require('./load-core');
const C = loadCore();

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));   // vm objects have foreign prototypes
const NB = '\u00a0';
const it = (text, position, o) => Object.assign({ color: '', unit: 'location', position: position === undefined ? null : position, text: text, comment: '' }, o || {});
const SAMPLE = 'Aqua highlight | Location: 83Options\nTamsin Vane\nNote:who is this?!\nYellow highlight | Location: 1,076Options\n'
  + 'Some doors only open for people who have stopped knocking.\nPink highlight | Page: 212Options\n';
const DOOR = 'Some doors only open for people who have stopped knocking.';

// ---- Core.kindleNotes ----
test('kindleNotes: the copied page, with her note and one that had no text', () => {
  assert.deepEqual(plain(C.kindleNotes(SAMPLE)), { items: [it('Tamsin Vane', 83, { color: 'aqua', comment: 'who is this?!' }), it(DOOR, 1076, { color: 'yellow' })], empty: 1, before: [] });
});
test('kindleNotes: every way "Options" and spaces come', () => {
  ['Blue highlight | Location: 1,076Options', 'Blue highlight | Location: 1,076 Options', 'Blue highlight | Location: 1,076\nOptions', 'Blue highlight | Location: 1,076',
    'Blue highlight | Location: 1,076\n\n  Options \n', 'blue HIGHLIGHT|Location:1,076options', `\t Blue${NB}highlight${NB} |${NB}Location:${NB}${NB}1,076${NB}Options ${NB}`].forEach((h) => {
    assert.deepEqual(plain(C.kindleNotes(h + '\nThe lamp was out.').items), [it('The lamp was out.', 1076, { color: 'blue' })], h);
  });
  assert.equal(C.kindleNotes('Blue highlight | Page: 4Options\nOptions\nwere few.').items[0].text, 'Options\nwere few.', 'a word of the book');
});
test('kindleNotes: colours, pages, and an unknown colour word', () => {
  const got = ['Yellow', 'BLUE', 'pink', 'Orange', 'aqua', 'Mauve'].map((c) => C.kindleNotes(c + ' highlight | Page: 12Options\nMoss').items[0]);
  assert.deepEqual(got.map((x) => [x.color, x.unit, x.position]), [['yellow', 'page', 12], ['blue', 'page', 12], ['pink', 'page', 12], ['orange', 'page', 12], ['aqua', 'page', 12], ['', 'page', 12]]);
  assert.deepEqual(plain(C.kindleNotes('Pink highlight | Page: xiiOptions\nA preface.').items), [it('A preface.', null, { color: 'pink', unit: 'page' })]);
});
test('kindleNotes: paragraphs, notes over several lines, CRLF, tabs and blank lines', () => {
  const p = C.kindleNotes('Pink highlight | Location: 5Options\r\n\r\nFirst\tpart.\r\n\r\n  Second part.\r\nNote:one\r\n\r\ntwo\r\nNote: three\r\n\r\nBlue highlight | Location: 6Options\r\nNext');
  assert.deepEqual(plain(p.items), [it('First part.\nSecond part.', 5, { color: 'pink', comment: 'one\ntwo\nNote: three' }), it('Next', 6, { color: 'blue' })]);
  assert.equal(C.kindleNotes('Pink highlight | Location: 5Options\nText\nNote:\nmine').items[0].comment, 'mine');
  assert.equal(C.kindleNotes('Pink highlight | Location: 5Options\nText\nNote:').items[0].comment, '');
});
test('kindleNotes: "Note:" is hers only after highlight text; a note on its own is an item', () => {
  assert.deepEqual(plain(C.kindleNotes('Blue highlight | Page: 9Options\nNote: the bell rings twice.').items), [it('Note: the bell rings twice.', 9, { color: 'blue', unit: 'page' })]);
  assert.deepEqual(plain(C.kindleNotes('Note | Location: 40Options\nlook this up\nlater\nBlue highlight | Location: 41\nMoss').items), [it('', 40, { comment: 'look this up\nlater' }), it('Moss', 41, { color: 'blue' })]);
  assert.equal(C.kindleNotes('Note | Location: 40Options\nNote:look this up').items[0].comment, 'look this up');
  assert.equal(C.kindleNotes('Note | Location: 40Options').empty, 1);
});
test('kindleNotes: repeats count once; the same place or the same words elsewhere are their own highlights', () => {
  const h = (n, t) => 'Aqua highlight | Location: ' + n + 'Options\n' + t + '\n';
  assert.deepEqual(plain(C.kindleNotes(h(7, 'Moss') + h(7, 'Fern') + h(9, 'Moss') + h(7, 'Moss')).items.map((x) => [x.position, x.text])), [[7, 'Moss'], [7, 'Fern'], [9, 'Moss']]);
  assert.equal(C.kindleNotes('Note | Page: 3\none\nNote | Page: 3\ntwo\nNote | Page: 3\none').items.length, 2);
  assert.equal(C.kindleNotes('Aqua highlight | Page: 7\nMoss\nAqua highlight | Location: 7\nMoss').items.length, 2, 'another unit');
});
test('kindleNotes: the footer and all after it go', () => {
  ['Conditions of Use', 'Privacy Notice', '© 1996-2026, Amazon.com, Inc. or its affiliates', 'Conditions of UsePrivacy Notice© 1996-2026, Amazon.com, Inc. or its affiliates', 'Conditions of Use Something New Privacy Notice'].forEach((f) => {
    assert.deepEqual(plain(C.kindleNotes('Aqua highlight | Page: 7\nMoss\n' + f + '\nmore\nBlue highlight | Page: 8\nFern').items.map((x) => x.text)), ['Moss'], f);
  });
  assert.equal(C.kindleNotes('Aqua highlight | Page: 7\nConditions of use were harsh.\nPrivacy Notices hung there.').items[0].text, 'Conditions of use were harsh.\nPrivacy Notices hung there.');
});
test('kindleNotes: what stands above the first header; no headers is nothing', () => {
  assert.deepEqual(plain(C.kindleNotes('The Moth Queen\n\n Rowan  Ash \nAqua highlight | Page: 7\nMoss').before), ['The Moth Queen', '', 'Rowan Ash']);
  ['', 'a shopping list\nmilk', 'She put a highlight | on the page', 'Note: nothing', null, undefined, 5, {}].forEach((t) => assert.deepEqual(plain(C.kindleNotes(t)), { items: [], empty: 0, before: [] }));
});
test('kindleNotes: at most 5000 highlights and 2 MB, never half a highlight', () => {
  const many = Array.from({ length: 5010 }, (_, i) => 'Aqua highlight | Location: ' + (i + 1) + 'Options\nWord ' + i).join('\n');
  assert.equal(C.kindleNotes(many).items.length, 5000);
  const big = C.kindleNotes('Aqua highlight | Page: 1\nMoss\nAqua highlight | Page: 2\n' + 'fern '.repeat(500000));
  assert.deepEqual(plain(big.items.map((x) => x.text)), ['Moss']);
});

// ---- Core.kindleNotesPlan ----
const note = (id, bookId, text, position, o) => C.normalizeNote(Object.assign({ id: id, bookId: bookId, type: 'quote', text: text, position: position === undefined ? null : position, unit: 'location', source: 'kindle', createdAt: 1 }, o || {}));
const planned = (notes, items) => { const p = C.kindleNotesPlan(notes, 'b1', items); return [plain(p.add.map((x) => x.text || x.comment)), p.had]; };
test('kindleNotesPlan: the same words at the same place are already there', () => {
  assert.deepEqual(planned([note('n1', 'b1', 'Moss', 7)], [it('Moss', 7), it('Moss', 9), it('Fern', 7)]), [['Moss', 'Fern'], 1]);
  assert.deepEqual(planned([note('n1', 'b2', 'Moss', 7)], [it('Moss', 7)]), [['Moss'], 0], 'another book');
  assert.deepEqual(planned([note('n1', 'b1', ' “SOME doors   only open,” ', 7)], [it('Some doors only open.', 7), it('"some doors only open"', 7)]), [[], 2]);
  assert.deepEqual(planned([note('n1', 'b1', 'Moss, fern', 7)], [it('Moss fern', 7)]), [['Moss fern'], 0], 'punctuation inside counts');
  assert.deepEqual(planned([note('n1', 'b1', '???', 7)], [it('!!!', 7), it('???', 7)]), [['!!!'], 1]);
});
test('kindleNotesPlan: no place, or another unit: the words decide', () => {
  assert.deepEqual(planned([note('n1', 'b1', 'Moss')], [it('Moss', 7), it('Moss', 900)]), [[], 2]);
  assert.deepEqual(planned([note('n1', 'b1', 'Moss', 7, { unit: 'page' })], [it('Moss', 900)]), [[], 1]);
  assert.deepEqual(planned([note('n1', 'b1', 'Moss', 7)], [it('Moss')]), [[], 1]);
});
test('kindleNotesPlan: her own note without a highlight is compared by its words; junk is fine', () => {
  const own = it('', 40, { comment: 'look this up' });
  assert.deepEqual(planned([C.kindleNoteDoc(own, 'b1', 'n1', 1)], [own, it('', 41, { comment: 'look this up' })]), [['look this up'], 1]);
  assert.deepEqual(plain(C.kindleNotesPlan(null, 'b1', null)), { add: [], had: 0 });
  const items = [it('Moss', 1)];
  assert.equal(C.kindleNotesPlan([], 'b1', items).add[0], items[0], 'the item itself');
});

// ---- Core.kindleNotesBook, kindleNotesOn ----
const LIB = [{ id: 'b1', title: 'The Moth Queen (Moths Book 1)' }, { id: 'b2', title: 'Ember Tide' }, { id: 'b3', title: 'Nine Winters' }, { id: 'b4', title: 'Nine  winters!' }];
test('kindleNotesBook: the book that has at least 2, and half, of them', () => {
  const items = [it('Moss', 1), it('Fern', 2), it('Rain', 3), it('Snow', 4)], on = (n) => C.kindleNotesBook(LIB, n, { items: items, before: [] });
  assert.equal(on([note('1', 'b2', 'Moss', 1), note('2', 'b2', 'Fern', 2)]), 'b2');
  assert.equal(on([note('1', 'b2', 'Moss', 1)]), '');
  assert.equal(on([note('1', 'b2', 'Moss', 1), note('2', 'b3', 'Fern', 2)]), '', 'spread over two books');
  assert.equal(on([note('1', 'gone', 'Moss', 1), note('2', 'gone', 'Fern', 2)]), '', 'not in the library');
  assert.equal(C.kindleNotesBook(LIB, [note('1', 'b2', 'Moss', 1), note('2', 'b2', 'Fern', 2)], { items: items.concat(it('Hail', 5)), before: [] }), '', 'under half');
  assert.equal(C.kindleNotesBook(LIB, [note('1', 'b2', 'Moss', 1)], { items: [it('Moss', 1)], before: [] }), '', 'one is not enough');
  const both = [note('1', 'b2', 'Moss', 1), note('2', 'b2', 'Fern', 2), note('3', 'b2', 'Rain', 3), note('4', 'b1', 'Moss', 1), note('5', 'b1', 'Fern', 2)];
  assert.equal(on(both), 'b2', 'the most');
  assert.equal(C.kindleNotesOn(LIB, both, items, 'b2'), 'b1');
  assert.equal(C.kindleNotesOn(LIB, both.slice(0, 3), items, 'b2'), '');
});
test('kindleNotesBook: else the nearest exact title above the highlights, never a guess', () => {
  const on = (...before) => C.kindleNotesBook(LIB, [], { items: [it('Moss', 1)], before: before });
  assert.equal(on('Ember Tide', '', 'The Moth Queen', '', 'Rowan Ash'), 'b1');
  assert.equal(on('the moth queen (Kindle Edition)'), 'b1');
  assert.equal(on('Ember Tide', 'Nine Winters'), 'b2', 'two books have that title: the next line up');
  assert.equal(on('Ember Tides'), ''); assert.equal(on('Ember'), ''); assert.equal(on('Ember Tide by Rowan Ash'), ''); assert.equal(on('', '!!'), '');
  const twelve = Array.from({ length: 12 }, (_, i) => 'line ' + i);
  assert.equal(on('Ember Tide', '', ...twelve.slice(1)), 'b2', 'blank lines don\'t count');
  assert.equal(on('Ember Tide', ...twelve), '');
  assert.equal(C.kindleNotesBook(null, null, null), '');
});

// ---- the note ----
test('kindleNoteDoc: a quote with her comment, or a thought', () => {
  const d = C.kindleNoteDoc(it('Moss', 83, { color: 'aqua', comment: 'who?' }), 'b1', 'n9', 5000);
  assert.deepEqual(plain(d), { id: 'n9', bookId: 'b1', type: 'quote', text: 'Moss', createdAt: 5000, editedAt: 0, position: 83, unit: 'location', tags: [], photo: '', source: 'kindle', color: 'aqua', comment: 'who?' });
  const t = C.kindleNoteDoc(it('', 4, { unit: 'page', comment: 'look this up' }), 'b1', 'n8', 1);
  assert.deepEqual([t.type, t.text, t.comment, t.unit, t.position], ['note', 'look this up', '', 'page', 4]);
});
test('colour and comment: only known colours, and both survive an edit, the store, a backup and a restore', () => {
  assert.deepEqual([C.normalizeNote({ color: 'red' }).color, C.normalizeNote({ color: 'pink' }).color, C.normalizeNote({}).color, C.normalizeNote({ comment: 5 }).comment], ['', 'pink', '', '']);
  const n = C.kindleNoteDoc(it('Moss', 83, { color: 'aqua', comment: 'who?' }), 'b1', 'n9', 5000);
  const e = C.editNote(n, { type: 'quote', text: 'Mosses', tags: ['green'] }, 9000);
  assert.deepEqual([e.text, e.color, e.comment, e.source, e.editedAt], ['Mosses', 'aqua', 'who?', 'kindle', 9000]);
  assert.equal(C.editNote(n, { comment: '  her ' }, 1).comment, 'her');
  assert.equal(C.editNote(n, { color: 'pink' }, 1).color, 'aqua');
  const back = C.importJSON(C.exportJSON({ books: [], notes: [n] }, 1));
  assert.deepEqual(plain(back.notes), [plain(n)]);
  const b = C.makeBackup('2026-12-24-pre-restore-120000', { notes: [n] }, 1, undefined, 'highlights');
  assert.deepEqual(plain(C.importJSON(C.joinBackup(b.head, b.parts.map((p) => p.doc))).notes), [plain(n)]);
  assert.equal(b.head.why, 'highlights');
  assert.equal(C.backupNote('2026-12-24-pre-restore-120000', 'highlights'), ' · before adding highlights at 12:00:00');
  const normDoc = vm.runInNewContext('(' + uiFn('storeNormDoc') + ')', { Core: C, storeIsObj: (o) => !!o && typeof o === 'object' });
  assert.deepEqual(plain(normDoc('notes', 'n9', n)), plain(n));
  assert.equal(C.exportCSV('notes', { notes: [n] }), 'id,bookId,type,text,createdAt,position,tags,color,comment\r\nn9,b1,quote,Moss,1970-01-01T00:00:05.000Z,83,,aqua,who?');
});

// ---- order, search, Home, statistics ----
test('sortNotes: by unit first, then place; a paste keeps its page order both ways', () => {
  const n = (id, unit, position, t) => C.normalizeNote({ id: id, unit: unit, position: position, createdAt: t || 1 });
  const ids = (l, by) => plain(C.sortNotes(l, by).map((x) => x.id));
  assert.deepEqual(ids([n('l5', 'location', 5), n('none', 'page', null), n('p90', 'page', 90), n('c1', 'percent', 1), n('p3', 'page', 3), n('l2', 'location', 2)], 'position'), ['p3', 'p90', 'c1', 'l2', 'l5', 'none']);
  const paste = C.kindleNotes('Aqua highlight | Page: 7\nMoss\nAqua highlight | Page: 7\nFern\nAqua highlight | Page: 8\nRain').items.map((x, i) => C.kindleNoteDoc(x, 'b1', 'z' + (9 - i), 1000 - i));
  ['position', 'date'].forEach((by) => assert.deepEqual(plain(C.sortNotes(paste, by).map((x) => x.text)), ['Moss', 'Fern', 'Rain'], by));
});
test('searchNotes finds her comment too', () => {
  const l = [note('1', 'b1', 'Moss', 1, { comment: 'Who IS this?' }), note('2', 'b1', 'Fern', 1)];
  assert.deepEqual(plain(C.searchNotes(l, {}, 'who is').map((n) => n.id)), ['1']);
});
test('dailyHighlights leaves out Kindle scraps of under 6 words, and only those', () => {
  const at = Date.UTC(2026, 11, 1, 12), n = (id, text, source) => C.normalizeNote({ id: id, text: text, source: source, createdAt: at });
  const l = [n('short', 'Tamsin Vane of the north', 'kindle'), n('dash', 'Moss — fern — rain — snow', 'kindle'), n('six', 'The lamp was out at last', 'kindle'), n('own', 'Moss', 'app')];
  assert.deepEqual(plain(C.dailyHighlights(l, '2026-12-10', 9).map((x) => x.id).sort()), ['own', 'six']);
});
test('highlights added today change no streak, day, statistic or year', () => {
  const now = Date.UTC(2026, 11, 24, 12), T = (d) => Date.UTC(2026, 11, d, 12);
  const books = [C.normalizeBook({ id: 'b1', title: 'Ember Tide', status: 'reading', pageCount: 200, lastReadAt: T(20) })];
  const sessions = [C.normalizeSession({ id: 's1', bookId: 'b1', start: T(20), end: T(20) + 6e5, durationMs: 6e5, toPos: 10 })];
  const mine = [note('own', 'b1', 'Moss', 1, { source: 'app', createdAt: T(20) })], more = mine.concat(note('k1', 'b1', DOOR, 5, { createdAt: now }), note('k2', 'b1', 'Fern', 6, { createdAt: now }));
  assert.deepEqual(plain(C.yearInBooks(books, sessions, more, {}, 2026)), plain(C.yearInBooks(books, sessions, mine, {}, 2026)));
  assert.equal(C.yearInBooks(books, sessions, more, {}, 2026).notes, 1);
  // Nothing else in Core that counts days, streaks or reading is given the notes at all.
  ['streak', 'readDays', 'stats', 'heroBook', 'filterBooks', 'comingSoon'].forEach((f) => assert.ok(!/notes/i.test(C[f].toString()), f));
  assert.match(uiFn('openDaySheet'), /S\.notes\.filter\(function \(n\) \{ return n\.source !== 'kindle' && /);
  const users = [...html.matchAll(/^(?:async )?function (\w+)\([\s\S]*?^\}/gm)].filter((m) => /S\.notes/.test(m[0]) && /^(?:cal|stat|streak|week|homeWeek|homeTiles|liveToday)/.test(m[1])).map((m) => m[1]);
  assert.deepEqual(users, [], 'no calendar, streak or stats function reads the notes');
});

// ---- the page's own functions ----
function uiFn(name) {   // one top-level function: a one-liner, or up to the first `}` at column 0
  const m = html.match(new RegExp('\\n(?:async )?function ' + name + '\\('));
  assert.ok(m, 'found function ' + name);
  const line = html.slice(m.index + 1, html.indexOf('\n', m.index + 1));
  if (/\}\s*(?:\/\/.*)?$/.test(line)) return line + '\n';
  return html.slice(m.index + 1, html.indexOf('\n}\n', m.index) + 2) + '\n';
}
const FROM = html.indexOf('// ---- Kindle highlights (2.9): copied'), TO = html.indexOf('// ---- Settings → Tags (1.3): rename');
const N1 = html.indexOf('// NOTE is the open note sheet\'s draft'), N2 = html.indexOf('// Photo: drawn at shrinkTarget'), A1 = html.indexOf("Object.assign(ACTIONS, {\n  'note-add'"), A2 = html.indexOf('// ---- Reading timer ----');
assert.ok(FROM > 0 && TO > FROM && N1 > 0 && N2 > N1 && A1 > N2 && A2 > A1);
const top = (s) => s.replace(/^(?:const|let) /gm, 'var ');
const HELPERS = ['esc', 'nounCount', 'runPool', 'bookRowHtml', 'liveState', 'hasProp', 'lower', 'splitList', 'busyAttr', 'isBusy', 'backHeader', 'coverEl', 'hashStr', 'titleOf', 'fin', 'fmtNum', 'fmtDate',
  'clockTime', 'posShort', 'kinBtn', 'kinHead', 'kinBy', 'kinFocusNext', 'kinFocusKeep', 'kinFocusBack', 'homeHighlights', 'setDraft'].map(uiFn).join('');
const BOOKS = [{ id: 'b1', title: 'The Moth Queen', authors: ['Rowan Ash'], formats: ['kindle'], lastReadAt: 50 }, { id: 'b2', title: 'Ember Tide', authors: ['Odile Venn'], formats: ['paperback'], lastReadAt: 90 },
  { id: 'b3', title: 'Nine Winters', authors: ['Hal Brandt'], formats: ['kindle'], lastReadAt: 70 }];
const PASTE = 'Aqua highlight | Location: 83Options\nTamsin Vane\nNote:who is this?!\nYellow highlight | Location: 1,076Options\n' + DOOR
  + '\nAqua highlight | Location: 1,200Options\nThe lamp was out.\nNote | Location: 1,300Options\nlook this up\n';
const flush = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)); };

// o: books, notes, backup (answer), onBackup, refuse(doc), onSet, clip (clipboard text; null = refused)
function page(o) {
  o = o || {};
  const t = { log: [], toasts: [], sheets: [], logged: [], gone: [], routes: [], confirm: true, now: Date.UTC(2026, 11, 24, 12), scrolls: 0 };
  const disk = {};
  (o.notes || []).forEach((n) => { disk[n.id] = C.normalizeNote(n); });
  const S = { user: { uid: 'u1' }, books: [], sessions: [], opens: [], notes: [], booksById: {}, settings: C.normalizeSettings({}) };
  const show = () => { S.notes = Object.keys(disk).map((id) => disk[id]); };
  t.library = (list) => { S.books = list.map(C.normalizeBook); S.booksById = {}; S.books.forEach((b) => { S.booksById[b.id] = b; }); };
  t.library(o.books || BOOKS); show();
  const els = {};
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(t.now); } static now() { return t.now; } }
  const ctx = {
    Core: C, S: S, HIL: null, KIN_FOCUS: '', SCREENS: {}, AFTER_RENDER: {}, ACTIONS: {}, TITLES: { highlights: 'Kindle highlights', notes: 'All notes' }, UNIT_WORD: { page: 'Page', percent: 'Percent', location: 'Location' },
    route: { name: 'highlights' }, allLoaded: true, renderEvery: 0, goPart: '', busy: new Set(), CLOTH: [['#111', '#222']], CSS: { escape: (x) => x }, Date: FakeDate,
    console: { error: (...a) => t.logged.push(a), warn: () => {}, log: () => {} }, setTimeout: (f, ms) => setTimeout(f, Math.min(ms || 0, 1)), clearTimeout,
    navigator: { clipboard: { readText: () => (o.clip === null ? Promise.reject(new Error('no')) : Promise.resolve(o.clip === undefined ? PASTE : o.clip)) } }, window: { scrollTo: () => { t.scrolls++; } },
    document: { activeElement: null, body: {}, getElementById: (id) => els[id] || null, querySelectorAll: () => [] },
    $: () => ({ contains: () => false, querySelector: () => null }), icon: () => '', feedbackBtn: () => '', haptic: () => {}, focusSheetField: () => {}, readPos: (v) => Number(v), holdFocus: () => {},
    toast: (m) => { t.toasts.push(m); }, sheet: (h) => { t.sheet = h; }, sheetOpen: () => !!t.sheet, closeSheet: () => { t.sheet = ''; }, confirmSheet: async (m) => { t.asked = m; if (o.onAsk) o.onAsk(t); return t.confirm; },
    render: () => { t.draws = (t.draws || 0) + 1; }, requestRender: () => {}, renderKeep: () => {}, go: (r) => { t.routes.push(r); ctx.route = r; },
    holdLibrary: async (fn) => { t.log.push('hold'); return fn(); },
    backupFirst: async (why) => { t.log.push('backup ' + why); if (o.onBackup) await o.onBackup(t); return o.backup === undefined ? true : typeof o.backup === 'function' ? o.backup() : o.backup; },
    Store: {
      set: async (col, id, d) => {
        t.log.push('set ' + col + ' ' + id);
        if (o.onSet) await o.onSet(t, id, d);
        if (o.refuse && o.refuse(d)) throw new Error('Not saved');
        assert.equal(col, 'notes'); if (!t.mayEdit) assert.ok(!disk[id], 'never an existing note'); disk[id] = C.normalizeNote(d); show();
      },
      update: () => { throw new Error('an existing note must never be written'); },
      remove: async (col, id) => { assert.equal(col, 'notes'); if (o.keep && o.keep(disk[id])) throw new Error('Not removed'); t.gone.push(id); delete disk[id]; show(); }
    }
  };
  vm.runInNewContext(HELPERS + top(html.slice(N1, N2)) + top(html.slice(A1, A2).replace(/const wideMQ[\s\S]*$/, '')) + top(html.slice(FROM, TO)), ctx, { filename: 'index.html#highlights' });
  t.ctx = ctx; t.S = S; t.disk = disk; t.els = els; t.show = show;
  t.html = () => { const h = ctx.SCREENS.highlights(); ctx.AFTER_RENDER.highlights(); return h; };
  t.act = (name, attrs) => ctx.ACTIONS[name]({ getAttribute: (k) => (attrs || {})[k] === undefined ? null : attrs[k] });
  t.paste = (text, book) => { t.act('hil-open', book ? { 'data-id': book } : {}); t.html(); ctx.hilTake(ctx.HIL, text === undefined ? PASTE : text); return ctx.HIL; };
  t.saved = () => t.log.filter((l) => /^set /.test(l));
  t.backups = () => t.log.filter((l) => /^backup /.test(l)).length;
  t.texts = () => Object.values(disk).map((n) => n.text).sort();
  return t;
}

// ---- pasting ----
test('the paste step: three steps, the link, Paste and the box', () => {
  const t = page(), h = t.html();
  assert.ok(h.includes('<li>Open <a href="https://read.amazon.com/notebook" target="_blank" rel="noopener noreferrer" data-focus-key="hil-link">your Kindle notebook</a> in your browser and tap a book.</li>'
    + '<li>Scroll to the end so every highlight loads, then press and hold on one, tap Select all, and Copy.</li><li>Come back here and paste.</li>'), h);
  assert.ok(h.includes('>Paste</button>') && h.includes('placeholder="Or press and hold here, then Paste"') && h.includes('One book at a time, because that\'s how Amazon shows them.'));
  assert.ok(!h.includes('For <b>') && /<h1>Kindle highlights<\/h1>/.test(h));
  t.act('hil-open', { 'data-id': 'b1' });
  assert.ok(t.html().includes('For <b>The Moth Queen</b>'));
});
test('Paste reads the clipboard; refused, empty and late answers do nothing', async () => {
  let t = page(); t.html(); t.act('hil-paste'); await flush();
  assert.equal(t.ctx.HIL.phase, 'book');
  for (const clip of [null, '']) {
    t = page({ clip: clip }); t.html(); t.act('hil-paste'); await flush();
    assert.deepEqual([t.ctx.HIL.phase, t.toasts], ['paste', ['Paste didn\'t work — long-press the box to paste']]);
  }
  t = page(); t.html(); t.act('hil-paste'); t.ctx.dropHighlights(); await flush();
  assert.equal(t.ctx.HIL, null);
  t = page(); t.html(); t.act('hil-paste'); t.act('hil-open', { 'data-id': 'b1' }); await flush();
  assert.equal(t.ctx.HIL.phase, 'paste', 'another start: the late answer is not its');
});
test('the box: a paste goes on at once, typed text with a button, and nothing found stays', () => {
  const t = page(); t.html();
  const use = t.els['hil-use'] = { hidden: true };
  t.ctx.setDraft('hil.text', 'milk'); assert.equal(use.hidden, false);
  assert.ok(t.html().includes('>milk</textarea>'), 'typing survives a redraw');
  t.act('hil-use');
  assert.ok(t.html().includes('Couldn&#39;t find any highlights in that. On the notebook page, open a book, select everything and copy it.'));
  assert.equal(t.ctx.HIL.phase, 'paste');
  t.ctx.setDraft('hil.text', 'milk' + PASTE);
  assert.equal(t.ctx.HIL.phase, 'book', 'a phone keyboard types its paste all at once');
  assert.match(html, /document\.addEventListener\('paste', function \(e\) \{\n  const t = e\.target, text = t && t\.id === 'hil-box'[\s\S]{0,160}e\.preventDefault\(\);\n  hilTake\(HIL, text\);/);
  const u = page(); u.html(); u.ctx.hilTake(u.ctx.HIL, 'Aqua highlight | Page: 1Options\nAqua highlight | Page: 2Options');
  assert.ok(u.html().includes('2 had no text, so Amazon may be limiting this book.'));
  u.ctx.allLoaded = false; u.ctx.hilTake(u.ctx.HIL, PASTE);
  assert.deepEqual([u.ctx.HIL.phase, u.ctx.HIL.msg], ['paste', 'Your library is still loading. Try again in a moment.']);
});

// ---- which book ----
test('Which book: the first highlight, a search box, Kindle books first, the last read first', () => {
  const t = page(); t.paste();
  const h = t.html(), order = (x) => [...x.matchAll(/data-act="hil-pick" data-id="(\w+)"/g)].map((m) => m[1]);
  assert.ok(h.includes('Found 4 highlights. Which book are they from?') && h.includes('<p class="hil-first mk-aqua">Tamsin Vane</p>') && h.includes('Not here? Add the book first'), h);
  assert.ok(h.indexOf('hil-first') < h.indexOf('id="hil-q"') && h.indexOf('id="hil-q"') < h.indexOf('id="hil-books"'));
  assert.match(h, /<\/div><\/div><div id="hil-books"/, 'the books come right under the search box');
  assert.match(html, /\.hil-first\{[^}]*-webkit-line-clamp:2/);
  assert.deepEqual(order(h), ['b3', 'b1', 'b2']);
  t.els['hil-books'] = {};
  t.ctx.setDraft('hil.q', 'ember');
  assert.deepEqual(order(t.els['hil-books'].innerHTML), ['b2']);
  assert.ok(t.html().includes('value="ember"'));
  t.library(Array.from({ length: 12 }, (_, i) => ({ id: 'k' + i, title: 'Book ' + i, formats: ['kindle'] })));
  t.ctx.setDraft('hil.q', ''); assert.equal(order(t.html()).length, 8);
  t.ctx.setDraft('hil.q', 'book'); assert.equal(order(t.html()).length, 12);
});
test('a book found by title or by notes she has is chosen; Wrong book? goes back', () => {
  const t = page(); t.paste('Ember Tide\nOdile Venn\n' + PASTE);
  let h = t.html();
  assert.ok(h.includes('<strong>Ember Tide</strong>') && h.includes('Odile Venn') && h.includes('Wrong book?'));
  t.act('hil-wrong'); assert.ok(t.html().includes('Which book are they from?'));
  t.act('hil-pick', { 'data-id': 'b1' }); h = t.html();
  assert.ok(h.includes('<strong>The Moth Queen</strong>') && h.includes('<span class="hil-big">4</span> <span>new highlights</span>'), h);
  const u = page({ notes: [note('n1', 'b3', 'Tamsin Vane', 83), note('n2', 'b3', DOOR, 1076)] }); u.paste();
  assert.ok(u.html().includes('<strong>Nine Winters</strong>'));
});
test('Add the book first: the paste waits, and the new book comes first', () => {
  const t = page(); const hil = t.paste();
  t.act('hil-add-book');
  assert.deepEqual(plain(t.routes.pop()), { name: 'add' });
  t.library(BOOKS.concat({ id: 'new', title: 'Glass Moon Rising', formats: ['paperback'], createdAt: t.now + 5 }));
  t.ctx.route = { name: 'highlights' };
  const h = t.html();
  assert.equal(t.ctx.HIL, hil); assert.equal(hil.items.length, 4);
  assert.ok(h.indexOf('data-id="new"') > 0 && h.indexOf('data-id="new"') < h.indexOf('data-id="b3"'));
  t.act('hil-pick', { 'data-id': 'new' }); assert.ok(t.html().includes('Glass Moon Rising'));
});

// ---- the summary ----
test('the summary: the number, her notes, the skipped, the empty ones and the tip', () => {
  const t = page({ notes: [note('n1', 'b1', 'The lamp was out', 1200)] }); t.paste(PASTE + 'Pink highlight | Location: 9Options\nBlue highlight | Location: 10Options\n', 'b1');
  const h = t.html();
  assert.ok(h.includes('<span class="hil-big">3</span>') && h.includes('<p class="sub">2 with your own note · 1 already in Book Nook, skipped</p>') && h.includes('2 had no text, so Amazon may be limiting this book'), h);
  assert.ok(h.includes('<p class="sub">Fewer than Amazon shows? Scroll to the end there and copy again. Only the missing ones are added.</p>'));
  assert.ok(h.includes('>Add 3 highlights</button>') && h.includes('>Show them</button>') && !h.includes('hil-list"><ul'));
  t.act('hil-list');
  const l = t.html();
  assert.ok(l.includes('<li class="note q mk-aqua">') && l.includes('Tamsin Vane</p><span class="note-mine"><span class="vh">Your note: </span>who is this?!</span><span class="sub note-meta">loc. 83 · Aqua</span>') && l.includes('>Hide them</button>'), l);
  assert.ok(l.includes('<li class="note t">') && !l.includes('The lamp was out'));
});
test('colour chips: only with more than one colour; one off leaves those out of the number, the button and the adding', async () => {
  const t = page(); t.paste(undefined, 'b1');
  let h = t.html();
  assert.ok(h.includes('</span>Yellow 1</button>') && h.includes('</span>Aqua 2</button>') && (h.match(/aria-pressed="true"/g) || []).length === 2, h);
  t.act('hil-color', { 'data-v': 'aqua' }); h = t.html();
  assert.ok(h.includes('<span class="hil-big">2</span>') && h.includes('Add 2 highlights') && /mk-aqua" data-act="hil-color" data-v="aqua" aria-pressed="false"/.test(h), h);
  t.act('hil-add'); await flush();
  assert.deepEqual(t.texts(), [DOOR, 'look this up'].sort());
  const u = page(); u.paste('Aqua highlight | Page: 1\nMoss\nAqua highlight | Page: 2\nFern', 'b1');
  assert.ok(!u.html().includes('hil-color'));
  const v = page(); v.paste('Aqua highlight | Page: 1\nMoss\nPink highlight | Page: 2\nFern', 'b1');
  v.act('hil-color', { 'data-v': 'aqua' }); v.act('hil-color', { 'data-v': 'pink' });
  assert.match(v.html(), /data-act="hil-add"[^>]* disabled>Nothing ticked/);
  v.act('hil-color', { 'data-v': 'pink' }); v.disk.n = note('n', 'b1', 'Fern', 2, { unit: 'page' }); v.show();
  assert.ok(v.html().includes('data-v="aqua" aria-pressed="false"'), 'the only colour left is off: it can still be turned on');
});
test('nothing new, and a warning when another book has them', () => {
  const all = C.kindleNotes(PASTE).items.map((x, i) => C.kindleNoteDoc(x, 'b1', 'n' + i, 1));
  const t = page({ notes: all }); t.paste();
  let h = t.html();
  assert.ok(h.includes('You already have all of these') && h.includes('>Paste another book</button>') && !h.includes('hil-add"'), h);
  t.act('hil-next'); assert.equal(t.ctx.HIL.phase, 'paste');
  t.paste(undefined, 'b2'); h = t.html();
  assert.ok(h.includes('Most of these are already on The Moth Queen.') && h.includes('Add 4 highlights'), h);
  t.act('hil-wrong'); t.act('hil-pick', { 'data-id': 'b1' }); assert.ok(!t.html().includes('Most of these'));
});

// ---- adding ----
test('Add: backup first, then new notes only, in page order', async () => {
  const old = note('n1', 'b1', 'The lamp was out', 1200, { comment: 'mine' }), t = page({ notes: [old] });
  t.paste(undefined, 'b1'); t.act('hil-add'); await flush();
  assert.deepEqual(t.log.slice(0, 2), ['hold', 'backup highlights']);
  assert.equal(t.saved().length, 3);
  assert.deepEqual(plain(t.disk.n1), plain(old));
  const mine = Object.values(t.disk).filter((n) => n.id !== 'n1');
  mine.forEach((n) => assert.deepEqual([n.bookId, n.source, n.editedAt], ['b1', 'kindle', 0]));
  assert.deepEqual(mine.map((n) => [n.text, t.now - n.createdAt]).sort((a, b) => a[1] - b[1]), [['Tamsin Vane', 0], [DOOR, 1], ['look this up', 3]]);
  const h = t.html();
  assert.ok(h.includes('3 highlights added') && h.includes('They\'re in the notes of The Moth Queen.') && h.includes('Paste the next book') && h.includes('See them') && h.includes('>Undo</button>') && !h.includes('Added so far'), h);
  t.act('hil-see');
  assert.deepEqual([plain(t.routes.pop()), t.ctx.goPart], [{ name: 'book', id: 'b1' }, 'book-notes']);
  assert.match(uiFn('showRoute'), /const part = goPart; goPart = '';[\s\S]*window\.scrollTo\(0, y\);\n    enterStagger\(\);\n    const el = part && document\.getElementById\(part\);\n    if \(el\) window\.scrollTo\(0, el\.offsetTop - 12\);/);
});
test('no backup: nothing is written, and Add tries again', async () => {
  let ok = false;
  const t = page({ backup: () => ok }); t.paste(undefined, 'b1');
  await t.ctx.addHighlights();
  assert.deepEqual(t.saved(), []);
  assert.ok(t.html().includes('Couldn&#39;t save a backup first, so nothing was added. Try again.') && t.html().includes('Add 4 highlights'));
  ok = true; await t.ctx.addHighlights();
  assert.deepEqual([t.saved().length, t.backups()], [4, 2]);
});
test('one backup covers an hour of books, for this account only', async () => {
  const t = page(), next = async (book, n) => { t.act('hil-next'); t.paste('Aqua highlight | Page: ' + n + '\nMoss ' + n, book); await t.ctx.addHighlights(); };
  t.html(); await next('b1', 1); await next('b2', 2);
  t.now += 59 * 60000; await next('b3', 3);
  assert.deepEqual([t.saved().length, t.backups()], [3, 1]);
  t.now += 60000; await next('b1', 4); assert.equal(t.backups(), 2, 'an hour later');
  t.ctx.dropHighlights(); t.S.user = { uid: 'u2' }; t.html(); await next('b1', 5); assert.equal(t.backups(), 3);
});
test('a failed one stays with a message, and a retry adds only it, once, with its place kept', async () => {
  let bad = true;
  const t = page({ refuse: (d) => bad && d.text === DOOR }); t.paste(undefined, 'b1');
  const id = t.ctx.HIL.items[1].id, at = t.now;
  await t.ctx.addHighlights();
  assert.ok(t.html().includes('Couldn&#39;t save 1 highlight. Tap Add to try again.') && t.html().includes('Add 1 highlight<'), t.html());
  bad = false; t.now += 5000; await t.ctx.addHighlights();
  assert.equal(Object.keys(t.disk).length, 4);
  assert.deepEqual([t.disk[id].text, t.disk[id].createdAt], [DOOR, at - 1]);
  assert.ok(t.html().includes('4 highlights added'));
});
test('double taps add once, and nothing else moves meanwhile', async () => {
  const t = page(); t.paste(undefined, 'b1');
  const hil = t.ctx.HIL, a = t.ctx.addHighlights(), b = t.ctx.addHighlights();
  assert.match(t.html(), /data-act="hil-add"[^>]* disabled/);
  t.act('hil-wrong'); t.act('hil-next'); t.act('hil-color', { 'data-v': 'aqua' }); t.act('hil-open', { 'data-id': 'b2' });
  assert.equal(t.ctx.HIL, hil); assert.equal(hil.phase, 'sum');
  await Promise.all([a, b]);
  assert.deepEqual([t.saved().length, t.backups()], [4, 1]);
});
test('the notes are looked at again after the backup', async () => {
  const t = page({ onBackup: (p) => { p.disk.other = note('other', 'b1', DOOR, 1076); p.show(); } }); t.paste(undefined, 'b1');
  await t.ctx.addHighlights();
  assert.equal(t.saved().length, 3);
  assert.equal(t.texts().filter((x) => x === DOOR).length, 1);
});
test('another account, a dropped screen, a library still loading or a deleted book is never written to', async () => {
  for (const f of [(p) => { p.S.user = { uid: 'u2' }; }, (p) => { p.ctx.dropHighlights(); }, (p) => { p.ctx.allLoaded = false; }, (p) => { p.library([]); }]) {
    const t = page({ onBackup: f }); t.paste(undefined, 'b1');
    await t.ctx.addHighlights();
    assert.deepEqual(t.saved(), []);
  }
  const u = page({ onSet: (p) => { p.S.user = { uid: 'u2' }; } }); u.paste(Array.from({ length: 30 }, (_, i) => 'Aqua highlight | Page: ' + (i + 1) + '\nMoss ' + i).join('\n'), 'b1');
  await u.ctx.addHighlights();
  assert.ok(u.saved().length <= 8, 'only the ones already under way');
  const t = page(); t.paste(undefined, 'b1'); t.ctx.allLoaded = false; await t.ctx.addHighlights();
  assert.deepEqual(t.log, []); assert.match(t.toasts[0], /still loading/);
});
test('another book after a part was saved: new ids, so the first book\'s notes are never written over', async () => {
  let bad = true;
  const t = page({ refuse: (d) => bad && d.text === DOOR }); t.paste(undefined, 'b1');
  await t.ctx.addHighlights(); bad = false;
  const first = plain(t.disk);
  t.act('hil-wrong'); t.act('hil-pick', { 'data-id': 'b2' }); await t.ctx.addHighlights();
  Object.keys(first).forEach((id) => assert.deepEqual(plain(t.disk[id]), first[id]));
  assert.equal(Object.values(t.disk).filter((n) => n.bookId === 'b2').length, 4);
});

// ---- undo ----
test('Undo: asks, then removes only what this step added and she hasn\'t edited', async () => {
  const t = page({ notes: [note('n1', 'b1', 'Snow', 5)] }); t.paste(undefined, 'b1'); await t.ctx.addHighlights();
  const added = t.ctx.HIL.added.slice();
  t.confirm = false; await t.act('hil-undo');
  assert.deepEqual([t.gone, t.ctx.HIL.phase], [[], 'done']);
  t.disk[added[0]] = C.editNote(t.disk[added[0]], { text: 'Tamsin Vane!' }, 9); t.show();
  t.confirm = true; await t.act('hil-undo');
  assert.match(t.asked, /3 highlights you just added to The Moth Queen/);
  assert.deepEqual(t.gone.slice().sort(), plain(added.slice(1)).sort());
  assert.deepEqual(t.texts(), ['Snow', 'Tamsin Vane!']);
  assert.ok(t.html().includes('Add 3 highlights'), 'back to the summary');
  await t.ctx.addHighlights();
  assert.ok(t.ctx.HIL.added.every((id) => added.indexOf(id) < 0), 'new ids');
});
test('Undo: one edited while it asks stays; a failed one can be tried again', async () => {
  let keep = true;
  const t = page({ onAsk: (p) => { const id = p.ctx.HIL.added[0]; p.disk[id] = C.editNote(p.disk[id], { tags: ['x'] }, 9); p.show(); }, keep: (n) => keep && n.text === DOOR });
  t.paste(undefined, 'b1'); await t.ctx.addHighlights(); await t.act('hil-undo');
  assert.ok(t.html().includes('Couldn&#39;t remove 1 highlight. Tap Undo to try again.'));
  assert.deepEqual(t.texts(), [DOOR, 'Tamsin Vane'].sort());
  keep = false; await t.act('hil-undo');
  assert.deepEqual(t.texts(), ['Tamsin Vane']);
});

// ---- the state ----
test('redraws, Back and tabs keep it; sign-out drops it; the two ways in', () => {
  const t = page(); const hil = t.paste();
  t.ctx.route = { name: 'home' }; t.act('hil-open');
  assert.equal(t.ctx.HIL, hil, 'on with the paste');
  t.act('hil-open', { 'data-id': 'b1' }); assert.deepEqual([t.ctx.HIL === hil, t.ctx.HIL.bookId, t.ctx.HIL.phase], [false, 'b1', 'paste']);
  const b = t.ctx.HIL; t.act('hil-open', { 'data-id': 'b1' }); assert.equal(t.ctx.HIL, b);
  t.act('hil-open'); assert.equal(t.ctx.HIL.bookId, '', 'from All notes: no book from last time');
  t.ctx.HIL.phase = 'done'; t.act('hil-open'); assert.equal(t.ctx.HIL.phase, 'paste');
  assert.match(uiFn('leaveLibrary'), /dropHighlights\(\);/);
  assert.match(html, /const ROUTES = \[[^\]]*'highlights'[^\]]*\]/);
  assert.match(html, /highlights: 'Kindle highlights'/);
  const block = html.slice(FROM, TO), acts = new Set([...block.matchAll(/(?:kinBtn\('|data-act="|data-enter=")(hil-[a-z-]+)/g)].map((m) => m[1]));
  assert.ok(acts.size >= 12);
  acts.forEach((a) => assert.equal(typeof t.ctx.ACTIONS[a], 'function', a));
});

// ---- showing notes ----
test('All notes and the book page: the way in, with zero notes too', () => {
  const t = page({ notes: [] });
  const all = t.ctx.SCREENS.notes();
  assert.ok(all.indexOf('data-act="hil-open"') > 0 && all.indexOf('data-act="hil-open"') < all.indexOf('No notes yet') && all.includes('Add Kindle highlights') && all.includes('Copy them from Amazon\'s notebook page'), all);
  assert.match(t.ctx.bookNotesCard(t.S.booksById.b1), /Add a note<\/button><button type="button" class="btn ghost small" data-act="hil-open" data-id="b1"[^>]*>From Kindle<\/button>/);
  assert.ok(!t.ctx.bookNotesCard(t.S.booksById.b2).includes('From Kindle'), 'not on a paperback');
});
test('a highlight shows its colour, place and her note, here and on Home; other notes are as before', () => {
  const at = Date.UTC(2026, 11, 24, 12), n = note('k', 'b1', DOOR, 1076, { color: 'aqua', comment: 'so true', createdAt: at }), t = page({ notes: [n] });
  const h = t.ctx.noteHtml(n, false);
  assert.ok(h.startsWith('<li class="note q mk-aqua">') && h.includes('<span class="note-mine"><span class="vh">Your note: </span>so true</span>'), h);
  assert.equal(t.ctx.noteMeta(n), 'Added ' + t.ctx.fmtDate(at) + ' · loc. 1,076 · Aqua');
  assert.match(t.ctx.noteMeta(C.normalizeNote({ createdAt: at })), /, 12:00/);
  assert.ok(!t.ctx.noteHtml(C.normalizeNote({ id: 'x', type: 'quote', text: 'Moss' }), false).includes('mk-'));
  const home = t.ctx.homeHighlights('2026-12-25');
  assert.ok(home.includes('<blockquote class="hl q mk-aqua">') && home.includes('so true'), home);
});
test('the edit sheet has "Your note" only when there is one, and saving keeps the colour', async () => {
  const t = page({ notes: [note('k', 'b1', DOOR, 1076, { color: 'aqua', comment: 'so true' }), note('p', 'b1', 'Moss', 1)] });
  t.act('note-edit', { 'data-id': 'p' }); assert.ok(!t.sheet.includes('Your note'));
  t.mayEdit = true; await t.act('note-save'); assert.equal(t.disk.p.comment, '');
  t.act('note-edit', { 'data-id': 'k' });
  assert.ok(t.sheet.includes('<span>Your note</span>') && t.sheet.includes('>so true</textarea>'));
  t.ctx.setDraft('note.comment', ' or not '); await t.act('note-save');
  assert.deepEqual([t.disk.k.comment, t.disk.k.color, t.disk.k.text], ['or not', 'aqua', DOOR]);
});
test('nothing pasted becomes HTML', () => {
  const evil = '<img src=x onerror=alert(1)>"\'', books = [{ id: 'b1', title: evil, authors: [evil], formats: ['kindle'] }, { id: 'b2', title: evil + '2', formats: ['kindle'] }];
  const text = 'Aqua highlight | Page: 1\n' + evil + '\nNote:' + evil + '\nPink highlight | Page: 2\n' + evil + ' two\nNote | Page: 3\n' + evil;
  const t = page({ books: books, notes: C.kindleNotes(text).items.map((x, i) => C.kindleNoteDoc(x, 'b2', 'n' + i, 1)) });
  let all = t.html();
  t.ctx.setDraft('hil.text', evil); all += t.html();
  t.act('hil-open', { 'data-id': 'b1' }); all += t.html();
  t.ctx.hilTake(t.ctx.HIL, text); t.act('hil-list'); all += t.html();
  t.act('hil-wrong'); t.ctx.setDraft('hil.q', evil); all += t.html();
  t.act('hil-pick', { 'data-id': 'b1' }); t.ctx.HIL.phase = 'done'; all += t.html() + t.ctx.SCREENS.notes() + t.ctx.homeHighlights('2027-01-01');
  assert.ok(!/<img src=x/.test(all)); assert.ok(all.includes('&lt;img src=x'));
});
test('each colour reads on both themes', () => {
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const block = (sel) => { const i = html.indexOf(sel); return html.slice(i, html.indexOf('\n}', i)); }, v = (b, k) => new RegExp('--' + k + ':(#[0-9a-f]{6})').exec(b)[1];
  [block('[data-theme=dark],.timer-screen'), block('[data-theme=light]{')].forEach((b) => ['yellow', 'blue', 'pink', 'orange', 'aqua'].forEach((c) => {
    ['surface', 'green-soft'].forEach((bg) => {
      const a = lum(v(b, 'hl-' + c)), s = lum(v(b, bg));
      assert.ok((Math.max(a, s) + 0.05) / (Math.min(a, s) + 0.05) >= 3, c + ' on ' + bg + ' ' + (Math.max(a, s) + 0.05) / (Math.min(a, s) + 0.05));
    });
    assert.ok(html.includes('.mk-' + c + '{--mark:var(--hl-' + c + ')}'));
  }));
});
test('2.9: the version and the patch note', () => {
  assert.match(html, /const APP_VERSION = 28;/);
  assert.match(html, /const PATCH_NOTES = \[\n  \{v:28, ver:'2\.9', date:'2026-12-24', title:'Kindle highlights', notes:\['Bring your Kindle highlights into Book Nook: copy a book\\'s highlights from Amazon\\'s notebook page and paste them in\.','Find it under All notes, or on a Kindle book\\'s page\. Colours and your own Kindle notes come along\.','Paste the same book again any time\. Only new highlights are added\.'\]\},/);
});
