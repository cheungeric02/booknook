// Book Nook reminders: a small Cloudflare Worker that sends the daily reading reminder and the release-day
// notification. One file, no packages: paste it into the Cloudflare editor. Setup steps are in README.md.
//
// It needs: a KV namespace bound as KV, a secret SETUP_CODE, and the schedule */5 * * * *.
// Optional: EXTRA_ORIGIN, one more web address (https://…) that may use the service, for a trial copy.
//
// It is told only times, dates, on/off choices and the phone's notification address. Never a title or a note.
// Storage keys: vapid, prefs, read, releases, sub:<device id>, sent:read, sent:release, sent:test.
//
// Only export functions from this file (plus the default export): Cloudflare refuses other named exports.

const APP_ORIGIN = 'https://cheungeric02.github.io';
const APP_PAGE = APP_ORIGIN + '/booknook/';               // who is sending, for the push services (a page, not an email)
const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const MAX_BODY = 4096, MAX_DEVICES = 5, MAX_RELEASES = 100, MAX_ADDRESS = 2048;
const REMIND_FOR = HOUR;                                  // how long after her time a reminder may still go out
const REMIND_GAP = 6 * HOUR;                              // never two reading reminders closer together than this
const RELEASE_FROM = 9 * HOUR, RELEASE_TO = 21 * HOUR;    // local time of day
const KEY_SETTLE = 3 * MINUTE;                            // see makeKey
const TEST_GAP = 10000, PUSH_TIMEOUT = 10000;
const TTL = { read: 3 * 3600, release: 12 * 3600, test: 300 };   // seconds a push service keeps trying

// ---------------------------------------------------------------- When is something due?

let lastClock = { tz: '', format: null };                 // making a formatter is the slow part; one zone is in use at a time
function clock(tz) {
  if (lastClock.tz !== tz) {
    lastClock = { tz: tz, format: new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }) };
  }
  return lastClock.format;
}
function zoneOk(tz) {
  if (typeof tz !== 'string' || !/^[A-Za-z][A-Za-z0-9_+\/-]{0,63}$/.test(tz)) return false;
  try { clock(tz); return true; } catch (e) { return false; }
}
// The clock on the wall in tz at the moment ts, written as if it were UTC, so that plain arithmetic works on it.
function wall(ts, tz) {
  const p = {};
  clock(tz).formatToParts(ts).forEach(function (x) { p[x.type] = Number(x.value); });
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
// The moment the wall clock shows w. A time that happens twice (clocks go back): the first one. A time that is
// skipped (clocks go forward): as much later as the clock jumped, so 2:30 becomes 3:30.
function momentOf(w, tz) {
  const offset = function (ts) { return wall(ts, tz) - ts; };
  const a = w - offset(w - DAY), b = w - offset(w + DAY);
  const real = [a, b].filter(function (ts) { return wall(ts, tz) === w; });
  return real.length ? Math.min.apply(null, real) : a;
}
function dayOf(w) { return new Date(w).toISOString().slice(0, 10); }
function isTime(v) { return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v); }

// Which windows are open now, from her choices alone: { read, release, today }, each a 'YYYY-MM-DD' or ''.
// read: the reading day whose reminder may go out now. release: the calendar day. today: the reading day it is now,
// by the same rule as Core.dayKey in the app.
// Every calendar date has exactly one reminder moment, even when the clocks change, and it belongs to exactly one
// reading day: the date itself, or the day before when her time is earlier than the hour her day ends.
function openWindows(now, prefs) {
  const none = { read: '', release: '', today: '' };
  if (!prefs || !(prefs.read === true || prefs.release === true) || !zoneOk(prefs.tz)) return none;
  const ends = Number.isInteger(prefs.dayEndsHour) && prefs.dayEndsHour >= 0 && prefs.dayEndsHour <= 5 ? prefs.dayEndsHour * HOUR : 0;
  const w = wall(now, prefs.tz), midnight = Math.floor(w / DAY) * DAY;
  const out = { read: '', release: '', today: dayOf(wall(now - ends, prefs.tz)) };
  if (prefs.read === true && isTime(prefs.time)) {
    const at = Number(prefs.time.slice(0, 2)) * HOUR + Number(prefs.time.slice(3)) * MINUTE;
    [midnight, midnight - DAY].forEach(function (date) {  // yesterday's too: the hour may run past midnight
      const start = momentOf(date + at, prefs.tz);
      if (now >= start && now < start + REMIND_FOR) out.read = dayOf(at < ends ? date - DAY : date);
    });
  }
  if (prefs.release === true && w - midnight >= RELEASE_FROM && w - midnight < RELEASE_TO) out.release = dayOf(midnight);
  return out;
}
// Did she read on that day? read.last is the last day before read.day that she had read on (see withLast).
function readOn(read, day) { return !!read && ((read.day === day && read.done === true) || read.last === day); }
// A day counts as sent when it, or any later day, was sent. Later days matter when she flies west and a date repeats.
function sentFor(sent, day) { return !!sent && typeof sent.day === 'string' && sent.day >= day; }

// What should go out now: { read, release }, each the day to mark as sent, or ''.
// sent: { read, release }, each { day, at } or null.
export function due(now, prefs, read, releases, sent) {
  const open = openWindows(now, prefs), out = { read: '', release: '' }, s = sent || {};
  const tooSoon = !!s.read && now - s.read.at < REMIND_GAP;     // she changed her zone, time or day end just after one went out
  if (open.read && !readOn(read, open.read) && !readOn(read, open.today) && !sentFor(s.read, open.read) && !tooSoon) out.read = open.read;
  if (open.release && Array.isArray(releases) && releases.includes(open.release) && !sentFor(s.release, open.release)) out.release = open.release;
  return out;
}

// ---------------------------------------------------------------- Small helpers

const text = new TextEncoder();
function toB64(bytes) {
  let s = '';
  new Uint8Array(bytes).forEach(function (b) { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64(s) { return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), function (c) { return c.charCodeAt(0); }); }
function join() {
  const parts = Array.from(arguments), out = new Uint8Array(parts.reduce(function (n, p) { return n + p.length; }, 0));
  let at = 0;
  parts.forEach(function (p) { out.set(p, at); at += p.length; });
  return out;
}
function isObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

class Refusal extends Error {
  constructor(status, code, retryAfter) { super(code); this.status = status; this.code = code; this.retryAfter = retryAfter || 0; }
}
function refuse(status, code, retryAfter) { throw new Refusal(status, code, retryAfter); }

async function readJson(kv, name) {
  const raw = await kv.get(name);
  if (raw === null || raw === undefined) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}
// KV refuses a second write to the same key within a second, so wait a little and try again. Throws if it still fails.
async function write(deps, change) {
  for (let left = 2; ; left--) {
    try { return await change(); } catch (e) { if (!left) throw e; }
    await deps.sleep(1100);
  }
}
function put(deps, kv, name, value) { return write(deps, function () { return kv.put(name, JSON.stringify(value)); }); }
async function devices(kv) {
  const found = await kv.list({ prefix: 'sub:', limit: 20 });
  const all = await Promise.all(found.keys.map(async function (k) { return { id: k.name.slice(4), sub: await readJson(kv, k.name) }; }));
  return all.filter(function (d) { return d.sub && d.sub.keys; });
}
// Removes a device whose address is dead, unless the app has just given it a new address.
async function forget(kv, device) {
  const now = await readJson(kv, 'sub:' + device.id);
  if (now && now.endpoint === device.sub.endpoint) await kv.delete('sub:' + device.id);
}
function setupCode(env) { return typeof env.SETUP_CODE === 'string' ? env.SETUP_CODE.trim() : ''; }
function hasStore(env) { return !!env.KV && typeof env.KV.get === 'function'; }

// ---------------------------------------------------------------- Sending a notification

// Only real push services, so that nobody can use this to call other sites. The address must start with exactly
// https://<host>/ : no user name, no port, no look-alike spelling that only turns into an allowed host once parsed.
export function pushAddressOk(address) {
  if (typeof address !== 'string' || address.length > MAX_ADDRESS) return false;
  let host;
  try { host = new URL(address).hostname; } catch (e) { return false; }
  const known = host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' || /^([a-z0-9-]+\.)+notify\.windows\.com$/.test(host);
  return known && address.startsWith('https://' + host + '/');
}

function hkdf(secret, salt, info, length) {
  return crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']).then(function (key) {
    return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt, info: info }, key, length * 8);
  }).then(function (bits) { return new Uint8Array(bits); });
}
// RFC 8291 (aes128gcm). fixed: { salt, pair }, only for the test against the RFC's example; otherwise both are new each time.
export async function encrypt(message, keys, fixed) {
  const salt = fixed ? fixed.salt : crypto.getRandomValues(new Uint8Array(16));
  const pair = fixed ? fixed.pair : await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const theirs = fromB64(keys.p256dh), ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const theirKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, pair.privateKey, 256));
  const secret = await hkdf(shared, fromB64(keys.auth), join(text.encode('WebPush: info\0'), theirs, ours), 32);
  const contentKey = await hkdf(secret, salt, text.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(secret, salt, text.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, join(text.encode(message), Uint8Array.of(2)));
  return join(salt, Uint8Array.of(0, 0, 16, 0), Uint8Array.of(ours.length), ours, new Uint8Array(sealed));   // record size 4096
}
// RFC 8292: a short signed note that says which service is sending. origin: the push service it is for.
export async function vapidHeader(vapid, origin, now) {
  const part = function (o) { return toB64(text.encode(JSON.stringify(o))); };
  const note = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: origin, exp: Math.floor((now + 12 * HOUR) / 1000), sub: APP_PAGE });
  const key = await crypto.subtle.importKey('jwk', vapid.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text.encode(note));
  return 'vapid t=' + note + '.' + toB64(sig) + ', k=' + vapid.pub;
}
// -> 'ok', 'gone' (this address is dead), 'later' (worth another try) or 'refused' (it will not work).
// signed: signatures already made in this run, by push service, so that several devices cost one signature.
async function push(deps, vapid, sub, kind, signed) {
  let request;
  try {
    if (!pushAddressOk(sub.endpoint)) return 'refused';
    const origin = new URL(sub.endpoint).origin;
    signed[origin] = signed[origin] || vapidHeader(vapid, origin, deps.now());
    request = {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(PUSH_TIMEOUT), body: await encrypt(JSON.stringify({ kind: kind }), sub.keys),
      headers: { Authorization: await signed[origin], 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(TTL[kind]), Urgency: 'high' },
    };
  } catch (e) { console.error('Could not prepare a notification: ' + e.name); return 'refused'; }
  let res;
  try { res = await deps.fetch(sub.endpoint, request); } catch (e) { return 'later'; }
  if (res.body) await res.body.cancel().catch(function () {});
  if (res.ok) return 'ok';
  if (res.status === 404 || res.status === 410) return 'gone';
  console.warn('A push service answered ' + res.status);
  return res.status === 408 || res.status === 429 || res.status >= 500 ? 'later' : 'refused';
}

// ---------------------------------------------------------------- Every 5 minutes

// The service's own key pair. A phone's subscription only works with the key it was made with, and KV has no locks, so
// two different keys must never be handed out:
// 1. Only the schedule makes one. Requests never do, so opening the app on two devices at once cannot make two.
// 2. Should two scheduled runs still overlap and both write a key, KV keeps the last one, and every place in the
//    network sees it within about a minute. GET /key therefore answers "getting-ready" until the key it finds is
//    KEY_SETTLE old. By then the losing key can no longer be seen anywhere, and nobody was ever given it.
async function makeKey(kv, now) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const k = await crypto.subtle.exportKey('jwk', pair.privateKey), pub = toB64(await crypto.subtle.exportKey('raw', pair.publicKey));
  await kv.put('vapid', JSON.stringify({ pub: pub, jwk: { kty: k.kty, crv: k.crv, x: k.x, y: k.y, d: k.d }, at: now }));
}

// Sends one kind to every device. Marked as sent first: if marking fails nothing goes out, and the next run tries again.
// The other way round, a failed mark would send the same reminder every 5 minutes.
async function deliver(deps, kv, vapid, kind, day, before, list) {
  const name = 'sent:' + kind, signed = {};
  await put(deps, kv, name, { day: day, at: deps.now() });
  const results = await Promise.all(list.map(function (d) { return push(deps, vapid, d.sub, kind, signed); }));
  if (!results.includes('ok') && results.includes('later')) {   // nobody got it, but they still may: take the mark back
    await write(deps, function () { return before ? kv.put(name, JSON.stringify(before)) : kv.delete(name); });
  }
  await Promise.allSettled(list.map(function (d, i) { return results[i] === 'gone' ? forget(kv, d) : null; }));
}

export async function tick(env, deps) {
  if (!hasStore(env) || !setupCode(env)) { console.warn('Not set up yet: ' + (hasStore(env) ? 'SETUP_CODE' : 'KV') + ' is missing'); return; }
  const kv = env.KV, now = deps.now();
  // Most runs stop after these two reads.
  const first = await Promise.all([kv.get('vapid'), readJson(kv, 'prefs')]), prefs = first[1];
  if (first[0] === null) { await makeKey(kv, now); return; }     // no phone can have subscribed yet
  const open = openWindows(now, prefs), skip = Promise.resolve(null);
  if (!open.read && !open.release) return;
  const more = await Promise.all([
    open.read ? readJson(kv, 'read') : skip, open.read ? readJson(kv, 'sent:read') : skip,
    open.release ? readJson(kv, 'releases') : skip, open.release ? readJson(kv, 'sent:release') : skip]);
  const sent = { read: more[1], release: more[3] }, go = due(now, prefs, more[0], more[2], sent);
  if (!go.read && !go.release) return;
  const all = await devices(kv), list = all.filter(function (d, i) {      // each address once
    return all.findIndex(function (x) { return x.sub.endpoint === d.sub.endpoint; }) === i;
  });
  if (!list.length) return;
  // One kind per run, to stay inside the free plan's 10 ms of computing. The other is still due 5 minutes later.
  // The reminder goes first: its window is the shorter one.
  const kind = go.read ? 'read' : 'release';
  await deliver(deps, kv, JSON.parse(first[0]), kind, go[kind], sent[kind], list);
}

// ---------------------------------------------------------------- Requests from the app

function isDay(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
  const t = Date.parse(v + 'T00:00:00Z');
  return !Number.isNaN(t) && dayOf(t) === v;
}
// Each clean… function checks one part and returns a copy with only the known fields. Anything else sent is dropped.
function cleanPrefs(p) {
  if (!isObject(p) || typeof p.read !== 'boolean' || typeof p.release !== 'boolean' || !isTime(p.time) ||
    !Number.isInteger(p.dayEndsHour) || p.dayEndsHour < 0 || p.dayEndsHour > 5) refuse(400, 'bad-body');
  if (!zoneOk(p.tz)) refuse(400, 'bad-time-zone');
  return { read: p.read, time: p.time, release: p.release, tz: p.tz, dayEndsHour: p.dayEndsHour };
}
function cleanRead(r) {
  if (!isObject(r) || !isDay(r.day) || typeof r.done !== 'boolean') refuse(400, 'bad-body');
  return { day: r.day, done: r.done };
}
function cleanReleases(list) {
  if (!Array.isArray(list) || list.length > MAX_RELEASES || !list.every(isDay)) refuse(400, 'bad-body');
  return Array.from(new Set(list)).sort();
}
function cleanId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) refuse(400, 'bad-body');
  return id;
}
async function cleanSub(s) {
  const k = isObject(s) && isObject(s.keys) ? s.keys : {};
  // 65 and 16 bytes, in base64url
  if (typeof k.p256dh !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(k.p256dh) || typeof k.auth !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(k.auth)) refuse(400, 'bad-body');
  if (!pushAddressOk(s.endpoint)) refuse(400, 'bad-address');
  try { await crypto.subtle.importKey('raw', fromB64(k.p256dh), { name: 'ECDH', namedCurve: 'P-256' }, false, []); } catch (e) { refuse(400, 'bad-body'); }
  return { endpoint: s.endpoint, keys: { p256dh: k.p256dh, auth: k.auth } };
}
// read.last: the last earlier day she had read on. Without it, a reminder set for 23:45 would forget at midnight, when
// the app reports the new day, that she had read the day before.
function withLast(next, old) {
  const last = !old ? '' : old.day !== next.day && old.done ? old.day : old.last || '';
  return { day: next.day, done: next.done, last: last === next.day ? '' : last };
}

async function putState(body, kv, deps) {
  const next = {};
  if (body.prefs !== undefined) next.prefs = cleanPrefs(body.prefs);
  if (body.read !== undefined) next.read = cleanRead(body.read);
  if (body.releases !== undefined) next.releases = cleanReleases(body.releases);
  const names = Object.keys(next);
  if (!names.length) refuse(400, 'bad-body');
  const done = await Promise.allSettled(names.map(async function (name) {
    const old = await readJson(kv, name), value = name === 'read' ? withLast(next.read, old) : next[name];
    if (!same(value, old)) await put(deps, kv, name, value);
  }));
  if (done.some(function (d) { return d.status === 'rejected'; })) refuse(503, 'busy', 5);   // sending it all again is safe
}
async function putSub(body, kv, deps) {
  const id = cleanId(body.id), sub = await cleanSub(body.sub), all = await devices(kv);
  const mine = all.find(function (d) { return d.id === id; });
  // The same phone under an older id (its local storage was cleared) would get everything twice.
  const twins = all.filter(function (d) { return d.id !== id && d.sub.endpoint === sub.endpoint; });
  if (!mine && all.length - twins.length >= MAX_DEVICES) refuse(409, 'too-many-devices');
  if (!mine || !same(mine.sub, sub)) await put(deps, kv, 'sub:' + id, sub);
  await Promise.allSettled(twins.map(function (d) { return kv.delete('sub:' + d.id); }));
}
async function deleteSub(body, kv, deps) {               // fine when it is already gone
  const name = 'sub:' + cleanId(body.id);
  await write(deps, function () { return kv.delete(name); });
}
async function sendTest(body, kv, deps) {
  const id = cleanId(body.id), sub = await readJson(kv, 'sub:' + id);
  if (!sub) refuse(404, 'unknown-device');
  // Kept in memory for two quick taps, and in KV for when the next request lands somewhere else.
  const now = deps.now(), last = await readJson(kv, 'sent:test');
  if (now - deps.memory.testAt < TEST_GAP || (last && now - last.at < TEST_GAP)) refuse(429, 'too-soon', 10);
  deps.memory.testAt = now;
  await kv.put('sent:test', JSON.stringify({ at: now }), { expirationTtl: 60 }).catch(function () {});
  const vapid = await readJson(kv, 'vapid');
  if (!vapid) refuse(503, 'getting-ready', 60);
  const result = await push(deps, vapid, sub, 'test', {});
  if (result === 'gone') { await forget(kv, { id: id, sub: sub }); refuse(404, 'unknown-device'); }
  if (result !== 'ok') refuse(502, result === 'later' ? 'push-failed' : 'push-refused');
}
const ROUTES = { 'PUT /state': putState, 'PUT /sub': putSub, 'DELETE /sub': deleteSub, 'POST /test': sendTest };

async function readBody(request) {
  const reader = request.body ? request.body.getReader() : null, parts = [];
  for (let size = 0; reader;) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.length;
    if (size > MAX_BODY) { await reader.cancel().catch(function () {}); refuse(400, 'bad-body'); }
    parts.push(next.value);
  }
  let body = null;
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(join.apply(null, parts))); } catch (e) { /* refused below */ }
  if (!isObject(body)) refuse(400, 'bad-body');
  return body;
}
// Both sides are hashed first, so the comparison always takes as long, whatever was sent.
async function codeOk(request, code) {
  const given = /^Bearer (.+)$/i.exec(request.headers.get('Authorization') || '');
  const hash = async function (s) { return new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(s))); };
  const a = await hash(given ? given[1].trim() : ''), b = await hash(code);
  let different = 0;
  for (let i = 0; i < a.length; i++) different |= a[i] ^ b[i];
  return different === 0;
}
async function answer(request, env, deps) {
  const route = request.method + ' ' + new URL(request.url).pathname, code = setupCode(env);
  if (route === 'GET /key') {
    const vapid = hasStore(env) ? await readJson(env.KV, 'vapid') : null;
    if (vapid && vapid.pub && deps.now() - vapid.at >= KEY_SETTLE) return { key: vapid.pub };
    refuse(503, hasStore(env) && code ? 'getting-ready' : 'not-set-up', 60);
  }
  if (!Object.hasOwn(ROUTES, route)) refuse(404, 'not-found');
  if (!hasStore(env) || !code) refuse(503, 'not-set-up', 60);
  if (!await codeOk(request, code)) refuse(401, 'wrong-code');
  await ROUTES[route](await readBody(request), env.KV, deps);
  return { ok: true };
}

function originOk(origin, env) {
  if (origin === APP_ORIGIN) return true;
  let extra = null;
  try { extra = new URL(String(env.EXTRA_ORIGIN).trim()); } catch (e) { return false; }
  return extra.protocol === 'https:' && origin === extra.origin;
}
export async function handle(request, env, deps) {
  const origin = request.headers.get('Origin'), known = origin !== null && originOk(origin, env);
  const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (known) headers['Access-Control-Allow-Origin'] = origin;
  const reply = function (status, body, retryAfter) {
    const h = Object.assign({ 'Content-Type': 'application/json' }, headers);
    if (retryAfter) h['Retry-After'] = String(retryAfter);
    return new Response(JSON.stringify(body), { status: status, headers: h });
  };
  if (origin !== null && !known) return reply(403, { error: 'origin' });
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: Object.assign({
      'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' }, headers) });
  }
  try { return reply(200, await answer(request, env, deps)); }
  catch (e) {
    if (e instanceof Refusal) return reply(e.status, { error: e.code }, e.retryAfter);
    console.error('A request failed: ' + e.name);         // the name only: a message could contain a device id
    return reply(503, { error: 'busy' }, 5);
  }
}

// fetch and setTimeout are wrapped because Cloudflare refuses to run them as methods of another object.
const live = {
  now: function () { return Date.now(); },
  fetch: function (url, init) { return fetch(url, init); },
  sleep: function (ms) { return new Promise(function (done) { setTimeout(done, ms); }); },
  memory: { testAt: 0 },
};
export default {
  fetch: function (request, env) { return handle(request, env, live); },
  scheduled: async function (controller, env) {
    try { await tick(env, live); } catch (e) { console.error('A scheduled run failed: ' + e.name); }
  },
};
