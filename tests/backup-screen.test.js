// Settings → "From a Bookmory backup (.bookmory)": reading the file, the preview and the order of the writes.
// The page's own functions run here with a made-up file, reader, library and store. Every title, id and time is made up.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('node:zlib');
const { loadCore } = require('./load-core');
const C = loadCore();

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));   // vm objects have foreign prototypes
const MIN = 60000, MB = 1024 * 1024;
const at = (d, h, min) => new Date(2026, 4, d, h || 0, min || 0).getTime();   // May 2026, local time

const NOT_BACKUP = 'That doesn\'t look like a Bookmory backup. Pick the file ending in .bookmory.';
const OFFLINE = 'Book Nook needs the internet to open this file. Connect and try again.';
const DAMAGED = 'That file couldn\'t be read. Make a new backup in Bookmory and try again.';
const WAITING = 'Waiting until it\'s all saved…';
const PARTWAY = 'Import stopped partway. Run it again to finish — nothing gets added twice.';

// One top-level function of the page (async or not): a one-liner, or up to the first `}` at column 0.
function uiFn(name) {
  const m = html.match(new RegExp('\\n(?:async )?function ' + name + '\\('));
  assert.ok(m, 'found function ' + name);
  const line = html.slice(m.index + 1, html.indexOf('\n', m.index + 1));
  if (/\}\s*$/.test(line)) return line + '\n';
  return html.slice(m.index + 1, html.indexOf('\n}\n', m.index) + 2) + '\n';
}
function uiConst(name) {
  const m = html.match(new RegExp('\\nconst ' + name + ' = [\\s\\S]*?;(?:\\s*//.*)?\\n'));
  assert.ok(m, 'found const ' + name);
  return m[0].replace('const ', 'var ');
}

// ---- a hand-built ZIP ----
function zip(files) {   // files = [{name, data: Buffer, stored, usize}]
  const parts = [], dir = []; let pos = 0;
  files.forEach((f) => {
    const name = Buffer.from(f.name), data = f.stored ? f.data : zlib.deflateRawSync(f.data);
    const m = f.stored ? 0 : 8, u = f.usize === undefined ? f.data.length : f.usize;
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(m, 8); l.writeUInt32LE(data.length, 18);
    l.writeUInt32LE(u, 22); l.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(m, 10); c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(u, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(pos, 42);
    parts.push(l, name, data); dir.push(c, name);
    pos += 30 + name.length + data.length;
  });
  const cd = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10);
  e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(pos, 16);
  return new Uint8Array(Buffer.concat(parts.concat(cd, e)));
}
const fileOf = (bytes, size) => ({ name: 'made-up.bookmory', size: size === undefined ? bytes.length : size,
  arrayBuffer: () => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)) });
const DB = { name: 'new_bookmory.db', data: Buffer.from('a made-up database') };

// ---- source checks ----
test('the two choices sit together in Settings, and the new one takes any file', () => {
  assert.ok(html.indexOf('From a Bookmory backup (.bookmory)') > html.indexOf('From a Bookmory export (.xlsx)'));
  const input = html.match(/<input[^>]*id="bmb-file-in"[^>]*>/);
  assert.ok(input);
  assert.ok(!/accept/.test(input[0]));
  assert.ok(/for="bmb-file-in"/.test(html));
  assert.ok(/t\.id === 'bmb-file-in'\) \{[^}]*t\.value = ''/.test(html), 'the same file can be picked again');
});
test('the messages are word for word', () => {
  const src = html.replace(/\\'/g, '\'');
  [NOT_BACKUP, OFFLINE, DAMAGED, WAITING, PARTWAY].forEach((m) => assert.ok(src.includes(m), m));
});
test('the reader is pinned, checked, and not in the service worker', () => {
  ['https://cdn.jsdelivr.net/npm/sql.js@1.17.0/dist/sql-wasm.js',
    'sha384-o9sSRwR4Uvda2Zu4YdRBgsSybZmTPOsq8vagmU5DPs+UOjuqhOnaUwUfH0sTimHM',
    'https://cdn.jsdelivr.net/npm/sql.js@1.17.0/dist/sql-wasm.wasm',
    'sha384-b2P1OTthx4V8B5/OadI7Wk+QdOLiRywJNk5VedSNeaBpiJXpD9iYRLyagv3EKH8i'].forEach((s) => assert.ok(html.includes(s), s));
  assert.ok(!sw.includes('sql.js') && !sw.includes('sql-wasm'));
});
test('in confirmImport the estimates go after everything is written and saved', () => {
  const src = uiFn('confirmImport'), notes = src.indexOf('Store.set(\'notes\''), settled = src.indexOf('Store.settled(');
  assert.ok(notes > 0 && notes < settled && settled < src.indexOf('Store.removeMany(\'sessions\''));
  assert.ok(src.indexOf('Store.saveMark()') > 0 && src.indexOf('Store.saveMark()') < src.indexOf('Store.set(\'books\''));
  assert.ok(!src.includes('Store.remove(\'sessions\''));
});

// ---- the reader (sql.js) ----
function readerPage(o) {
  const t = { scripts: [], fetches: [], inits: [] };
  const okWasm = () => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve('wasm bytes') });
  const ctx = {
    window: {}, console: { error: () => {} },
    fetch: (url, opt) => { t.fetches.push([url, opt]); return (o.wasm || okWasm)(); },
    document: {
      createElement: () => ({ remove() { this.gone = true; } }),
      head: { appendChild: (s) => {
        t.scripts.push(s);
        setImmediate(() => {
          if (o.script && !o.script()) { s.onerror(); return; }
          ctx.window.initSqlJs = (cfg) => { t.inits.push(cfg); return o.init ? o.init() : Promise.resolve('SQL'); };
          s.onload();
        });
      } }
    }
  };
  vm.runInNewContext(['SQLJS_URL', 'SQLJS_HASH', 'SQLJS_WASM_URL', 'SQLJS_WASM_HASH'].map(uiConst).join('')
    + 'var sqlJsLoad = null;\n' + uiFn('loadSqlJs'), ctx);
  t.load = ctx.loadSqlJs;
  return t;
}
test('loadSqlJs loads both files with their hashes, once', async () => {
  const t = readerPage({});
  assert.equal(await t.load(), 'SQL');
  assert.equal(await t.load(), 'SQL');
  assert.equal(t.scripts.length, 1);
  assert.equal(t.scripts[0].src, 'https://cdn.jsdelivr.net/npm/sql.js@1.17.0/dist/sql-wasm.js');
  assert.equal(t.scripts[0].integrity, 'sha384-o9sSRwR4Uvda2Zu4YdRBgsSybZmTPOsq8vagmU5DPs+UOjuqhOnaUwUfH0sTimHM');
  assert.equal(t.scripts[0].crossOrigin, 'anonymous');
  assert.equal(t.fetches.length, 1);
  assert.equal(t.fetches[0][0], 'https://cdn.jsdelivr.net/npm/sql.js@1.17.0/dist/sql-wasm.wasm');
  assert.equal(t.fetches[0][1].integrity, 'sha384-b2P1OTthx4V8B5/OadI7Wk+QdOLiRywJNk5VedSNeaBpiJXpD9iYRLyagv3EKH8i');
  assert.deepEqual(plain(t.inits), [{ wasmBinary: 'wasm bytes' }]);
});
test('loadSqlJs fails when any part does, and the next call tries again', async () => {
  let bad = true;
  const wasm = () => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve('w') });
  const ways = [
    { script: () => !bad },
    { wasm: () => (bad ? Promise.reject(new TypeError('offline')) : wasm()) },
    { wasm: () => (bad ? Promise.resolve({ ok: false, status: 503 }) : wasm()) },
    { init: () => (bad ? Promise.reject(new Error('no wasm')) : Promise.resolve('SQL')) }
  ];
  for (const w of ways) {
    bad = true;
    const t = readerPage(w);
    await assert.rejects(t.load());
    bad = false;
    assert.equal(await t.load(), 'SQL');
  }
});

// ---- readBackupFile ----
const ONE_ROW = [['books', '1700000000000001', '{"title":"The Lantern Keeper"}', null]];
function filePage(o) {
  o = o || {};
  const t = { loads: 0, opened: [], closed: 0 };
  class Database {
    constructor(bytes) { t.opened.push(Buffer.from(bytes).toString().slice(0, 40)); }
    exec() {
      if (o.execFails) throw new Error(o.execFails);
      return o.empty ? [] : [{ columns: ['store', 'key', 'value', 'deleted'], values: ONE_ROW }];
    }
    close() { t.closed++; }
  }
  const ctx = { Core: C, Blob, DecompressionStream, Uint8Array, console: { error: () => {} },
    loadSqlJs: () => { t.loads++; return o.blocked ? Promise.reject(new Error('blocked')) : Promise.resolve({ Database }); } };
  vm.runInNewContext(['BACKUP_FILE_MAX', 'BACKUP_OPEN_MAX', 'BACKUP_MSG'].map(uiConst).join('')
    + ['backupError', 'unpackEntry', 'readBackupFile'].map(uiFn).join(''), ctx);
  t.read = ctx.readBackupFile;
  t.says = (f) => ctx.readBackupFile(f).then(() => 'read', (e) => ctx.BACKUP_MSG[e.kind]);
  return t;
}
test('a backup gives its rows and its pictures', async () => {
  const t = filePage(), pic = Buffer.from('a made-up picture');
  const got = await t.read(fileOf(zip([
    { name: 'preferences.json', data: Buffer.from('{}') }, DB, { name: 'images/books/', data: Buffer.alloc(0), stored: true },
    { name: 'images/books/book_1.jpg', data: pic, stored: true }, { name: 'x/images/books/book_2.jpg', data: pic }, { name: 'images/notes/n.jpg', data: pic }
  ])));
  assert.deepEqual(plain(got.rows), [{ store: 'books', key: '1700000000000001', value: '{"title":"The Lantern Keeper"}', deleted: null }]);
  assert.deepEqual(Object.keys(got.images).sort(), ['book_1.jpg', 'book_2.jpg']);
  assert.equal(await got.images['book_1.jpg'].text(), 'a made-up picture');
  assert.equal(await got.images['book_2.jpg'].text(), 'a made-up picture');
  assert.deepEqual(t.opened, ['a made-up database']);
  assert.equal(t.closed, 1);
});
test('an empty table is an empty backup, not an error', async () => {
  assert.deepEqual(plain((await filePage({ empty: true }).read(fileOf(zip([DB])))).rows), []);
});
test('the wrong file says so, offline too, and the reader is not fetched', async () => {
  const t = filePage({ blocked: true });
  assert.equal(await t.says(fileOf(new Uint8Array(Buffer.from('\xff\xd8\xff\xe0 a photo, renamed', 'latin1')))), NOT_BACKUP);
  assert.equal(await t.says(fileOf(new Uint8Array(0))), NOT_BACKUP);
  assert.equal(await t.says(fileOf(zip([{ name: '[Content_Types].xml', data: Buffer.from('<x/>') }, { name: 'xl/workbook.xml', data: Buffer.from('<x/>') }]))), NOT_BACKUP);
  assert.equal(await t.says({ size: 50 * MB + 1, arrayBuffer: () => { throw new Error('must not be read'); } }), NOT_BACKUP);
  assert.equal(t.loads, 0);
});
test('exactly 50 MB is still read', async () => {
  assert.equal(await filePage().says(fileOf(zip([DB]), 50 * MB)), 'read');
});
test('a damaged file says so, offline too', async () => {
  const t = filePage({ blocked: true }), z = zip([DB]), bent = z.slice(), from = 30 + DB.name.length;
  assert.equal(await t.says(fileOf(z.slice(0, z.length - 30))), DAMAGED);                       // cut off
  bent.fill(0xff, from, from + 8);
  assert.equal(await t.says(fileOf(bent)), DAMAGED);                                            // packed data spoilt
  assert.equal(await t.says(fileOf(zip([Object.assign({}, DB, { usize: 9999 })]))), DAMAGED);   // shorter than it says
  assert.equal(await t.says({ size: 10, arrayBuffer: () => Promise.reject(new Error('gone')) }), DAMAGED);
  assert.equal(t.loads, 0);
});
test('over 200 MB unpacked is damaged, whatever the file claims', async () => {
  const t = filePage(), half = Buffer.alloc(101 * MB);
  assert.equal(await t.says(fileOf(zip([Object.assign({}, DB, { data: Buffer.alloc(201 * MB), usize: 10 })]))), DAMAGED);
  assert.equal(await t.says(fileOf(zip([Object.assign({}, DB, { data: half }), { name: 'images/books/a.jpg', data: half }]))), DAMAGED);   // counted together
  assert.equal(t.loads, 0);
});
test('a database that won\'t open or has no entry table is damaged, and is closed', async () => {
  for (const why of ['file is not a database', 'no such table: entry']) {
    const t = filePage({ execFails: why });
    assert.equal(await t.says(fileOf(zip([DB]))), DAMAGED);
    assert.equal(t.closed, 1);
  }
});
test('a good file with the reader blocked asks for the internet', async () => {
  assert.equal(await filePage({ blocked: true }).says(fileOf(zip([DB]))), OFFLINE);
});

// ---- made-up library and backup ----
const K1 = '1700000000000001', K2 = '1700000000000002';
const row = (store, key, o) => ({ store: store, key: key, value: JSON.stringify(o), deleted: null });
const timer = (start, min) => ({ read_started_at: start, elapsed_sec: min * 60, created_at: start + min * MIN });
const lantern = (o) => Object.assign({ title: 'The Lantern Keeper', author: 'Mira Quill', page_type: 'PAGE', total_page: 320, real_total_page: 320,
  book_type: 'paperBook', status_list: ['DONE'], reads: [{ nth: 1, status: 'DONE', start: at(1), end: at(4), star: 4, page: 320, page_log_list: [],
    read_timer_list: [timer(at(1, 20), 30), timer(at(3, 20), 45)] }] }, o);
const moons = (o) => Object.assign({ title: 'Paper Moons', author: 'Ada Wren', page_type: 'PAGE', total_page: 200, real_total_page: 200, cur_page: 57,
  book_type: 'paperBook', status_list: ['READING'], reads: [{ nth: 1, status: 'READING', start: at(6), end: 0, star: 0, page: 57, page_log_list: [],
    read_timer_list: [timer(at(6, 20), 20)] }] }, o);
const note = (bid, text) => ({ bid: bid, page: 12, type: 'THOUGHT', created_at: at(2, 9), updated_at: at(2, 9), content_quill: JSON.stringify([{ insert: text + '\n' }]) });
const ROWS = [row('books', K1, lantern()), row('books', K2, moons()), row('notes', '5', note(K1, 'A made-up thought.'))];
const MAPPED = C.mapBackup(ROWS);
const LID = MAPPED.books.find((b) => b.title === 'The Lantern Keeper').id, PID = MAPPED.books.find((b) => b.title === 'Paper Moons').id;
// The Lantern Keeper as the spreadsheet import left it: one 15-minute estimate for each of its four days.
function sheetLibrary() {
  const b = C.normalizeBook(Object.assign({}, MAPPED.books.find((x) => x.id === LID), { cover: '' }));
  return { books: [b], notes: [], sessions: [1, 2, 3, 4].map((d) => C.normalizeSession({ id: LID + '-1-2026050' + d, bookId: LID, readId: LID + '-1',
    start: at(d, 12), end: at(d, 12) + 15 * MIN, durationMs: 15 * MIN, pausedMs: 0, fromPos: 0, toPos: 0, unit: 'page', source: 'import' })) };
}
const EMPTY = () => ({ books: [], sessions: [], notes: [] });

// The page's import code over a made-up store. `o` says what goes wrong.
function importPage(o) {
  o = o || {};
  const lib = o.lib || sheetLibrary();
  const t = { log: [], toasts: [], left: [], msgs: [], marks: 0, gone: [] };
  const S = { user: { uid: 'u1', name: 'Test Reader' }, books: [], sessions: [], opens: [], notes: [], settings: {}, booksById: {} };
  const COLS = ['books', 'sessions', 'notes'], disk = { books: {}, sessions: {}, notes: {} };
  COLS.forEach((c) => lib[c].forEach((d) => { disk[c][d.id] = d; }));
  const norm = { books: C.normalizeBook, sessions: C.normalizeSession, notes: C.normalizeNote };
  const show = () => {
    COLS.forEach((c) => { S[c] = Object.keys(disk[c]).map((id) => norm[c](disk[c][id])); });
    S.booksById = {}; S.books.forEach((b) => { S.booksById[b.id] = b; });
  };
  show();
  const changed = () => { if (o.deaf) return; if (o.slow) setTimeout(show, o.slow); else show(); };
  const write = async (kind, col, id, d) => {
    t.log.push([kind, col, id]);
    if (o.onWrite) o.onWrite(col, ctx);
    if (o.refuse && o.refuse(col)) throw new Error('Not signed in');
    if (kind === 'update') { assert.ok(!('id' in d)); Object.keys(d).forEach((k) => assert.notEqual(d[k], undefined, 'no undefined: ' + k)); }
    disk[col][id] = Object.assign({}, kind === 'update' ? disk[col][id] : {}, d, { id: id });
    changed();
  };
  const Store = {
    set: (col, id, d) => write('set', col, id, d), update: (col, id, d) => write('update', col, id, d),
    remove: async (col, id) => { t.log.push(['remove', col, id]); },
    removeMany: async (col, ids) => {
      t.log.push(['removeMany', col, ids.length]); t.gone.push(plain(ids));
      ids.forEach((id) => { delete disk[col][id]; }); changed();
    },
    saveMark: () => { t.log.push(['mark']); return ++t.marks; },
    settled: async (mark, ms) => {
      t.log.push(['settled', mark, ms]);
      if (o.onSettled) o.onSettled(mark, ctx, disk, show);
      return o.settled ? o.settled(mark) : true;
    }
  };
  const ctx = {
    Core: C, S: S, Store: Store, IMP: null, route: { name: 'settings' }, sheetEntry: false, renderEvery: 0, allLoaded: true, AbortController,
    console: { error: () => {} }, setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 2)),
    toast: (m) => { t.toasts.push(m); }, render: () => {}, go: (r) => { ctx.route = r; },
    leaveImport: (to) => { t.left.push(to); ctx.IMP = null; ctx.route = { name: to }; },
    holdLibrary: (fn) => fn(), backupFirst: async () => { t.log.push(['backup']); if (o.onBackup) o.onBackup(ctx); return o.backup !== false; },
    paintImportMsg: (imp) => { t.msgs.push(imp.msg); }, paintCovers: () => {},
    findCovers: async (imp, books) => { t.lookedUp = books.map((b) => b.id); return {}; },
    shrinkCover: async (f) => { if (f === 'bad') throw new Error('Not an image'); return 'data:image/jpeg;base64,' + (f === 'huge' ? 'A'.repeat(150000) : f); },
    readBackupFile: () => o.file(), hasProp: (x, k) => Object.prototype.hasOwnProperty.call(x, k),
    backHeader: () => '', TITLES: {}, STATUS_LABELS: { reading: 'Reading', paused: 'Paused' }, coverEl: () => '', SCREENS: {}
  };
  const screen = html.match(/\nSCREENS\.import = function \(\) \{[\s\S]*?\n\};\n/);
  assert.ok(screen);
  vm.runInNewContext(uiConst('BACKUP_MSG') + uiConst('COVER_PHOTO_MAX') + ['fin', 'esc', 'fmtDur', 'fmtNum', 'nounCount', 'liveState', 'openImport', 'importBusy',
    'runPool', 'embeddedCovers', 'importFromBackup', 'startBackupImport', 'startBookmoryImport', 'lookUpCovers', 'importCaughtUp', 'estimateBatches',
    'importDoneText', 'confirmImport'].map(uiFn).join('') + screen[0], ctx);
  t.ctx = ctx; t.S = S; t.disk = disk;
  t.start = (rows, images) => ctx.startBackupImport({ rows: rows || ROWS, images: images || {} });
  t.add = () => ctx.confirmImport();
  t.html = () => ctx.SCREENS.import();
  t.kinds = () => t.log.map((l) => l[0] + (typeof l[1] === 'string' ? ' ' + l[1] : ''));
  t.removed = () => t.log.some((l) => l[0] === 'removeMany' || l[0] === 'remove');
  t.minutes = () => S.sessions.reduce((n, s) => n + s.durationMs, 0) / MIN;
  return t;
}
const leftover = (p) => p.create.books.length + p.create.sessions.length + p.create.notes.length + p.bookPatches.length;

// ---- picking the file ----
test('each failure shows its message and writes nothing', async () => {
  for (const [kind, msg] of [['notbackup', NOT_BACKUP], ['offline', OFFLINE], ['damaged', DAMAGED], ['something else', DAMAGED]]) {
    const t = importPage({ file: () => Promise.reject(Object.assign(new Error('x'), { kind: kind })) });
    await t.ctx.importFromBackup({});
    assert.ok(t.html().includes(t.ctx.esc(msg)), msg);
    assert.ok(!t.html().includes('Bookmory export'));
    assert.deepEqual(t.log, []);
  }
});
test('a second file is ignored while one is being read or added', async () => {
  let answer = null, reads = 0;
  const t = importPage({ file: () => { reads++; return new Promise((r) => { answer = r; }); } });
  const first = t.ctx.importFromBackup({}), imp = t.ctx.IMP;
  await t.ctx.importFromBackup({});
  assert.equal(reads, 1);
  assert.equal(t.ctx.IMP, imp);
  answer({ rows: ROWS, images: {} }); await first;
  assert.equal(imp.phase, 'preview');
  imp.phase = 'writing'; t.ctx.route = { name: 'settings' };
  await t.ctx.importFromBackup({});
  assert.equal(reads, 1);
  assert.equal(t.ctx.IMP, imp);
  assert.equal(t.ctx.route.name, 'import');
});
test('leaving while it reads drops the file', async () => {
  let answer = null;
  const t = importPage({ file: () => new Promise((r) => { answer = r; }) }), run = t.ctx.importFromBackup({});
  t.ctx.IMP = null; t.ctx.route = { name: 'settings' };
  answer({ rows: ROWS, images: {} }); await run;
  assert.equal(t.ctx.IMP, null);
  assert.equal(t.ctx.route.name, 'settings');
});

// ---- covers ----
test('pictures in the file become covers, and only books still without one are looked up', async () => {
  const t = importPage(), pic = (f) => 'bookmory_data/images/books/' + f;
  await t.start([row('books', K1, lantern({ image: pic('a.jpg') })), row('books', K2, moons({ image: pic('b.jpg') }))], { 'a.jpg': 'AAAA', 'b.jpg': 'BBBB' });
  const p = t.ctx.IMP.plan;
  assert.equal(p.create.books[0].cover, 'data:image/jpeg;base64,BBBB');
  assert.deepEqual(plain(p.bookPatches), [{ id: LID, cover: 'data:image/jpeg;base64,AAAA' }]);
  assert.equal(t.lookedUp, undefined);
  assert.ok(!t.html().includes('Covers found'));
  assert.deepEqual(t.log, []);   // nothing written before Add
  await t.add();
  assert.equal(t.disk.books[LID].cover, 'data:image/jpeg;base64,AAAA');
});
test('a picture that can\'t be used is left out, and the cover is looked up instead', async () => {
  for (const images of [{ 'b.jpg': 'bad' }, { 'b.jpg': 'huge' }, {}]) {
    const t = importPage();
    await t.start([row('books', K2, moons({ image: 'images/books/b.jpg' }))], images);
    assert.deepEqual(plain(t.lookedUp), [PID]);
    assert.equal(t.ctx.IMP.plan.create.books[0].cover, '');
  }
});

// ---- the preview ----
test('the preview counts sessions, swaps and time', async () => {
  const t = importPage(); await t.start();
  const h = t.html();
  assert.ok(h.includes('>3 reading sessions<'), h);
  assert.ok(h.includes('>4 estimated sessions swapped for real ones<'));
  assert.ok(h.includes('>Reading time: ' + t.ctx.fmtDur(60 * MIN) + ' before, ' + t.ctx.fmtDur(95 * MIN) + ' after<'));
  assert.ok(!h.includes('reading day'));
  assert.ok(!h.includes('Not added'));
});
test('lines that would be zero stay out, and nothing to add means no Add', async () => {
  const t = importPage({ lib: EMPTY() });
  await t.start([]);
  assert.ok(!/reading session|estimated session|Reading time/.test(t.html()));
  assert.ok(/data-act="imp-add"[^>]* disabled/.test(t.html()));
});
test('with only estimates left to swap, Add still works', async () => {
  const lib = sheetLibrary();
  lib.sessions = lib.sessions.concat(MAPPED.sessions.filter((s) => s.bookId === LID));
  const t = importPage({ lib: lib }); await t.start([ROWS[0]]);
  assert.equal(leftover(t.ctx.IMP.plan), 0);
  assert.ok(t.ctx.IMP.plan.remove.length > 0);
  assert.ok(!/data-act="imp-add"[^>]* disabled/.test(t.html()));
  await t.add();
  assert.ok(t.removed());
  assert.equal(t.minutes(), 75);
});
test('what can\'t be read is listed under its own heading, escaped', async () => {
  const t = importPage(); await t.start([row('books', '<b>9', { author: 'Nobody' })]);
  const h = t.html();
  assert.ok(h.includes('<h3>Not added</h3>'));
  assert.ok(h.includes('Book &lt;b&gt;9'));
  assert.ok(!h.includes('notes pages'));
});
test('the page boxes start from the backup, for books being added only', async () => {
  const t = importPage(); await t.start();
  const h = t.html();
  assert.equal((h.match(/data-imp-pos=/g) || []).length, 1);
  assert.ok(h.includes('data-imp-pos="' + PID + '" value="57"'));
});
test('a percent book gets a box up to 100, and keeps its exact place when it is left alone', async () => {
  const t = importPage({ lib: EMPTY() });
  await t.start([row('books', K2, moons({ page_type: 'PERCENT', total_page: 100, real_total_page: 340, cur_page: 41.6 }))]);
  const h = t.html(), exact = t.ctx.IMP.plan.create.books[0].currentPos;
  assert.ok(h.includes('max="100"') && h.includes('value="42"') && !h.includes('of 340'), h);
  await t.add();
  assert.ok(exact > 41 && exact < 42);
  assert.equal(t.disk.books[PID].currentPos, exact);
});
test('a typed page wins, and a cleared box is page 0', async () => {
  for (const [typed, want] of [['80', 80], ['', 0], ['999', 200], [undefined, 57]]) {
    const t = importPage(); await t.start();
    if (typed !== undefined) t.ctx.IMP.pages[PID] = typed;
    await t.add();
    assert.equal(t.disk.books[PID].currentPos, want, String(typed));
  }
});

// ---- writing ----
test('success: backup, books, fills, sessions, notes, wait, then the estimates', async () => {
  const t = importPage();
  await t.start([row('series', '9', { name: 'Harbour Lights' }), row('books', K1, lantern({ series_key: '9', series_number: 2 })), ROWS[1], ROWS[2]]);
  await t.add();
  assert.deepEqual(t.kinds(), ['backup', 'mark', 'set books', 'update books', 'set sessions', 'set sessions', 'set sessions', 'set notes',
    'settled', 'mark', 'removeMany sessions', 'settled']);
  assert.deepEqual(t.log[8], ['settled', 1, 60000]);
  assert.deepEqual(t.log[11], ['settled', 2, 60000]);
  assert.ok(t.msgs.includes(WAITING));
  assert.equal(t.minutes(), 95);
  const b = t.disk.books[LID];
  assert.equal(b.series, 'Harbour Lights');
  assert.equal(b.seriesNumber, 2);
  assert.equal(b.reads.length, 1);
  assert.equal(b.reads[0].rating, 4);
  assert.equal(t.toasts.length, 1);
  assert.notEqual(t.toasts[0], PARTWAY);
  assert.deepEqual(t.left, ['library']);
  await t.start();                                   // the same file again: nothing left to do
  assert.equal(leftover(t.ctx.IMP.plan) + t.ctx.IMP.plan.remove.length, 0);
});
test('no estimates to swap: no waiting', async () => {
  const t = importPage({ lib: EMPTY() }); await t.start(); await t.add();
  assert.ok(!t.msgs.includes(WAITING));
  assert.ok(!t.kinds().includes('settled'));
  assert.deepEqual(t.left, ['library']);
});
function stopped(t) {
  assert.equal(t.removed(), false, 'nothing removed');
  assert.deepEqual(t.toasts, [PARTWAY]);
  assert.deepEqual(t.left, ['settings']);
  assert.equal(t.S.sessions.filter(C.isEstimate).length, 4);
}
test('not saved online: the estimates stay, and a second run finishes', async () => {
  let ok = false;
  const t = importPage({ settled: () => ok }); await t.start(); await t.add();
  stopped(t);
  assert.equal(t.minutes(), 60 + 95);
  ok = true; t.toasts.length = 0; t.left.length = 0;
  await t.start(); await t.add();
  assert.equal(t.minutes(), 95);
  assert.deepEqual(t.left, ['library']);
});
test('a write that is refused at once stops everything', async () => {
  for (const col of ['books', 'sessions', 'notes']) {
    const t = importPage({ refuse: (c) => c === col }); await t.start(); await t.add();
    stopped(t);
    assert.ok(!t.kinds().includes('settled'));
    if (col === 'books') assert.ok(!t.kinds().includes('set sessions'));
  }
});
test('something still missing afterwards: the estimates stay', async () => {
  const t = importPage({ onSettled: (mark, ctx, disk, show) => { delete disk.sessions[Object.keys(disk.sessions).find((k) => /-t\d+$/.test(k))]; show(); } });
  await t.start(); await t.add();
  stopped(t);
});
test('a library on screen that never catches up: the estimates stay', async () => {
  const t = importPage({ deaf: true }); await t.start(); await t.add();
  stopped(t);
});
test('a library on screen that is a little late is waited for', async () => {
  const t = importPage({ slow: 15 }); await t.start(); await t.add();
  assert.deepEqual(t.left, ['library']);
  assert.equal(t.gone[0].length, 4);
});
test('a library that has not all loaded is never planned on', async () => {
  const a = importPage(); await a.start(); a.ctx.allLoaded = false; await a.add();
  stopped(a);
  assert.deepEqual(a.kinds(), ['backup']);
  const b = importPage({ onSettled: (mark, ctx) => { ctx.allLoaded = false; } }); await b.start(); await b.add();
  stopped(b);
});
test('an estimate that becomes hers while it waits is kept', async () => {
  const id = LID + '-1-20260502';
  const t = importPage({ onSettled: (mark, ctx, disk, show) => { if (mark === 1) { disk.sessions[id] = Object.assign({}, disk.sessions[id], { toPos: 40 }); show(); } } });
  await t.start(); await t.add();
  assert.ok(t.disk.sessions[id]);
  assert.ok(!t.gone.flat().includes(id));
});
test('removals not confirmed: says it stopped partway', async () => {
  const t = importPage({ settled: (mark) => mark === 1 }); await t.start(); await t.add();
  assert.ok(t.removed());
  assert.deepEqual(t.toasts, [PARTWAY]);
});
test('no backup, no import', async () => {
  const t = importPage({ backup: false }); await t.start(); await t.add();
  assert.deepEqual(t.kinds(), ['backup']);
  assert.equal(t.ctx.IMP.phase, 'preview');
});
test('a double tap on Add imports once', async () => {
  const t = importPage(); await t.start();
  await Promise.all([t.add(), t.add()]);
  assert.equal(t.kinds().filter((k) => k === 'backup').length, 1);
});
test('another account opened midway gets nothing written, removed or said', async () => {
  const swap = (ctx) => { ctx.S.user = { uid: 'u2', name: 'Someone Else' }; ctx.IMP = null; ctx.route = { name: 'home' }; };
  const a = importPage({ onBackup: swap }); await a.start(); await a.add();
  assert.deepEqual(a.kinds(), ['backup']);
  const b = importPage({ onWrite: (col, ctx) => { if (col === 'books') swap(ctx); } }); await b.start(); await b.add();
  assert.deepEqual(b.kinds(), ['backup', 'mark', 'set books']);
  const c = importPage({ onSettled: (mark, ctx) => swap(ctx) }); await c.start(); await c.add();
  const d = importPage({ onWrite: (col, ctx) => { if (col === 'books') { ctx.S.user = null; ctx.IMP = null; } } }); await d.start(); await d.add();
  assert.deepEqual(d.kinds(), ['backup', 'mark', 'set books']);
  [a, b, c, d].forEach((t) => { assert.equal(t.removed(), false); assert.deepEqual(t.toasts, []); assert.deepEqual(t.left, []); });
});

// ---- groups of removals ----
test('one read\'s estimates are never split over two calls', () => {
  const batches = importPage().ctx.estimateBatches;
  const make = (book, read, n) => Array.from({ length: n }, (x, i) => ({ id: book + '-' + read + '-' + i, bookId: book, readId: read }));
  const a = make('a', 'r1', 300), b = make('b', 'r1', 300), c = make('c', 'r1', 150), d = make('d', 'r1', 700), e = make('d', 'r2', 1);
  const all = a.concat(b, c, d, e), mixed = [];
  for (let i = 0; i < 700; i++) [a, b, c, d, e].forEach((g) => { if (g[i]) mixed.push(g[i].id); });
  const out = plain(batches(mixed, all));
  assert.deepEqual(out.map((x) => x.length), [300, 450, 700, 1]);
  assert.deepEqual(out.flat().sort(), mixed.slice().sort());
  assert.deepEqual(out[0], a.map((s) => s.id));      // a read keeps the plan's order
  assert.deepEqual(out[2], d.map((s) => s.id));      // more than one call holds: on its own
  assert.deepEqual(plain(batches(['b-r1-1', 'a-r1-0', 'b-r1-0'], all)), [['b-r1-1', 'b-r1-0', 'a-r1-0']]);
  assert.deepEqual(plain(batches([], all)), []);
});

// ---- the spreadsheet import, as before ----
test('the spreadsheet import still looks up every new book and says what it said', async () => {
  const t = importPage({ lib: EMPTY() });
  t.ctx.Core = Object.assign({}, C, { mapBookmory: (sheets) => (sheets.length ? { books: [C.normalizeBook({ id: PID, title: 'Paper Moons', author: 'Ada Wren', status: 'reading', pageCount: 200 })], sessions: [], notes: [], unmatched: ['A page'], merged: 0 } : { books: [] }) });
  await t.ctx.startBookmoryImport(['made up']);
  const h = t.html();
  assert.deepEqual(plain(t.lookedUp), [PID]);
  assert.ok(h.includes('Covers found for 0 of 1'));
  assert.ok(h.includes('reading days'));
  assert.ok(h.includes('These notes pages didn\'t match a book:'));
  assert.ok(h.includes('data-imp-pos="' + PID + '" value=""') && h.includes(' of 200'));
  assert.ok(!/reading session|Reading time/.test(h));
  await t.add();
  assert.deepEqual(t.toasts, ['Added 1 book from Bookmory']);
  assert.ok(!t.removed());
  const bad = importPage();
  bad.ctx.Core = t.ctx.Core;
  await bad.ctx.startBookmoryImport([]);
  assert.ok(bad.html().includes('This doesn\'t look like a Bookmory export.'));
});

// ---- the shared photo shrinker ----
test('shrinkCover: 600 px, then 400 px, then too big; the Edit screen keeps its messages', async () => {
  const run = async (sizes, file, unreadable) => {
    const t = { toasts: [], maxes: [], closed: false };
    const ctx = { console: { error: () => {} }, toast: (m) => t.toasts.push(m),
      loadPhoto: async () => { if (unreadable) throw new Error('no'); return { close: () => { t.closed = true; } }; },
      photoJpeg: (img, max) => { t.maxes.push(max); return 'data:image/jpeg;base64,'.padEnd(sizes[max], 'A'); } };
    // After the size check useCoverPhoto stops if the Edit screen was left: EDIT is changed here so that only the shrinking runs.
    vm.runInNewContext('var EDIT = {};' + uiConst('COVER_PHOTO_MAX') + uiFn('shrinkCover') + uiFn('useCoverPhoto'), ctx);
    t.url = await ctx.shrinkCover(file || {}).catch(() => null);
    const maxes = t.maxes.slice(), done = ctx.useCoverPhoto(file || {});
    ctx.EDIT = {};
    await done;
    t.maxes = maxes;
    return t;
  };
  let t = await run({ 600: 1000 });
  assert.deepEqual(t.maxes, [600]); assert.equal(t.url.length, 1000); assert.ok(t.closed); assert.deepEqual(t.toasts, []);
  t = await run({ 600: 150001, 400: 150000 });
  assert.deepEqual(t.maxes, [600, 400]); assert.equal(t.url.length, 150000); assert.deepEqual(t.toasts, []);
  t = await run({ 600: 200000, 400: 150001 });
  assert.deepEqual(t.toasts, ['That photo is too big. Try another one.']);
  t = await run({}, { type: 'text/plain' });
  assert.equal(t.url, null); assert.deepEqual(t.toasts, ['Couldn\'t open that photo. Try another one.']);
  t = await run({}, {}, true);
  assert.equal(t.url, null); assert.deepEqual(t.toasts, ['Couldn\'t open that photo. Try another one.']);
});
