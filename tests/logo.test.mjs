// Full-size club logos on mouse over, against a small fake page (the real-browser proof is tests/browser-logo.mjs).
// The crest markup is shaped like the game's crest component (docs/developers/FINDINGS.md 9): a .wlf-crestbox holding an <img>
// or a drawn badge (<svg viewBox="0 0 100 100">), and the live match board's plain <img class="sb-crest">.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.__WLF_MOD_TEST__ = true;
const mod = await import('../src/wlf-mod.js');

// ---- a small DOM: just what the preview uses --------------------------------------------------------------------------------
class Node0 {
  constructor(doc, tag) {
    this.ownerDocument = doc; this.tagName = tag.toUpperCase(); this.nodeType = 1; this.children = []; this.parentElement = null;
    this.attrs = new Map(); this.style = { cssText: '' }; this.className = ''; this.id = ''; this.rect = null; this.listeners = new Map();
    this.naturalWidth = 0; this.naturalHeight = 0; this.complete = false; this._src = '';
  }
  get isConnected() { let n = this; while (n.parentElement) n = n.parentElement; return n === this.ownerDocument.documentElement; }
  get src() { return this._src; }
  set src(v) { this._src = String(v); this.attrs.set('src', this._src); this.ownerDocument.loads.push(this); }
  get currentSrc() { return this._src; }
  setAttribute(k, v) { if (k === 'class') this.className = String(v); else if (k === 'id') this.id = String(v); else if (k === 'src') this._src = String(v); this.attrs.set(k, String(v)); }
  getAttribute(k) { return k === 'class' ? this.className : k === 'id' ? this.id : (this.attrs.has(k) ? this.attrs.get(k) : null); }
  removeAttribute(k) { if (k === 'class') this.className = ''; this.attrs.delete(k); }
  appendChild(c) { c.remove(); c.parentElement = this; this.children.push(c); return c; }
  append(...cs) { for (const c of cs) this.appendChild(c); }
  replaceChildren(...cs) { for (const c of [...this.children]) c.remove(); this.append(...cs); }
  remove() { if (this.parentElement) { const p = this.parentElement; p.children.splice(p.children.indexOf(this), 1); this.parentElement = null; } }
  contains(n) { for (; n; n = n.parentElement) if (n === this) return true; return false; }
  matches(sel) {
    return sel.split(',').map(s => s.trim()).some(s => (s.startsWith('#') ? this.id === s.slice(1) : s.startsWith('.') ? this.className.split(/\s+/).includes(s.slice(1)) : this.tagName === s.toUpperCase()));
  }
  closest(sel) { this.ownerDocument.closestCalls++; for (let n = this; n; n = n.parentElement) if (n.matches(sel)) return n; return null; }
  *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
  querySelector(sel) { for (const n of this.walk()) if (n.matches(sel)) return n; return null; }
  querySelectorAll(sel) { return sel === '*' ? [...this.walk()] : [...this.walk()].filter(n => n.matches(sel)); }
  cloneNode(deep) {
    const c = new Node0(this.ownerDocument, this.tagName); c.className = this.className; c.attrs = new Map(this.attrs); c.viewBox = this.viewBox;
    if (deep) for (const k of this.children) c.appendChild(k.cloneNode(true));
    return c;
  }
  getBoundingClientRect() { const r = this.rect ?? { left: 0, top: 0, width: 0, height: 0 }; return { ...r, right: r.left + r.width, bottom: r.top + r.height }; }
  addEventListener(type, fn) { (this.listeners.get(type) ?? this.listeners.set(type, []).get(type)).push(fn); }
  removeEventListener(type, fn) { const l = this.listeners.get(type) ?? []; const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
  fire(type) { for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ type }); }
}
function page({ width = 1280, height = 800 } = {}) {
  let t = 0, next = 1;
  const timers = new Map(), frames = [];
  const doc = { loads: [], closestCalls: 0, docListeners: [], createElement: tag => new Node0(doc, tag) };
  doc.documentElement = new Node0(doc, 'html');
  doc.body = doc.documentElement.appendChild(new Node0(doc, 'body'));
  doc.addEventListener = (type, fn, opts) => doc.docListeners.push({ type, fn, opts });
  doc.removeEventListener = (type, fn) => { doc.docListeners = doc.docListeners.filter(l => !(l.type === type && l.fn === fn)); };
  const winListeners = [];
  const win = {
    innerWidth: width, innerHeight: height,
    setTimeout: (fn, ms) => { const id = next++; timers.set(id, { fn, at: t + ms }); return id; },
    clearTimeout: id => timers.delete(id),
    setInterval: (fn, ms) => { const id = next++; timers.set(id, { fn, at: t + ms, every: ms }); return id; },
    clearInterval: id => timers.delete(id),
    requestAnimationFrame: fn => { frames.push(fn); return frames.length; },
    cancelAnimationFrame: () => {},
    getComputedStyle: node => ({ fill: node.attrs.get('fill') ?? (node.className.includes('band') ? 'rgb(16, 24, 32)' : 'rgb(255, 255, 255)'), stroke: node.className.includes('letters') ? 'rgb(16, 24, 32)' : 'none' }),
    addEventListener: (type, fn) => winListeners.push({ type, fn }),
    removeEventListener: (type, fn) => { const i = winListeners.findIndex(l => l.type === type && l.fn === fn); if (i >= 0) winListeners.splice(i, 1); },
  };
  const advance = ms => {
    const end = t + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, j] = due; t = j.at;
      if (j.every) j.at += j.every; else timers.delete(id);
      j.fn();
    }
    t = end;
    while (frames.length) frames.shift()();
  };
  const fire = (type, target, extra = {}) => { for (const l of [...doc.docListeners]) if (l.type === type) l.fn({ type, target, ...extra }); };
  const fireWin = type => { for (const l of [...winListeners]) if (l.type === type) l.fn({ type }); };
  return { doc, win, advance, fire, fireWin, timers, winListeners };
}
/** A crest like the game's: a box with an <img> (picture) or a drawn badge. */
function crest(p, { picture = null, natural = 512, at = { left: 100, top: 100, width: 40, height: 40 }, parent = p.doc.body, loaded = true } = {}) {
  const box = p.doc.createElement('div'); box.className = 'wlf-crestbox wlf-crest'; box.rect = at; box.setAttribute('title', 'Club');
  if (picture) {
    const img = p.doc.createElement('img'); img.setAttribute('src', picture); img._src = picture; img.rect = at;
    if (loaded) { img.naturalWidth = natural; img.naturalHeight = natural; img.complete = true; }
    box.appendChild(img);
  } else {
    const svg = p.doc.createElement('svg'); svg.viewBox = { baseVal: { width: 100, height: 100 } }; svg.rect = at;
    const g = svg.appendChild(p.doc.createElement('g')); const path = g.appendChild(p.doc.createElement('path')); path.setAttribute('fill', '#AA0000');
    const band = svg.appendChild(p.doc.createElement('path')); band.className = 'wlf-crest__band';
    const text = svg.appendChild(p.doc.createElement('text')); text.className = 'wlf-crest__letters';
    box.appendChild(svg);
  }
  parent.appendChild(box);
  return box;
}
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const hover = (p, el, x = 120, y = 120) => { p.fire('pointerover', el, { clientX: x, clientY: y }); p.fire('pointermove', el, { clientX: x, clientY: y }); };
const leave = (p, el, to = p.doc.body) => p.fire('pointerout', el, { relatedTarget: to });

test('a club logo shows at its full size beside the cursor, after a short pause, and goes when the mouse leaves', () => {
  const p = page();
  const pv = mod.installLogoPreview({ doc: p.doc, win: p.win });
  const box = crest(p, { picture: PNG, natural: 512 });
  hover(p, box.children[0]);
  assert.equal(pv.state().shown, false, 'not at once: a pause first, so sweeping across a table shows nothing');
  p.advance(130);
  const s = pv.state();
  assert.equal(s.shown, true);
  assert.deepEqual([s.size.width, s.size.height], [512, 512], 'the picture\'s own pixels, not the 40 px on screen');
  const shown = s.root.children[0];
  assert.equal(shown.tagName, 'IMG'); assert.equal(shown.src, PNG, 'the same picture the game loaded');
  assert.match(s.root.style.cssText, /pointer-events:none/, 'never blocks clicks');
  assert.equal(s.root.getAttribute('aria-hidden'), 'true'); assert.equal(s.root.getAttribute('tabindex'), null, 'never takes focus');
  assert.deepEqual([s.root.style.left, s.root.style.top], ['138px', '138px'], 'beside the cursor (right and below)');
  leave(p, box.children[0]);
  assert.equal(pv.state().shown, false); assert.equal(s.root.style.display, 'none'); assert.equal(s.root.children.length, 0);
  assert.equal(pv.state().watching, false, 'its check stops too');
});

test('too big for the window: shrunk to fit (never grown), and flipped to stay on screen', () => {
  const p = page({ width: 800, height: 600 });
  const pv = mod.installLogoPreview({ doc: p.doc, win: p.win });
  const box = crest(p, { picture: 'wlf://mods/realnames/logos/c1.png', natural: 2048, at: { left: 700, top: 500, width: 40, height: 40 } });
  hover(p, box.children[0], 720, 520); p.advance(130);
  const { size, root } = pv.state();
  assert.deepEqual([size.width, size.height], [558, 558], '2048 shrunk to the 600 px window less margins and frame');
  assert.deepEqual([root.style.left, root.style.top], ['126px', '12px'], 'flipped left of the cursor, held inside the top edge');
  const small = crest(p, { picture: PNG, natural: 64, at: { left: 10, top: 10, width: 40, height: 40 } });
  hover(p, small.children[0], 20, 20); p.advance(130);
  assert.deepEqual([pv.state().size.width, pv.state().size.height], [64, 64], 'a small logo stays small: its real size');
  assert.deepEqual(mod.placeBeside(790, 590, 100, 100, 800, 600), { left: 672, top: 472 }, 'left of and above the cursor near the corner');
  assert.deepEqual(mod.fitSize(300, 150, 2000, 2000), { width: 300, height: 150, scale: 1 });
});

test('a drawn badge is drawn again, large and sharp, with its colours', () => {
  const p = page();
  const pv = mod.installLogoPreview({ doc: p.doc, win: p.win });
  const box = crest(p);
  hover(p, box.querySelector('path')); p.advance(130);
  const { size, root } = pv.state();
  assert.deepEqual([size.width, size.height], [512, 512], 'vector art at 512 px');
  const svg = root.children[0];
  assert.equal(svg.tagName, 'SVG'); assert.equal(svg.getAttribute('width'), '512'); assert.notEqual(svg, box.children[0], 'a copy; the game\'s own is untouched');
  assert.equal(svg.querySelectorAll('*').find(n => n.className === 'wlf-crest__band').style.fill, 'rgb(16, 24, 32)', 'colours written onto the copy');
  assert.equal(box.children[0].parentElement, box, 'the original stays where it was');
});

test('crests that appear later (screens change) work, with no listener added to them', () => {
  const p = page();
  const pv = mod.installLogoPreview({ doc: p.doc, win: p.win });
  const listeners = p.doc.docListeners.length;
  const later = crest(p, { picture: PNG });
  hover(p, later.children[0]); p.advance(130);
  assert.equal(pv.state().shown, true);
  assert.equal(later.listeners.size, 0); assert.equal(p.doc.docListeners.length, listeners);
});

test('never stuck: the crest leaving the page, moving away, a click, Escape, the window losing focus, the switch going off', () => {
  const p = page();
  let on = true;
  const pv = mod.installLogoPreview({ doc: p.doc, win: p.win, enabled: () => on });
  const show = () => { const b = crest(p, { picture: PNG }); hover(p, b.children[0]); p.advance(130); assert.equal(pv.state().shown, true); return b; };
  let b = show(); p.doc.body.replaceChildren(); p.advance(200);
  assert.equal(pv.state().shown, false, 'the screen changed and the crest went: no pointerout ever came');
  b = show(); b.rect = { left: 500, top: 500, width: 40, height: 40 }; p.advance(200);
  assert.equal(pv.state().shown, false, 'the list scrolled and the crest moved from under the mouse');
  b = show(); p.fire('pointerdown', b.children[0]); assert.equal(pv.state().shown, false, 'a click');
  b = show(); p.fire('keydown', b, { key: 'Escape' }); assert.equal(pv.state().shown, false, 'Escape');
  b = show(); p.fireWin('blur'); assert.equal(pv.state().shown, false, 'the window lost focus');
  b = show(); p.fire('visibilitychange', p.doc); assert.equal(pv.state().shown, false, 'the window was hidden');
  b = show(); on = false; p.advance(200); assert.equal(pv.state().shown, false, 'switched off in the panel');
  b = crest(p, { picture: PNG }); hover(p, b.children[0]); p.advance(130); assert.equal(pv.state().shown, false, 'and stays off');
  on = true;
  b = crest(p, { picture: PNG }); hover(p, b.children[0]); p.doc.body.replaceChildren(); p.advance(130);
  assert.equal(pv.state().shown, false, 'gone before the pause ended: never shown');
  b = crest(p, { picture: PNG }); hover(p, b.children[0]); leave(p, b.children[0]); p.advance(500);
  assert.equal(pv.state().shown, false, 'left before the pause ended');
  b = crest(p, { picture: PNG }); hover(p, b.children[0]); p.advance(130); leave(p, b.children[0], b); p.advance(10);
  assert.equal(pv.state().shown, true, 'moving between parts of the same crest keeps it');
  const other = crest(p, { picture: PNG, at: { left: 140, top: 100, width: 40, height: 40 } });
  leave(p, b.children[0], other.children[0]); hover(p, other.children[0], 150, 120); p.advance(130);
  assert.equal(pv.state().anchor, other, 'straight onto the next crest: that one');
  pv.uninstall();
  assert.equal(p.doc.docListeners.length, 0); assert.equal(p.winListeners.length, 0);
});

test('a long table full of logos: no work per logo, and the same small cost whatever the size', () => {
  const p = page();
  const pv = mod.installLogoPreview({ doc: p.doc, win: p.win });
  const table = p.doc.body.appendChild(p.doc.createElement('table'));
  const rows = [];
  for (let i = 0; i < 5000; i++) {
    const tr = table.appendChild(p.doc.createElement('tr')), td = tr.appendChild(p.doc.createElement('td'));
    rows.push(crest(p, { picture: PNG, parent: td, at: { left: 10, top: i * 30, width: 24, height: 24 } }));
    td.appendChild(p.doc.createElement('span'));
  }
  assert.ok(rows.every(r => r.listeners.size === 0), 'no listener on any logo');
  assert.equal(p.doc.docListeners.length, 6, 'the same few listeners on the document as with no logos');
  p.doc.closestCalls = 0;
  const started = performance.now();
  for (let i = 0; i < 20000; i++) { const td = rows[i % 5000].parentElement; p.fire('pointerover', td.children[1], { clientX: 1, clientY: 1 }); p.fire('pointermove', td.children[1], { clientX: 1, clientY: 1 }); }
  const ms = performance.now() - started;
  assert.ok(p.doc.closestCalls <= 2 * 20000, `a fixed number of lookups per mouse event (${p.doc.closestCalls})`);
  assert.ok(ms < 1000, `20,000 mouse moves over a 5,000-logo table took ${ms.toFixed(0)} ms`);
  hover(p, rows[4321].children[0], 20, 4321 * 30 + 10); p.advance(130);
  assert.equal(pv.state().anchor, rows[4321]);
});

test('a logo still loading is sized when it arrives; a broken one shows nothing', () => {
  const p = page();
  const pv = mod.installLogoPreview({ doc: p.doc, win: p.win });
  const box = crest(p, { picture: 'wlf://mods/m/logos/a.webp', loaded: false });
  hover(p, box.children[0]); p.advance(130);
  assert.equal(pv.state().size, null, 'not sized yet');
  const shown = pv.state().root.children[0];
  shown.naturalWidth = 300; shown.naturalHeight = 200; shown.fire('load');
  assert.deepEqual([pv.state().size.width, pv.state().size.height], [300, 200]);
  leave(p, box.children[0]);
  const bad = crest(p, { picture: 'wlf://mods/m/logos/b.webp', loaded: false });
  hover(p, bad.children[0]); p.advance(130); pv.state().root.children[0].fire('error');
  assert.equal(pv.state().shown, false);
});

test('only club crests: the live match board\'s crest pictures yes; other pictures, the mod\'s own panel and plain elements no', () => {
  const p = page();
  const logos = new Set(['data:image/webp;base64,QUJD']);
  const pv = mod.installLogoPreview({ doc: p.doc, win: p.win, knownLogo: s => logos.has(s) });
  const img = (src, cls = '') => { const i = p.doc.createElement('img'); i.setAttribute('src', src); i.className = cls; i.rect = { left: 100, top: 100, width: 40, height: 40 }; i.naturalWidth = 256; i.naturalHeight = 256; p.doc.body.appendChild(i); return i; };
  const cases = [
    [img('blob:x', 'sb-crest'), true], [img('data:image/png;base64,AAAA', 'wlf-rcb__crest'), true],
    [img('wlf://mods/pack/logos/c9.png'), true], [img('/logos/c9.webp'), true], [img('data:image/webp;base64,QUJD'), true],
    [img(`data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg><path d="M7 25 L94 17 L88 32"/></svg>')}`), true],
    [img('wlf://mods/pack/league-logos/eng1.png'), false], [img('wlf://mods/pack/faces/p1.png'), false], [img('/world-league/emblem.webp?v=2'), false],
    [img('data:image/webp;base64,WllY'), false], [img('data:image/svg+xml,<svg/>'), false],
  ];
  for (const [el, want] of cases) {
    hover(p, el); p.advance(130);
    assert.equal(pv.state().shown, want, el.getAttribute('src'));
    leave(p, el);
  }
  const panel = p.doc.body.appendChild(p.doc.createElement('div')); panel.id = 'wlfm';
  const inPanel = crest(p, { picture: PNG, parent: panel });
  hover(p, inPanel.children[0]); p.advance(130);
  assert.equal(pv.state().shown, false, 'the mod\'s own panel');
  assert.equal(mod.crestAt(p.doc.body), null); assert.equal(mod.crestAt(null), null);
  const empty = crest(p, { picture: PNG }); empty.replaceChildren();
  assert.equal(mod.crestAt(empty), null, 'an empty crest box');
});

test('the vector size for SVG pictures, and the career logo lookup refreshes', () => {
  const svgImg = { img: { currentSrc: 'data:image/svg+xml,abc', getAttribute: () => null, naturalWidth: 256, naturalHeight: 256 } };
  assert.deepEqual(mod.naturalSize(svgImg), { width: 512, height: 512, vector: true });
  assert.equal(mod.naturalSize({ img: { currentSrc: 'x.png', getAttribute: () => null, naturalWidth: 0, naturalHeight: 0 } }), null);
  let clock = 0;
  const store = { state: { teams: [{ id: 'a', logo: 'data:image/png;base64,AA' }] } };
  const known = mod.careerLogos(() => store, () => clock);
  assert.equal(known('data:image/png;base64,AA'), true);
  store.state.teams[0].logo = 'data:image/png;base64,BB';
  assert.equal(known('data:image/png;base64,BB'), false, 'cached for a moment');
  clock = 6000;
  assert.equal(known('data:image/png;base64,BB'), true, 'a logo changed in the editor is known after a few seconds');
  assert.equal(mod.careerLogos(() => null)('x'), false);
});
