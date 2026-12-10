const { loadCore } = require('./load-core');
const { test } = require('node:test'); const assert = require('node:assert');
const C = loadCore();

// --- Brief tests ---
test('normalizeBook survives an empty doc', () => {
  const b = C.normalizeBook({id:'x'});
  assert.deepEqual([b.authors, b.tags, b.formats, b.reads], [[],[],[],[]]);
  assert.equal(b.status,'want'); assert.equal(b.unit,'page'); assert.equal(b.owned,true);
});
test('normalizeBook repairs bad values', () => {
  const b = C.normalizeBook({id:'x', authors:'Ann', status:'bogus', pageCount:-5, reads:null});
  assert.deepEqual(b.authors, []); assert.equal(b.status,'want'); assert.equal(b.pageCount,0);
});
test('normalizeSettings defaults', () => {
  const s = C.normalizeSettings(undefined);
  assert.deepEqual([s.dailyGoalMin, s.timerAskHours, s.timerAutoStopHours, s.weekStart, s.dayEndsHour], [20,6,8,0,0]);
});
test('fraction and equivPages', () => {
  const p = C.normalizeBook({id:'p', pageCount:400});
  assert.equal(C.fraction(p,100), 0.25); assert.equal(C.equivPages(p,100,150), 50);
  const k = C.normalizeBook({id:'k', pageCount:300, unit:'percent'});
  assert.equal(C.equivPages(k,10,20), 30);
});
test('no page count never yields NaN', () => {
  const b = C.normalizeBook({id:'z'});
  assert.equal(C.fraction(b,50), null); assert.equal(C.equivPages(b,0,50), 0);
});
test('going backwards counts zero pages; past the end clamps', () => {
  const p = C.normalizeBook({id:'p', pageCount:400});
  assert.equal(C.equivPages(p,200,150), 0); assert.equal(C.clampPos(p,999), 400);
});

// --- Extra coverage ---
test('normalizers accept null/undefined/non-objects', () => {
  for (const raw of [null, undefined, 42, 'str']) {
    const b = C.normalizeBook(raw);
    assert.equal(b.id, ''); assert.equal(b.title, ''); assert.equal(b.status, 'want');
    assert.equal(b.seriesNumber, null); assert.equal(b.createdAt, 0); assert.deepEqual(b.reads, []);
    const s = C.normalizeSession(raw);
    assert.equal(s.source, 'timer'); assert.equal(s.unit, 'page'); assert.equal(s.pausedMs, 0);
    assert.equal(s.needsReview, false); assert.equal(s.durationMs, 0);
    const o = C.normalizeOpenSession(raw);
    assert.deepEqual(o.pauses, []); assert.equal(o.running, true);
    const n = C.normalizeNote(raw);
    assert.equal(n.type, 'note'); assert.equal(n.position, null); assert.equal(n.source, 'app');
    assert.deepEqual(n.tags, []);
    const st = C.normalizeSettings(raw);
    assert.equal(st.theme, 'system'); assert.deepEqual(st.yearlyGoals, {});
    assert.equal(st.startingStreak, null); assert.equal(st.backupNudge, true);
    const r = C.normalizeRead(raw);
    assert.equal(r.status, 'reading'); assert.equal(r.rating, 0);
  }
});
test('normalizers do not mutate their input', () => {
  const raw = {id:'x', authors:['A', '', 3], pageCount:-1, reads:[{readId:'r', rating:9}], formats:['kindle','vhs']};
  const snap = JSON.stringify(raw);
  const b = C.normalizeBook(raw);
  assert.equal(JSON.stringify(raw), snap);
  assert.notEqual(b, raw); assert.notEqual(b.reads[0], raw.reads[0]);
  assert.deepEqual(b.authors, ['A']); assert.deepEqual(b.formats, ['kindle']);
  assert.equal(b.reads[0].rating, 5);
  const sraw = {dailyGoalMin:-3, yearlyGoals:{'2026':50,'2025':-1,'x':'a'}};
  const ssnap = JSON.stringify(sraw);
  const s = C.normalizeSettings(sraw);
  assert.equal(JSON.stringify(sraw), ssnap);
  assert.equal(s.dailyGoalMin, 20); assert.deepEqual(s.yearlyGoals, {'2026':50});
});
test('normalizeRead clamps and rounds rating to half-stars', () => {
  assert.equal(C.normalizeRead({rating:3.3}).rating, 3.5);
  assert.equal(C.normalizeRead({rating:3.2}).rating, 3);
  assert.equal(C.normalizeRead({rating:-1}).rating, 0);
  assert.equal(C.normalizeRead({status:'bogus'}).status, 'reading');
  assert.equal(C.normalizeRead({status:'dnf'}).status, 'dnf');
});
test('normalizeSession keeps tick bookId null and repairs enums', () => {
  const s = C.normalizeSession({id:'s', bookId:null, source:'tick', unit:'weird', durationMs:-4, start:10, end:20});
  assert.equal(s.bookId, null); assert.equal(s.source, 'tick'); assert.equal(s.unit, 'page');
  assert.equal(s.durationMs, 0); assert.equal(s.start, 10); assert.equal(s.end, 20);
});
test('normalizeOpenSession filters pauses', () => {
  const o = C.normalizeOpenSession({bookId:'b', start:5, running:false,
    pauses:[{from:1,to:2},{from:3,to:null},{from:'x',to:4},null,{from:6}]});
  assert.equal(o.running, false);
  assert.deepEqual(o.pauses, [{from:1,to:2},{from:3,to:null},{from:6,to:null}]);
});
test('normalizeNote position and type', () => {
  assert.equal(C.normalizeNote({position:12}).position, 12);
  assert.equal(C.normalizeNote({position:-1}).position, null);
  assert.equal(C.normalizeNote({position:'12'}).position, null);
  assert.equal(C.normalizeNote({type:'quote'}).type, 'quote');
  assert.equal(C.normalizeNote({type:'x'}).type, 'note');
});
test('normalizeSettings ranges and startingStreak', () => {
  const s = C.normalizeSettings({theme:'neon', dayEndsHour:9, weekStart:1, startingStreak:{count:12, asOf:'2026-12-01'}});
  assert.equal(s.theme, 'system'); assert.equal(s.dayEndsHour, 0); assert.equal(s.weekStart, 1);
  assert.deepEqual(s.startingStreak, {count:12, asOf:'2026-12-01'});
  assert.equal(C.normalizeSettings({startingStreak:{count:0, asOf:'2026-12-01'}}).startingStreak, null);
  assert.equal(C.normalizeSettings({startingStreak:{count:3, asOf:'Dec 1'}}).startingStreak, null);
  assert.equal(C.normalizeSettings({weekStart:7}).weekStart, 0);
  assert.equal(C.normalizeSettings({dayEndsHour:3}).dayEndsHour, 3);
});
test('normalizeBook currentPos not clamped to total, only non-negative', () => {
  assert.equal(C.normalizeBook({pageCount:100, currentPos:250}).currentPos, 250);
  assert.equal(C.normalizeBook({currentPos:-3}).currentPos, 0);
  assert.equal(C.normalizeBook({currentPos:NaN}).currentPos, 0);
  assert.equal(C.normalizeBook({owned:false}).owned, false);
  assert.equal(C.normalizeBook({pinned:'yes'}).pinned, false);
});
test('total for each unit', () => {
  assert.equal(C.total(C.normalizeBook({pageCount:400})), 400);
  assert.equal(C.total(C.normalizeBook({pageCount:400, unit:'percent'})), 100);
  assert.equal(C.total(C.normalizeBook({kindleLocations:5000, unit:'location'})), 5000);
  assert.equal(C.total(C.normalizeBook({unit:'location'})), 0);
  assert.equal(C.total(C.normalizeBook({})), 0);
});
test('clampPos with total 0', () => {
  const b = C.normalizeBook({});
  assert.equal(C.clampPos(b, 50), 50); assert.equal(C.clampPos(b, -5), 0);
  assert.equal(C.clampPos(C.normalizeBook({pageCount:10}), -5), 0);
});
test('fraction clamps to 0..1', () => {
  const p = C.normalizeBook({pageCount:200});
  assert.equal(C.fraction(p, 500), 1); assert.equal(C.fraction(p, -10), 0);
});
test('location book progress', () => {
  const k = C.normalizeBook({pageCount:300, kindleLocations:6000, unit:'location'});
  assert.equal(C.fraction(k, 1500), 0.25);
  assert.equal(C.equivPages(k, 0, 1500), 75);
  assert.equal(C.equivPages(C.normalizeBook({kindleLocations:6000, unit:'location'}), 0, 1500), 0);
});
test('equivPages rounds to 1 decimal', () => {
  const k = C.normalizeBook({pageCount:333, unit:'percent'});
  assert.equal(C.equivPages(k, 0, 10), 33.3);
});
test('currentRead', () => {
  assert.equal(C.currentRead(C.normalizeBook({})), null);
  assert.equal(C.currentRead(C.normalizeBook({reads:[{readId:'a', status:'read'}]})), null);
  assert.equal(C.currentRead(C.normalizeBook({reads:[{readId:'a', status:'reading'}]})).readId, 'a');
  assert.equal(C.currentRead(C.normalizeBook({reads:[{readId:'a', status:'paused'}]})).readId, 'a');
  assert.equal(C.currentRead(C.normalizeBook({reads:[{readId:'a', status:'reading'},{readId:'b', status:'paused'},{readId:'c', status:'dnf'}]})).readId, 'b');
});
test('uid is 20 alphanumeric chars and unique', () => {
  const a = C.uid(), b = C.uid();
  assert.match(a, /^[A-Za-z0-9]{20}$/); assert.match(b, /^[A-Za-z0-9]{20}$/);
  assert.notEqual(a, b);
});

// --- Fix round 1 ---
test('normalizeBook drops non-object and id-less reads', () => {
  const b = C.normalizeBook({reads:[null, 5, 'x', {status:'reading'}, {readId:'', status:'reading'}, {readId:'a', status:'read'}]});
  assert.equal(b.reads.length, 1); assert.equal(b.reads[0].readId, 'a');
  assert.equal(C.normalizeBook({reads:[null, 5, {readId:'a', status:'read'}]}).reads.length, 1);
  assert.equal(C.currentRead(C.normalizeBook({reads:[null]})), null);
});
test('startingStreak needs a positive integer count and a real date', () => {
  const ok = C.normalizeSettings({startingStreak:{count:5, asOf:'2024-02-29'}}).startingStreak;
  assert.deepEqual(ok, {count:5, asOf:'2024-02-29'});
  for (const asOf of ['2026-13-45', '2026-02-30', '2025-02-29', '2026-00-10', '2026-04-31'])
    assert.equal(C.normalizeSettings({startingStreak:{count:5, asOf}}).startingStreak, null, asOf);
  assert.equal(C.normalizeSettings({startingStreak:{count:2.5, asOf:'2026-12-01'}}).startingStreak, null);
});
test('outputs do not share arrays/objects with the input', () => {
  const raw = {tags:['a'], authors:['x'], formats:['kindle'], reads:[{readId:'r'}]};
  const b = C.normalizeBook(raw);
  assert.notEqual(b.tags, raw.tags); assert.notEqual(b.authors, raw.authors);
  assert.notEqual(b.formats, raw.formats); assert.notEqual(b.reads, raw.reads);
  const sraw = {yearlyGoals:{'2026':50}, startingStreak:{count:3, asOf:'2026-12-01'}};
  const s = C.normalizeSettings(sraw);
  assert.notEqual(s.yearlyGoals, sraw.yearlyGoals); assert.notEqual(s.startingStreak, sraw.startingStreak);
});
test('normalizeBook is idempotent on a filled-in book', () => {
  const x = {id:'b1', title:'T', subtitle:'S', authors:['A','B'], cover:'c.jpg', isbn10:'0123456789',
    isbn13:'9780123456789', publisher:'P', publishedDate:'2020', pageCount:320, formats:['paperback','kindle'],
    kindleLocations:5000, tags:['t'], language:'en', description:'d', series:'Ser', seriesNumber:2,
    status:'reading', unit:'location', owned:false, source:'library', pinned:true, order:3, currentPos:1200,
    lastReadAt:111, reads:[{readId:'r1', start:1, finish:2, status:'read', rating:4.5, review:'ok'},
      {readId:'r2', start:3, status:'reading'}], createdAt:10, updatedAt:20};
  const once = C.normalizeBook(x);
  assert.deepEqual(C.normalizeBook(once), once);
});
