// End-to-end proof on COPIES of the game files (never the install folder). The original app.asar and exe come from ./backup
// (checked against its manifest first); app.asar.unpacked (which the mod never changes) is copied from the install, read only.
//   node tests/e2e-copies.mjs [--game DIR] [--backup DIR]
// Proves: (1) apply → new header hash equals the hash written into the exe copy, and only those 64 bytes of the exe differ;
// (2) the patched main script and wlf-mod.js pass a JavaScript syntax check; (4) revert restores byte-identical files (SHA-256);
// (5) apply refuses to run twice and refuses on a missing anchor, changing nothing. Also: verify/status, re-apply after revert.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as asar from '@electron/asar';
import * as P from '../tools/patch.mjs';
import { pathToFileURL } from 'node:url';

const arg = (name, dflt) => (process.argv.includes(name) ? path.resolve(process.argv[process.argv.indexOf(name) + 1]) : dflt);
const GAME = arg('--game', P.DEFAULT_GAME);
const BACKUP = arg('--backup', path.join(P.PROJECT, 'backup'));
const ROOT = path.join(P.PROJECT, '.work', 'copies');
const results = [];
const ok = (name, detail = '') => { results.push(['PASS', name, detail]); console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); };
const fail = (name, detail) => { results.push(['FAIL', name, detail]); console.log(`FAIL  ${name}: ${detail}`); process.exitCode = 1; };
const check = (cond, name, detail = '') => (cond ? ok(name, detail) : fail(name, detail || 'condition false'));

function run(...args) {
  const r = spawnSync(process.execPath, [path.join(P.PROJECT, 'tools', 'patch.mjs'), ...args], { encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
let SRC; // { exe, asar, unpacked }: the originals
async function originals() {
  // One backup per game build: use the one for the build that is installed (its original or patched files are the installed
  // ones), since app.asar.unpacked is taken from the install and must belong to the same build.
  const inst = P.paths(GAME), have = { asar: await P.sha256File(inst.asar), exe: await P.sha256File(inst.exe) };
  const same = x => x && x.asar.sha256 === have.asar && x.exe.sha256 === have.exe;
  const dirs = fs.readdirSync(BACKUP, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => path.join(BACKUP, d.name))
    .filter(d => { try { const mm = JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'), 'utf8')); return same(mm.original) || same(mm.patched); } catch { return false; } });
  if (dirs.length !== 1) throw new Error(`expected one backup in ${BACKUP} for the installed build, found ${dirs.length}`);
  const m = JSON.parse(fs.readFileSync(path.join(dirs[0], 'manifest.json'), 'utf8'));
  const src = { exe: path.join(dirs[0], 'World League Football.exe'), asar: path.join(dirs[0], 'app.asar'), unpacked: P.paths(GAME).unpacked, manifest: m };
  if (await P.sha256File(src.asar) !== m.original.asar.sha256 || await P.sha256File(src.exe) !== m.original.exe.sha256) throw new Error('backup does not match its manifest');
  return src;
}
function copyGame(dest) {
  const s = SRC, d = P.paths(dest);
  fs.mkdirSync(path.dirname(d.asar), { recursive: true });
  fs.copyFileSync(s.exe, d.exe);
  fs.copyFileSync(s.asar, d.asar);
  fs.cpSync(s.unpacked, d.unpacked, { recursive: true });
  return d;
}
const shaPair = async d => ({ asar: await P.sha256File(d.asar), exe: await P.sha256File(d.exe) });

// Independent check in Python: header SHA-256 of the archive, the exe's embedded hash, and which exe bytes differ from the original.
const PY = `
import sys,struct,hashlib,re
asar,exe,orig=sys.argv[1:4]
f=open(asar,'rb'); a,b,c,d=struct.unpack('<4I',f.read(16)); hh=hashlib.sha256(f.read(d)).hexdigest()
e=open(exe,'rb').read(); o=open(orig,'rb').read()
m=re.findall(rb'"file":"resources\\\\\\\\app\\.asar","alg":"SHA256","value":"([0-9a-f]{64})"',e)
diff=[i for k in range(0,len(e),1<<20) if e[k:k+(1<<20)]!=o[k:k+(1<<20)] for i in range(k,min(k+(1<<20),len(e))) if e[i]!=o[i]] if len(e)==len(o) else None
print(hh, m[0].decode() if len(m)==1 else 'COUNT=%d'%len(m), len(e)==len(o), ('%d,%d,%d'%(min(diff),max(diff),len(diff))) if diff else 'NODIFF', o.find(m[0]) if len(m)==1 else -1, e.find(m[0]) if len(m)==1 else -1)
`;
function pyCheck(asarFile, exeFile, origExe) {
  const out = execFileSync('python3', ['-I', '-c', PY, asarFile, exeFile, origExe], { encoding: 'utf8', maxBuffer: 1 << 20 }).trim().split(' ');
  return { headerHash: out[0], exeHash: out[1], sameSize: out[2] === 'True', diff: out[3] };
}

async function brokenFixture(name, from, to) {
  // A copy of the game whose main script has one anchor renamed, repacked, with the exe hash updated so it is self-consistent.
  const dir = path.join(ROOT, name), d = P.paths(dir), ex = path.join(ROOT, `${name}-src`);
  fs.mkdirSync(path.dirname(d.asar), { recursive: true });
  const base = copyGame(path.join(ROOT, `${name}-base`)); // a full copy, so the archive has its unpacked folder beside it
  asar.extractAll(base.asar, ex);
  fs.rmSync(base.game, { recursive: true, force: true });
  const assets = path.join(ex, 'dist', 'assets');
  const main = fs.readdirSync(assets).filter(f => f.endsWith('.js')).find(f => fs.readFileSync(path.join(assets, f), 'utf8').includes(P.HOOK_ANCHOR));
  const src = fs.readFileSync(path.join(assets, main), 'utf8');
  if (!src.includes(from)) throw new Error(`fixture: ${from} not found`);
  fs.writeFileSync(path.join(assets, main), src.split(from).join(to));
  await asar.createPackageWithOptions(ex, d.asar, { unpackDir: 'electron/stadiumConvert' });
  fs.rmSync(ex, { recursive: true, force: true });
  const exe = fs.readFileSync(SRC.exe);
  exe.write(P.readHeader(d.asar).hash, P.exeIntegrity(exe).offset, 'latin1');
  fs.writeFileSync(d.exe, exe);
  return d;
}

// Team injury on the real game code: the line the patcher adds names the same list and day limit the game's editor offers in its
// injury dropdown and days box, every injury has an English name, and the shipped panel builds its row and its actions from them.
async function shippedInjury(panelFile, origMain, patchedMain, editor) {
  const ins = P.injuryInsert(origMain);
  const m = ins.code?.match(/kinds:\(\)=>([\w$]+),maxDays:\(\)=>([\w$]+),label:k=>([\w$]+)\(/);
  check(!!m && patchedMain.includes(ins.code), 'team injury: the patched main script has the injury line', ins.code ?? ins.problem);
  if (!m) return;
  const [, list, max] = m;
  // the values, read from the game's own definitions (for the report)
  const kinds = JSON.parse(origMain.match(new RegExp(`[,;]${list.replace('$', '\\$')}=(\\[[^\\]]*\\])`))?.[1] ?? 'null');
  const maxDays = Number(origMain.match(new RegExp(`[,;]${max.replace('$', '\\$')}=(\\d+)[,;]`))?.[1]);
  check(Array.isArray(kinds) && kinds.length > 0 && Number.isInteger(maxDays), 'team injury: the game\'s list and longest time out', `${kinds?.join(', ')}; 1-${maxDays} days`);
  // the editor screen uses the same two values (exported from the main script under another name, imported by the editor)
  const exports = Object.fromEntries([...origMain.matchAll(/([\w$]+) as ([\w$]+)/g)].map(x => [x[1], x[2]]));
  const imported = name => editor.match(new RegExp(`\\b${exports[name]?.replace('$', '\\$')} as ([\\w$]+)`))?.[1];
  const L = imported(list), M = imported(max);
  check(!!L && !!M && editor.includes(`options:${L}.map(`) && new RegExp(`min:1,max:${M.replace('$', '\\$')},onChange`).test(editor) && editor.includes('kind:"player.injure",id:'),
    'team injury: the game editor\'s injury dropdown and days box use these same two values', `${list}→${L}, ${max}→${M}`);
  const names = Object.fromEntries(kinds.map(k => [k, origMain.match(new RegExp(`"health\\.kind\\.${k}":"([^"]*)"`))?.[1]]));
  check(kinds.every(k => names[k]), 'team injury: every injury has an English name in the game', kinds.map(k => `${k}="${names[k]}"`).join(', '));
  // the shipped panel, given these values the way the patched script hands them over
  globalThis.__WLF_MOD_TEST__ = true;
  const panel = await import(`${pathToFileURL(panelFile).href}?e2e-injury`);
  const target = {};
  new Function('L', 'M', 'T', 'globalThis', P.injuryCode('L', 'M', 'T'))(kinds, maxDays, k => names[k.replace('health.kind.', '')] ?? k, target);
  const rules = panel.injuryRules(target.__wlfModInjury);
  check(rules.ok && rules.maxDays === maxDays && rules.kinds.map(k => k.label).join() === kinds.map(k => names[k]).join(), 'shipped panel: the dropdown offers the game\'s injuries with the game\'s names');
  const calls = [], S = { state: { userTeamId: 'me', teams: [{ id: 'ai', name: 'AI' }], playersMap: { ai: [{ id: 'x1', name: 'A' }, { id: 'x2', name: 'B', injuredWeeks: 3 }] } },
    liveEditStatus: () => ({ block: null }), liveEdit: a => (calls.push(a), a.id === 'x2' ? { success: false, key: 'ledit.error.value' } : { success: true }) };
  const r = panel.runTeamInjury(S, 'ai', kinds.at(-1), maxDays, rules);
  check(JSON.stringify(calls) === JSON.stringify(['x1', 'x2'].map(id => ({ kind: 'player.injure', id, injury: kinds.at(-1), days: maxDays }))) && r.done === 1 && r.failed === 1,
    'shipped panel: one player.injure per player, a refusal doesn\'t stop the rest', r.lines.join(' | '));
  check(panel.checkDays(maxDays + 1, maxDays).ok === false && panel.checkDays(0, maxDays).ok === false, 'shipped panel: a time out outside 1-' + maxDays + ' is refused');
}

// After a match: the adoptLiveResult wrapper exactly as it is in the patched main script, on a stand-in store whose inbox actions
// behave as the game's, with the shipped wlf-mod.js registered the way the page registers it (real timers, default settings).
async function shippedAfterMatch(panelFile, patchedMain) {
  globalThis.__WLF_MOD_TEST__ = true;
  const panel = await import(`${pathToFileURL(panelFile).href}?e2e`);
  check(panel.BUILT_IN_CONFIG.inboxAfterMatch === true && panel.BUILT_IN_CONFIG.logoPreview === true, 'both new switches are on by default in the shipped panel');
  const at = patchedMain.indexOf(P.AFTER_MATCH_CODE);
  check(at >= 0, 'shipped after-match code found in the patched main script');
  const S = new Function(`return (class S{static state=null;static match=null;static date="2030-03-27";static slicing=!1;static notifyMuted=!1;static sharedClock=!1;static saves=0;
    static currentDate(){return this.date}static nextUserMatch(){return this.match}static notify(){}static saveLightAndNotify(){this.saves++;this.notify()}
    static markInboxMessagesRead(a){if(!this.state?.inboxMessages)return;const t=new Set(a);let o=!1;for(const n of this.state.inboxMessages)t.has(n.id)&&!n.read&&(n.read=!0,o=!0);o&&this.saveLightAndNotify()}
    static peekPreWalkStop(){return}
    ${P.AFTER_MATCH_CODE}if(!this.state)return!1;const n=this.nextUserMatch();if(!n||n.id!==a||n.played)return!1;n.played=!0;
      this.state.inboxMessages.unshift({id:"result",kind:"MATCH_REPORT",date:this.date,read:!1},{id:"eleven",kind:"PICK_ELEVEN",date:this.date,read:!1});return!0}})`)();
  S.state = { userTeamId: 'me', elevenToPick: true, inboxMessages: [{ id: 'old', kind: 'BOARD_NOTE', date: '2030-03-20', read: false }, { id: 'next', kind: 'BOARD_NOTE', date: '2030-03-28', read: false }] };
  S.match = { id: 'fx', played: false };
  panel.installAfterMatch(globalThis, panel.BUILT_IN_CONFIG, null);
  const lines = [], info = console.info;
  console.info = (...a) => lines.push(a.join(' '));
  try {
    check(S.adoptLiveResult('other', {}, !0) === false && S.adoptLiveResult('fx', {}, !0) === true, 'shipped: the game\'s answer is unchanged (false for another match, true for his)');
    await new Promise(r => setTimeout(r, 4200));
  } finally { console.info = info; delete globalThis.__wlfModAfterMatch; }
  const read = Object.fromEntries(S.state.inboxMessages.map(m => [m.id, m.read]));
  check(read.result && read.old && !read.next && !read.eleven && S.saves === 1, 'shipped: after his match the inbox is marked read through the game\'s action; tomorrow\'s letter and the pick-eleven decision stay unread', JSON.stringify(read));
  check(lines.length === 1 && lines[0] === '[wlf-mod] inbox after match fx: 2 marked read; left for you to answer: PICK_ELEVEN', 'shipped: one log line', lines.join(' | '));
}

// The shipped files working together: the hook exactly as it is in the patched main script, on a stand-in for the game's store
// (same method names; player.set stored the way the game's editor stores it), and the shipped wlf-mod.js with its baked-in config.
async function shippedPreMatch(panelFile, patchedMain) {
  globalThis.__WLF_MOD_TEST__ = true;
  const panel = await import(`${pathToFileURL(panelFile).href}?e2e`);
  check(panel.BUILT_IN_CONFIG.preMatchBless === true, 'pre-match bless is on by default in the shipped panel');
  const cut = code => { const at = patchedMain.indexOf(code); check(at >= 0, 'shipped code found in the patched main script', code.slice(0, 40)); return patchedMain.slice(at, at + code.length); };
  const hook = cut(P.HOOK_CODE), advance = cut(P.ADVANCE_CODE), settle = cut(P.SETTLE_CODE);
  const S = new Function(`return (class S{static state=null;static match=null;static calls=[];static notices=0;static notifyMuted=!1;
    static notify(){if(!this.notifyMuted)this.notices++}static nextUserMatch(){return this.match}static liveEditStatus(){return{block:null}}
    static liveOn=!1;static liveScreenHeld=!1;static saveBlocked=!1;static placeholder=!1;static date="2030-03-27";static currentDate(){return this.date}
    ${advance}if(!this.state||a<this.date)return;yield"day";this.date=a}static advanceCalendarTo(a,t=!1){const g=this.advanceCalendarToParts(a,t);for(;!g.next().done;);}
    ${settle}this.settled=1}
    static liveEdit(a){this.calls.push(a);if(this.throwOn&&(a.deed===this.throwOn||a.id===this.throwOn))throw new TypeError("Cannot set properties of undefined (setting 'values')");if(a.kind==="player.set"){const p=this.state.playersMap[this.state.userTeamId].find(x=>x.id===a.id);
      for(const k of["rating","potential","weakFoot","reputation","age"])if(k in a)p[k]=a[k];p.formScore=a.form;
      if(a.abilities)p.abilityProfile={...p.abilityProfile,values:{...p.abilityProfile.values,...a.abilities},components:{...p.abilityProfile.components,...a.components}}}
      if(a.kind==="player.settle"){const p=this.state.playersMap[this.state.userTeamId].find(x=>x.id===a.id);p.transferRequest=!1;delete p.requestReason;p.unsettled=!1;delete p.unsettledReason;delete p.promisedSale;delete p.story}
      if(a.kind==="club.squad"){let n=0;for(const p of this.state.playersMap[a.id]){
        if(a.deed==="heal"&&(p.injury||p.injuredWeeks)){delete p.injury;p.injuredWeeks=0;n++}if(a.deed==="bans"&&p.suspendedMatches){p.suspendedMatches=0;n++}
        if(a.deed==="energy"&&(p.energy??100)<100){p.energy=100;n++}if(a.deed==="morale"&&(p.morale??100)<100){p.morale=100;n++}}
        if(!n)return{success:!1,key:"ledit.club.error.squad."+a.deed}}
      this.notify();return{success:!0}}
    ${hook}if(!this.state)return!1;const m=this.nextUserMatch();if(m&&m.date&&m.date>this.date)yield*this.advanceCalendarToParts(m.date,!0);yield 1;return!0}static prepareNextMatch(){const g=this.prepareNextMatchParts();let t=g.next();for(;!t.done;)t=g.next();return t.value}})`)();
  const prof = () => ({ version: 2, source: 'wlf', rating: 60, values: Object.fromEntries(panel.ABILITIES.map(k => [k, 60])), components: {} });
  const squad = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, name: `First${i} Last${i}`, firstName: `First${i}`, lastName: `Last${i}`, rating: 60, abilityProfile: i % 5 ? prof() : undefined }));
  S.state = { userTeamId: 'me', playersMap: { me: squad, other: [{ id: 'o1', name: 'Other', rating: 50 }] } };
  S.match = { id: 'fx', played: false };
  panel.installPreMatch(globalThis, panel.BUILT_IN_CONFIG, null);
  try {
    const t0 = performance.now();
    S.prepareNextMatch();
    const ms = performance.now() - t0;
    const sets = S.calls.filter(c => c.kind === 'player.set');
    check(S.calls.slice(0, 4).map(c => c.deed).join() === 'heal,bans,energy,morale' && sets.length === 30 && S.calls.length === 34,
      'shipped hook + panel: heal, bans, energy, morale, then one player.set for each of the 30 squad players', `${ms.toFixed(1)} ms for the mod's part`);
    check(sets.every(c => !('name' in c) && !('lastName' in c) && !('firstName' in c)) && squad.every((p, i) => p.name === `First${i} Last${i}`), 'shipped: no name fields sent, nobody renamed');
    check(sets.every(c => c.rating === 99 && c.potential === 99) && sets.filter(c => !c.abilities).length === 6, 'shipped: everyone to 99; rating only for the 6 whose abilities cannot be edited');
    check(S.notices === 1 && S.notifyMuted === false, 'shipped: the screens are refreshed once, not 34 times');
    S.calls.length = 0;
    S.prepareNextMatch();
    check(S.calls.length === 4, 'shipped: before the next match, already-blessed players are skipped (only the 4 squad deeds)');
    S.calls.length = 0;
    S.state.pendingMatch = { fixtureId: 'fx' };
    squad[0].rating = 70;
    S.prepareNextMatch();
    check(S.calls.length === 0, 'shipped: resuming a match sends nothing');

    // The bug fix: one step that throws stops nothing else, and every run says what each step did.
    delete S.state.pendingMatch;
    const lines = [];
    const info = console.info, warn = console.warn;
    console.info = (...a) => lines.push(['info', a.join(' ')]);
    console.warn = (...a) => lines.push(['warn', a.join(' ')]);
    try {
      squad.forEach(p => { p.rating = 60; });
      S.calls.length = 0; S.throwOn = 'heal';
      S.prepareNextMatch(); S.prepareNextMatch();
      const deeds = S.calls.filter(c => c.deed).map(c => c.deed).join();
      check(deeds === 'heal,bans,energy,morale,heal,bans,energy,morale' && S.calls.filter(c => c.kind === 'player.set').length === 30,
        'shipped: heal throwing on every match never stops bans, energy, morale or the bless');
      const hookLines = lines.filter(([, t]) => t.startsWith('[wlf-mod] pre-match [setup] fx:'));
      check(hookLines.length === 2 && hookLines.every(([lv, t]) => lv === 'warn' && /heal error TypeError: Cannot set properties/.test(t) && /bans (ok|nothing to change), energy (ok|nothing to change), morale (ok|nothing to change)/.test(t)),
        'shipped: one [wlf-mod] warning line per match, naming the failed step and the error', hookLines[0]?.[1].slice(0, 120));
      squad.forEach(p => { p.rating = 60; });
      squad[3].lastName = 'curse';
      S.calls.length = 0; S.throwOn = 'p1'; lines.length = 0;
      S.prepareNextMatch();
      const ids = S.calls.filter(c => c.kind === 'player.set').map(c => c.id);
      check(ids.length === 29 && !ids.includes('p3') && ids.includes('p29') && squad[3].rating === 60,
        'shipped: one player throwing does not stop the bless; a cursed player is left alone');
      check(lines.some(([, t]) => t === '[wlf-mod] pre-match bless p1: error (Cannot set properties of undefined (setting \'values\'))')
        && lines.some(([lv, t]) => lv === 'info' && /^\[wlf-mod\] pre-match \[setup\] fx: heal .*, bless 28 changed$/.test(t)),
        'shipped: per-player failures and the step results are logged', lines.map(l => l[1]).join(' | ').slice(0, 200));
    } finally { console.info = info; console.warn = warn; S.throwOn = null; }

    // The match-day triggers (the second bug): a Continue walk landing on match day, a career loaded on match day.
    const day = [];
    console.info = (...a) => day.push(a.join(' '));
    console.warn = (...a) => day.push(a.join(' '));
    try {
      squad[3].lastName = 'Last3';
      Object.assign(squad[0], { injury: { type: 'knee' }, injuredWeeks: 2, suspendedMatches: 1, energy: 71, morale: 40 });
      S.date = '2030-03-27';
      S.match = { id: 'fx_league_r2_m4', date: '2030-03-31', played: false };
      S.calls.length = 0;
      for (const d of ['2030-03-28', '2030-03-29', '2030-03-30', '2030-03-31']) S.advanceCalendarTo(d, true);
      const fresh = !squad[0].injury && !squad[0].injuredWeeks && !squad[0].suspendedMatches && squad[0].energy === 100 && squad[0].morale === 100;
      check(fresh && day.length === 1 && day[0].startsWith('[wlf-mod] pre-match [advance] fx_league_r2_m4: heal ok, bans ok, energy ok, morale ok, bless '),
        'shipped: a 4-day walk landing on match day heals, unbans and refreshes the squad at once, with one [advance] line', day[0]);
      day.length = 0;
      await S.settleGuarded();
      check(S.settled === 1 && day.length === 1 && /^\[wlf-mod\] pre-match \[load\] fx_league_r2_m4: heal nothing to change, bans nothing to change, energy nothing to change, morale nothing to change, bless 0 changed$/.test(day[0]),
        'shipped: loading a career on match day runs it again after the game settles it: nothing to change (safe to repeat)', day[0]);
      day.length = 0;
      S.date = '2030-03-27';
      Object.assign(squad[0], { injuredWeeks: 2, energy: 71 });
      S.state.pendingMatch = { fixtureId: 'fx_league_r2_m4' };
      S.calls.length = 0;
      S.advanceCalendarTo('2030-03-31', true);
      check(S.calls.length === 0 && squad[0].energy === 71 && day[0] === '[wlf-mod] pre-match [advance] fx_league_r2_m4: skipped, resuming it',
        'shipped: never during a pending match', day[0]);
      delete S.state.pendingMatch;
    } finally { console.info = info; console.warn = warn; }

    // Stay young: the shipped hook runs the shipped panel's squad steps first, before heal; only players older than the age change.
    const mem = new Map(), st = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
    panel.saveSetting(st, 'stayYoung', true, panel.BUILT_IN_CONFIG);
    panel.installSquadFirst(globalThis, panel.BUILT_IN_CONFIG, st);
    const sy = [];
    console.info = (...a) => sy.push(a.join(' '));
    console.warn = (...a) => sy.push(a.join(' '));
    try {
      squad.forEach((p, i) => { p.age = 16 + i; });
      S.match = { id: 'fy', played: false };
      S.calls.length = 0;
      S.prepareNextMatch();
      const ageSets = S.calls.filter(c => c.kind === 'player.set' && 'age' in c);
      check(panel.BUILT_IN_CONFIG.stayYoung === false && ageSets.length === 20 && S.calls.slice(0, 20).every(c => 'age' in c) && S.calls[20]?.deed === 'heal'
        && squad.every((p, i) => p.age === Math.min(16 + i, 25)),
        'shipped: Stay young (switched on) sets the 20 players older than 25 to 25 before heal; the younger keep their age; it is off by default');
      check(sy.some(t => /^\[wlf-mod\] stay young: 20 set to 25: First10 Last10 \(26\), /.test(t)) && sy.some(t => /^\[wlf-mod\] pre-match \[setup\] fy: stay young 20, heal /.test(t)),
        'shipped: one stay young line names who was changed, and the pre-match line counts them', sy.join(' | ').slice(0, 200));
      S.calls.length = 0;
      S.prepareNextMatch();
      check(!S.calls.some(c => 'age' in c), 'shipped: the next match day sends no age (already at 25)');
      // Keep everyone happy: settled first (before stay young and heal), then the morale step takes them to 100.
      panel.saveSetting(st, 'keepHappy', true, panel.BUILT_IN_CONFIG);
      Object.assign(squad[1], { unsettled: true, unsettledReason: { key: 'request.why.CONTRACT' }, transferRequest: true, requestReason: { key: 'request.why.CONTRACT' }, morale: 47 });
      Object.assign(squad[2], { transferRequest: true, requestReason: { key: 'request.why.PLAYTIME' }, morale: 49 });
      S.calls.length = 0; sy.length = 0;
      S.prepareNextMatch();
      const order = S.calls.map(c => c.kind === 'club.squad' ? c.deed : c.kind);
      check(order.slice(0, 3).join() === 'player.settle,player.settle,heal' && !squad[1].unsettled && !squad[1].transferRequest && !squad[2].transferRequest && squad[1].morale === 100 && squad[2].morale === 100,
        'shipped: Keep everyone happy settles the unhappy players first with the game\'s own player.settle, then the morale step takes them to 100', order.slice(0, 7).join());
      check(sy.some(t => t === '[wlf-mod] keep everyone happy: 2 settled: First1 Last1 (transfer request, unsettled), First2 Last2 (transfer request)') && sy.some(t => /pre-match \[setup\] fy: keep happy 2, stay young 0, heal /.test(t)),
        'shipped: one keep everyone happy line names who was settled', sy.join(' | ').slice(0, 200));
    } finally { console.info = info; console.warn = warn; delete globalThis.__wlfModSquadFirst; }
  } finally { delete globalThis.__wlfModPreMatch; }
}

// Scorebook: the shipped season change wrapper (cut from the patched main script) around a season change shaped as the game's,
// with the shipped panel's book (its database replaced by the in-memory one): last season's scores outlive the new match list.
async function shippedScorebook(panelFile, patchedMain) {
  globalThis.__WLF_MOD_TEST__ = true;
  const panel = await import(`${pathToFileURL(panelFile).href}?e2e-book`);
  check(panel.BUILT_IN_CONFIG.scorebook === true && panel.loadSettings(null, panel.BUILT_IN_CONFIG).scorebook === true, 'the scorebook is on by default in the shipped panel');
  const at = patchedMain.indexOf(P.SEASON_CODE);
  check(at >= 0, 'shipped season change wrapper found in the patched main script');
  const S = new Function(`return (class S{static state=null;static currentDate(){return this.state.calendarDate}
    ${patchedMain.slice(at, at + P.SEASON_CODE.length)}if(!this.state)return!1;yield;const old=this.state.fixtures;yield;this.state.fixtures=[{id:"2031_a",leagueId:"nat_a",date:"2031-08-09",homeTeamId:"me",awayTeamId:"b",played:!1}];
      this.state.seasonHistory.unshift({seasonYear:2030,nationalChampions:[{leagueId:"nat_a",championId:"me"}]});yield;this.state.seasonYear++;return old.length}})`)();
  const db = panel.memoryBookDb(), target = {};
  const get = panel.installScorebook(target, panel.BUILT_IN_CONFIG, null, db);
  globalThis.__wlfModScorebook = target.__wlfModScorebook;
  const lines = []; const info = console.info, warn = console.warn;
  console.info = (...a) => lines.push(a.join(' ')); console.warn = (...a) => lines.push(a.join(' '));
  try {
    const f = (id, d, h, a, hs, as) => ({ id, leagueId: 'nat_a', date: d, homeTeamId: h, awayTeamId: a, played: true, homeScore: hs, awayScore: as });
    S.state = { careerSeed: 5, seasonYear: 2030, calendarDate: '2031-06-01', teams: [{ id: 'me', name: 'Harbour Town' }, { id: 'b', name: 'Millbrook' }, { id: 'c', name: 'Oak Vale' }],
      fixtures: [f('2030_1', '2030-08-10', 'me', 'b', 2, 1), f('2030_2', '2030-08-10', 'c', 'b', 0, 3), f('2030_3', '2031-05-20', 'b', 'me', 1, 1)], seasonHistory: [] };
    target.__wlfModScorebook(S, 'load');
    await get().idle();
    S.state.fixtures.push(f('2030_4', '2031-05-30', 'c', 'me', 0, 2));
    const g = S.seasonTurnParts(); let r = g.next(); while (!r.done) r = g.next();
    await get().idle();
    const mine = (await get().matches('5', 2030, 'me')).map(m => `${m.homeName} ${panel.scoreText(m)} ${m.awayName}`), theirs = (await get().matches('5', 2030, 'c')).length;
    check(r.value === 4 && S.state.seasonYear === 2031 && mine.join('; ') === 'Harbour Town 2-1 Millbrook; Millbrook 1-1 Harbour Town; Oak Vale 0-2 Harbour Town' && theirs === 2,
      'shipped: after the season change last season\'s scores are in the book, for his club and another club, including the match played on its last day', mine.join('; '));
    check(lines.some(l => /^\[wlf-mod\] scorebook: season 2030 kept: 1 match days copied at the season change$/.test(l)) && !lines.some(l => /error/.test(l)), 'shipped: one scorebook line for the season change', lines.join(' | '));
  } finally { console.info = info; console.warn = warn; delete globalThis.__wlfModScorebook; }
}

// Bulk edit teams: the limits the shipped panel checks a sheet against are the game's own (read from the real main script), the game's
// logo check accepts what the panel makes, and the shipped panel applies a sheet through editor actions (a stub store shaped as the
// game's) and undoes it.
async function shippedBulk(panelFile, origMain) {
  globalThis.__WLF_MOD_TEST__ = true;
  const panel = await import(`${pathToFileURL(panelFile).href}?e2e-bulk`);
  const L = panel.CLUB_LIMITS, lim = origMain.match(/clubName:\[(\d+),(\d+)\],clubShortName:\[(\d+),(\d+)\],stadiumName:\[(\d+),(\d+)\],stadiumCapacity:\[[^\]]+\],city:\[(\d+),(\d+)\]/);
  const cap = Number(origMain.match(/(?<![\w$])[A-Za-z_$][\w$]*=(105e3),/)?.[1]), logoMax = origMain.match(/\{dir:"logos",formats:\["webp","png"\],maxBytes:(\d+)\*1024\}/)?.[1];
  const got = { name: [+lim?.[1], +lim?.[2]], shortName: [+lim?.[3], +lim?.[4]], stadiumName: [+lim?.[5], +lim?.[6]], city: [+lim?.[7], +lim?.[8]], capacity: cap,
    reputation: /\(t\.reputation,1,100\)/.test(origMain), ultras: /\(t\.ultras,0,5\)/.test(origMain), passion: origMain.includes('=[15,99],'), facility: /"ACADEMY"\],[A-Za-z_$][\w$]*=5,[A-Za-z_$][\w$]*=\{TRAINING:/.test(origMain),
    rivals: /=6,[A-Za-z_$][\w$]*=e=>[A-Za-z_$][\w$]*\("ledit\.error\.value"/.test(origMain), logoBytes: Number(logoMax) * 1024 };
  check(P.mainProblems(origMain).length === 0 && JSON.stringify([got.name, got.shortName, got.stadiumName, got.city]) === JSON.stringify([L.name, L.shortName, L.stadiumName, L.city])
    && got.capacity === L.stadiumCapacity[1] && L.reputation.join() === '1,100' && got.reputation && L.ultras.join() === '0,5' && got.ultras && L.passion.join() === '15,99' && got.passion
    && L.facility[1] === 5 && got.facility && L.rivals === 6 && got.rivals && got.logoBytes === panel.LOGO_LIMIT.bytes && panel.FACILITIES.every(f => origMain.includes(`"${f}"`)),
  'bulk edit: the shipped panel checks a sheet against the game\'s own limits', JSON.stringify(got));
  const src = origMain.match(/\/\^data:image\\\/\(png\|webp\);base64,\[A-Za-z0-9\+\/\]\+=\{0,2\}\$\//)?.[0];
  const gameRe = src && new Function(`return ${src}`)();
  const samples = ['data:image/png;base64,iVBORw0KGgo=', 'data:image/webp;base64,UklGRg==', 'data:image/jpeg;base64,/9j/4A==', 'data:image/png;base64,not base64!'];
  check(!!gameRe && samples.every(x => gameRe.test(x) === panel.logoAccepted(x)), 'bulk edit: the game\'s logo check and the shipped panel agree on which pictures are accepted');
  const team = (id, name) => ({ id, name, shortName: name.slice(0, 3).toUpperCase(), leagueId: 'nat_q', country: 'QLD', primaryColor: '#112233', secondaryColor: '#ffffff', stadiumName: `${name} Park`,
    stadiumCapacity: 12000, reputation: 40, passion: 50, fanPassion: 50, ultras: 1, budget: 1e6, owner: { yearly: 0 }, facilities: { levels: { TRAINING: 2, COACHING: 2, MEDICAL: 2, SCOUTING: 2, ACADEMY: 2 } }, rivals: [] });
  const state = { careerSeed: 9, calendarDate: '2030-09-01', teams: [team('q1', 'Quarry Town'), team('q2', 'Riverside Athletic'), team('q3', 'Elm Park')] };
  const S = { state, notifyMuted: false, notices: 0, liveOn: false, liveScreenHeld: false, currentDate() { return this.state.calendarDate; }, notify() { if (!this.notifyMuted) this.notices++; },
    liveEditStatus() { return { block: null }; },
    liveEdit(a) {
      const t = this.state.teams.find(x => x.id === a.id); if (!t) return { success: false, key: 'ledit.error.notFound' };
      if (a.kind === 'club.identity') for (const k of ['name', 'shortName', 'stadiumName', 'stadiumCapacity']) { if (a[k] !== undefined) t[k] = a[k]; }
      else if (a.kind === 'club.standing') { if (a.reputation !== undefined) t.reputation = a.reputation; }
      else if (a.kind === 'club.logo') { if (a.logo === null) delete t.logo; else if (gameRe.test(a.logo)) t.logo = a.logo; else return { success: false, key: 'ledit.error.value' }; }
      else return { success: false, key: 'ledit.club.error.nothing' };
      (this.state.liveEdits ??= { count: 0 }).count++; this.notify(); return { success: true };
    } };
  const before = JSON.stringify(state.teams), rows = panel.parseCsv(panel.sheetText(state)), at = k => panel.BULK_COLUMNS.findIndex(([key]) => key === k);
  rows[1][at('name')] = 'Quarry City'; rows[1][at('reputation')] = '70'; rows[2][at('name')] = 'X'.repeat(60); rows[3][at('logo')] = 'elm.png';
  rows.push(['q_nobody', 'Nobody FC', ...rows[1].slice(2)]);
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  const plan = panel.bulkPlan(state, rows, new Map([['elm.png', { logo }]])), undo = panel.memoryUndoDb();
  const lines = [], info = console.info; console.info = (...a) => lines.push(a.join(' '));
  try {
    const r = await panel.applyBulk(S, plan, undo);
    check(r.ok && state.teams[0].name === 'Quarry City' && state.teams[0].reputation === 70 && state.teams[1].name === 'Riverside Athletic' && state.teams[2].logo === logo && S.notices === 1
      && plan.problems.length === 2 && plan.problems.some(p => /name too long/.test(p)) && plan.problems.some(p => /q_nobody.*unknown club/.test(p)),
    'shipped: a sheet is applied through editor actions (screens refreshed once); the too-long name and the unknown club are skipped and listed', plan.problems.join(' / '));
    const u = await panel.undoBulk(S, undo);
    check(u.ok !== false && JSON.stringify(state.teams) === before && lines.length === 2 && /^\[wlf-mod\] bulk edit: 2 clubs changed, 2 rows skipped$/.test(lines[0]) && /^\[wlf-mod\] bulk edit undone: 2 clubs put back$/.test(lines[1]),
      'shipped: undo puts the clubs back exactly as they were; one log line each', lines.join(' | '));
  } finally { console.info = info; }
}

async function main() {
  if (!GAME || !fs.existsSync(P.paths(GAME).asar)) { console.log(`SKIPPED: needs the real game (WLF_MOD_GAME_DIR, or gameDir in local.json); not found: ${GAME || '(not set)'}`); return; }
  fs.rmSync(ROOT, { recursive: true, force: true });
  fs.mkdirSync(ROOT, { recursive: true });
  SRC = await originals();
  const orig = SRC;
  console.log(`source (read only): originals in ${path.dirname(SRC.asar)}, app.asar.unpacked from ${GAME}`);
  const original = await shaPair(orig);
  console.log(`original sha256: app.asar ${original.asar}\n                 exe      ${original.exe}`);

  // A: the real procedure on a full copy.
  const A = copyGame(path.join(ROOT, 'game-a'));
  const backupA = path.join(ROOT, 'backup-a');
  check(JSON.stringify(await shaPair(A)) === JSON.stringify(original), 'copy A is identical to the backed-up originals');
  check(original.asar === SRC.manifest.original.asar.sha256 && original.exe === SRC.manifest.original.exe.sha256, 'the originals match the backup manifest (SHA-256)');
  let r = run('status', '--game', A.game, '--backup', backupA);
  check(r.code === 0 && r.out.includes('ORIGINAL'), 'status on the untouched copy says ORIGINAL');
  r = run('apply', '--game', A.game, '--backup', backupA, '--work', path.join(ROOT, 'work-a'));
  console.log(r.out.split('\n').map(l => `      | ${l}`).join('\n'));
  check(r.code === 0 && r.out.includes('APPLIED and verified'), 'apply on copy A succeeds');

  // Backup made and checked.
  const bdir = fs.readdirSync(backupA).map(d => path.join(backupA, d))[0];
  const man = JSON.parse(fs.readFileSync(path.join(bdir, 'manifest.json'), 'utf8'));
  check(await P.sha256File(path.join(bdir, 'app.asar')) === original.asar && await P.sha256File(path.join(bdir, 'World League Football.exe')) === original.exe
    && man.original.asar.sha256 === original.asar && man.original.exe.sha256 === original.exe, 'backup holds byte-identical originals (SHA-256)', path.basename(bdir));

  // (1) header hash == exe hash, only those 64 bytes differ (independent Python check).
  const py = pyCheck(A.asar, A.exe, orig.exe);
  check(py.headerHash === py.exeHash, '(1) new header SHA-256 equals the hash written into the exe copy', py.headerHash);
  check(py.headerHash !== P.readHeader(orig.asar).hash, '(1) the header hash changed (the archive is really different)');
  const [lo, hi, n] = py.diff.split(',').map(Number);
  const hashOffset = P.exeIntegrity(fs.readFileSync(orig.exe)).offset;
  check(py.sameSize && lo >= hashOffset && hi < hashOffset + 64 && n <= 64, '(1) only the 64 hash bytes of the exe differ',
    `${n} bytes differ, offsets ${lo}-${hi}, hash at ${hashOffset}-${hashOffset + 63}`);

  // Every file's integrity in the patched copy, as Electron checks it.
  const files = P.verifyArchiveIntegrity(A.asar, A.unpacked);
  ok('every file in the patched archive passes the integrity check', `${files} files`);
  r = run('verify', '--game', A.game);
  check(r.code === 0 && r.out.includes('verify: OK'), 'verify command on the patched copy', r.out.trim().split('\n').pop());
  r = run('status', '--game', A.game, '--backup', backupA);
  check(r.out.includes('MODDED (applied by this tool'), 'status says MODDED');

  // (2) Syntax check of the patched main script and wlf-mod.js, extracted with the library (independent of the patcher's reader).
  const chk = path.join(ROOT, 'syntax');
  fs.mkdirSync(chk, { recursive: true });
  const mainName = man.patched.mainScript;
  fs.writeFileSync(path.join(chk, 'main.mjs'), asar.extractFile(A.asar, `dist/assets/${mainName}`));
  fs.writeFileSync(path.join(chk, 'wlf-mod.mjs'), asar.extractFile(A.asar, 'dist/assets/wlf-mod.js'));
  fs.writeFileSync(path.join(chk, 'original-main.mjs'), asar.extractFile(orig.asar, `dist/assets/${mainName}`));
  for (const f of ['original-main.mjs', 'main.mjs', 'wlf-mod.mjs']) {
    const s = spawnSync(process.execPath, ['--check', path.join(chk, f)], { encoding: 'utf8' });
    check(s.status === 0, `(2) syntax check: ${f === 'main.mjs' ? `patched ${mainName}` : f === 'original-main.mjs' ? `original ${mainName} (control)` : 'wlf-mod.js'}`, s.stderr.trim());
  }
  const patchedMain = fs.readFileSync(path.join(chk, 'main.mjs'), 'utf8'), origMain = fs.readFileSync(path.join(chk, 'original-main.mjs'), 'utf8');
  const injuryLine = P.injuryInsert(origMain).code, bookLine = P.scorebookInsert(origMain).code;
  const panel = fs.readFileSync(path.join(chk, 'wlf-mod.mjs'), 'utf8');
  let undone = patchedMain.replace(P.STORE_CODE, '').replace(injuryLine, '').replace(bookLine, '');
  const wrapped = [...P.REPLACEMENTS, ...P.MATCH_REPLACEMENTS, [P.SEASON_ANCHOR, () => P.SEASON_CODE]];
  const instant = P.instantInsert(origMain);
  for (const [from, to] of [...instant.edits].reverse()) undone = undone.replace(to, () => from);
  for (const [anchor, code] of wrapped) undone = undone.replace(code(), () => anchor);
  check(patchedMain.length - origMain.length === wrapped.reduce((n, [anchor, code]) => n + code().length - anchor.length, P.STORE_CODE.length + injuryLine.length + bookLine.length)
    + instant.edits.reduce((n, [from, to]) => n + to.length - from.length, 0)
    && undone === origMain, '(2) the main script differs from the original only by the store exposure, the injury line, the competition name line, the seven wrapped functions (prepare, advance, load, after match, match setup, instant result, season change) and the instant result and tactic edits');
  check(!instant.problem && /^[A-Za-z_$][\w$]*$/.test(instant.quick ?? '') && instant.edits.every(([, to]) => patchedMain.includes(to)) && panel.includes('instantPlan(') && panel.includes('stickTactic('),
    '(2) instant results and Stick to my tactic: the quick engine (holiday, touchline ban, the match screen\'s Instant result) goes through the mod, the shot strengths and the tactic guard are in the game', `${instant.quick} exported as ${instant.alias}`);
  check(panel.includes('runMiserableAll(') && panel.includes("id: `wlfm-mis-${v ? 'on' : 'off'}`") && panel.includes('Kept miserable'), 'the shipped panel has Keep this club miserable (club box On/Off, the list of clubs with Turn off) and runs it on match days');
  check(panel.includes('installBetweenMatches(globalThis') && panel.includes('target.__wlfModBetween') && panel.includes("b(store, phase)"), 'the shipped panel runs stay young, keep happy (with the morale step) and keep miserable once the calendar has stopped and after the season change');
  check(panel.includes('simMatches(') && panel.includes("id: 'wlfm-sim-stop'") && panel.includes('id: `wlfm-sim-${n}`') && panel.includes('Make the decisions for me') && panel.includes('__wlfModQuickRun'), 'the shipped panel has Sim the next matches (1/3/5/10/rest of season, the number box, Stop, the decisions switch) on the instant result path');
  check(P.scorebookInsert(origMain).problem === undefined && /^globalThis\.__wlfModCompName=k=>[\w$]+\(String\(k\)\);$/.test(bookLine) && patchedMain.includes(P.SEASON_CODE)
    && P.ADVANCE_CODE.includes('__wlfModScorebook') && P.SETTLE_CODE.includes('__wlfModScorebook') && panel.includes('installScorebook(globalThis'),
  '(2) scorebook: the season change wrapper and the competition names are in the game, load and advance tell the book, and the shipped panel registers it', bookLine);
  await shippedScorebook(path.join(chk, 'wlf-mod.mjs'), patchedMain);
  check(panel.includes('Bulk edit teams') && panel.includes('wlfm-bulk-save') && panel.includes('wlfm-bulk-load') && panel.includes('wlfm-bulk-undo'), 'the shipped panel has the Bulk edit teams section with its three buttons');
  await shippedBulk(path.join(chk, 'wlf-mod.mjs'), origMain);
  check(P.matchExtrasProblem(origMain) === null && patchedMain.includes(P.ENGINE_CODE) && patchedMain.includes(P.SETUP_CODE)
    && panel.includes('installMatchExtras(globalThis') && P.ENGINE_CODE.includes('__wlfModMatchExtras'),
  '(2) match day extras: both hooks are in the game (match setup and instant result) and the shipped panel registers __wlfModMatchExtras');
  const idx = asar.extractFile(A.asar, 'dist/index.html').toString('utf8'), idxOrig = asar.extractFile(orig.asar, 'dist/index.html').toString('utf8');
  check(idx.replace(`\n    ${P.PANEL_TAG}`, '') === idxOrig && idx.includes(P.PANEL_TAG), 'index.html differs only by the panel script tag');
  check(panel.includes(JSON.stringify(P.loadConfig(path.join(P.PROJECT, 'wlf-mod.config.json')))), 'wlf-mod.js carries the settings from wlf-mod.config.json');
  check(patchedMain.includes(P.HOOK_CODE) && P.HOOK_CODE.includes('__wlfModPreMatch') && panel.includes('installPreMatch(globalThis'), 'the shipped hook calls the pre-match bless and the shipped panel registers it');
  check(P.HOOK_CODE.includes('__wlfModSquadFirst') && panel.includes('installSquadFirst(globalThis'), 'the shipped hook calls the squad steps (stay young) and the shipped panel registers them');
  await shippedPreMatch(path.join(chk, 'wlf-mod.mjs'), patchedMain);
  check(patchedMain.includes(P.AFTER_MATCH_CODE) && panel.includes('installAfterMatch(globalThis') && panel.includes('installLogoPreview({ doc: document'),
    'the shipped hook calls the after-match inbox step; the shipped panel registers it and puts the logo preview on the page');
  await shippedAfterMatch(path.join(chk, 'wlf-mod.mjs'), patchedMain);
  const editorPath = [...P.walkHeader(P.readHeader(orig.asar).json)].map(([p]) => p).find(p => /^dist\/assets\/WorldEditor-[^/]*\.js$/.test(p));
  await shippedInjury(path.join(chk, 'wlf-mod.mjs'), origMain, patchedMain, asar.extractFile(orig.asar, editorPath).toString('utf8'));
  const browser = spawnSync(process.execPath, [path.join(P.PROJECT, 'tests', 'browser-logo.mjs')], { encoding: 'utf8', env: { ...process.env, WLF_MOD_PANEL: path.join(chk, 'wlf-mod.mjs') }, timeout: 120000 });
  const bLines = `${browser.stdout}`.trim().split('\n');
  check(browser.status === 0 && /all passed|^SKIP/m.test(browser.stdout), 'the shipped wlf-mod.js in a real browser (tests/browser-logo.mjs): logo preview', bLines.filter(l => /^(PASS|FAIL|SKIP)/.test(l)).length + ' checks, ' + (bLines.find(l => /^FAIL|SKIP/.test(l)) ?? 'all passed'));
  const unchanged = [...P.walkHeader(P.readHeader(orig.asar).json)].map(([p]) => p).filter(p => p !== `dist/assets/${mainName}` && p !== 'dist/index.html');
  const newHdr = P.readHeader(A.asar).json, newMap = new Map([...P.walkHeader(newHdr)]), oldMap = new Map([...P.walkHeader(P.readHeader(orig.asar).json)]);
  const changed = unchanged.filter(p => !newMap.has(p) || newMap.get(p).integrity.hash !== oldMap.get(p).integrity.hash);
  check(changed.length === 0 && newMap.size === oldMap.size + 1, 'all other files are byte-identical; one file added (wlf-mod.js)', `${unchanged.length} files unchanged`);

  // (5a) apply refuses to run twice, changing nothing.
  const before = await shaPair(A);
  r = run('apply', '--game', A.game, '--backup', backupA, '--work', path.join(ROOT, 'work-a2'));
  check(r.code === 3 && /REFUSED: the mod is already applied/.test(r.out), '(5) a second apply is refused', r.out.trim());
  check(JSON.stringify(await shaPair(A)) === JSON.stringify(before), '(5) ... and nothing changed');

  // (4) revert restores byte-identical originals.
  r = run('revert', '--game', A.game, '--backup', backupA);
  check(r.code === 0 && r.out.includes('REVERTED'), 'revert on copy A succeeds', r.out.trim());
  const after = await shaPair(A);
  check(after.asar === original.asar && after.exe === original.exe, '(4) revert restores byte-identical app.asar and exe (SHA-256)', `${after.asar.slice(0, 16)}… ${after.exe.slice(0, 16)}…`);
  r = run('revert', '--game', A.game, '--backup', backupA);
  check(r.code === 0 && r.out.includes('nothing to do'), 'a second revert changes nothing');
  check(!fs.readdirSync(path.dirname(A.asar)).some(f => f.includes('wlfmod-tmp')) && !fs.readdirSync(A.game).some(f => f.includes('wlfmod-tmp')), 'no temporary files left behind');

  // Re-apply after revert (the after-a-game-update path) works and reuses the checked backup.
  r = run('apply', '--game', A.game, '--backup', backupA, '--work', path.join(ROOT, 'work-a3'));
  check(r.code === 0 && r.out.includes('backup: re-checked'), 'apply again after revert works (backup re-checked)');
  const re = await shaPair(A);
  const firstPatched = man.patched;
  check(!!firstPatched && re.asar === firstPatched.asar.sha256 && re.exe === firstPatched.exe.sha256, 're-apply produces byte-identical files to the first apply (the build is reproducible)');
  r = run('revert', '--game', A.game, '--backup', backupA);
  check(r.code === 0 && JSON.stringify(await shaPair(A)) === JSON.stringify(original), 'second revert again byte-identical');
  fs.rmSync(A.game, { recursive: true, force: true });

  // (5b) a missing anchor is refused and nothing is written.
  for (const [name, from, to, expect] of [
    ['game-b1', P.HOOK_ANCHOR, 'static*prepareNextMatchPartz(){', /expected exactly one script with static\*prepareNextMatchParts/],
    ['game-b2', 'case"club.cash":', 'case"club.money":', /club money action: expected exactly 1/],
    ['game-b3', P.ADVANCE_ANCHOR, 'static*advanceCalendarToParts(a,t=!1){', /calendar advance anchor: expected exactly 1/],
    ['game-b4', P.AFTER_MATCH_ANCHOR, 'static adoptLiveResults(a,t,o){', /after-match anchor: expected exactly 1/],
    ['game-b7', 'static liveMatchSetup(', 'static liveMatchSetupX(', /match day extras left out: expected exactly 1 of "static liveMatchSetup\("/],
  ]) {
    const B = await brokenFixture(name, from, to);
    const b0 = await shaPair(B);
    const rb = run('status', '--game', B.game, '--backup', path.join(ROOT, `backup-${name}`));
    check(rb.out.includes('ORIGINAL'), `fixture ${name} is self-consistent (header hash matches its exe)`);
    r = run('apply', '--game', B.game, '--backup', path.join(ROOT, `backup-${name}`), '--work', path.join(ROOT, `work-${name}`));
    check(r.code === 3 && expect.test(r.out), `(5) apply refuses on a missing anchor (${to.slice(0, 24)})`, r.out.trim().split('\n').slice(0, 3).join(' / '));
    check(JSON.stringify(await shaPair(B)) === JSON.stringify(b0), '(5) ... and the game files are unchanged');
    check(!fs.existsSync(path.join(ROOT, `work-${name}`)), '(5) ... and its scratch folder was removed');
    fs.rmSync(B.game, { recursive: true, force: true });
  }

  // (5c) only the core keeps the mod out: a feature whose part of the game changed is left out by itself, the rest installs and verifies.
  for (const [name, from, to, feature] of [
    ['game-c1', 'wlf-crestbox', 'wlf-crestframe', 'logos'],
    ['game-c2', '.includes(a.injury)?', '.has(a.injury)?', 'injury'],
    ['game-c3', 'case"club.rivals":', 'case"club.rivalz":', 'bulk'],
  ]) {
    const B = await brokenFixture(name, from, to);
    r = run('apply', '--game', B.game, '--backup', path.join(ROOT, `backup-${name}`), '--work', path.join(ROOT, `work-${name}`));
    const v = r.code === 0 ? run('verify', '--game', B.game) : { code: -1, out: '' };
    const panel = asar.extractFile(path.join(B.game, 'resources', 'app.asar'), 'dist/assets/wlf-mod.js').toString('utf8');
    check(r.code === 0 && r.out.includes(`${P.FEATURES[feature]}: left out, the game changed`) && v.code === 0 && Object.keys(P.panelOff(panel)).join() === feature,
      `(5) a changed ${feature} part leaves only ${feature} out; the rest installs and verifies`, r.out.trim().split('\n').filter(l => /left out/.test(l)).join(' / '));
    fs.rmSync(B.game, { recursive: true, force: true });
  }

  console.log(`\n${results.filter(x => x[0] === 'PASS').length} passed, ${results.filter(x => x[0] === 'FAIL').length} failed`);
}

main().catch(e => { console.error(e); process.exit(1); }).then(() => { if (results.some(x => x[0] === 'FAIL')) process.exit(1); });
