// The reminder service (reminder-worker/worker.js). Everything here is made up; nothing calls a real push service.
const { test, before } = require('node:test'); const assert = require('node:assert');
const nodeCrypto = require('node:crypto');

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const CODE = 'made-up-code-for-tests', APP = 'https://cheungeric02.github.io', SERVICE = 'https://reminders.example';
const NONE = { read: '', release: '' };
const utc = (s) => Date.parse(s + 'Z');
let W;
const logged = [];
before(async () => {
  for (const name of ['log', 'info', 'warn', 'error']) console[name] = (...a) => logged.push(a.join(' '));
  W = await import('../reminder-worker/worker.js');
});

// ---------------------------------------------------------------- Fakes
// KV as Cloudflare describes it: a write shows at once where it was made and up to 60 s later elsewhere ("not there"
// answers are remembered too), and a second write to a key within a second fails.
function cloud(start) {
  const c = { now: start, store: new Map(), wroteAt: new Map(), ops: [], failing: null, sleeps: 0 };
  c.at = (place) => {
    const cache = new Map();
    const change = (op, key, value) => {
      c.ops.push(op + ' ' + key);
      if (c.failing && c.failing(op, key)) throw new Error('KV PUT failed: 500');
      if (c.now - (c.wroteAt.get(key) ?? -Infinity) < 1000) throw new Error('KV PUT failed: 429 Too Many Requests');
      c.wroteAt.set(key, c.now);
      if (value === null) c.store.delete(key); else c.store.set(key, value);
      cache.set(key, { value, until: c.now + 60000 });
    };
    return {
      async get(key) {
        c.ops.push('get ' + key);
        const hit = cache.get(key);
        if (hit && hit.until > c.now) return hit.value;
        const value = c.store.get(key) ?? null;
        cache.set(key, { value, until: c.now + 60000 });
        return value;
      },
      async put(key, value) { assert.equal(typeof value, 'string'); change('put', key, value); },
      async delete(key) { change('delete', key, null); },
      async list({ prefix, limit }) {
        c.ops.push('list ' + prefix);
        return { keys: [...c.store.keys()].filter((k) => k.startsWith(prefix)).sort().slice(0, limit).map((name) => ({ name })), list_complete: true };
      },
    };
  };
  c.json = (key) => (c.store.has(key) ? JSON.parse(c.store.get(key)) : null);
  c.writes = () => c.ops.filter((o) => /^(put|delete)/.test(o));
  return c;
}
// A service with its own cloud, and a push service whose answers the test chooses.
function service(start = utc('2026-12-27T12:00:00')) {
  const c = cloud(start), s = { cloud: c, pushes: [], answer: () => 201, kv: c.at('here') };
  s.env = { KV: s.kv, SETUP_CODE: CODE };
  s.deps = {
    now: () => c.now, sleep: async (ms) => { c.sleeps++; c.now += ms; }, memory: { testAt: 0 },
    fetch: async (url, init) => {
      s.pushes.push({ url, init });
      const a = s.answer(url, s.pushes.length);
      if (a instanceof Error) throw a;
      return new Response(null, { status: a });
    },
  };
  s.tick = (env = s.env) => W.tick(env, s.deps);
  s.call = async (method, path, body, o = {}) => {
    const headers = { Origin: APP, Authorization: 'Bearer ' + CODE, ...o.headers };
    for (const k of Object.keys(headers)) if (headers[k] === null) delete headers[k];
    const init = { method, headers };
    if (body !== undefined) init.body = typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body);
    const res = await W.handle(new Request(SERVICE + path, init), o.env || s.env, s.deps);
    const raw = await res.text();
    return { status: res.status, body: raw ? JSON.parse(raw) : null, headers: res.headers };
  };
  s.ready = async () => { await s.tick(); c.now += 5 * MIN; return s; };       // key made and settled
  return s;
}
function phone(address = 'https://fcm.googleapis.com/fcm/send/made-up-1') {
  const ecdh = nodeCrypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = nodeCrypto.randomBytes(16);
  return { ecdh, auth, sub: { endpoint: address, expirationTime: null, keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') } } };
}
// What a phone does with the message, written with Node's own crypto rather than the service's code.
function decrypt(body, p) {
  const b = Buffer.from(body), salt = b.subarray(0, 16), theirs = b.subarray(21, 21 + b[20]), sealed = b.subarray(21 + b[20]);
  const hkdf = (key, s, info, n) => Buffer.from(nodeCrypto.hkdfSync('sha256', key, s, info, n));
  const secret = hkdf(p.ecdh.computeSecret(theirs), p.auth, Buffer.concat([Buffer.from('WebPush: info\0'), p.ecdh.getPublicKey(), theirs]), 32);
  const d = nodeCrypto.createDecipheriv('aes-128-gcm', hkdf(secret, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(secret, salt, 'Content-Encoding: nonce\0', 12));
  d.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]);
  assert.equal(plain.at(-1), 2, 'ends with the last-record mark');
  return plain.subarray(0, -1).toString();
}
const prefs = (o) => ({ read: true, time: '20:00', release: false, tz: 'America/Toronto', dayEndsHour: 0, ...o });
const state = (o) => ({ prefs: prefs(), read: { day: '2026-12-27', done: false }, releases: [], ...o });
// Runs due() every `step` minutes the way the schedule does, remembering what was sent.
function simulate(from, to, prefsAt, o = {}) {
  const sent = { read: null, release: null }, out = [];
  for (let now = from; now < to; now += (o.step || 5) * MIN) {
    if (o.skip && o.skip(now)) continue;
    const p = typeof prefsAt === 'function' ? prefsAt(now) : prefsAt, d = W.due(now, p, o.read ? o.read(now) : null, o.releases || [], sent);
    for (const kind of ['read', 'release']) if (d[kind]) { sent[kind] = { day: d[kind], at: now }; out.push({ kind, day: d[kind], at: now }); }
  }
  return out;
}
const localTime = (ts, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(ts).replace(', ', ' ');

// ---------------------------------------------------------------- When is something due?
test('due: from her time until just under an hour later, once', () => {
  const at = (hhmm) => utc('2026-12-28T' + hhmm) , p = prefs();               // 20:00 in Toronto is 01:00 UTC the next day
  assert.deepEqual(W.due(at('00:55:00'), p, null, [], null), NONE);
  assert.deepEqual(W.due(at('00:59:59'), p, null, [], null), NONE);
  assert.deepEqual(W.due(at('01:00:00'), p, null, [], null), { read: '2026-12-27', release: '' });
  assert.deepEqual(W.due(at('01:59:59'), p, null, [], null), { read: '2026-12-27', release: '' });
  assert.deepEqual(W.due(at('02:00:00'), p, null, [], null), NONE);
  assert.deepEqual(W.due(at('01:05:00'), p, null, [], { read: { day: '2026-12-27', at: at('01:00:00') } }), NONE);
  assert.deepEqual(W.due(at('01:00:00'), p, null, [], { read: { day: '2026-12-26', at: at('01:00:00') - DAY } }), { read: '2026-12-27', release: '' });
  assert.deepEqual(W.due(at('01:00:00'), prefs({ read: false }), null, [], null), NONE);
});
test('due: reading stops it; a record from another day does not', () => {
  const now = utc('2026-12-28T01:10:00');
  assert.deepEqual(W.due(now, prefs(), { day: '2026-12-27', done: true }, [], null), NONE);
  assert.equal(W.due(now, prefs(), { day: '2026-12-27', done: false }, [], null).read, '2026-12-27');
  assert.equal(W.due(now, prefs(), { day: '2026-12-26', done: true }, [], null).read, '2026-12-27');
  assert.equal(W.due(now, prefs(), { day: '2026-12-26', done: true, last: '2026-12-25' }, [], null).read, '2026-12-27');
});
test('due: an hour that runs past midnight still belongs to the day before', () => {
  const p = prefs({ time: '23:45' }), late = utc('2026-12-28T05:10:00');       // 00:10 on the 28th
  assert.equal(W.due(late, p, null, [], null).read, '2026-12-27');
  assert.equal(W.due(late, p, { day: '2026-12-28', done: false }, [], null).read, '2026-12-27');
  assert.deepEqual(W.due(late, p, { day: '2026-12-28', done: false, last: '2026-12-27' }, [], null), NONE, 'she read on the 27th');
  assert.deepEqual(W.due(late, p, { day: '2026-12-28', done: true }, [], null), NONE, 'she has just read');
  assert.deepEqual(W.due(late, p, null, [], { read: { day: '2026-12-27', at: late - 25 * MIN } }), NONE);
});
test('due: a time after midnight but before her day ends is the day before', () => {
  const now = utc('2026-12-28T06:30:00');                                      // 01:30 on the 28th
  for (const [ends, day] of [[0, '2026-12-28'], [1, '2026-12-28'], [2, '2026-12-27'], [3, '2026-12-27'], [5, '2026-12-27']]) {
    assert.equal(W.due(now, prefs({ time: '01:30', dayEndsHour: ends }), null, [], null).read, day, 'day ends at ' + ends);
  }
  const p = prefs({ time: '01:45', dayEndsHour: 2 }), after = utc('2026-12-28T07:20:00');   // 02:20, past the day's end
  assert.equal(W.due(after, p, null, [], null).read, '2026-12-27');
  assert.deepEqual(W.due(after, p, { day: '2026-12-28', done: false, last: '2026-12-27' }, [], null), NONE);
});
test('due: the reading day is the same as Core.dayKey in the app', () => {
  const Core = require('./load-core').loadCore();
  process.env.TZ = 'America/Toronto';                     // Core.dayKey uses the computer's own zone; load-core sets UTC
  for (let ends = 0; ends <= 5; ends++) for (let h = 0; h < 24; h++) {
    const now = utc('2026-07-10T00:00:00') + h * HOUR + 7 * MIN, local = new Date(now);
    const time = String(local.getHours()).padStart(2, '0') + ':00';
    const day = W.due(now, prefs({ time, dayEndsHour: ends }), null, [], null).read;
    assert.equal(day, Core.dayKey(now, ends), time + ', day ends at ' + ends);
    assert.deepEqual(W.due(now, prefs({ time, dayEndsHour: ends }), { day: Core.dayKey(now, ends), done: true }, [], null), NONE);
  }
  process.env.TZ = 'UTC';
});
test('due: exactly one reminder per day, for every hour, day end and clock change', () => {
  const zones = { 'America/Toronto': ['2027-03-14', '2026-11-01'], 'Europe/London': ['2027-03-28', '2026-10-25'], 'Australia/Lord_Howe': ['2026-10-04', '2027-04-04'],
    'Asia/Beirut': ['2027-03-28', '2026-10-25'], 'Asia/Tokyo': ['2027-03-14'] };
  for (const [tz, dates] of Object.entries(zones)) for (const date of dates) for (let ends = 0; ends <= 5; ends += tz === 'America/Toronto' ? 1 : 3) for (let h = 0; h < 24; h += tz === 'America/Toronto' ? 1 : 2) {
    const p = prefs({ tz, dayEndsHour: ends, time: String(h).padStart(2, '0') + ':30' }), note = [tz, date, p.time, 'day ends at ' + ends].join(' ');
    const out = simulate(utc(date + 'T00:00:00') - 1.5 * DAY, utc(date + 'T00:00:00') + 2.5 * DAY, p, { step: 30 });
    assert.equal(new Set(out.map((x) => x.day)).size, out.length, note + ': a day twice');
    assert.ok(out.length >= 3 && out.length <= 5, note + ': ' + out.length);
    out.slice(1).forEach((x, i) => {
      const gap = (x.at - out[i].at) / HOUR;
      assert.ok(gap >= 22.5 && gap <= 25.5, note + ': ' + gap + ' hours apart');
      assert.equal(utc(x.day + 'T00:00:00') - utc(out[i].day + 'T00:00:00'), DAY, note + ': a day missing');
    });
  }
});
test('due: a time that does not exist moves on by the hour; a time that happens twice counts once', () => {
  const spring = simulate(utc('2027-03-14T00:00:00'), utc('2027-03-15T00:00:00'), prefs({ time: '02:30' }));
  assert.deepEqual(spring.map((x) => localTime(x.at, 'America/Toronto')), ['2027-03-14 03:30']);
  const autumn = simulate(utc('2026-11-01T00:00:00'), utc('2026-11-01T23:00:00'), prefs({ time: '01:30' }));
  assert.deepEqual(autumn.map((x) => new Date(x.at).toISOString()), ['2026-11-01T05:30:00.000Z']);
});
test('due: skipped and late runs', () => {
  const from = utc('2026-12-28T00:00:00'), to = from + DAY;
  const late = simulate(from + 2 * MIN, to, prefs(), { skip: (t) => t < utc('2026-12-28T01:40:00') });
  assert.equal(late.length, 1);
  assert.equal(simulate(from, to, prefs(), { skip: (t) => t >= utc('2026-12-28T01:00:00') && t < utc('2026-12-28T02:00:00') }).length, 0, 'more than an hour late is dropped');
});
test('due: changing the time or the end of the day does not send twice', () => {
  const from = utc('2026-12-27T12:00:00'), changed = utc('2026-12-28T01:30:00');   // 20:30
  const later = simulate(from, utc('2026-12-28T12:00:00'), (t) => prefs({ time: t < changed ? '20:00' : '21:00' }));
  assert.deepEqual(later.map((x) => x.day), ['2026-12-27']);
  const night = utc('2026-12-28T05:30:00');                                      // 00:30 on the 28th
  const ends = simulate(from, night + 3 * HOUR, (t) => prefs({ time: '00:30', dayEndsHour: t < night + 10 * MIN ? 5 : 0 }));
  assert.equal(ends.filter((x) => x.at >= night).length, 1);
});
test('due: a phone in a new time zone', () => {
  const from = utc('2026-12-20T00:00:00'), to = from + 6 * DAY, trips = [['America/Toronto', 'Asia/Tokyo'], ['America/Toronto', 'Europe/Paris'], ['Pacific/Honolulu', 'Pacific/Auckland'], ['Etc/GMT+12', 'Pacific/Kiritimati']];
  for (const [a, b] of trips.concat(trips.map((t) => [t[1], t[0]]))) for (let h = 0; h < 24; h += 3) for (const back of [0, 1]) {
    const move = from + 2 * DAY + h * HOUR;
    const out = simulate(from, to, (t) => prefs({ tz: t < move || (back && t >= move + 20 * HOUR) ? a : b, release: true }), { step: 30, releases: ['2026-12-22', '2026-12-23'] });
    for (const kind of ['read', 'release']) {
      const some = out.filter((x) => x.kind === kind);
      assert.equal(new Set(some.map((x) => x.day)).size, some.length, [a, b, h, back, kind].join(' ') + ': a day twice');
      if (kind === 'read') some.slice(1).forEach((x, i) => assert.ok(x.at - some[i].at >= 6 * HOUR, [a, b, h, back].join(' ') + ': too close'));
    }
  }
});
test('due: release day, 9:00 to 21:00 by the calendar, once however many books', () => {
  const p = prefs({ read: false, release: true, dayEndsHour: 5 }), books = ['2026-12-27', '2027-01-05'];
  assert.deepEqual(W.due(utc('2026-12-27T13:59:00'), p, null, books, null), NONE);
  assert.deepEqual(W.due(utc('2026-12-27T14:00:00'), p, null, books, null), { read: '', release: '2026-12-27' });
  assert.deepEqual(W.due(utc('2026-12-28T01:59:00'), p, null, books, null), { read: '', release: '2026-12-27' });
  assert.deepEqual(W.due(utc('2026-12-28T02:00:00'), p, null, books, null), NONE);
  assert.deepEqual(W.due(utc('2026-12-28T15:00:00'), p, null, books, null), NONE);
  assert.deepEqual(simulate(utc('2026-12-26T00:00:00'), utc('2027-01-08T00:00:00'), p, { releases: books }).map((x) => localTime(x.at, p.tz)), ['2026-12-27 09:00', '2027-01-05 09:00']);
  assert.deepEqual(W.due(utc('2026-12-27T15:00:00'), { ...p, release: false }, null, books, null), NONE);
});
test('due: odd stored data sends nothing and never throws', () => {
  const now = utc('2026-12-28T01:00:00');
  const odd = [null, undefined, 5, 'x', {}, [], prefs({ tz: 'Not/AZone' }), prefs({ tz: '' }), prefs({ tz: undefined }), prefs({ tz: null }), prefs({ tz: 5 }), prefs({ tz: '+05:00' }),
    prefs({ time: '25:00' }), prefs({ time: '8:00' }), prefs({ time: null }), prefs({ read: 'yes' })];
  for (const p of odd) assert.deepEqual(W.due(now, p, null, null, null), NONE, JSON.stringify(p));
  assert.equal(W.due(now, prefs({ dayEndsHour: 'x' }), 'x', 'x', {}).read, '2026-12-27');
  assert.deepEqual(W.due(utc('2026-12-27T15:00:00'), prefs({ release: true }), null, 'x', null), NONE);
});

// ---------------------------------------------------------------- Encryption and signing
const RFC = {                                             // RFC 8291, section 5 and appendix A
  text: 'When I grow up, I want to be a watermelon', auth: 'BTBZMqHH6r4Tts7J_aSIgg', salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};
test('encryption matches the published example, byte for byte', async () => {
  const pub = Buffer.from(RFC.asPublic, 'base64url'), alg = { name: 'ECDH', namedCurve: 'P-256' };
  const xy = { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') };
  const pair = { privateKey: await crypto.subtle.importKey('jwk', { ...xy, d: RFC.asPrivate }, alg, false, ['deriveBits']), publicKey: await crypto.subtle.importKey('jwk', xy, alg, true, []) };
  const out = await W.encrypt(RFC.text, { p256dh: RFC.uaPublic, auth: RFC.auth }, { salt: new Uint8Array(Buffer.from(RFC.salt, 'base64url')), pair });
  assert.equal(Buffer.from(out).toString('base64url'), RFC.body);
  const ecdh = nodeCrypto.createECDH('prime256v1'); ecdh.setPrivateKey(Buffer.from(RFC.uaPrivate, 'base64url'));
  assert.equal(decrypt(Buffer.from(RFC.body, 'base64url'), { ecdh, auth: Buffer.from(RFC.auth, 'base64url') }), RFC.text, 'the test decrypts it too');
});
test('encryption: a phone can read it, and no two messages look alike', async () => {
  const p = phone(), a = await W.encrypt('{"kind":"read"}', p.sub.keys), b = await W.encrypt('{"kind":"read"}', p.sub.keys);
  assert.equal(decrypt(a, p), '{"kind":"read"}'); assert.equal(decrypt(b, p), '{"kind":"read"}');
  assert.notDeepEqual(a.subarray(0, 16), b.subarray(0, 16)); assert.notDeepEqual(a.subarray(21, 86), b.subarray(21, 86));
});
function checkSignature(header, key, origin, now) {
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header);
  assert.ok(m, header); assert.equal(m[4], key);
  const raw = Buffer.from(key, 'base64url'), jwk = { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') };
  assert.ok(nodeCrypto.verify('sha256', Buffer.from(m[1] + '.' + m[2]), { key: nodeCrypto.createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url')));
  assert.deepEqual(JSON.parse(Buffer.from(m[1], 'base64url')), { typ: 'JWT', alg: 'ES256' });
  const c = JSON.parse(Buffer.from(m[2], 'base64url'));
  assert.deepEqual(Object.keys(c).sort(), ['aud', 'exp', 'sub']);
  assert.equal(c.aud, origin); assert.equal(c.sub, APP + '/booknook/');
  assert.ok(c.exp * 1000 > now + HOUR && c.exp * 1000 < now + DAY);
}

// ---------------------------------------------------------------- The key pair
test('key: only the schedule makes it, and it is handed out once it has settled', async () => {
  const s = service();
  assert.deepEqual([(await s.call('GET', '/key')).status, (await s.call('GET', '/key')).body.error], [503, 'getting-ready']);
  assert.equal(s.cloud.writes().length, 0);
  s.cloud.now += 5 * MIN; await s.tick();
  assert.equal((await s.call('GET', '/key')).status, 503);
  s.cloud.now += 5 * MIN;
  const k = await s.call('GET', '/key', undefined, { headers: { Authorization: null, Origin: null } });
  assert.equal(k.status, 200); assert.equal(Buffer.from(k.body.key, 'base64url').length, 65);
  assert.deepEqual(Object.keys(k.body), ['key']);
  await s.tick(); s.cloud.now += 5 * MIN; await s.tick();
  assert.equal((await s.call('GET', '/key')).body.key, k.body.key, 'later runs keep it');
});
test('key: two overlapping first runs in different places never leave two keys in use', async () => {
  for (const apart of [0, 400, 1500, 30000, 59000]) {
    const s = service(), c = s.cloud, places = ['toronto', 'paris', 'tokyo'].map((p) => ({ KV: c.at(p), SETUP_CODE: CODE }));
    for (const env of places) await s.call('GET', '/key', undefined, { env });    // every place remembers "no key yet"
    await Promise.all([s.tick(places[0]).catch(() => {}), apart ? null : s.tick(places[1]).catch(() => {})]);
    if (apart) { c.now += apart; await s.tick(places[1]).catch(() => {}); }
    const given = new Set();
    for (let t = 0; t < 15 * MIN; t += 10000) {
      c.now += 10000;
      if (t % (5 * MIN) === 0 && t) await s.tick(places[2]);
      for (const env of places) { const r = await s.call('GET', '/key', undefined, { env }); if (r.status === 200) given.add(r.body.key); }
    }
    assert.equal(given.size, 1, apart + ' ms apart');
    assert.equal([...given][0], c.json('vapid').pub);
  }
});
test('not set up: everything is refused, nothing is written, nothing is sent', async () => {
  for (const change of [{ SETUP_CODE: undefined }, { SETUP_CODE: '' }, { SETUP_CODE: '  ' }, { KV: undefined }, { KV: 'typed as text' }]) {
    const s = service(), env = { ...s.env, ...change };
    await s.tick(env);
    for (const [m, p] of [['GET', '/key'], ['PUT', '/state'], ['PUT', '/sub'], ['DELETE', '/sub'], ['POST', '/test']]) {
      for (const Authorization of ['Bearer ' + CODE, 'Bearer ', 'Bearer undefined', null]) {
        const r = await s.call(m, p, m === 'GET' ? undefined : {}, { env, headers: { Authorization } });
        assert.deepEqual([r.status, r.body.error], [503, 'not-set-up'], m + ' ' + p);
      }
    }
    assert.equal(s.cloud.writes().length, 0); assert.equal(s.pushes.length, 0);
  }
});

// ---------------------------------------------------------------- Who may ask what
test('wrong or missing code: 401 on every route but /key, and nothing is read or written', async () => {
  const s = await service().ready(); s.cloud.ops.length = 0;
  for (const [m, p] of [['PUT', '/state'], ['PUT', '/sub'], ['DELETE', '/sub'], ['POST', '/test']]) {
    for (const Authorization of [null, 'Bearer wrong', 'Bearer ' + CODE + 'x', 'Bearer ' + CODE.slice(1), CODE, 'Basic ' + CODE, 'Bearer ' + CODE.toUpperCase()]) {
      const r = await s.call(m, p, state(), { headers: { Authorization } });
      assert.deepEqual([r.status, r.body], [401, { error: 'wrong-code' }]);
      assert.equal(r.headers.get('Access-Control-Allow-Origin'), APP, 'the app must be able to read the answer');
    }
  }
  assert.deepEqual(s.cloud.ops, []);
  const spaced = await s.call('PUT', '/state', state(), { env: { ...s.env, SETUP_CODE: ' ' + CODE + '\n' } });
  assert.equal(spaced.status, 200, 'a stray space or line break when pasting the code does not matter');
});
test('web addresses: the app and the one extra origin only', async () => {
  const s = await service().ready(), get = (Origin, EXTRA_ORIGIN) => s.call('GET', '/key', undefined, { headers: { Origin }, env: { ...s.env, EXTRA_ORIGIN } });
  assert.equal((await get(APP)).headers.get('Access-Control-Allow-Origin'), APP);
  for (const bad of ['https://evil.example', 'http://cheungeric02.github.io', APP + '.evil.example', 'https://x.cheungeric02.github.io', 'null']) {
    const r = await get(bad);
    assert.equal(r.status, 403); assert.equal(r.headers.get('Access-Control-Allow-Origin'), null, bad);
  }
  for (const extra of ['https://trial.example', 'https://trial.example/', ' https://trial.example/page/ ']) assert.equal((await get('https://trial.example', extra)).status, 200);
  assert.equal((await get(APP, 'https://trial.example')).status, 200);
  for (const extra of ['*', 'null', '', 'data:,x', 'http://trial.example', 'https://']) for (const o of ['null', 'https://trial.example', 'http://trial.example']) {
    assert.equal((await get(o, extra)).status, 403, o + ' with ' + extra);
  }
});
test('preflight allows what the app sends', async () => {
  const s = await service().ready();
  const r = await s.call('OPTIONS', '/state', undefined, { headers: { Authorization: null, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization,content-type' } });
  assert.equal(r.status, 204); assert.equal(r.body, null);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), APP);
  for (const m of ['GET', 'PUT', 'POST', 'DELETE']) assert.ok(r.headers.get('Access-Control-Allow-Methods').split(', ').includes(m));
  assert.equal(r.headers.get('Access-Control-Allow-Headers').toLowerCase(), 'authorization, content-type');
  assert.equal(r.headers.get('Vary'), 'Origin');
  const bad = await s.call('OPTIONS', '/state', undefined, { headers: { Origin: 'https://evil.example' } });
  assert.equal(bad.headers.get('Access-Control-Allow-Origin'), null);
});
test('unknown routes: 404', async () => {
  const s = await service().ready();
  for (const [m, p] of [['GET', '/'], ['GET', '/state'], ['POST', '/key'], ['PUT', '/test'], ['PUT', '/state/'], ['PUT', '/constructor']]) {
    const r = await s.call(m, p, m === 'GET' ? undefined : {});
    assert.deepEqual([r.status, r.body.error], [404, 'not-found'], m + ' ' + p);
  }
});

// ---------------------------------------------------------------- PUT /state
test('state: stored as sent, unknown fields dropped, only changed parts written', async () => {
  const s = await service().ready(), c = s.cloud;
  const first = state({ prefs: { ...prefs(), title: 'x' }, releases: ['2027-01-05', '2026-12-30', '2027-01-05'], extra: 'x' });
  assert.deepEqual([(await s.call('PUT', '/state', first)).status, c.writes().slice(1).sort()], [200, ['put prefs', 'put read', 'put releases']]);
  assert.deepEqual(c.json('prefs'), prefs()); assert.deepEqual(c.json('releases'), ['2026-12-30', '2027-01-05']);
  assert.deepEqual(c.json('read'), { day: '2026-12-27', done: false, last: '' });
  c.now += 5000; c.ops.length = 0;
  assert.equal((await s.call('PUT', '/state', first)).status, 200);
  assert.deepEqual(c.writes(), []);
  await s.call('PUT', '/state', { ...first, read: { day: '2026-12-27', done: true } });
  assert.deepEqual(c.writes(), ['put read']);
  c.now += 5000; await s.call('PUT', '/state', { ...first, read: { day: '2026-12-28', done: false } });
  assert.deepEqual(c.json('read'), { day: '2026-12-28', done: false, last: '2026-12-27' }, 'remembers the day before');
  c.now += 5000; await s.call('PUT', '/state', { prefs: prefs({ time: '21:15' }) });
  assert.equal(c.json('prefs').time, '21:15'); assert.equal(c.json('read').day, '2026-12-28', 'one part on its own is fine');
});
test('state: anything malformed is 400 and nothing is written', async () => {
  const s = await service().ready(), days = (n) => Array.from({ length: n }, (x, i) => new Date(utc('2027-01-01T00:00:00') + i * DAY).toISOString().slice(0, 10));
  s.cloud.ops.length = 0;
  const bad = ['', 'x', 'null', '5', '[]', '"x"', '{}', '{"prefs":', new Uint8Array([0x7b, 0xff, 0x7d]),
    ...[{ read: 1 }, { time: '24:00' }, { time: '8:00' }, { time: ['20:00'] }, { time: '20:00\n' }, { release: null }, { dayEndsHour: 6 }, { dayEndsHour: -1 }, { dayEndsHour: 1.5 }, { dayEndsHour: '0' }].map((p) => state({ prefs: prefs(p) })),
    state({ prefs: null }), state({ prefs: [] }), state({ read: null }), state({ read: { day: '2026-02-30', done: true } }), state({ read: { day: '2026-12-27' } }), state({ read: { day: 20261227, done: true } }),
    state({ releases: null }), state({ releases: {} }), state({ releases: ['2027'] }), state({ releases: ['2027-13-01'] }), state({ releases: [['2027-01-01']] }), state({ releases: days(101) }),
    JSON.stringify(state()) + ' '.repeat(4096)];
  for (const b of bad) { const r = await s.call('PUT', '/state', b); assert.deepEqual([r.status, r.body.error], [400, 'bad-body'], typeof b === 'string' ? b.slice(0, 80) : JSON.stringify(b).slice(0, 200)); }
  for (const tz of ['Not/AZone', '', '+05:00', 5, null, 'x'.repeat(100)]) {
    assert.deepEqual((await s.call('PUT', '/state', state({ prefs: prefs({ tz }) }))).body, { error: 'bad-time-zone' });
  }
  assert.deepEqual(s.cloud.writes(), []);
  assert.equal((await s.call('PUT', '/state', state({ releases: days(100) }))).status, 200, '100 dates fit');
});
test('state: a refused write is tried again; if it keeps failing the app is told to come back', async () => {
  const s = await service().ready(), c = s.cloud;
  await s.call('PUT', '/state', state());
  const quick = await s.call('PUT', '/state', state({ read: { day: '2026-12-27', done: true } }));   // same second
  assert.equal(quick.status, 200); assert.equal(c.json('read').done, true); assert.equal(c.sleeps, 1);
  c.failing = (op, key) => key === 'releases';
  const r = await s.call('PUT', '/state', state({ prefs: prefs({ time: '07:00' }), releases: ['2027-01-05'] }));
  assert.deepEqual([r.status, r.body.error, r.headers.get('Retry-After')], [503, 'busy', '5']);
  c.failing = null; c.now += 5000;
  assert.equal((await s.call('PUT', '/state', state({ prefs: prefs({ time: '07:00' }), releases: ['2027-01-05'] }))).status, 200);
  assert.deepEqual([c.json('prefs').time, c.json('releases')], ['07:00', ['2027-01-05']]);
});

// ---------------------------------------------------------------- Devices
test('push addresses: real push services over https only', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc:DEF', 'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://wns2-by3p.notify.windows.com/w/?token=abc%3d']) assert.equal(W.pushAddressOk(ok), true, ok);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://fcm.googleapis.com:443/x', 'https://me@fcm.googleapis.com/x', 'https://me:pw@fcm.googleapis.com/x',
    'https://fcm.googleapis.com@evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evil.example/fcm.googleapis.com/x', 'https://evilfcm.googleapis.com/x', 'https://x.fcm.googleapis.com/x',
    'https://notify.windows.com/x', 'https://evilnotify.windows.com/x', 'https://x.notify.windows.com.evil.example/x', 'https://fcm.googleapis.com./x', 'https://fcm%2egoogleapis.com/x', 'https://ｆcm.googleapis.com/x',
    'https:\\\\fcm.googleapis.com\\x', ' https://fcm.googleapis.com/x', 'https://fcm.google\napis.com/x', 'HTTPS://FCM.googleapis.com/x', 'https:/fcm.googleapis.com/x', '//fcm.googleapis.com/x', 'https://127.0.0.1/x',
    'https://fcm.googleapis.com', 'https://fcm.googleapis.com/' + 'x'.repeat(2048), '', 'x', null, undefined, 5, ['https://fcm.googleapis.com/x']]) assert.equal(W.pushAddressOk(bad), false, String(bad).slice(0, 80));
});
test('devices: saved, replaced, removed; five at most', async () => {
  const s = await service().ready(), c = s.cloud, add = (id, address) => s.call('PUT', '/sub', { id, sub: phone(address).sub });
  const p = phone();
  assert.equal((await s.call('PUT', '/sub', { id: 'phone-1', sub: p.sub })).status, 200);
  assert.deepEqual(c.json('sub:phone-1'), { endpoint: p.sub.endpoint, keys: p.sub.keys });
  c.now += 2000; c.ops.length = 0;
  await s.call('PUT', '/sub', { id: 'phone-1', sub: p.sub }); assert.deepEqual(c.writes(), [], 'the same again writes nothing');
  for (let i = 2; i <= 5; i++) assert.equal((await add('phone-' + i, 'https://fcm.googleapis.com/fcm/send/made-up-' + i)).status, 200);
  const six = await add('phone-6', 'https://fcm.googleapis.com/fcm/send/made-up-6');
  assert.deepEqual([six.status, six.body.error, c.json('sub:phone-6')], [409, 'too-many-devices', null]);
  assert.equal((await add('phone-3', 'https://fcm.googleapis.com/fcm/send/new-3')).status, 200, 'a known device can always renew');
  assert.equal((await add('phone-7', 'https://fcm.googleapis.com/fcm/send/made-up-2')).status, 200, 'the same phone under a new id takes its old place');
  assert.equal(c.json('sub:phone-2'), null);
  assert.equal((await s.call('DELETE', '/sub', { id: 'phone-1' })).status, 200); assert.equal(c.json('sub:phone-1'), null);
  c.now += 2000; assert.equal((await s.call('DELETE', '/sub', { id: 'phone-1' })).status, 200, 'removing it again is fine');
});
test('devices: malformed subscriptions are 400', async () => {
  const s = await service().ready(), good = phone().sub, keys = (o) => ({ ...good, keys: { ...good.keys, ...o } });
  s.cloud.ops.length = 0;
  for (const id of [undefined, '', 5, 'a b', 'a/b', 'x'.repeat(65), 'sub:x']) for (const [m, p] of [['PUT', '/sub'], ['DELETE', '/sub'], ['POST', '/test']]) assert.equal((await s.call(m, p, { id, sub: good })).status, 400, m + ' ' + id);
  for (const sub of [undefined, null, 'x', {}, { endpoint: good.endpoint }, keys({ auth: 'short' }), keys({ auth: undefined }), keys({ p256dh: 'A'.repeat(87) }), keys({ p256dh: good.keys.p256dh + '=' })]) {
    assert.deepEqual((await s.call('PUT', '/sub', { id: 'a', sub })).body, { error: 'bad-body' }, JSON.stringify(sub));
  }
  assert.deepEqual((await s.call('PUT', '/sub', { id: 'a', sub: { ...good, endpoint: 'https://evil.example/x' } })).body, { error: 'bad-address' });
  assert.deepEqual(s.cloud.writes(), []);
});

// ---------------------------------------------------------------- POST /test
test('test button: that device only, at most once in 10 seconds', async () => {
  const s = await service().ready(), a = phone(), b = phone('https://updates.push.services.mozilla.com/wpush/v2/made-up-2');
  await s.call('PUT', '/sub', { id: 'a', sub: a.sub }); await s.call('PUT', '/sub', { id: 'b', sub: b.sub });
  assert.deepEqual([(await s.call('POST', '/test', { id: 'nobody' })).status, s.pushes.length], [404, 0]);
  const [one, two] = await Promise.all([s.call('POST', '/test', { id: 'b' }), s.call('POST', '/test', { id: 'b' })]);
  assert.deepEqual([one.status, two.status].sort(), [200, 429]);
  assert.deepEqual(s.pushes.map((p) => p.url), [b.sub.endpoint]);
  const { init } = s.pushes[0], key = (await s.call('GET', '/key')).body.key;
  assert.equal(decrypt(init.body, b), '{"kind":"test"}');
  assert.deepEqual([init.method, init.redirect, init.headers.TTL, init.headers['Content-Encoding']], ['POST', 'manual', '300', 'aes128gcm']);
  checkSignature(init.headers.Authorization, key, 'https://updates.push.services.mozilla.com', s.cloud.now);
  s.cloud.now += 9000; s.deps.memory.testAt = 0;          // as if the request landed on another machine
  const soon = await s.call('POST', '/test', { id: 'b' });
  assert.deepEqual([soon.status, soon.body.error, soon.headers.get('Retry-After')], [429, 'too-soon', '10']);
  s.cloud.now += 1000; const far = { ...s.env, KV: s.cloud.at('far') };
  s.cloud.store.delete('sent:test'); await far.KV.get('sent:test');   // a place that remembers there was no test yet
  assert.equal((await s.call('POST', '/test', { id: 'b' })).status, 200);
  assert.equal((await s.call('POST', '/test', { id: 'b' }, { env: far })).status, 429, 'two quick taps, before the other place has heard');
  assert.equal(s.pushes.length, 2);
});
test('test button: says when it could not be sent', async () => {
  const s = await service().ready(); await s.call('PUT', '/sub', { id: 'a', sub: phone().sub });
  for (const [answer, status, error] of [[503, 502, 'push-failed'], [new Error('no connection'), 502, 'push-failed'], [403, 502, 'push-refused'], [302, 502, 'push-refused'], [410, 404, 'unknown-device']]) {
    s.cloud.now += 11000; s.pushes.length = 0; s.answer = () => answer;
    const r = await s.call('POST', '/test', { id: 'a' });
    assert.deepEqual([r.status, r.body.error, s.pushes.length], [status, error, 1]);
  }
  assert.equal(s.cloud.json('sub:a'), null, 'a dead address is removed');
});

// ---------------------------------------------------------------- The schedule
const EIGHT = utc('2026-12-28T01:00:00');                 // 20:00 on the 27th in Toronto
async function reader(o = {}, phones = [phone()]) {
  const s = await service(EIGHT - HOUR).ready();
  await s.call('PUT', '/state', state(o));
  for (let i = 0; i < phones.length; i++) await s.call('PUT', '/sub', { id: 'phone-' + i, sub: phones[i].sub });
  s.phones = phones; s.cloud.now = EIGHT; s.cloud.ops.length = 0;
  return s;
}
// Runs every 5 minutes for `minutes`.
async function every5(s, minutes) { for (let t = 0; t < minutes; t += 5) { await s.tick(); s.cloud.now += 5 * MIN; } }

test('schedule: idle runs write nothing and read two keys', async () => {
  const s = await reader(); s.cloud.now = EIGHT - 3 * HOUR;
  await every5(s, 60);
  assert.deepEqual([...new Set(s.cloud.ops)], ['get vapid', 'get prefs']); assert.equal(s.cloud.ops.length, 24);
  const off = await reader({ prefs: prefs({ read: false }) }); await every5(off, 60);
  assert.deepEqual([...new Set(off.cloud.ops)], ['get vapid', 'get prefs']); assert.equal(off.pushes.length, 0);
});
test('schedule: one reminder to every device, readable, with the right headers', async () => {
  const s = await reader({}, [phone(), phone('https://wns2-by3p.notify.windows.com/w/?token=made-up')]);
  await every5(s, 90);
  assert.equal(s.pushes.length, 2);
  const key = s.cloud.json('vapid').pub;
  s.pushes.forEach((p, i) => {
    const mine = s.phones.find((x) => x.sub.endpoint === p.url);
    assert.equal(decrypt(p.init.body, mine), '{"kind":"read"}');
    assert.deepEqual([p.init.headers.TTL, p.init.redirect], ['10800', 'manual']);
    checkSignature(p.init.headers.Authorization, key, new URL(p.url).origin, EIGHT);
  });
  assert.deepEqual(s.cloud.json('sent:read'), { day: '2026-12-27', at: EIGHT }); assert.deepEqual(s.cloud.writes(), ['put sent:read']);
});
test('schedule: reading first means no reminder; no devices means nothing is marked', async () => {
  const s = await reader({ read: { day: '2026-12-27', done: true } }); await every5(s, 60); assert.equal(s.pushes.length, 0);
  const none = await reader({}, []); await every5(none, 60); assert.deepEqual(none.cloud.writes(), []);
});
test('schedule: release day and reminder due together are two notifications, one run apart', async () => {
  const s = await reader({ prefs: prefs({ release: true }), releases: ['2026-12-27'] });
  await s.tick(); assert.equal(s.pushes.length, 1); s.cloud.now += 5 * MIN; await every5(s, 60);
  assert.deepEqual(s.pushes.map((p) => [decrypt(p.init.body, s.phones[0]), p.init.headers.TTL]), [['{"kind":"read"}', '10800'], ['{"kind":"release"}', '43200']]);
});
test('schedule: when no device could be reached it tries again, then stops', async () => {
  const s = await reader(); s.answer = (url, n) => (n < 3 ? (n === 1 ? 503 : new Error('no connection')) : 201);
  await every5(s, 60);
  assert.equal(s.pushes.length, 3); assert.equal(s.cloud.json('sent:read').at, EIGHT + 10 * MIN + 2 * 1100, 'the two take-backs each waited out the one-second limit');
  const down = await reader(); down.answer = () => 500; await every5(down, 120);
  assert.equal(down.pushes.length, 12, 'only inside the hour'); assert.equal(down.cloud.json('sent:read'), null);
});
test('schedule: a failed try puts back the earlier mark, not an empty one', async () => {
  const s = await reader(), old = { day: '2026-12-26', at: EIGHT - DAY }; s.cloud.store.set('sent:read', JSON.stringify(old));
  s.answer = () => 500; await s.tick(); assert.deepEqual(s.cloud.json('sent:read'), old);
});
test('schedule: one device reached is enough; dead addresses are removed', async () => {
  const s = await reader({}, [1, 2, 3].map((n) => phone('https://fcm.googleapis.com/fcm/send/made-up-' + n)));
  s.answer = (url) => ({ 1: 201, 2: 503, 3: 410 })[url.slice(-1)];
  await every5(s, 60);
  assert.equal(s.pushes.length, 3); assert.equal(s.cloud.json('sub:phone-2'), null); assert.ok(s.cloud.json('sub:phone-1'));
  for (const status of [404, 410]) { const one = await reader(); one.answer = () => status; await every5(one, 60); assert.deepEqual([one.pushes.length, one.cloud.json('sub:phone-0')], [1, null]); }
  const refused = await reader(); refused.answer = () => 403; await every5(refused, 60);
  assert.equal(refused.pushes.length, 1, 'no point in repeating'); assert.ok(refused.cloud.json('sub:phone-0'));
});
test('schedule: an address the app has just renewed is not removed', async () => {
  const s = await reader(), fresh = phone('https://fcm.googleapis.com/fcm/send/renewed');
  s.answer = () => { s.cloud.now += 2000; return 410; };
  const send = s.deps.fetch; s.deps.fetch = async (u, i) => { const r = await send(u, i); await s.call('PUT', '/sub', { id: 'phone-0', sub: fresh.sub }); s.cloud.now += 2000; return r; };
  await s.tick(); assert.equal(s.cloud.json('sub:phone-0').endpoint, fresh.sub.endpoint);
});
test('schedule: if the mark cannot be saved nothing goes out until it can', async () => {
  const s = await reader(); s.cloud.failing = (op, key) => key === 'sent:read';
  await assert.rejects(s.tick()); await assert.rejects(s.tick()); assert.equal(s.pushes.length, 0);
  s.cloud.failing = null; await every5(s, 30); assert.equal(s.pushes.length, 1);
});
test('schedule: the same phone stored twice gets one', async () => {
  const s = await reader(); s.cloud.store.set('sub:older-id', s.cloud.store.get('sub:phone-0'));
  await every5(s, 60); assert.equal(s.pushes.length, 1);
});
test('storage that is down: 503 for the app, and a scheduled run that ends quietly', async () => {
  const s = await service().ready(), down = async () => { throw new TypeError('KV GET failed for sub:phone-1'); };
  const env = { ...s.env, KV: { get: down, put: down, delete: down, list: down } };
  for (const [m, p, b] of [['GET', '/key'], ['PUT', '/state', state()], ['PUT', '/sub', { id: 'a', sub: phone().sub }], ['DELETE', '/sub', { id: 'a' }], ['POST', '/test', { id: 'a' }]]) {
    const r = await s.call(m, p, b, { env }); assert.deepEqual([r.status, r.body.error, r.headers.get('Access-Control-Allow-Origin')], [503, 'busy', APP], m + ' ' + p);
  }
  await W.default.scheduled({}, env);
});
test('schedule: a day of runs in changing places, with a phone that keeps reporting, sends one', async () => {
  const s = await reader(), places = ['a', 'b', 'c'].map((p) => ({ KV: s.cloud.at(p), SETUP_CODE: CODE }));
  for (let i = 0; i < 288; i++) { await s.tick(places[i % 3]); s.cloud.now += 4 * MIN; await s.call('PUT', '/state', state()); s.cloud.now += MIN; }
  assert.equal(s.pushes.length, 1);
});
test('schedule: never more than Cloudflare allows in one run', async () => {
  const s = await reader({ prefs: prefs({ release: true }), releases: ['2026-12-27'] }, [1, 2, 3, 4, 5].map((n) => phone('https://fcm.googleapis.com/fcm/send/made-up-' + n)));
  s.answer = () => 410; await s.tick(); assert.ok(s.cloud.ops.length + s.pushes.length < 50, String(s.cloud.ops.length + s.pushes.length));
});

// ---------------------------------------------------------------- The file itself
test('the file: only functions exported by name, no email address, plain fetch', async () => {
  for (const [name, v] of Object.entries(W)) if (name !== 'default') assert.equal(typeof v, 'function', name);
  assert.deepEqual(Object.keys(W.default).sort(), ['fetch', 'scheduled']);
  const source = require('fs').readFileSync('reminder-worker/worker.js', 'utf8');
  assert.doesNotMatch(source, /mailto:|[\w.]+@[\w.]+\.\w/); assert.doesNotMatch(source, /\r/); assert.doesNotMatch(source, /^import /m);
  const r = await W.default.fetch(new Request(SERVICE + '/key'), {}); assert.equal(r.status, 503);
  await W.default.scheduled({}, {});
});
test('nothing private was ever logged', () => {
  assert.ok(logged.length > 0);
  for (const line of logged) assert.doesNotMatch(line, new RegExp([CODE, 'googleapis', 'mozilla', 'windows', 'phone-', 'sub:', 'made-up', 'America'].join('|')), line);
});
