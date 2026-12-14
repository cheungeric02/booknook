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
  // go() and Back say which way they move
  assert.match(html, /showRoute\(next, Core\.navKind\(route, next, false\)\)/);
  assert.match(html, /showRoute\(next, Core\.navKind\(route, next, true\)\)/);
});

test('html[data-nav] never reads as a nav button tap', () => {
  // the click handler looks for nav buttons inside #nav only: <html data-nav="forward"> is an ancestor of every tap target
  assert.ok(!html.includes("closest('[data-nav]')"));
  assert.ok(html.includes("closest('#nav [data-nav]')"));
});
