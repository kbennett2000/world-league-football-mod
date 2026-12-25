// Real-browser proof of the logo preview (and the panel's team injury row): headless Chrome (a fresh, throwaway profile), a page whose crests are shaped like the game's
// crest component (docs/developers/FINDINGS.md 9; no game code or pictures, the logos are made here), and the real src/wlf-mod.js.
// The mouse is moved by Chrome's own input (DevTools protocol), so hovering, hit-testing, clicks and focus are the browser's.
//   node tests/browser-logo.mjs            (CHROME=/path/to/chrome to choose the browser; skips when none is found;
//                                           WLF_MOD_PANEL=<file> to test a built wlf-mod.js instead of src/wlf-mod.js)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { injuryCode } from '../src/patcher.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROMES = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
const chrome = CHROMES.find(p => fs.existsSync(p));
if (!chrome) { console.log('SKIP  no Chrome found (set CHROME=...)'); process.exit(0); }

let failed = 0;
const check = (cond, name, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`); if (!cond) failed++; };

// ---- logos made here: PNGs of a given size (a coloured disc), so the preview's size can be checked --------------------------------
function png(size, [r, g, b]) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const i = y * (size * 4 + 1) + 1 + x * 4, d = Math.hypot(x - size / 2, y - size / 2) / (size / 2);
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = d < 0.95 ? 255 : 0;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = buf => { let c = 0xffffffff; for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const small = `data:image/png;base64,${png(96, [40, 160, 90]).toString('base64')}`;
const files = {
  '/c512.png': png(512, [200, 40, 40]), '/c2048.png': png(2048, [40, 80, 200]),
  '/wlf-mod.js': fs.readFileSync(process.env.WLF_MOD_PANEL || path.join(ROOT, 'src', 'wlf-mod.js')),
  '/index.html': Buffer.from(`<!doctype html><html><head><meta charset="utf-8"><style>
    :root{--crest-band:#101820;--crest-letter:#ffffff}
    body{margin:0;font:14px sans-serif;background:#1b2027;color:#ddd}
    .wlf-crestbox{display:inline-flex;align-items:center;justify-content:center;width:var(--crest);height:var(--crest)}
    .wlf-crestbox>img,.wlf-crestbox>svg{width:var(--crest);height:var(--crest);object-fit:contain}
    .wlf-crest__band{fill:var(--crest-band)} .wlf-crest__letters{fill:var(--crest-letter);stroke:var(--crest-band)}
    #row{position:absolute;left:40px;top:40px;display:flex;gap:40px} #under{position:absolute;left:150px;top:200px;width:300px;height:200px}
    #table{position:absolute;left:700px;top:40px;height:700px;overflow:auto} #table td{height:28px}
  </style></head><body>
  <div id="row">
    <div id="c512" class="wlf-crestbox wlf-crest" style="--crest:40px" title="Red FC" role="img"><img src="/c512.png" width="40" height="40" alt="" aria-hidden="true" draggable="false" loading="lazy" decoding="async"></div>
    <div id="badge" class="wlf-crestbox wlf-crest" style="--crest:48px" title="Drawn FC" role="img"><svg width="48" height="48" viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(1 50 50)"><path d="M7 25 L94 17 L88 32 L97 34 L88 47 L93 56 L84 64 L89 75 L8 86 L15 72 L5 68 L14 55 L7 47 L17 37 Z" fill="#aa2244"/></g><path class="wlf-crest__band" d="M23 39 L79 34 L76 64 L24 69 Z"/><text class="wlf-crest__letters" x="50" y="55" text-anchor="middle" dominant-baseline="middle" font-weight="900" font-size="32">DFC</text></svg></div>
    <img id="board" class="sb-crest" src="/c2048.png" width="32" height="32" alt="">
    <input id="field" value="typing here">
  </div>
  <button id="under">a button under the preview</button>
  <div id="table"><table><tbody id="rows"></tbody></table></div>
  <script>
    let clicks = 0; document.getElementById('under').addEventListener('click', () => clicks++); window.clicksUnder = () => clicks;
    const rows = document.getElementById('rows');
    for (let i = 0; i < 3000; i++) { const tr = document.createElement('tr'); tr.innerHTML = '<td><div class="wlf-crestbox wlf-crest" style="--crest:24px" title="Club ' + i + '"><img src="${small}" width="24" height="24" alt=""></div></td><td>Club ' + i + '</td><td>' + (i % 90) + '</td>'; rows.appendChild(tr); }
  </script>
  <script type="module" src="/wlf-mod.js"></script>
  </body></html>`),
};
const server = http.createServer((req, res) => {
  const body = files[req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0]];
  if (!body) { res.writeHead(404); res.end(); return; }
  const type = req.url.endsWith('.js') ? 'text/javascript' : req.url.endsWith('.png') ? 'image/png' : 'text/html';
  res.writeHead(200, { 'content-type': type }); res.end(body);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---- Chrome and its DevTools protocol --------------------------------------------------------------------------------------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wlf-mod-chrome-'));
const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-gpu', '--window-size=1280,800',
  ...(process.env.CI ? ['--no-sandbox'] : []), // CI runners can refuse Chrome's sandbox; the page is our own, served locally
  'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '', chromeExit = null;
proc.stderr.on('data', d => { chromeErr = (chromeErr + d).slice(-2000); });
proc.on('exit', c => { chromeExit = c; });
let ws, seq = 0;
const waiting = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'evaluate failed'); return r.result.value; };
const mouse = (x, y, type = 'mouseMoved', extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...extra });
const click = async (x, y) => { await mouse(x, y, 'mousePressed', { button: 'left', clickCount: 1 }); await mouse(x, y, 'mouseReleased', { button: 'left', clickCount: 1 }); };
const center = id => js(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const preview = () => js(`(() => { const p = document.getElementById('wlfm-logo'); if (!p || p.style.display === 'none') return null; const c = p.firstElementChild, r = p.getBoundingClientRect(), cr = c.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height, tag: c.tagName, shownW: cr.width, shownH: cr.height, natural: c.naturalWidth || null, src: c.currentSrc || null }; })()`);

try {
  let port = null;
  for (let i = 0; i < 300 && !port && chromeExit === null; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* not yet */ } }
  if (!port) throw new Error(`Chrome did not start (${chromeExit === null ? 'no answer in 30 s' : `exit ${chromeExit}`}): ${chromeErr.trim().split('\n').slice(-6).join(' | ')}`);
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { const w = waiting.get(d.id); waiting.delete(d.id); d.error ? w.reject(new Error(d.error.message)) : w.resolve(d.result); } };
  await send('Page.enable'); await send('Runtime.enable'); await send('Performance.enable'); await send('DOM.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base}/index.html` });
  for (let i = 0; i < 100 && !(await js('!!globalThis.__wlfModPanel && document.readyState === "complete"').catch(() => false)); i++) await sleep(100);
  check(await js('!!globalThis.__wlfModPanel'), 'the real wlf-mod.js loaded in the page');
  await js(`Promise.all([...document.images].slice(0, 3).map(i => i.decode().catch(() => {})))`);

  // 1. a 512 px logo shown at 40 px: full size beside the cursor; clicks go through; focus stays where it was
  await js('document.getElementById("field").focus()');
  let [x, y] = await center('c512');
  await mouse(x - 1, y - 1); await mouse(x, y); await sleep(350);
  let p = await preview();
  check(!!p && p.tag === 'IMG', 'hovering a club logo shows the preview');
  check(p && p.natural === 512 && p.shownW === 512 && p.shownH === 512, 'shown at its real size, 512 x 512 (on screen it is 40 x 40)', p && `${p.shownW} x ${p.shownH}, natural ${p.natural}`);
  check(p && Math.abs(p.left - (x + 18)) <= 1 && Math.abs(p.top - (y + 18)) <= 1, 'beside the cursor', p && `at ${p.left},${p.top}; cursor ${x},${y}`);
  check(await js('document.activeElement.id') === 'field', 'it took no focus (the text field still has it)');
  const hit = await js(`(() => { const p = document.getElementById('wlfm-logo').getBoundingClientRect(); const e = document.elementFromPoint(p.left + 200, p.top + 200); return e && (e.id || e.tagName); })()`);
  check(hit === 'under', 'the page under the preview still gets the mouse (pointer-events: none)', `elementFromPoint: ${hit}`);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (process.env.WLF_MOD_SHOT) fs.writeFileSync(process.env.WLF_MOD_SHOT, Buffer.from(shot.data, 'base64'));
  await mouse(x + 1, y);
  const [bx, by] = await js(`(() => { const p = document.getElementById('wlfm-logo').getBoundingClientRect(); return [p.left + 200, p.top + 200]; })()`);
  await mouse(bx, by); await click(bx, by); await sleep(50);
  check(await js('window.clicksUnder()') === 1, 'a click where the preview was reaches the button under it');
  check(await preview() === null, 'leaving the logo hides the preview');

  // 2. a 2048 px logo (the most a data mod may have), on the live match board's plain <img class="sb-crest">: shrunk to fit
  [x, y] = await center('board'); await mouse(x, y); await sleep(350); p = await preview();
  check(p && p.natural === 2048 && p.shownH === 758, 'a 2048 px logo is shrunk to fit the 800 px window', p && `${p.shownW} x ${p.shownH}`);
  check(p && p.top >= 12 && p.top + p.height <= 800 - 12 + 0.5 && p.left + p.width <= 1280 - 12 + 0.5, 'and kept inside the window', p && `${p.left},${p.top} ${p.width}x${p.height}`);
  await mouse(5, 790); await sleep(50);

  // 3. a drawn badge (vector art): drawn again at 512 px with its colours
  [x, y] = await center('badge'); await mouse(x, y); await sleep(350); p = await preview();
  check(p && p.tag === 'svg' && p.shownW === 512 && p.shownH === 512, 'a drawn badge is drawn at 512 x 512', p && `${p.tag} ${p.shownW} x ${p.shownH}`);
  const fills = await js(`[getComputedStyle(document.querySelector('#wlfm-logo path:nth-of-type(1)')).fill, getComputedStyle(document.querySelector('#badge .wlf-crest__band')).fill, getComputedStyle(document.querySelectorAll('#wlfm-logo svg > path')[0]).fill]`);
  check(fills[2] === fills[1], 'with the badge\'s colours', fills.join(' / '));
  await mouse(5, 790); await sleep(50);

  // 4. a crest added after the page loaded, then the screen changing under the mouse
  await js(`(() => { const d = document.createElement('div'); d.id = 'late'; d.className = 'wlf-crestbox wlf-crest'; d.style.cssText = '--crest:40px;position:absolute;left:40px;top:500px'; d.innerHTML = '<img src="/c512.png" width="40" height="40" alt="">'; document.body.appendChild(d); return d.querySelector('img').decode(); })()`);
  [x, y] = await center('late'); await mouse(x, y); await sleep(350);
  check((await preview())?.natural === 512, 'a crest added later works with nothing set up for it');
  await js(`document.getElementById('late').remove()`); await sleep(250);
  check(await preview() === null, 'the crest leaving the page (a screen change, no mouse event) hides the preview');
  check(await js(`document.querySelectorAll('#wlfm-logo').length`) === 1, 'one preview element, reused');

  // 5. the long table: nothing attached to its 3,000 logos, and moving over it costs next to nothing
  const node = await send('Runtime.evaluate', { expression: 'document.querySelector("#rows img")' });
  const own = await send('DOMDebugger.getEventListeners', { objectId: node.result.objectId });
  check(own.listeners.length === 0, 'no listener on a logo in the table', `${own.listeners.length}`);
  const metric = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map(m => [m.name, m.value])).ScriptDuration;
  const s0 = await metric();
  for (let i = 0; i < 300; i++) await mouse(720 + (i % 2) * 6, 60 + (i * 7) % 650);
  const perMove = ((await metric()) - s0) * 1000 / 300;
  check(perMove < 0.5, 'moving across the table costs well under a millisecond per mouse move', `${perMove.toFixed(3)} ms of script per move`);
  await mouse(5, 790); await sleep(200);

  // 6. switched off in the panel's settings: nothing
  await js(`localStorage.setItem('wlf-mod.settings', JSON.stringify({ logoPreview: false }))`);
  [x, y] = await center('c512'); await mouse(x, y); await sleep(350);
  check(await preview() === null, 'with the switch off, no preview');
  await js(`localStorage.removeItem('wlf-mod.settings')`);
  await mouse(5, 790); await sleep(50); await mouse(x, y); await sleep(350);
  check((await preview())?.natural === 512, 'switched back on, it works again');
  check(await js(`document.querySelectorAll('[id^="wlfm"]').length >= 2`), 'the mod panel is on the page alongside it');

  // 7. the panel's team injury row, in a real page: a stand-in store, and the injury source made by the patcher's own line
  await js(`(() => {
    const list = ['hamstring','adductor','quadriceps','calf','ankle','knee','foot','back','shoulder','concussion'], max = 210;
    const names = { hamstring: 'Hamstring injury', adductor: 'Groin injury', knee: 'Knee injury', concussion: 'Concussion' };
    const tr = k => names[k.replace('health.kind.', '')] ?? k;
    ${injuryCode('list', 'max', 'tr')}
    const calls = []; window.injureCalls = calls;
    globalThis.__wlfModStore = { state: { userTeamId: 'me', teams: [{ id: 'me', name: 'Home Town', budget: 1 }, { id: 'ai', name: 'Rivals City', budget: 1 }],
        playersMap: { me: [{ id: 'm1', name: 'Mine One' }], ai: [{ id: 'a1', name: 'Fit One' }, { id: 'a2', name: 'Hurt Two', injuredWeeks: 2, injury: { type: 'knee' } }, { id: 'a3', name: 'Fit Three' }] }, freeAgents: [] },
      liveEditStatus: () => ({ block: null, mark: { count: 1 } }), nextUserMatch: () => ({ id: 'f', date: '2030-04-02', played: false }),
      liveEdit: a => { calls.push(a); const p = Object.values(globalThis.__wlfModStore.state.playersMap).flat().find(x => x.id === a.id);
        if (p && a.kind === 'player.injure') { p.injury = { type: a.injury }; p.injuryDays = a.days; p.injuredWeeks = Math.ceil(a.days / 7); } return { success: true }; } };
  })()`);
  const type = (id, value) => js(`(() => { const el = document.getElementById(${JSON.stringify(id)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const pick = name => js(`[...document.querySelectorAll('#wlfm li')].find(li => li.textContent.includes(${JSON.stringify(name)})).click()`);
  const button = label => js(`[...document.querySelectorAll('#wlfm button')].find(b => b.textContent === ${JSON.stringify(label)})?.click() ?? 'missing'`);
  const confirmText = () => js(`document.querySelector('#wlfm .box .warn')?.textContent ?? ''`);
  // Real mouse and keys (Chrome's input pipeline, as a person's): scrolled into view inside the panel first.
  const spot = sel => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  const realClick = async sel => { const at = await spot(sel); if (!at) throw new Error(`nothing to click: ${sel}`); await mouse(at[0], at[1]); await click(at[0], at[1]); await sleep(30); };
  const press = async (key, code, vk) => { await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk }); await sleep(20); };
  const ikState = () => js(`(() => { const b = document.getElementById('wlfm-ik'), l = document.getElementById('wlfm-ikl');
    return { tag: b?.tagName, label: b?.firstElementChild?.textContent ?? null, open: !!l, items: l ? [...l.children].map(li => li.dataset.kind + '=' + li.textContent) : [], focus: document.activeElement?.id ?? '',
      days: document.getElementById('wlfm-id')?.value ?? null }; })()`);
  const popups = () => js(`document.querySelectorAll('#wlfm select, #wlfm datalist, #wlfm input[list], #wlfm input[type=date], #wlfm input[type=datetime-local], #wlfm input[type=month], #wlfm input[type=week], #wlfm input[type=time], #wlfm input[type=color], #wlfm input[type=file]').length`);
  await js(`document.getElementById('wlfm-toggle').click()`);
  await type('wlfm-cq', 'Rivals'); await pick('Rivals City');
  const row = await js(`(() => { const d = document.getElementById('wlfm-id');
    return d ? { min: d.min, max: d.max, days: d.value, buttons: [...document.querySelectorAll('#wlfm button')].map(b => b.textContent) } : null; })()`);
  let ik = await ikState();
  check(ik.tag === 'BUTTON' && ik.label === 'Hamstring injury' && !ik.open, 'team injury: a button showing the current injury, the list closed (no native select)', JSON.stringify(ik));
  check(await popups() === 0, 'no native select, date picker or other pop-up control anywhere in the panel');
  await realClick('#wlfm-ik');
  ik = await ikState();
  check(ik.open && ik.items.length === 10 && ik.items[0] === 'hamstring=Hamstring injury' && ik.items[1] === 'adductor=Groin injury' && ik.items[3] === 'calf=Calf',
    'a real click opens the game\'s 10 injuries, in its order, with its names', ik.items.join(', '));
  const geo = await js(`(() => { const b = document.getElementById('wlfm-ik').getBoundingClientRect(), l = document.getElementById('wlfm-ikl').getBoundingClientRect(), p = document.getElementById('wlfm').getBoundingClientRect();
    return { gap: l.top - b.bottom, inside: l.left >= p.left && l.right <= p.right, parent: document.getElementById('wlfm-ikl').closest('#wlfm') !== null }; })()`);
  check(geo.parent && geo.inside && geo.gap >= 0 && geo.gap < 12, 'the list opens right under the button, inside the panel', JSON.stringify(geo));
  check(ik.focus === 'wlfm-ik-hamstring' && await popups() === 0, 'the current injury has the focus; still no pop-up control', ik.focus);
  await realClick('#wlfm-ik-knee');
  ik = await ikState();
  check(ik.label === 'Knee injury' && !ik.open && ik.focus === 'wlfm-ik', 'a real click on an injury picks it, closes the list and shows it on the button', JSON.stringify(ik));
  check(row?.days === '14' && row.min === '1' && row.max === '210', 'starts at 14 days, box limited 1-210 (as the game editor)', JSON.stringify(row && [row.days, row.min, row.max]));
  check(['Team curse', 'Team bless', 'Team injure'].every(b => row?.buttons.includes(b)), 'Team injure sits with Team bless and Team curse');
  await type('wlfm-id', '211'); await button('Team injure');
  check((await js(`document.querySelector('#wlfm .log')?.textContent ?? ''`)).includes('from 1 to 210') && (await js('window.injureCalls.length')) === 0, 'a time out of 211 days is refused, nothing sent');
  await type('wlfm-id', '21'); await button('Team injure');
  const ask1 = await confirmText();
  check(/injure all 3 players of Rivals City/.test(ask1) && /Injury: Knee injury\. Time out: 21 days\./.test(ask1) && /1 of them is already injured: as in the game's editor, their injury is replaced/.test(ask1) && !/This is your club/.test(ask1),
    'confirm names the club, the number of players, the injury and the time out (and the one already injured)', ask1.replace(/\n/g, ' | '));
  await button('Yes, do it');
  const sent = await js('JSON.stringify(window.injureCalls)');
  check(sent === JSON.stringify(['a1', 'a2', 'a3'].map(id => ({ kind: 'player.injure', id, injury: 'knee', days: 21 }))), 'Yes sends one player.injure per player, as the game editor does', sent);
  check((await js(`document.querySelector('#wlfm .log')?.textContent ?? ''`)).startsWith('Rivals City: 3 of 3 players injured (Knee injury, 21 days)'), 'the result list');
  await type('wlfm-cq', 'Home'); await pick('Home Town');
  ik = await ikState();
  check(`${ik.label}/${ik.days}` === 'Knee injury/21', 'the last injury and time out picked are remembered', `${ik.label}/${ik.days}`);
  await button('Team injure');
  check(/This is your club: the mod's match-day boost heals every injury in your squad on your next match day \(2030-04-02\)/.test(await confirmText()), 'for his own club the confirm says the match-day boost will undo it');
  await button('Cancel');
  await js(`delete globalThis.__wlfModInjury`); await type('wlfm-cq', 'Rivals'); await pick('Rivals City');
  const without = await js(`({ note: [...document.querySelectorAll('#wlfm .muted')].some(e => e.textContent.startsWith("Team injury isn't available")), select: !!document.getElementById('wlfm-ik'), bless: [...document.querySelectorAll('#wlfm button')].some(b => b.textContent === 'Team bless') })`);
  check(without.note && !without.select && without.bless, 'without the game\'s list: a short note instead of the row, the rest of the panel unchanged', JSON.stringify(without));

  // 8. Every injury picked with real clicks, the list left open past two of the panel's 2-second refreshes, a time out typed with
  // real keys, then Team injure: every player of the club has that injury for that many days.
  await js(`(() => { const list = ['hamstring','adductor','quadriceps','calf','ankle','knee','foot','back','shoulder','concussion'], max = 210;
    const names = { hamstring: 'Hamstring injury', adductor: 'Groin injury', knee: 'Knee injury', concussion: 'Concussion' };
    const tr = k => names[k.replace('health.kind.', '')] ?? k;
    ${injuryCode('list', 'max', 'tr')} })()`);
  await type('wlfm-cq', 'Rivals'); await pick('Rivals City');
  const kinds = ['adductor', 'quadriceps', 'calf', 'ankle', 'knee', 'foot', 'back', 'shoulder', 'concussion', 'hamstring'];
  const named = { hamstring: 'Hamstring injury', adductor: 'Groin injury', knee: 'Knee injury', concussion: 'Concussion' };
  const labels = Object.fromEntries(kinds.map(k => [k, named[k] ?? k[0].toUpperCase() + k.slice(1)])); // the panel capitalises a missing name
  const results = [];
  for (const [n, kind] of kinds.entries()) {
    const days = String(1 + n * 23);
    await realClick('#wlfm-id');
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2, commands: ['selectAll'] });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
    await send('Input.insertText', { text: days });
    await js('document.activeElement?.blur?.()'); // focus leaves the box: the refresh now redraws the panel
    await sleep(2300);
    const kept = (await ikState()).days;
    await realClick('#wlfm-ik');
    await js('document.activeElement?.blur?.()'); // focus out of the panel: only the open list holds the refresh back
    await sleep(4300);
    const open = await ikState();
    // Mouse down on the injury, a refresh period passes, mouse up: the click must still land.
    const at = await spot(`#wlfm-ik-${kind}`);
    await mouse(at[0], at[1]); await mouse(at[0], at[1], 'mousePressed', { button: 'left', clickCount: 1 }); await sleep(2300);
    await mouse(at[0], at[1], 'mouseReleased', { button: 'left', clickCount: 1 }); await sleep(30);
    const picked = await ikState();
    const before = await js('window.injureCalls.length');
    await realClick('#wlfm button.injure');
    const ask = await confirmText();
    await realClick('#wlfm .box button.bless'); // "Yes, do it"
    const sentNow = await js(`JSON.stringify(window.injureCalls.slice(${before}))`);
    const players = await js(`JSON.stringify(globalThis.__wlfModStore.state.playersMap.ai.map(p => [p.id, p.injury?.type, p.injuryDays]))`);
    results.push({ kind, days, kept, open: open.open && open.items.length === 10, picked: picked.label, closed: !picked.open, ask: ask.includes(`Time out: ${days} days`), sentNow, players });
  }
  const bad = results.filter(r => r.kept !== r.days || !r.open || r.picked !== labels[r.kind] || !r.closed || !r.ask
    || r.sentNow !== JSON.stringify(['a1', 'a2', 'a3'].map(id => ({ kind: 'player.injure', id, injury: r.kind, days: Number(r.days) })))
    || r.players !== JSON.stringify(['a1', 'a2', 'a3'].map(id => [id, r.kind, Number(r.days)])));
  check(bad.length === 0 && results.length === 10, 'each of the 10 injuries picked by real clicks (list open past two refreshes, a refresh period between mouse down and up), the typed time out kept through a refresh; Team injure gives every player exactly that injury and those days',
    bad.length ? JSON.stringify(bad[0]) : results.map(r => `${r.kind}/${r.days}`).join(' '));
  check(results.every(r => r.picked === labels[r.kind]), 'the button shows each picked injury by its name', results.map(r => r.picked).join(', '));

  // 9. The keyboard: arrows open the list and move, Enter picks, Escape closes.
  await realClick('#wlfm-ik'); await realClick('#wlfm-ik'); // open and close: the button has the focus
  await press('ArrowDown', 'ArrowDown', 40);
  const k1 = await ikState();
  await press('ArrowDown', 'ArrowDown', 40); await press('ArrowDown', 'ArrowDown', 40);
  const k2 = await ikState();
  await press('Enter', 'Enter', 13);
  const k3 = await ikState();
  await press('ArrowDown', 'ArrowDown', 40); await press('Escape', 'Escape', 27);
  const k4 = await ikState();
  check(k1.open && k1.focus === 'wlfm-ik-hamstring' && k2.focus === 'wlfm-ik-quadriceps' && k3.label === 'Quadriceps' && !k3.open && k3.focus === 'wlfm-ik'
    && !k4.open && k4.label === 'Quadriceps' && k4.focus === 'wlfm-ik', 'keyboard: arrow down opens on the current injury, arrows move, Enter picks, Escape closes without changing it',
    JSON.stringify([k1.focus, k2.focus, k3.label, k3.focus, k4.open, k4.focus]));
  // A mouse button held down on a club player for longer than a refresh, with the focus out of the panel: the click still lands.
  await js('document.activeElement?.blur?.()');
  const pAt = await spot('#wlfm .box > ul li:nth-child(3)');
  await mouse(pAt[0], pAt[1]); await mouse(pAt[0], pAt[1], 'mousePressed', { button: 'left', clickCount: 1 }); await sleep(2300);
  await mouse(pAt[0], pAt[1], 'mouseReleased', { button: 'left', clickCount: 1 }); await sleep(30);
  check(await js(`[...document.querySelectorAll('#wlfm b')].some(b => b.textContent === 'Fit Three')`), 'a click held across a refresh still selects the player (the refresh waits while the mouse button is down)');
  check(await popups() === 0, 'still no pop-up control in the panel with every section open');
  // Bulk edit teams: a logo of any size made into one the game accepts by the browser's canvas, as the game's own editor does it
  // (a big PNG with a transparent edge keeps its transparency; a JPEG has none to keep).
  const shrink = await js(`(async () => {
    const M = await import('/wlf-mod.js');
    const c = document.createElement('canvas'); c.width = c.height = 1200; const g = c.getContext('2d'); const img = g.createImageData(1200, 1200);
    for (let i = 0; i < img.data.length; i += 4) { const p = i / 4, x = p % 1200, y = (p / 1200) | 0; img.data[i] = Math.random() * 255; img.data[i + 1] = Math.random() * 255; img.data[i + 2] = Math.random() * 255; img.data[i + 3] = Math.hypot(x - 600, y - 600) < 560 ? 255 : 0; }
    g.putImageData(img, 0, 0);
    const bytes = async (mime, q) => new Uint8Array(await (await new Promise(r => c.toBlob(r, mime, q))).arrayBuffer());
    const out = {};
    for (const [k, b] of [['png', await bytes('image/png')], ['jpeg', await bytes('image/jpeg', 0.95)]]) {
      const p = await M.prepareLogo(b);
      const im = await createImageBitmap(await (await fetch(p.logo)).blob());
      const d = document.createElement('canvas'); d.width = im.width; d.height = im.height; const dg = d.getContext('2d'); dg.drawImage(im, 0, 0);
      out[k] = { inBytes: b.length, accepted: M.logoAccepted(p.logo), type: p.logo.slice(5, p.logo.indexOf(';')), chars: p.logo.length, w: im.width, h: im.height,
        corner: dg.getImageData(2, 2, 1, 1).data[3], centre: dg.getImageData(im.width / 2, im.height / 2, 1, 1).data[3] };
    }
    return out; })()`);
  check(shrink.png.inBytes > 200 * 1024 && shrink.png.accepted && shrink.png.type === 'image/webp' && shrink.png.w === 512 && shrink.png.h === 512 && shrink.png.corner === 0 && shrink.png.centre === 255,
    'bulk edit: a big PNG logo is made 512x512 WebP under 200 KB, keeping its transparent edge', JSON.stringify(shrink.png));
  check(shrink.jpeg.accepted && shrink.jpeg.type === 'image/webp' && shrink.jpeg.w === 512 && shrink.jpeg.corner === 255, 'bulk edit: a JPEG logo becomes a WebP the game accepts', JSON.stringify(shrink.jpeg));
} catch (e) {
  check(false, 'browser run', e.stack || e.message);
} finally {
  try { ws?.close(); } catch { /* closed */ }
  proc.kill();
  server.close();
  await sleep(300);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exitCode = failed ? 1 : 0;
