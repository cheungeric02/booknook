const { test } = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path'); const { loadCore } = require('./load-core');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('navKind: tabs fade through, Back slides back, the rest slide forward', () => {
  const C = loadCore();
  assert.equal(C.navKind({ name: 'home' }, { name: 'library' }, false), 'tab');
  assert.equal(C.navKind({ name: 'library' }, { name: 'book', id: 'a' }, false), 'forward');
  assert.equal(C.navKind({ name: 'book', id: 'a' }, { name: 'library' }, true), 'back');
  assert.equal(C.navKind({ name: 'stats' }, { name: 'home' }, true), 'tab');
  assert.equal(C.navKind({ name: 'book', id: 'a' }, { name: 'book', id: 'a' }, false), 'none');
  assert.equal(C.navKind({ name: 'book', id: 'a' }, { name: 'book', id: 'b' }, false), 'forward');
});
test('navKind: every tab pair is a tab hop; same screen is none even on Back; odd input does not throw', () => {
  const C = loadCore();
  const tabs = ['home', 'library', 'calendar', 'stats'];
  tabs.forEach(function (a) {
    tabs.forEach(function (b) { if (a !== b) assert.equal(C.navKind({ name: a }, { name: b }, false), 'tab'); });
  });
  assert.equal(C.navKind({ name: 'settings' }, { name: 'settings' }, true), 'none');
  assert.equal(C.navKind({ name: 'book', id: 'a' }, { name: 'book', id: 'b' }, true), 'back');
  assert.equal(C.navKind({ name: 'home' }, { name: 'settings' }, false), 'forward');
  assert.equal(C.navKind({ name: 'settings' }, { name: 'home' }, true), 'back');
  assert.equal(C.navKind(null, { name: 'book', id: 'a' }, false), 'forward');
});

test('motion tokens: exact values in :root, all durations 0 under reduced motion', () => {
  assert.ok(html.includes('--dur-3:420ms'));
  assert.ok(html.includes('--ease-emph:cubic-bezier(.05,.7,.1,1)'));
  assert.ok(html.includes('--ease-exit:cubic-bezier(.3,0,.8,.15)'));
  assert.ok(html.includes('--ease-spring:linear(0, .009, .035 2.1%, .141 4.4%, .723 12.9%, .938 16.7%, 1.017 20.5%, 1.043 24.6%, 1.035 29.3%, 1.007 38.3%, .997 46.7%, 1)'));
  assert.match(html, /--dur-1:150ms; --dur-2:300ms; --dur-3:420ms;/);
  const reduced = html.match(/@media \(prefers-reduced-motion:reduce\)\{:root\{([^}]*)\}\}/);
  assert.ok(reduced, 'reduced-motion block');
  assert.match(reduced[1], /--dur-1:0ms/);
  assert.match(reduced[1], /--dur-2:0ms/);
  assert.match(reduced[1], /--dur-3:0ms/);
});

test('screen transitions: View Transitions wiring in the page', () => {
  assert.ok(html.includes('startViewTransition'));
  assert.ok(html.includes('view-transition-name'));
  assert.ok(html.includes('hero-cover'));
  // direction comes from html[data-nav]; the nav bar, toast and sheet are their own still layers
  ['forward', 'back', 'tab'].forEach(function (k) {
    assert.ok(html.includes('html[data-nav=' + k + ']::view-transition-old(root)'), k + ' old');
    assert.ok(html.includes('html[data-nav=' + k + ']::view-transition-new(root)'), k + ' new');
  });
  assert.match(html, /#nav\{view-transition-name:nav\}/);
  assert.match(html, /#toast\{view-transition-name:toast\}/);
  assert.match(html, /#sheet \.scrim\{view-transition-name:sheet\}/);
  assert.ok(html.includes('::view-transition-group(hero-cover)'));
  // reduced motion is asked at navigation time, and a running transition is skipped before the next
  assert.ok(html.includes("'(prefers-reduced-motion: reduce)'"));
  assert.ok(html.includes('skipTransition()'));
  // go() and Back/Forward say which way they move (Forward slides forward: Core.popForward)
  assert.match(html, /showRoute\(next, Core\.navKind\(route, next, false\)\)/);
  assert.match(html, /showRoute\(next, Core\.navKind\(route, next, !fwd\)\)/);
});

test('html[data-nav] never reads as a nav button tap', () => {
  // the click handler looks for nav buttons inside #nav only: <html data-nav="forward"> is an ancestor of every tap target
  assert.ok(!html.includes("closest('[data-nav]')"));
  assert.ok(html.includes("closest('#nav [data-nav]')"));
});

// ---- Task 2: micro-motion ----
function cssRule(sel) {
  const i = html.indexOf(sel + '{');
  assert.ok(i >= 0, 'rule ' + sel);
  return html.slice(i + sel.length + 1, html.indexOf('}', i));
}
test('springy press: spring transition merged into existing transitions, scale on :active', () => {
  const spring = 'transform var(--dur-2) var(--ease-spring)';
  assert.ok(cssRule('.btn,.iconbtn,.lib-item').includes('transition:' + spring));
  assert.ok(cssRule('.chip').includes('transition:background-color var(--dur-1) var(--ease),border-color var(--dur-1) var(--ease),' + spring));
  assert.ok(cssRule('.lib-row').includes('transition:background-color var(--dur-1) var(--ease),' + spring));
  assert.ok(cssRule('.nav button').includes('transition:color var(--dur-1) var(--ease),' + spring));
  assert.ok(cssRule('.seg button').includes('transition:background-color var(--dur-1) var(--ease),color var(--dur-1) var(--ease),' + spring));
  assert.ok(cssRule('.fab').includes('transition:' + spring));
  assert.ok(cssRule('[data-go] .cover').includes('transition:' + spring));
  // presses only when motion is allowed, never on a disabled control or anything being dragged
  const m = html.match(/@media \(prefers-reduced-motion:no-preference\)\{\n([\s\S]*?)\n\}/);
  assert.ok(m, 'press block');
  const press = m[1];
  assert.match(press, /\.btn:not\(:disabled\):active,\.iconbtn:not\(:disabled\):active,\.chip:not\(:disabled\):not\(\.tag\):active,\.seg button:not\(:disabled\):active,\.lib-row:active,\.lib-item:active,\.nav button:active\{transform:scale\(\.96\)\}/);
  assert.match(press, /\.fab:active\{transform:scale\(\.92\)\}/);
  // a cover squeezes only inside a data-go that doesn't squeeze itself, so one thing scales per press
  assert.match(press, /\[data-go\]:not\(\.btn, \.iconbtn, \.chip, \.lib-row, \.lib-item\):not\(\.drag-on \*, \.dragging \*, \.drag-ghost \*\):active \.cover\{transform:scale\(\.97\)\}/);
  assert.ok(!/\.fab:active\{transform:scale\(\.94\)\}/.test(html), 'old fab press gone');
  // the drag ghost keeps its own cover transition (declared later, same specificity)
  assert.ok(html.indexOf('.drag-ghost .cover{') > html.indexOf('[data-go] .cover{'));
});
test('sheet slides up and down; the close timer covers the slide; scrim in sync', () => {
  assert.ok(cssRule('.sheet').includes('transform:translateY(100%);transition:transform var(--dur-2) var(--ease-exit)'));
  assert.match(html, /#sheet\.open \.sheet\{transform:none;transition-timing-function:var\(--ease-emph\)\}/);
  assert.match(html, /#sheet \.scrim\{position:fixed;[^}]*transition:opacity var\(--dur-2\) var\(--ease\)\}/);
  assert.ok(html.includes("host._timer = setTimeout(function () { host.innerHTML = ''; }, durMs('--dur-2'));"));
});
test('toast rises in, keeping its centring', () => {
  const t = cssRule('.toast');
  assert.ok(t.includes('transform:translateX(-50%) translateY(12px)'));
  assert.equal(t.split('transform:').length - 1, 1, 'one transform in .toast');
  assert.ok(t.includes('transition:opacity var(--dur-2) var(--ease-emph),transform var(--dur-2) var(--ease-emph)'));
  assert.match(html, /\.toast\.show\{opacity:1;transform:translateX\(-50%\)\}/);
});
test('entrance stagger: only from paint(), cleared by any plain render, off under reduced motion', () => {
  assert.match(html, /@keyframes enter-up\{from\{opacity:0;transform:translateY\(10px\)\}\}/);
  // capped: cards always, library rows/tiles only the first 16 in their list (an unvirtualised library never starts hundreds)
  assert.ok(html.includes('#app.enter :is(.card,:is(.lib-row,.lib-item):nth-child(-n+16)):not(.no-enter){animation:enter-up var(--dur-2) var(--ease-emph) calc(var(--i,0) * 30ms) backwards}'));
  assert.ok(!html.includes('#app.enter :is(.card,.lib-row,.lib-item):not(.no-enter){animation'), 'no uncapped entrance rule');
  assert.equal(html.split('animation:enter-up').length - 1, 1, 'one entrance animation rule');
  for (let n = 2; n <= 8; n++) assert.ok(html.includes('#app.enter :is(.card,.lib-row,.lib-item):nth-child(' + n + '){--i:' + (n - 1) + '}'), 'nth ' + n);
  assert.ok(!html.includes(':nth-child(9){--i'));
  // paint() is the only caller
  const paint = html.match(/function paint\(\) \{\n([\s\S]*?)\n  \}/)[1];
  assert.match(paint, /render\(\);\n\s*window\.scrollTo\(0, y\);\n\s*enterStagger\(\);/);
  assert.equal(html.split('enterStagger();').length - 1, 1, 'one call site');
  const fn = html.match(/function enterStagger\(\) \{([\s\S]*?)\n\}/)[1];
  assert.ok(fn.includes("reduceMQ && reduceMQ.matches") && fn.includes("durMs('--dur-2')"));
  assert.ok(fn.includes("classList.add('enter')") && fn.includes('600'));
  // a store re-render drops the class first, so new elements never replay the entrance
  const render = html.match(/function render\(\) \{\n([\s\S]*?)\n\}/)[1];
  assert.match(render, /if \(fadeTimer \|\| navPending\) return;[^\n]*\n\s*const app = \$\('#app'\);\n\s*if \(!app\) return;\n\s*endStagger\(\);/);
  // the element a cover lands in on Back stays still, so the flight lands where it was measured
  assert.match(html, /function heroLand\(id, kind\) \{[\s\S]*?closest\('\.card, \.lib-row, \.lib-item'\)[\s\S]*?classList\.add\('no-enter'\)/);
});
test('a closing sheet takes no taps; an open one does', () => {
  assert.ok(html.includes('#sheet:not(.open){pointer-events:none}'));
  assert.ok(!/#sheet\.open[^{]*\{[^}]*pointer-events:none/.test(html), 'an open sheet is never blocked');
  // hideSheet drops .open before its --dur-2 wait; sheet() re-adds it synchronously after the reflow
  assert.match(html, /function hideSheet\(\) \{[\s\S]*?host\.classList\.remove\('open'\);\n\s*clearTimeout\(host\._timer\);\n\s*host\._timer = setTimeout/);
  assert.match(html, /if \(!wasOpen\) \{ host\.classList\.remove\('open'\); void host\.offsetWidth; \}[^\n]*\n\s*host\.classList\.add\('open'\);/);
});
test('fadeTimer is nulled wherever it is cleared, so render() never waits on a dead timer', () => {
  const clears = html.split('clearTimeout(fadeTimer)').length - 1;
  const nulled = html.split('clearTimeout(fadeTimer); fadeTimer = null;').length - 1;
  assert.ok(clears >= 1);
  assert.equal(nulled, clears);
});
test('Back flight: a cover under the bottom nav bar is not on screen; the rail changes nothing', () => {
  const f = html.match(/function onScreen\(el\) \{([\s\S]*?)\n\}/)[1];
  assert.ok(f.includes('viewBottom()'));
  const vb = html.match(/function viewBottom\(\) \{([\s\S]*?)\n\}/)[1];
  assert.ok(vb.includes("$('#nav')") && vb.includes('nav.hidden') && vb.includes('getBoundingClientRect()'));
  assert.ok(vb.includes('r.top > 0') && vb.includes('r.right >= document.documentElement.clientWidth - 1'), 'only a full-width bottom bar counts (scrollbar-proof)');
  assert.ok(vb.includes('return window.innerHeight'));
});
test('nav bar fades when it appears or goes away with the screen (timer)', () => {
  assert.match(html, /@keyframes vt-in\{from\{opacity:0\}\}/);
  assert.ok(html.includes('::view-transition-old(nav):only-child{display:block;animation:vt-out var(--dur-1) var(--ease) both}'));
  assert.ok(html.includes('::view-transition-new(nav):only-child{animation:vt-in var(--dur-1) var(--ease) both}'));
  // the normal pair still does not move
  assert.ok(html.includes('::view-transition-group(nav),::view-transition-group(toast),::view-transition-group(sheet){animation:none}'));
});

test('nav state changes inside the update, so the old snapshot still has the old nav', () => {
  const sr = html.match(/function showRoute\(r, kind\) \{([\s\S]*?)\n\}/)[1];
  const paintAt = sr.indexOf('function paint() {');
  assert.ok(paintAt > 0);
  assert.equal(sr.slice(0, paintAt).indexOf('updateNav()'), -1, 'no updateNav() before paint is defined');
  assert.match(sr, /function paint\(\) \{\n\s*updateNav\(\);[^\n]*\n\s*render\(\);/);
  assert.equal(sr.split('updateNav()').length - 1, 1, 'once per navigation, on every path');
  // VT path: paint() runs only inside the update callback handed to startViewTransition
  const vt = sr.indexOf('startViewTransition(update)');
  assert.ok(vt > 0 && sr.indexOf('paint();') < vt && sr.indexOf('const update = function') < sr.indexOf('paint();'));
});
test('popForward: a higher idx is Forward; lower, equal or missing is Back', () => {
  const C = loadCore();
  assert.equal(C.popForward({ route: { name: 'book', id: 'a' }, idx: 4 }, 3), true);
  assert.equal(C.popForward({ idx: 2 }, 3), false);
  assert.equal(C.popForward({ idx: 3 }, 3), false);
  assert.equal(C.popForward({ route: { name: 'home' } }, 3), false);
  assert.equal(C.popForward(null, 3), false);
  assert.equal(C.popForward({ idx: '5' }, 3), false);
  // Forward then slides forward, Back slides back
  assert.equal(C.navKind({ name: 'library' }, { name: 'book', id: 'a' }, !C.popForward({ idx: 2 }, 1)), 'forward');
  assert.equal(C.navKind({ name: 'book', id: 'a' }, { name: 'library' }, !C.popForward({ idx: 1 }, 2)), 'back');
});
