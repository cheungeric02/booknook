// Just enough DOM to run screens that patch themselves in place (no browser, no packages): elements parsed from
// well-formed HTML, simple selectors, focus. An element replaced through innerHTML loses the focus, as in a browser.
const VOID = { input: 1, img: 1, br: 1 };
const dec = function (s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'); };
const enc = function (s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };

module.exports = function tinyDom() {
  const doc = { active: null, made: 0 };
  class El {
    constructor(tag, attrs) { this.tagName = tag.toUpperCase(); this.attrs = attrs || {}; this.nodes = []; this.parent = null; this.nodeType = 1; doc.made++; }
    get children() { return this.nodes.filter(function (n) { return n instanceof El; }); }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get previousElementSibling() { const c = this.parent.children; return c[c.indexOf(this) - 1] || null; }
    get nextElementSibling() { const c = this.parent.children; return c[c.indexOf(this) + 1] || null; }
    get isConnected() { return this === doc.root || (!!this.parent && this.parent.isConnected); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    removeAttribute(k) { delete this.attrs[k]; }
    hasAttribute(k) { return k in this.attrs; }
    get id() { return this.attrs.id || ''; }
    get disabled() { return 'disabled' in this.attrs; }
    set disabled(on) { if (on) this.attrs.disabled = ''; else delete this.attrs.disabled; }
    get hidden() { return 'hidden' in this.attrs; }
    set hidden(on) { if (on) this.attrs.hidden = ''; else delete this.attrs.hidden; }
    get classList() {
      const me = this, list = function () { return (me.attrs.class || '').split(/\s+/).filter(Boolean); };
      return { contains: function (c) { return list().indexOf(c) >= 0; },
        add: function (c) { this.toggle(c, true); }, remove: function (c) { this.toggle(c, false); },
        toggle: function (c, on) { me.attrs.class = list().filter(function (x) { return x !== c; }).concat(on ? [c] : []).join(' '); return on; } };
    }
    get textContent() { return this.nodes.map(function (n) { return n instanceof El ? n.textContent : n; }).join(''); }
    set textContent(t) { this.nodes = [String(t)]; }
    get outerHTML() {
      const me = this, tag = this.tagName.toLowerCase();
      return '<' + tag + Object.keys(this.attrs).map(function (k) { return ' ' + k + '="' + enc(me.attrs[k]).replace(/"/g, '&quot;') + '"'; }).join('') + '>'
        + (VOID[tag] ? '' : this.innerHTML + '</' + tag + '>');
    }
    get innerHTML() { return this.nodes.map(function (n) { return n instanceof El ? n.outerHTML : enc(n); }).join(''); }
    set innerHTML(h) { this.nodes.forEach(function (n) { if (n instanceof El) n.parent = null; }); this.nodes = parse(h, this); }
    insertAdjacentHTML(where, h) {
      if (where === 'beforeend') { this.nodes = this.nodes.concat(parse(h, this)); return; }
      if (where !== 'beforebegin') throw new Error(where);
      const p = this.parent; p.nodes.splice.apply(p.nodes, [p.nodes.indexOf(this), 0].concat(parse(h, p)));
    }
    after(n) { n.remove(); const p = this.parent; p.nodes.splice(p.nodes.indexOf(this) + 1, 0, n); n.parent = p; }
    before(n) { n.remove(); const p = this.parent; p.nodes.splice(p.nodes.indexOf(this), 0, n); n.parent = p; }
    remove() { this.parent.nodes.splice(this.parent.nodes.indexOf(this), 1); this.parent = null; }
    contains(n) { for (; n; n = n.parent) if (n === this) return true; return false; }
    closest(sel) { for (let n = this; n && n !== doc.root; n = n.parent) if (fits(n, sel)) return n; return null; }
    querySelectorAll(sel) {
      const out = [];
      (function walk(e) { e.children.forEach(function (c) { if (fits(c, sel)) out.push(c); walk(c); }); })(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return { top: 0, bottom: 0 }; }   // no layout: a test that needs one puts its own here
    focus() { if (!this.disabled) doc.active = this; }
    blur() { if (doc.active === this) doc.active = null; }
  }
  // 'a, b' and 'a b' (inside), made of the simple selectors below
  function fits(e, sel) {
    return sel.split(/,(?![^[]*\])/).some(function (one) {
      const parts = one.trim().split(/\s+(?![^[]*\])/);
      if (!match(e, parts.pop())) return false;
      let p = e.parent, i = parts.length - 1;
      for (; p && i >= 0; p = p.parent) if (match(p, parts[i])) i--;
      return i < 0;
    });
  }
  function match(e, sel) {
    const bits = sel.match(/\[[^\]]*\]|[.#]?[\w-]+/g);
    if (!bits || bits.join('') !== sel) throw new Error('Selector not supported: ' + sel);
    return bits.every(function (b) {
      if (b[0] === '#') return e.id === b.slice(1);
      if (b[0] === '.') return e.classList.contains(b.slice(1));
      if (b[0] === '[') { const m = /^\[([\w-]+)(?:="?(.*?)"?)?\]$/.exec(b); return m[1] in e.attrs && (m[2] === undefined || e.attrs[m[1]] === m[2]); }
      return e.tagName === b.toUpperCase();
    });
  }
  function parse(h, parent) {
    const top = { nodes: [] }, stack = [top];
    const re = /<\/([\w-]+)>|<([\w-]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)|([\s\S])/g;
    let m;
    while ((m = re.exec(h))) {
      const at = stack[stack.length - 1];
      if (m[6]) throw new Error('Bad HTML at ' + h.slice(m.index, m.index + 60));
      if (m[5]) { at.nodes.push(dec(m[5])); continue; }
      if (m[1]) { if (at === top || at.tagName !== m[1].toUpperCase()) throw new Error('Bad nesting: </' + m[1] + '>'); stack.pop(); continue; }
      const attrs = {};
      (m[3].match(/[\w-]+(?:="[^"]*")?/g) || []).forEach(function (a) { const i = a.indexOf('='); attrs[i < 0 ? a : a.slice(0, i)] = i < 0 ? '' : dec(a.slice(i + 2, -1)); });
      const e = new El(m[2], attrs);
      e.parent = at === top ? parent : at; at.nodes.push(e);
      if (!m[4] && !VOID[m[2]]) stack.push(e);
    }
    if (stack.length > 1) throw new Error('Not closed: ' + stack[stack.length - 1].tagName);
    return top.nodes;
  }
  doc.root = new El('body');
  doc.document = {
    body: doc.root,
    get activeElement() { return doc.active && doc.active.isConnected ? doc.active : doc.root; },
    getElementById: function (id) { return doc.root.querySelectorAll('[id]').find(function (e) { return e.id === id; }) || null; },
    querySelector: function (s) { return doc.root.querySelector(s); },
    querySelectorAll: function (s) { return doc.root.querySelectorAll(s); },
    contains: function (n) { return doc.root.contains(n); }
  };
  return doc;
};
