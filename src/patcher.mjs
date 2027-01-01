// WLF mod patcher core: status | backup | apply | revert | verify | repair   (see docs/developers/README.md and FINDINGS.md section 8)
// Used by the standalone program (src/app/) and the developer command line (tools/patch.mjs).
//
//   node tools/patch.mjs status  [--game DIR] [--backup DIR]
//   node tools/patch.mjs backup  [--game DIR] [--backup DIR]
//   node tools/patch.mjs apply   [--game DIR] [--backup DIR] [--config FILE]
//   node tools/patch.mjs revert  [--game DIR] [--backup DIR]
//   node tools/patch.mjs verify  [--game DIR]
//
// It changes exactly two files of the game: resources/app.asar (the game's code, with the mod) and World League Football.exe
// (only the 64-character SHA-256 of the archive header that Electron's asar integrity check compares against). It never reads or
// writes saves, game storage or the Proton prefix. Every check fails closed: on any doubt it stops before writing anything.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as asar from '@electron/asar';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The source checkout (only meaningful when run from source; the standalone program passes every path explicitly). */
export const PROJECT = path.resolve(HERE, '..');
/** Machine-specific settings, kept out of the repository: local.json in the project folder ({"gameDir": "..."}). */
// local.json (a developer's game folder) belongs to a source checkout; the built program never reads it.
// eslint-disable-next-line no-undef
function localSettings() { if (typeof WLF_PANEL_SOURCE === 'string') return {}; try { return JSON.parse(fs.readFileSync(path.join(PROJECT, 'local.json'), 'utf8')); } catch { return {}; } }
/** The game folder: WLF_MOD_GAME_DIR, else local.json's gameDir, else empty (commands then need --game). */
export const DEFAULT_GAME = process.env.WLF_MOD_GAME_DIR || localSettings().gameDir || '';
export const EXE_NAME = 'World League Football.exe';
export const APP_ID = '5484940';
const UNPACK_DIR = 'electron/stadiumConvert';

export class Refusal extends Error {}
/** True while the two game files are being swapped (and recorded): a stop request then waits until that is done (tools/wlf-auto.mjs). */
export const progress = { installing: false, beforeInstall: null };
const refuse = msg => { throw new Refusal(msg); };

// ---------------------------------------------------------------------------------------------------------------------------
// Small helpers

export function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
export async function sha256File(file) {
  const h = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) h.update(chunk);
  return h.digest('hex');
}
const countOf = (text, needle) => { let n = 0, i = -1; while ((i = text.indexOf(needle, i + 1)) !== -1) n++; return n; };
const log = (...a) => console.log(...a);

export function paths(gameDir) {
  return {
    game: gameDir,
    exe: path.join(gameDir, EXE_NAME),
    asar: path.join(gameDir, 'resources', 'app.asar'),
    unpacked: path.join(gameDir, 'resources', 'app.asar.unpacked'),
  };
}

/** The asar header: its exact bytes (what Electron hashes), parsed JSON, and where file data starts. */
export function readHeader(asarFile) {
  const fd = fs.openSync(asarFile, 'r');
  try {
    const head = Buffer.alloc(16);
    if (fs.readSync(fd, head, 0, 16, 0) !== 16) refuse(`${asarFile}: too short to be an asar archive`);
    const pickleSize = head.readUInt32LE(4), strLen = head.readUInt32LE(12);
    if (head.readUInt32LE(0) !== 4 || strLen <= 0 || strLen > 512 * 1024 * 1024) refuse(`${asarFile}: not a valid asar header`);
    const bytes = Buffer.alloc(strLen);
    fs.readSync(fd, bytes, 0, strLen, 16);
    return { bytes, hash: sha256(bytes), json: JSON.parse(bytes.toString('utf8')), dataOffset: 8 + pickleSize };
  } finally { fs.closeSync(fd); }
}

export function* walkHeader(node, prefix = '') {
  for (const [name, entry] of Object.entries(node.files ?? {})) {
    const p = prefix ? `${prefix}/${name}` : name;
    if (entry.files) yield* walkHeader(entry, p);
    else if (!entry.link) yield [p, entry];
  }
}

/** The single integrity JSON in the exe and its 64-character hash, with the hash's byte offset. Fails closed. */
export function exeIntegrity(exeBuf) {
  const text = exeBuf.toString('latin1');
  const re = /\[\{"file":"resources\\\\app\.asar","alg":"SHA256","value":"([0-9a-f]{64})"\}\]/g;
  const found = [...text.matchAll(re)];
  if (found.length !== 1) refuse(`exe: expected exactly one asar integrity record, found ${found.length}`);
  const hash = found[0][1];
  if (countOf(text, hash) !== 1) refuse('exe: the asar hash occurs more than once');
  const offset = found[0].index + found[0][0].indexOf(hash);
  return { hash, offset };
}

/** Checks Electron's fuses still read as at investigation time (integrity validation on, only-load-from-asar on). */
export function exeFuses(exeBuf) {
  const sentinel = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');
  const at = exeBuf.indexOf(sentinel);
  if (at < 0 || exeBuf.indexOf(sentinel, at + 1) >= 0) refuse('exe: Electron fuse sentinel not found exactly once');
  const len = exeBuf[at + sentinel.length + 1];
  return exeBuf.slice(at + sentinel.length + 2, at + sentinel.length + 2 + len).toString('latin1');
}

/** Fails closed when the game appears to be running (any process naming the exe or Steam app id), ignoring this process's own ancestry. */
export function assertGameNotRunning() {
  if (process.platform === 'win32') return assertGameNotRunningWindows();
  let entries;
  try { entries = fs.readdirSync('/proc').filter(d => /^\d+$/.test(d)); } catch { refuse('cannot read /proc to check whether the game is running'); }
  const mine = new Set();
  let pid = String(process.pid);
  for (let i = 0; i < 64 && pid && pid !== '0'; i++) {
    mine.add(pid);
    try { pid = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\)\s+\S+\s+/, '').split(/\s+/)[0]; } catch { break; }
  }
  for (const p of entries) {
    if (mine.has(p)) continue;
    let cmd;
    try { cmd = fs.readFileSync(`/proc/${p}/cmdline`, 'latin1').replace(/\0/g, ' '); } catch { continue; }
    if (cmd.includes(EXE_NAME) || cmd.includes(`AppId=${APP_ID}`) || /steam_appid[= ]5484940/.test(cmd)) {
      refuse(`the game appears to be running (pid ${p}: ${cmd.slice(0, 160)}). Close it and try again.`);
    }
  }
}

/** Windows: the process list from tasklist (built into Windows). Fails closed when it can't be read. */
function assertGameNotRunningWindows() {
  let out;
  try { out = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 20000, maxBuffer: 16 << 20 }); }
  catch (e) { refuse(`cannot list running programs to check whether the game is running (${e.message})`); }
  for (const line of out.split(/\r?\n/)) {
    const name = (line.match(/^"([^"]*)"/) || [])[1];
    if (name && name.toLowerCase() === EXE_NAME.toLowerCase()) refuse(`the game appears to be running (${name}). Close it and try again.`);
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// The code changes

export const HOOK_ANCHOR = 'static*prepareNextMatchParts(){';
export const STORE_ANCHOR = 'static liveEdit(a){';
export const MARKER = '__wlfMod';
// The match-day reset (heal, bans, energy, morale, then the panel's pre-match bless via globalThis.__wlfModPreMatch, registered by
// wlf-mod.js) runs from three triggers, so it is already done whenever you look at your squad on match day:
//   advance  - when any calendar advance lands on a day with an unplayed match of your club. The game's Continue walk stops on match
//              day without preparing the match (it only prepares it in MATCH progress mode), so match setup alone came too late.
//              Fires from the outermost advanceCalendarToParts only, when the date moved, and never inside match preparation.
//   load     - after a career is loaded or continued (settleGuarded ends all four of the game's load paths), if today is a match day.
//   setup    - when the match itself is prepared (prepareNextMatchParts), as before.
// It is safe to run more than once ("nothing to change"), and never runs during a live or pending match, while the game is still
// processing match results, while saving is blocked, or when the editor is blocked. Each step runs on its own: an error or a
// refusal in one never stops the others. Screens are refreshed once at the end (notifyMuted, as the game does for bulk work).
// Before heal, the panel's own squad steps run first (globalThis.__wlfModSquadFirst: stay young, and later keep everyone happy), so
// anything they free up (morale held down by unhappiness) is filled by the morale step after them.
// Each run writes one console line, "[wlf-mod] pre-match [<trigger>] <fixture>: heal ..., bans ..., energy ..., morale ..., bless ...",
// which the game copies to its own log (any console line containing "[wlf"). A run with an error or a refusal is a warning.
// The advance trigger says nothing on days without a match, so a long walk doesn't fill the log.
export const HOOK_CODE = 'static*prepareNextMatchParts(){const p=this.__wlfModPreparing;this.__wlfModPreparing=!0;let r;'
  + 'try{r=yield*this.__wlfModOrigPrepareNextMatchParts()}finally{this.__wlfModPreparing=p}if(r)this.__wlfModMatchDay("setup");return r}'
  + 'static __wlfModErr(e){try{return"error "+(e&&e.stack?String(e.stack).split("\\n").slice(0,4).map(l=>l.trim()).join(" <- "):String(e)).slice(0,500)}catch{return"error"}}'
  + 'static __wlfModLog(t,w){try{(w?console.warn:console.info)("[wlf-mod] pre-match "+t)}catch{}}'
  + 'static __wlfModMatchDay(g){const L=(t,w)=>this.__wlfModLog("["+g+"] "+t,w),quiet=g==="advance";try{'
  + 'const s=this.state;if(!s||this.placeholder||!s.userTeamId){quiet||L("skipped, no club");return}'
  + 'const m=this.nextUserMatch(),d=this.currentDate();if(!m||m.played){quiet||L("skipped, no match to play");return}'
  + 'if(g!=="setup"&&!(m.date&&m.date<=d)){quiet||L("not a match day (next "+m.id+" on "+m.date+")");return}'
  + 'const P=s.pendingMatch;if(P){L(m.id+": skipped, "+(P.fixtureId===m.id?"resuming it":"match "+P.fixtureId+" is pending"));return}'
  + 'if(this.liveOn||this.liveScreenHeld){L(m.id+": skipped, a live match is on");return}'
  + 'if(g==="advance"&&this.notifyMuted){L(m.id+": skipped, the game is still processing matches");return}'
  + 'if(this.saveBlocked){L(m.id+": skipped, saving is blocked",1);return}'
  + 'const B=this.liveEditStatus().block;if(B){L(m.id+": skipped, editor blocked ("+B+")",1);return}'
  + 'const q=this.notifyMuted,o=[];let n=0,w=0;this.notifyMuted=!0;try{'
  + 'try{const b=globalThis.__wlfModSquadFirst;if(typeof b=="function"){const c=b(this,m);if(c){n+=c.changed|0;if(c.text)o.push(String(c.text));if(c.warn)w=1}}}catch(e){w=1;o.push("squad steps "+this.__wlfModErr(e))}'
  + 'for(const k of["heal","bans","energy","morale"]){let x;'
  + 'try{const a=this.liveEdit({kind:"club.squad",id:s.userTeamId,deed:k}),c=String(a&&a.key||"no result");'
  + 'if(a&&a.success){n++;x="ok"}else if(c==="ledit.club.error.squad."+k)x="nothing to change";else{w=1;x="refused ("+c+")"}}catch(e){w=1;x=this.__wlfModErr(e)}o.push(k+" "+x)}'
  + 'try{const b=globalThis.__wlfModPreMatch;if(typeof b=="function"){const c=b(this,m)|0;n+=c;o.push("bless "+c+" changed")}else o.push("bless not loaded")}catch(e){w=1;o.push("bless "+this.__wlfModErr(e))}'
  + '}finally{this.notifyMuted=q;if(n)try{this.notify()}catch(e){w=1;o.push("refresh "+this.__wlfModErr(e))}L(m.id+": "+o.join(", "),w)}'
  + '}catch(e){L(this.__wlfModErr(e),1)}}'
  + 'static*__wlfModOrigPrepareNextMatchParts(){';
export const ADVANCE_ANCHOR = 'static*advanceCalendarToParts(a,t=!1,o=!1){';
export const ADVANCE_CODE = 'static*advanceCalendarToParts(...a){const k=this.__wlfModDepth|0;let d;try{d=this.state?this.currentDate():void 0}catch{}'
  + 'this.__wlfModDepth=k+1;let r;try{r=yield*this.__wlfModOrigAdvanceCalendarToParts(...a)}finally{this.__wlfModDepth=k}'
  + 'try{if(!k&&!this.__wlfModPreparing&&d!==void 0&&this.state&&this.currentDate()>d)this.__wlfModMatchDay("advance")}catch{}'
  + 'if(!k)try{const f=globalThis.__wlfModScorebook;typeof f=="function"&&f(this,"advance")}catch{}return r}'
  + 'static*__wlfModOrigAdvanceCalendarToParts(a,t=!1,o=!1){';
export const SETTLE_ANCHOR = 'static async settleGuarded(){';
export const SETTLE_CODE = 'static async settleGuarded(...a){const r=await this.__wlfModOrigSettleGuarded(...a);this.__wlfModMatchDay("load");'
  + 'try{const f=globalThis.__wlfModScorebook;typeof f=="function"&&f(this,"load")}catch{}return r}'
  + 'static async __wlfModOrigSettleGuarded(){';
// After one of the user's matches: every way his match ends (live screen, instant result, touchline ban, resumed match, sliced or
// not) adopts the result through adoptLiveResult, which returns true only when it adopted the user's own next match. The wrapper
// then tells wlf-mod.js (globalThis.__wlfModAfterMatch), which waits for the game to finish processing the round and marks the
// inbox read with the game's own markInboxMessagesRead (docs/developers/FINDINGS.md section 10). Nothing else changes.
export const AFTER_MATCH_ANCHOR = 'static adoptLiveResult(a,t,o){';
export const AFTER_MATCH_CODE = 'static adoptLiveResult(...a){const r=this.__wlfModOrigAdoptLiveResult(...a);'
  + 'if(r)try{const f=globalThis.__wlfModAfterMatch;typeof f=="function"?f(this,a[0]):console.warn("[wlf-mod] inbox after match: not loaded")}'
  + 'catch(e){try{console.warn("[wlf-mod] inbox after match: error "+String(e&&e.stack||e).slice(0,300))}catch{}}return r}'
  + 'static __wlfModOrigAdoptLiveResult(a,t,o){';
// Scorebook (FINDINGS 13): the season change (seasonTurnParts) replaces the career's match lists. The wrapper tells wlf-mod.js
// (globalThis.__wlfModScorebook) at every step of it ("turn", with the season that is ending), so the panel can keep hold of each
// match list before the game lets go of it, and once at the end ("turned"), when it copies them. Each step only adds the lists it
// has not seen to a set; the copying itself happens later, outside the season change. Throws and early returns pass through
// unchanged. A line before the game's competition name function hands the panel the game's names (globalThis.__wlfModCompName).
// Both are optional: when either is missing after a game update, both are left out, the rest installs, and the book still copies
// after each calendar advance and on load (the panel says the season change copy is not available).
export const SEASON_ANCHOR = 'static*seasonTurnParts(){';
export const SEASON_CODE = 'static*seasonTurnParts(...a){const B=(t,y)=>{try{const f=globalThis.__wlfModScorebook;typeof f=="function"&&f(this,t,y)}'
  + 'catch(e){try{console.warn("[wlf-mod] scorebook: error "+String(e&&e.stack||e).slice(0,300))}catch{}}};let y;try{y=this.state&&this.state.seasonYear}catch{}'
  + 'const g=this.__wlfModOrigSeasonTurnParts(...a);let m="next",v,d=!1;'
  + 'try{for(;;){B("turn",y);const s=g[m](v);if(s.done){d=!0;B("turned",y);return s.value}try{v=yield s.value;m="next"}catch(e){m="throw";v=e}}}'
  + 'finally{if(!d)try{g.return()}catch{}}}'
  + 'static*__wlfModOrigSeasonTurnParts(){';
export const SEASON_ORIGINAL = '__wlfModOrigSeasonTurnParts';
export const COMP_NAME_RE = new RegExp(`(?<=[;}])function (${'[A-Za-z_$][\\w$]*'})\\(e,a=[A-Za-z_$][\\w$]*\\.peekState\\(\\)\\?\\.leagues,t\\)\\{const o=a\\?\\.find\\(d=>d\\.id===e\\);if\\(o\\)return [A-Za-z_$][\\w$]*\\(o,t\\);if\\(e\\.startsWith\\("youth:"\\)\\)`, 'g');
export const compNameCode = fn => `globalThis.__wlfModCompName=k=>${fn}(String(k));`;
/** Where the scorebook's two pieces go, or {problem} when either can't be found exactly once. */
export function scorebookInsert(src) {
  const n = countOf(src, SEASON_ANCHOR), names = [...src.matchAll(COMP_NAME_RE)];
  if (n !== 1) return { problem: `scorebook season change copy left out: expected exactly 1 of ${JSON.stringify(SEASON_ANCHOR)}, found ${n}` };
  if (names.length !== 1) return { problem: `scorebook season change copy left out: expected exactly 1 competition name function, found ${names.length}` };
  return { at: names[0].index, code: compNameCode(names[0][1]) };
}
/** Each anchor in the game's main script and what replaces it. The replacement keeps the anchor's function as __wlfModOrig…. */
export const REPLACEMENTS = [[HOOK_ANCHOR, () => HOOK_CODE], [ADVANCE_ANCHOR, () => ADVANCE_CODE], [SETTLE_ANCHOR, () => SETTLE_CODE],
  [AFTER_MATCH_ANCHOR, () => AFTER_MATCH_CODE]];
/** The original functions the replacements keep, each named twice in the patched script (its definition and its call). */
export const ORIGINALS = ['__wlfModOrigPrepareNextMatchParts', '__wlfModOrigAdvanceCalendarToParts', '__wlfModOrigSettleGuarded', '__wlfModOrigAdoptLiveResult'];
export const STORE_CODE = 'static{globalThis.__wlfModStore=this}';
// Match day extras (run up the score, weaken or curse the team he plays). Every match of his is set up by one of two store methods:
// liveMatchSetup (the watched match, playing without the screen, and resuming a match saved part way: a saved match keeps only its
// fixture, seed, commands and minute, so a resume builds its setup here again) and runEngine (the instant result, called with a
// third argument that is true when a manager's club plays). Each wrapper hands the match setup to wlf-mod.js
// (globalThis.__wlfModMatchExtras), which returns a changed copy for a match of his club and leaves anything the career holds
// untouched. These two are optional: when either anchor is missing after a game update, both are left out, the rest of the mod
// installs, and the panel says the extras are not available.
export const ENGINE_ANCHOR = 'static runEngine(a,t,o){';
export const ENGINE_CODE = 'static runEngine(a,t,o){if(o)t=this.__wlfModExtras(a,t,"instant");return this.__wlfModOrigRunEngine(a,t,o)}'
  + 'static __wlfModExtras(f,i,h){try{const x=globalThis.__wlfModMatchExtras;if(typeof x=="function"&&f&&i){const r=x(this,f,i,h);if(r)return r}}'
  + 'catch(e){try{console.warn("[wlf-mod] match day extras: error "+String(e&&e.stack||e).slice(0,300))}catch{}}return i}'
  + 'static __wlfModOrigRunEngine(a,t,o){';
// The anchor stops at the opening bracket, so the original keeps its own parameters (the 1.4.0-6 update of December 2026 gave it
// one, a="watch", which the holiday and the touchline ban set to "simulate"); the wrapper passes on whatever it is called with.
export const SETUP_ANCHOR = 'static liveMatchSetup(';
export const SETUP_CODE = 'static liveMatchSetup(...a){const r=this.__wlfModOrigLiveMatchSetup(...a);if(r&&r.input)r.input=this.__wlfModExtras(r.fixture,r.input,"live");return r}'
  + 'static __wlfModOrigLiveMatchSetup(';
export const MATCH_REPLACEMENTS = [[ENGINE_ANCHOR, () => ENGINE_CODE], [SETUP_ANCHOR, () => SETUP_CODE]];
export const MATCH_ORIGINALS = ['__wlfModOrigRunEngine', '__wlfModOrigLiveMatchSetup'];
// Instant results and Stick to my tactic (docs/developers/FINDINGS.md section 15). Three ways give his match a result without the
// match screen, and all three play the game's QUICK engine, which squeezes the gap between the two teams and slows a side's shots once
// it leads by three: the Instant result button (the match screen calls the main script's quick engine through one export), holiday
// (holidayWalk) and a touchline ban (bannedMatchPlayed, which builds its own match setup, so the extras never reached it). The quick
// sim on the match screen plays the full engine, which takes about a minute of computing and so can't stand in for an instant result.
// Each of the three is pointed at one store method, __wlfModQuickRun, which asks wlf-mod.js (globalThis.__wlfModInstant) for the match
// setup to play: with a match day extra on, each side carries wlfShots, which the quick engine then uses for that side's shot rate in
// place of its slowing down when far ahead; with every extra off the setup is the game's own and the engine runs as it is. The full
// engine's tactic changes that the manager doesn't make himself (his assistant's game management, the answer to a red card, his
// pre-set automatic tactics) all go through one engine method with a source other than "manager"; for a side whose match setup carries
// wlfStick they are refused. Optional, like the extras, and only with them: when an anchor is missing all of it is left out.
const ID = '[A-Za-z_$][\\w$]*';
export const NO_SCREEN_ANCHOR = 'static playMatchWithoutScreen(){';
// The holiday's quick match, by its shape: the setup's name and the input's change with the bundle (c and u until December 2026,
// l and u since the January 2027 update). Groups: the setup, the quick engine, the input.
export const HOLIDAY_RE = new RegExp(`this\\.completeLiveMatch\\((${ID})\\.fixture\\.id,(${ID})\\((${ID}),\\1\\.resume\\),!1\\)`, 'g');
const esc = n => n.replace(/\$/g, '\\$');
// The quick engine's shot rate for one side. Before the December 2026 update it slowed a side that led by three or more, and
// wlfShots took the place of that slowing (SHOTS_ANCHOR); since then there is no slowing and wlfShots multiplies the rate
// (SHOTS_RE, found by its shape: the side's spirit, then its attack against the other side's defence). The side array that holds
// each side's match setup is found from the line that builds the spirits from it.
export const SHOTS_ANCHOR = ',Ot=ct>=3?Math.pow(.84,ct-2):1;return J*Ot*';
export const SHOTS_CODE = ',Ot=typeof u[Fe].input.wlfShots=="number"?u[Fe].input.wlfShots:ct>=3?Math.pow(.84,ct-2):1;return J*Ot*';
export const SHOTS_RE = new RegExp(`=\\((${ID}),(${ID}),${ID}\\)=>\\{const ${ID}=(${ID})\\[\\1\\],${ID}=\\3\\[1-\\1\\],${ID}=\\2\\[\\1\\]\\.attack-\\2\\[1-\\1\\]\\.defence;return `, 'g');
export const shotsFactor = (sides, side) => `(typeof ${sides}[${side}].input.wlfShots=="number"?${sides}[${side}].input.wlfShots:1)*`;
/** The shot strength edit, [from, to], or {problem}. */
export function shotsEdit(src) {
  const old = countOf(src, SHOTS_ANCHOR);
  if (old === 1) return [SHOTS_ANCHOR, SHOTS_CODE];
  const rate = [...src.matchAll(SHOTS_RE)];
  if (old || rate.length !== 1) return { problem: `expected exactly 1 shot rate, found ${old + rate.length}` };
  const [from, side, , spirits] = rate[0];
  const built = [...src.matchAll(new RegExp(`let ${esc(spirits)}=\\[(${ID})\\((${ID})\\[0\\]\\),\\1\\(\\2\\[1\\]\\)\\]`, 'g'))];
  if (built.length !== 1) return { problem: `expected the shot rate's sides built exactly once, found ${built.length}` };
  return [from, from + shotsFactor(built[0][2], side)];
}
// A touchline ban plays his match in bannedMatchPlayed, which builds its own setup and calls the quick engine once.
const BANNED_START = 'static bannedMatchPlayed(';
/** The touchline ban edit, [from, to], or {problem}. */
export function bannedEdit(src, quick) {
  const at = src.indexOf(BANNED_START);
  if (at < 0 || countOf(src, BANNED_START) !== 1) return { problem: `expected exactly 1 of ${JSON.stringify(BANNED_START)}, found ${countOf(src, BANNED_START)}` };
  const body = src.slice(at, at + 4000), fix = [...body.matchAll(new RegExp(`const (${ID})=this\\.nextUserMatch\\(\\);`, 'g'))];
  const callRe = () => new RegExp(`const (${ID})=${esc(quick)}\\((${ID}),(${ID})\\);if\\(!`, 'g'), call = [...body.matchAll(callRe())];
  if (fix.length !== 1 || call.length !== 1 || [...src.matchAll(callRe())].length !== 1) return { problem: `expected the touchline ban's match and its one quick match, found ${fix.length} and ${call.length}` };
  const [from, res, input, resume] = call[0];
  return [from, `${input}=this.__wlfModExtras(${fix[0][1]},${input},"banned");const ${res}=this.__wlfModQuickRun(${input},${resume});if(!`];
}
export const STICK_ANCHOR = 'setTactics(a,t,o=!0,n="manager"){';
export const STICK_CODE = STICK_ANCHOR + 'if(n!=="manager"&&this.input&&this.input[a?"away":"home"]?.wlfStick)return!1;';
export const quickRunCode = quick => `static __wlfModQuickRun(i,r){let f=null;try{const x=globalThis.__wlfModInstant;if(typeof x=="function")f=x(this,i,q=>${quick}(q,r))}`
  + 'catch(e){try{console.warn("[wlf-mod] instant result: error "+String(e&&e.stack||e).slice(0,300))}catch{}}'
  + `const w=Date.now(),o=${quick}(f&&f.input||i,r);try{f&&f.done&&f.done(o,Date.now()-w)}catch{}return o}`;
export const instantTopCode = quick => `function __wlfModInstantRun(i,r){const s=globalThis.__wlfModStore;return s&&typeof s.__wlfModQuickRun=="function"?s.__wlfModQuickRun(i,r):${quick}(i,r)}`;
/** The edits for instant results and Stick to my tactic, or {problem}. The quick engine's name is read from the game's holiday code;
 *  every anchor must be there exactly once. */
export function instantInsert(src) {
  const hol = [...src.matchAll(HOLIDAY_RE)];
  if (hol.length !== 1) return { problem: `instant results left out: expected exactly 1 holiday match, found ${hol.length}` };
  const [, setup, quick, input] = hol[0], exportAt = src.lastIndexOf('export{');
  const exp = exportAt < 0 ? [] : [...src.slice(exportAt).matchAll(new RegExp(`[{,]${esc(quick)} as (${ID})(?=[,}])`, 'g'))];
  const n = [NO_SCREEN_ANCHOR, STICK_ANCHOR, 'export{'].map(a => [a, countOf(src, a)]).filter(([, k]) => k !== 1);
  if (n.length) return { problem: `instant results left out: ${n.map(([a, k]) => `expected exactly 1 of ${JSON.stringify(a)}, found ${k}`).join('; ')}` };
  if (exp.length !== 1) return { problem: `instant results left out: expected the quick engine exported exactly once, found ${exp.length}` };
  const banned = bannedEdit(src, quick), shots = shotsEdit(src);
  for (const e of [banned, shots]) if (e.problem) return { problem: `instant results left out: ${e.problem}` };
  return {
    quick, alias: exp[0][1],
    edits: [
      [NO_SCREEN_ANCHOR, quickRunCode(quick) + NO_SCREEN_ANCHOR],
      [hol[0][0], `this.completeLiveMatch(${setup}.fixture.id,this.__wlfModQuickRun(${input},${setup}.resume),!1)`],
      banned,
      shots,
      [STICK_ANCHOR, STICK_CODE],
      [`${exp[0][0][0]}${quick} as ${exp[0][1]}`, `${exp[0][0][0]}__wlfModInstantRun as ${exp[0][1]}`],
      ['export{', instantTopCode(quick) + 'export{'],
    ],
  };
}
/** Why the match day extras can't go into this main script, or null when both anchors are there exactly once. */
export function matchExtrasProblem(src) {
  const bad = MATCH_REPLACEMENTS.map(([a]) => [a, countOf(src, a)]).filter(([, n]) => n !== 1);
  return bad.length ? `match day extras left out: ${bad.map(([a, n]) => `expected exactly 1 of ${JSON.stringify(a)}, found ${n}`).join('; ')}` : null;
}
// Team injury (docs/developers/FINDINGS.md section 11): the game's own list of injuries, its longest injury in days and its
// translated injury names, as the editor's player.injure action checks them. The action's function is found by its shape, which
// names the list and the limit it checks; the game's translator by the start of its body. A line placed just before the action's
// function (top level of the main script) hands the panel getters for them, so the panel always offers what the game accepts.
export const INJURY_RE = new RegExp(`(?<=[;}])function ${ID}\\(e,a,t\\)\\{return (${ID})\\.includes\\(a\\.injury\\)\\?${ID}\\(a\\.days,\\[1,(${ID})\\]\\)`, 'g');
export const TRANSLATE_RE = new RegExp(`(?<=[;}])function (${ID})\\(e,a,t=${ID}\\)\\{const o=${ID}\\(t\\),n=t==="tr"\\?`, 'g');
export const injuryCode = (list, max, tr) => `globalThis.__wlfModInjury={kinds:()=>${list},maxDays:()=>${max},label:k=>${tr}("health.kind."+k)};`;
/** Where the injury line goes and what it says, or {problem}. */
export function injuryInsert(src) {
  const rule = [...src.matchAll(INJURY_RE)], tr = [...src.matchAll(TRANSLATE_RE)];
  if (rule.length !== 1) return { problem: `team injury: expected exactly 1 player.injure check, found ${rule.length}` };
  if (tr.length !== 1) return { problem: `team injury: expected exactly 1 translator, found ${tr.length}` };
  return { at: rule[0].index, code: injuryCode(rule[0][1], rule[0][2], tr[0][1]) };
}
export const INDEX_ANCHOR_RE = /<script type="module" crossorigin src="\/assets\/index-[^"]+\.js"><\/script>/g;
export const PANEL_TAG = '<script type="module" src="/assets/wlf-mod.js"></script>';

/** Things the mod relies on in the game's main script: [description, text, how many times it must occur ('once' or 'some')]. A
 *  text is a string, or a global regular expression where the game's minified names sit next to it (they change with every build). */
export const MAIN_CHECKS = [
  ['pre-match hook anchor', HOOK_ANCHOR, 'once'],
  ['calendar advance anchor', ADVANCE_ANCHOR, 'once'],
  ['career load settle anchor', SETTLE_ANCHOR, 'once'],
  ['live match flag', 'static liveOn=!1;', 'once'],
  ['live screen flag', 'static liveScreenHeld=!1;', 'once'],
  ['save blocked flag', 'static saveBlocked=!1;', 'once'],
  ['career placeholder flag', 'static placeholder=!1;', 'once'],
  ['current date', 'static currentDate(', 'once'],
  ['pending match record', 'pendingMatch={fixtureId:a,seed:t', 'once'],
  ['editor entry point', STORE_ANCHOR, 'once'],
  ['editor status', 'static liveEditStatus(){', 'once'],
  ['next user match', 'static nextUserMatch(', 'once'],
  ['screen refresh', 'static notify(){', 'once'],
  ['screen refresh mute', 'static notifyMuted=!1;', 'once'],
  ['squad deeds', 'case"club.squad":', 'once'],
  ['squad deed names', 't!=="heal"&&t!=="energy"&&t!=="morale"&&t!=="bans"', 'once'],
  ['club money action', 'case"club.cash":', 'once'],
  ['club money modes', 't.mode!=="add"&&t.mode!=="take"&&t.mode!=="set"', 'once'],
  ['player edit action', 'case"player.set":', 'once'],
  ['editor name limits', 'name:[2,48],namePart:[1,40]', 'once'],
  ['editor stat limits', 'rating:[1,100],ability:[1,100]', 'once'],
  ['editor weak foot limits', 'weakFoot:[1,5]', 'some'],
  ['editor form limits', 'form:[1,10]', 'some'],
  ['editor reputation limits', 'reputation:[0,100]', 'some'],
  ['catalogue profile test', 'e.ref===1&&e.version===2&&e.source==="wlf"', 'some'],
  ['abilities not editable error', 'ledit.player.error.noAbilities', 'some'],
  ['the 24 abilities', JSON.stringify(['pace', 'accel', 'stamina', 'strength', 'aerial', 'passing', 'vision', 'crossing', 'dribbling', 'technique', 'finishing', 'longShots', 'tackling', 'marking', 'offBall', 'composure', 'aggression', 'decisions', 'reflexes', 'handling', 'gkPositioning', 'kicking', 'freeKick', 'penalty']), 'some'],
  ['the 9 ability components', JSON.stringify(['heading', 'jumping', 'firstTouch', 'goalkeeperAerial', 'positioning', 'workRate', 'agility', 'oneOnOnes', 'commandOfArea']), 'some'],
  // Inbox read after a match (FINDINGS 10): the hook, the game's own mark-read action, the processing flags it waits for, and the
  // letters that hold Continue until answered (left unread; wlf-mod.js isDecisionLetter mirrors these rules).
  ['after-match anchor', AFTER_MATCH_ANCHOR, 'once'],
  ['inbox mark read action', 'static markInboxMessagesRead(a){', 'once'],
  ['inbox mark all read action', 'static markAllInboxMessagesRead(){', 'once'],
  ['pre-walk stop', 'static peekPreWalkStop(){', 'once'],
  ['round slicing flag', 'static slicing=!1;', 'once'],
  ['shared career clock', 'static sharedClock=!1;', 'once'],
  ['pick-eleven letters', 'a.kind==="TACTICS_TOUR"||a.kind==="PICK_ELEVEN"', 'once'],
  ['registration letters', 'e.kind==="REGISTRATION_DUE"||e.kind==="REGISTRATION_READY"||e.kind==="REGISTRATION_QUOTA_DUE"||e.kind==="REGISTRATION_QUOTA_READY"', 'once'],
  ['euro registration letters', 'e.kind==="EURO_REGISTRATION_DUE"||e.kind==="EURO_REGISTRATION_READY"', 'once'],
  ['registration confirm', '"REGISTRATION_CONFIRM"', 'some'],
  ['euro registration confirm', '"EURO_REGISTRATION_CONFIRM"', 'some'],
  ['sign confirm', '"SIGN_CONFIRM"', 'some'],
  ['loan option decision', 'a.kind!=="LOAN_OPTION_DECISION"', 'some'],
  ['loan option actions', '"EXERCISE_LOAN_OPTION","DECLINE_LOAN_OPTION"', 'some'],
  ['final contract renewal', 'contract_renewal_final_', 'some'],
  ['accept renewal', '"ACCEPT_RENEWAL"', 'some'],
  // Logo preview (FINDINGS 9): the crest component's box and its drawn badge, which wlf-mod.js finds on the page.
  ['club crest box', 'wlf-crestbox', 'once'],
  ['club crest badge', '"wlf-crest__band"', 'once'],
  // Team injury (FINDINGS 11): the editor's injure action (its list and day limit are found by injuryInsert) and the injury names.
  ['player injure action', 'case"player.injure":', 'once'],
  ['injury names', '"health.kind.hamstring":', 'some'],
  // Bulk edit teams (FINDINGS 14): the club editor's actions and the limits the panel checks a sheet against before sending them.
  ['club identity action', 'case"club.identity":', 'once'],
  ['club standing action', 'case"club.standing":', 'once'],
  ['club facilities action', 'case"club.facilities":', 'once'],
  ['club owner action', 'case"club.owner":', 'once'],
  ['club rivals action', 'case"club.rivals":', 'once'],
  ['club logo action', 'case"club.logo":', 'once'],
  ['club logo removal', 'a.logo===null?', 'some'],
  ['club text limits', 'clubName:[2,50],clubShortName:[2,4],stadiumName:[2,60],stadiumCapacity:[1e3,15e4],city:[0,60]', 'once'],
  ['stadium capacity cap', /[A-Za-z_$][\w$]*=105e3,/g, 'some'],
  ['club standing limits', '(t.reputation,1,100)', 'some'],
  ['club ultras limits', '(t.ultras,0,5)', 'some'],
  ['fan passion limits', '=[15,99],', 'some'],
  ['facility names', '["TRAINING","COACHING","MEDICAL","SCOUTING","ACADEMY"],', 'some'],
  ['facility top level', /"ACADEMY"\],[A-Za-z_$][\w$]*=5,[A-Za-z_$][\w$]*=\{TRAINING:/g, 'some'],
  ['at most 6 rivals', /=6,[A-Za-z_$][\w$]*=e=>[A-Za-z_$][\w$]*\("ledit\.error\.value",\{field:`@ledit\.club\.field\.\$\{e\}`\}\)/g, 'some'],
  ['logo size limit', '{dir:"logos",formats:["webp","png"],maxBytes:200*1024}', 'some'],
  ['logo picture check', 'data:image\\/(png|webp);base64,[A-Za-z0-9+/]+={0,2}$/', 'some'],
];

// Which checks belong to a feature that can be left out by itself. Every other check is the core's (the match day hooks, the
// pre-match boost and bless, the panel's editing, the match day extras, instant results, Stick to my tactic, Sim the next matches,
// stay young and keep happy): a core check that fails keeps the whole mod out. A feature's check that fails leaves that feature
// out, says so once in the game's log, and the panel says it is off because the game changed (wlf-mod.js GAME_OFF).
export const FEATURES = {
  inbox: 'Mark my inbox read after each match (and Make the decisions for me)',
  logos: 'Logo preview',
  injury: 'Team injure',
  bulk: 'Bulk edit teams',
  scorebook: "The scorebook's copy at the season change",
};
const FEATURE_CHECKS = {
  inbox: ['inbox mark read action', 'inbox mark all read action', 'pre-walk stop', 'round slicing flag', 'shared career clock', 'pick-eleven letters',
    'registration letters', 'euro registration letters', 'registration confirm', 'euro registration confirm', 'sign confirm', 'loan option decision',
    'loan option actions', 'final contract renewal', 'accept renewal'],
  logos: ['club crest box', 'club crest badge'],
  injury: ['player injure action', 'injury names'],
  bulk: ['club identity action', 'club standing action', 'club facilities action', 'club owner action', 'club rivals action', 'club logo action',
    'club logo removal', 'club text limits', 'stadium capacity cap', 'club standing limits', 'club ultras limits', 'fan passion limits', 'facility names',
    'facility top level', 'at most 6 rivals', 'logo size limit', 'logo picture check'],
};
/** The feature a check of MAIN_CHECKS belongs to, or null for the core. */
export const featureOf = what => Object.keys(FEATURE_CHECKS).find(k => FEATURE_CHECKS[k].includes(what)) ?? null;

function checkProblem([what, text, rule], src) {
  const n = typeof text === 'string' ? countOf(src, text) : [...src.matchAll(text)].length;
  return (rule === 'once' ? n !== 1 : n < 1)
    ? `${what}: expected ${rule === 'once' ? 'exactly 1' : 'at least 1'} of ${JSON.stringify(String(typeof text === 'string' ? text : text.source).slice(0, 60))}, found ${n}` : null;
}

/** Checks the core's anchors in the main script. Returns a list of problems (empty when all good); any one keeps the mod out. */
export function mainProblems(src) {
  const problems = [];
  if (src.includes(MARKER)) problems.push('the mod is already in this script');
  for (const c of MAIN_CHECKS) {
    const p = featureOf(c[0]) ? null : checkProblem(c, src);
    if (p) problems.push(p);
  }
  if (!/[A-Za-z$_][\w$]*=2e9,/.test(src)) problems.push('money cap 2e9 not found');
  const extras = matchExtrasProblem(src);
  if (extras) problems.push(extras);
  else { const ins = instantInsert(src); if (ins.problem) problems.push(ins.problem); }
  return problems;
}

/** The features this game leaves out, {feature: why}, from its main script and (when given) its editor script. */
export function gameOff(src, editorSrc = null) {
  const off = {};
  for (const c of MAIN_CHECKS) {
    const k = featureOf(c[0]), p = k && !off[k] ? checkProblem(c, src) : null;
    if (p) off[k] = p;
  }
  const injury = injuryInsert(src);
  if (!off.injury && injury.problem) off.injury = injury.problem;
  if (!off.injury && editorSrc !== null && !editorSrc.includes('kind:"player.injure"')) off.injury = 'the editor screen has no player.injure';
  const book = scorebookInsert(src);
  if (book.problem) off.scorebook = book.problem;
  return off;
}

/** The two insertions into the main script. Each anchor must occur exactly once. */
export function patchMain(src, off = {}) {
  if (src.includes(MARKER)) refuse('main script already contains the mod');
  for (const [anchor] of REPLACEMENTS) if (countOf(src, anchor) !== 1) refuse(`main script: ${anchor} must occur exactly once`);
  if (countOf(src, STORE_ANCHOR) !== 1) refuse(`main script: ${STORE_ANCHOR} must occur exactly once`);
  let out = src;
  for (const [anchor, code] of REPLACEMENTS) out = out.replace(anchor, code);
  out = out.replace(STORE_ANCHOR, () => STORE_CODE + STORE_ANCHOR);
  // Team injury is a feature of its own: without the game's injure check it is left out (gameOff says why), never refused.
  if (!off.injury && !injuryInsert(src).problem) {
    const injury = injuryInsert(out);
    if (injury.problem) refuse(`main script: ${injury.problem}`);
    out = out.slice(0, injury.at) + injury.code + out.slice(injury.at);
    if (countOf(out, '__wlfModInjury=') !== 1) refuse('main script: patch did not apply as expected');
  }
  if (!off.scorebook && !scorebookInsert(src).problem) {
    const book = scorebookInsert(out);
    if (book.problem) refuse(`main script: ${book.problem}`);
    out = out.slice(0, book.at) + book.code + out.slice(book.at);
    out = out.replace(SEASON_ANCHOR, () => SEASON_CODE);
    if (countOf(out, SEASON_ORIGINAL) !== 2 || countOf(out, SEASON_CODE) !== 1 || countOf(out, '__wlfModCompName=') !== 1) refuse('main script: patch did not apply as expected');
  }
  // The match day extras and instant results are core: the install refuses without them (mainProblems). This transform still
  // leaves them out when their anchors are missing, so it can be tried on any script.
  if (!matchExtrasProblem(src)) {
    for (const [anchor, code] of MATCH_REPLACEMENTS) out = out.replace(anchor, code);
    for (const orig of MATCH_ORIGINALS) if (countOf(out, orig) !== 2) refuse('main script: patch did not apply as expected');
    for (const [, code] of MATCH_REPLACEMENTS) if (countOf(out, code()) !== 1) refuse('main script: patch did not apply as expected');
    if (!instantInsert(src).problem) {
      const ins = instantInsert(out);
      if (ins.problem) refuse(`main script: ${ins.problem}`);
      for (const [from, to] of ins.edits) { if (countOf(out, from) !== 1) refuse('main script: patch did not apply as expected'); out = out.replace(from, () => to); }
      if (countOf(out, '__wlfModQuickRun(') !== 4 || countOf(out, '__wlfModInstantRun') !== 2 || countOf(out, STICK_CODE) !== 1 || countOf(out, '.input.wlfShots') !== 2) refuse('main script: patch did not apply as expected');
    }
  }
  for (const orig of ORIGINALS) if (countOf(out, orig) !== 2) refuse('main script: patch did not apply as expected');
  for (const [, code] of REPLACEMENTS) if (countOf(out, code()) !== 1) refuse('main script: patch did not apply as expected');
  if (countOf(out, STORE_CODE) !== 1) refuse('main script: patch did not apply as expected');
  return out;
}

export function patchIndex(html) {
  if (html.includes('wlf-mod.js')) refuse('index.html already loads the mod');
  const found = [...html.matchAll(INDEX_ANCHOR_RE)];
  if (found.length !== 1) refuse(`index.html: expected exactly one game module script tag, found ${found.length}`);
  const tag = found[0][0];
  return html.replace(tag, () => `${tag}\n    ${PANEL_TAG}`);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Config and panel

/** Settings a settings file may leave out (it was written before they existed), with the value they then take. */
export const LEVELS = ['off', 'low', 'medium', 'high'];
export const DEFAULT_RUN_UP = { low: 1.5, medium: 2.5, high: 4 };
export const DEFAULT_WEAKEN = { low: 0.8, medium: 0.6, high: 0.4 };
export const STAY_YOUNG_AGES = [18, 40];
export const LATER_SWITCHES = { logoPreview: true, inboxAfterMatch: true, runUpTheScore: 'off', weakenOpponent: 'off', curseOpponent: false,
  runUpStrength: DEFAULT_RUN_UP, weakenStrength: DEFAULT_WEAKEN, stayYoung: false, stayYoungAge: 25, keepHappy: false, scorebook: true, stickToTactic: false, simDecisions: false };

export function loadConfig(file) {
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { refuse(`config ${file}: ${e.message}`); }
  for (const k of Object.keys(cfg ?? {})) if (k.startsWith('_')) delete cfg[k]; // "_about" and similar keys are notes for people
  // Switches added in 1.1.0: a settings file from before then has no line for them, and they are on.
  for (const [k, v] of Object.entries(LATER_SWITCHES)) if (cfg && typeof cfg === 'object' && !(k in cfg)) cfg[k] = structuredClone(v);
  const want = { curseLastName: 'string', blessLastName: 'string', blessAggression: 'number', curseAggression: 'number', includeReputation: 'boolean', cachingTarget: 'number', hotkey: 'string', preMatchBless: 'boolean', logoPreview: 'boolean', inboxAfterMatch: 'boolean',
    runUpTheScore: 'string', weakenOpponent: 'string', curseOpponent: 'boolean', runUpStrength: 'object', weakenStrength: 'object',
    stayYoung: 'boolean', stayYoungAge: 'number', keepHappy: 'boolean', scorebook: 'boolean', stickToTactic: 'boolean', simDecisions: 'boolean' };
  for (const [k, t] of Object.entries(want)) if (typeof cfg[k] !== t) refuse(`config: "${k}" must be a ${t}`);
  for (const k of Object.keys(cfg)) if (!(k in want)) refuse(`config: unknown setting "${k}"`);
  for (const k of ['curseLastName', 'blessLastName']) {
    const v = cfg[k].replace(/\s+/g, ' ').trim();
    if (v.length < 1 || v.length > 40 || !/\p{L}/u.test(v)) refuse(`config: "${k}" must be 1-40 characters and contain a letter`);
    cfg[k] = v;
  }
  for (const k of ['blessAggression', 'curseAggression']) {
    if (!Number.isInteger(cfg[k]) || cfg[k] < 1 || cfg[k] > 99) refuse(`config: "${k}" must be a whole number from 1 to 99`);
  }
  if (!Number.isSafeInteger(cfg.cachingTarget) || cfg.cachingTarget < 1 || cfg.cachingTarget > 2e9) refuse('config: "cachingTarget" must be a whole number from 1 to 2000000000');
  if (!/^((ctrl|shift|alt)\+)+[a-z0-9]$/i.test(cfg.hotkey)) refuse('config: "hotkey" must look like Ctrl+Shift+M');
  if (!Number.isInteger(cfg.stayYoungAge) || cfg.stayYoungAge < STAY_YOUNG_AGES[0] || cfg.stayYoungAge > STAY_YOUNG_AGES[1]) refuse(`config: "stayYoungAge" must be a whole number from ${STAY_YOUNG_AGES[0]} to ${STAY_YOUNG_AGES[1]}`);
  for (const k of ['runUpTheScore', 'weakenOpponent']) if (!LEVELS.includes(cfg[k])) refuse(`config: "${k}" must be one of ${LEVELS.join(', ')}`);
  for (const [k, lo, hi] of [['runUpStrength', 1, 20], ['weakenStrength', 0.05, 1]]) {
    const v = cfg[k];
    if (!v || Array.isArray(v) || Object.keys(v).sort().join() !== 'high,low,medium'
      || !['low', 'medium', 'high'].every(l => typeof v[l] === 'number' && Number.isFinite(v[l]) && v[l] >= lo && v[l] <= hi)) {
      refuse(`config: "${k}" must be {"low": n, "medium": n, "high": n} with each number from ${lo} to ${hi}`);
    }
  }
  return cfg;
}

/** The panel's source: built into the standalone program (WLF_PANEL_SOURCE, set by tools/build.mjs), else read from src/. */
export function panelSource() {
  // eslint-disable-next-line no-undef
  return typeof WLF_PANEL_SOURCE === 'string' ? WLF_PANEL_SOURCE : fs.readFileSync(path.join(PROJECT, 'src', 'wlf-mod.js'), 'utf8');
}

// ---------------------------------------------------------------------------------------------------------------------------
// Which mod is in the game. Every install carries the mod's version and a fingerprint of its code in a comment at the top of
// dist/assets/wlf-mod.js. Installs made by 1.0.0 have no such comment: they count as older than any version that has one.

const CONFIG_RE = /\/\*WLF_MOD_CONFIG_START\*\/[\s\S]*?\/\*WLF_MOD_CONFIG_END\*\//;
const OFF_RE = /\/\*WLF_MOD_OFF_START\*\/([\s\S]*?)\/\*WLF_MOD_OFF_END\*\//;
const BUILD_RE = /^\/\* WLF_MOD_BUILD (\{[^\n]*?\}) \*\//;

/** This program's (or this checkout's) mod version. */
export function modVersion() {
  // eslint-disable-next-line no-undef
  if (typeof WLF_MOD_VERSION === 'string') return WLF_MOD_VERSION;
  return JSON.parse(fs.readFileSync(path.join(PROJECT, 'package.json'), 'utf8')).version;
}

let builtHere = null;
/**
 * This program's mod: its version, and a fingerprint of everything it puts into the game (the panel without its settings, and
 * every change it makes to the main script and index.html). Two programs with the same fingerprint install the same mod code.
 */
export function modBuild() {
  if (builtHere) return builtHere;
  const parts = [panelSource().replace(CONFIG_RE, 'CONFIG').replace(OFF_RE, 'OFF'), STORE_ANCHOR, STORE_CODE, ...REPLACEMENTS.flatMap(([a, c]) => [a, c()]),
    ...MATCH_REPLACEMENTS.flatMap(([a, c]) => [a, c()]), SEASON_ANCHOR, SEASON_CODE, COMP_NAME_RE.source, compNameCode('FN'),
    INJURY_RE.source, TRANSLATE_RE.source, injuryCode('LIST', 'MAX', 'TR'), INDEX_ANCHOR_RE.source, PANEL_TAG,
    HOLIDAY_RE.source, SHOTS_RE.source, SHOTS_CODE, shotsFactor('S', 'I'), ...bannedEdit('static bannedMatchPlayed(a){const t=this.nextUserMatch();const i=Q(r,s);if(!', 'Q'), quickRunCode('Q'), instantTopCode('Q'), STICK_CODE];
  builtHere = { version: modVersion(), code: sha256(JSON.stringify(parts)).slice(0, 16) };
  return builtHere;
}

/** The mod in an installed archive: {version, code}, or null when it carries none (installed by 1.0.0, or not modded). */
export function installedBuild(asarFile, header) {
  const panel = readArchiveFile(asarFile, 'dist/assets/wlf-mod.js', header);
  const m = panel && panel.toString('utf8').match(BUILD_RE);
  try { const b = m ? JSON.parse(m[1]) : null; return b && typeof b.version === 'string' && typeof b.code === 'string' ? b : null; } catch { return null; }
}

/** Compares version numbers like 1.10.2 and 1.9.0: negative, zero or positive. */
export function compareVersions(a, b) {
  const n = v => (String(v).match(/^(\d+)\.(\d+)\.(\d+)/) ?? [0, 0, 0, 0]).slice(1, 4).map(Number);
  const [x, y] = [n(a), n(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** The mod in the game compared with this program's: 'same', 'older' (update it), 'newer' (leave it) or 'different' (same version). */
export function compareBuild(installed, mine = modBuild()) {
  if (!installed) return 'older';
  const c = compareVersions(installed.version, mine.version);
  if (c < 0) return 'older';
  if (c > 0) return 'newer';
  return installed.code === mine.code ? 'same' : 'different';
}

/** How a mod in the game is named for people. */
export const describeBuild = b => (b ? `version ${b.version}` : 'version 1.0.0 (or earlier)');

/**
 * What to do with a game, given what inspect found and the settings (null when the settings file has a mistake):
 *   install - the mod isn't in the game;     update - an older or different mod, or other settings, is in the game;
 *   keep    - a newer mod is in the game (an older program never replaces it);     none - the game already has this mod.
 * Returns { act, reason, why } (reason: 'code' or 'settings' for an update).
 */
export function modPlan(s, config, mine = modBuild()) {
  if (!s.modded) return { act: 'install', why: 'the mod is not installed' };
  const cmp = compareBuild(s.build, mine);
  if (cmp === 'newer') return { act: 'keep', why: `the game has a newer mod (${describeBuild(s.build)}) than this program (version ${mine.version}); left as it is` };
  if (cmp === 'older') return { act: 'update', reason: 'code', why: `the game has an older mod (${describeBuild(s.build)}); updating it to version ${mine.version}` };
  if (cmp === 'different') return { act: 'update', reason: 'code', why: `the game has a different build of mod version ${mine.version} (${s.build.code}); updating it to this program's (${mine.code})` };
  if (config && !sameConfig(s.config, config)) return { act: 'update', reason: 'settings', why: 'the settings file changed' };
  return { act: 'none', why: `the mod in the game is up to date (version ${mine.version})` };
}

/** The settings built into an installed (modded) archive, or null. */
export function installedConfig(asarFile) {
  const panel = readArchiveFile(asarFile, 'dist/assets/wlf-mod.js');
  const m = panel && panel.toString('utf8').match(/\/\*WLF_MOD_CONFIG_START\*\/([\s\S]*?)\/\*WLF_MOD_CONFIG_END\*\//);
  try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
}

/** Two settings objects are the same (key order ignored). */
export function sameConfig(a, b) {
  const canon = o => JSON.stringify(Object.keys(o ?? {}).sort().map(k => [k, o[k]]));
  return !!a && !!b && canon(a) === canon(b);
}

export function buildPanel(config, off = {}) {
  const src = panelSource();
  if (!CONFIG_RE.test(src) || !OFF_RE.test(src)) refuse('src/wlf-mod.js: config markers missing');
  return `/* WLF_MOD_BUILD ${JSON.stringify(modBuild())} */\n`
    + src.replace(CONFIG_RE, () => `/*WLF_MOD_CONFIG_START*/${JSON.stringify(config)}/*WLF_MOD_CONFIG_END*/`)
      .replace(OFF_RE, () => `/*WLF_MOD_OFF_START*/${JSON.stringify(off).replace(/\*\//g, '* /')}/*WLF_MOD_OFF_END*/`);
}
/** The features an installed panel says are left out, {feature: why} ({} when none, or for a panel from before this rule). */
export function panelOff(panelText) {
  const m = String(panelText ?? '').match(OFF_RE);
  try { const o = m ? JSON.parse(m[1]) : {}; return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Archive checks

/** Recomputes every file's SHA-256 (and block hashes) against the header, as Electron's integrity check does. */
export function verifyArchiveIntegrity(asarFile, unpackedDir) {
  const { json, dataOffset } = readHeader(asarFile);
  const fd = fs.openSync(asarFile, 'r');
  let files = 0;
  try {
    for (const [p, e] of walkHeader(json)) {
      if (!e.integrity || e.integrity.algorithm !== 'SHA256') refuse(`archive: ${p} has no SHA256 integrity`);
      let buf;
      if (e.unpacked) buf = fs.readFileSync(path.join(unpackedDir, ...p.split('/')));
      else { buf = Buffer.alloc(e.size); if (e.size) fs.readSync(fd, buf, 0, e.size, dataOffset + Number(e.offset)); }
      if (buf.length !== e.size) refuse(`archive: ${p} size mismatch`);
      if (sha256(buf) !== e.integrity.hash) refuse(`archive: ${p} hash mismatch`);
      const bs = e.integrity.blockSize, blocks = e.integrity.blocks ?? [];
      for (let i = 0; i < blocks.length; i++) if (sha256(buf.subarray(i * bs, (i + 1) * bs)) !== blocks[i]) refuse(`archive: ${p} block ${i} mismatch`);
      files++;
    }
  } finally { fs.closeSync(fd); }
  return files;
}

const unpackedList = json => [...walkHeader(json)].filter(([, e]) => e.unpacked).map(([p]) => p).sort();

/** Reads one file out of an archive (by header offset; unpacked files from the sibling folder). */
export function readArchiveFile(asarFile, filePath, header = readHeader(asarFile)) {
  const { json, dataOffset } = header;
  for (const [p, e] of walkHeader(json)) {
    if (p !== filePath) continue;
    if (e.unpacked) return fs.readFileSync(path.join(`${asarFile}.unpacked`, ...p.split('/')));
    const buf = Buffer.alloc(e.size);
    const fd = fs.openSync(asarFile, 'r');
    try { fs.readSync(fd, buf, 0, e.size, dataOffset + Number(e.offset)); } finally { fs.closeSync(fd); }
    return buf;
  }
  return null;
}

/** Whether an archive carries the mod (any of the three markers). */
export function archiveHasMod(asarFile) {
  const { json } = readHeader(asarFile);
  const names = [...walkHeader(json)].map(([p]) => p);
  if (names.includes('dist/assets/wlf-mod.js')) return true;
  const index = readArchiveFile(asarFile, 'dist/index.html');
  return !!index && index.toString('utf8').includes('wlf-mod.js');
}

// ---------------------------------------------------------------------------------------------------------------------------
// Backups

/**
 * Backups live in one folder per game build ("<version>-<header hash>"). `backup` is one folder of backups, or a list of them: the
 * first is where new backups go; the others are only read (older locations, such as ./backup in a source checkout), and a backup
 * found there is copied to the first before anything writes to it (adoptBackup).
 */
const roots = backup => (Array.isArray(backup) ? backup : [backup]).filter(Boolean);
export function backupManifests(backup) {
  const seen = new Set();
  return roots(backup).flatMap((backupRoot, rank) => {
    if (!fs.existsSync(backupRoot)) return [];
    return fs.readdirSync(backupRoot, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => {
      const file = path.join(backupRoot, d.name, 'manifest.json');
      try { return { dir: path.join(backupRoot, d.name), file, m: JSON.parse(fs.readFileSync(file, 'utf8')), primary: rank === 0, root: backupRoot }; } catch { return null; }
    }).filter(Boolean);
  }).filter(b => { const k = `${b.m.original?.asar?.sha256}/${b.m.original?.exe?.sha256}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** A backup found in an older location is copied (and checked) into the first backup folder, then used from there. */
export async function adoptBackup(b, backup) {
  if (b.primary) return b;
  const primary = roots(backup)[0];
  const dir = path.join(primary, path.basename(b.dir));
  const bAsar = path.join(dir, 'app.asar'), bExe = path.join(dir, EXE_NAME), file = path.join(dir, 'manifest.json');
  const ok = async () => fs.existsSync(file) && await sha256File(bAsar) === b.m.original.asar.sha256 && await sha256File(bExe) === b.m.original.exe.sha256;
  if (!await ok()) {
    if (await sha256File(path.join(b.dir, 'app.asar')) !== b.m.original.asar.sha256 || await sha256File(path.join(b.dir, EXE_NAME)) !== b.m.original.exe.sha256) refuse(`backup ${b.dir} is damaged (hash mismatch)`);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(b.dir, 'app.asar'), bAsar);
    fs.copyFileSync(path.join(b.dir, EXE_NAME), bExe);
    if (await sha256File(bAsar) !== b.m.original.asar.sha256 || await sha256File(bExe) !== b.m.original.exe.sha256) refuse('copying the backup failed (hash mismatch)');
    fs.writeFileSync(file, JSON.stringify({ ...b.m, adoptedFrom: b.dir, adoptedAt: new Date().toISOString() }, null, 2) + '\n');
    log(`backup: copied ${b.dir} to ${dir}`);
  }
  return { dir, file, m: JSON.parse(fs.readFileSync(file, 'utf8')), primary: true, root: primary };
}

/** Makes (or re-checks) the backup of the original, unmodded app.asar and exe. Fails closed. */
export async function makeBackup(gameDir, backupRoot) {
  const p = paths(gameDir);
  const header = readHeader(p.asar);
  const exeBuf = fs.readFileSync(p.exe);
  const embedded = exeIntegrity(exeBuf).hash;
  if (embedded !== header.hash) refuse(`the game's archive does not match its exe (header ${header.hash.slice(0, 12)}, exe ${embedded.slice(0, 12)}): already patched by something else, or a partial update. Use Steam "Verify integrity of game files" first.`);
  if (archiveHasMod(p.asar)) refuse('the installed game already contains the mod; there is no original to back up');
  const version = JSON.parse(readArchiveFile(p.asar, 'package.json').toString('utf8')).version;
  const asarSha = await sha256File(p.asar), exeSha = sha256(exeBuf);
  const elsewhere = backupManifests(backupRoot).find(x => !x.primary && x.m.original.asar.sha256 === asarSha && x.m.original.exe.sha256 === exeSha);
  if (elsewhere && !fs.existsSync(path.join(roots(backupRoot)[0], path.basename(elsewhere.dir), 'manifest.json'))) {
    try { const a = await adoptBackup(elsewhere, backupRoot); return { dir: a.dir, manifest: a.m, reused: true }; } catch (e) { log(`backup: could not reuse ${elsewhere.dir} (${e.message}); making a new one`); }
  }
  const dir = path.join(roots(backupRoot)[0], `${version}-${header.hash.slice(0, 12)}`);
  const manifestFile = path.join(dir, 'manifest.json');
  const bAsar = path.join(dir, 'app.asar'), bExe = path.join(dir, EXE_NAME);
  if (fs.existsSync(manifestFile)) {
    const m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    if (m.original.asar.sha256 !== asarSha || m.original.exe.sha256 !== exeSha) refuse(`backup ${dir} exists but holds different files`);
    if (await sha256File(bAsar) !== asarSha || await sha256File(bExe) !== exeSha) {
      // The game holds exactly the original files this backup recorded (same SHA-256), so copy them again over the damaged ones.
      log(`backup: ${dir} is damaged (hash mismatch); copying the originals again from the game, which match its record`);
      for (const [from, to, want] of [[p.asar, bAsar, asarSha], [p.exe, bExe, exeSha]]) {
        const tmp = `${to}.wlf-tmp`;
        fs.copyFileSync(from, tmp);
        if (await sha256File(tmp) !== want) { fs.rmSync(tmp, { force: true }); refuse(`backup ${dir} is damaged (hash mismatch), and copying the originals again failed`); }
        fs.renameSync(tmp, to);
      }
    }
    return { dir, manifest: m, reused: true };
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(p.asar, bAsar);
  fs.copyFileSync(p.exe, bExe);
  if (await sha256File(bAsar) !== asarSha || await sha256File(bExe) !== exeSha) refuse('backup copy does not match the original (hash mismatch)');
  const manifest = {
    game: 'World League Football', appId: APP_ID, version, headerHash: header.hash, createdAt: new Date().toISOString(),
    original: { asar: { sha256: asarSha, size: fs.statSync(p.asar).size }, exe: { sha256: exeSha, size: exeBuf.length } },
    patched: null,
  };
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  return { dir, manifest, reused: false };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Writing into the game folder

function writeFileSynced(file, buf) {
  const fd = fs.openSync(file, 'wx', 0o644);
  try { fs.writeSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function copyFileSynced(from, to) {
  fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
  const fd = fs.openSync(to, 'r+'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function keepMode(from, to) { try { fs.chmodSync(to, fs.statSync(from).mode & 0o777); } catch { /* best effort */ } }
/**
 * Windows: a file that was just written or closed is often held open for a moment by antivirus scanning (Windows Defender) or the
 * search indexer, and renaming onto it or deleting it then fails with EPERM/EBUSY/EACCES. Such errors are retried for up to about
 * 10 seconds, so the archive and the exe are never left half-swapped by a scan. Elsewhere the call is made once.
 */
export function retryBusy(fn, { platform = process.platform, waits = [50, 100, 200, 400, 800, 1500, 2500, 4000] } = {}) {
  for (let i = 0; ; i++) {
    try { return fn(); } catch (e) {
      if (platform !== 'win32' || i >= waits.length || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waits[i]);
    }
  }
}
const renameRetrying = (from, to) => retryBusy(() => fs.renameSync(from, to));
const removeRetrying = file => retryBusy(() => { if (fs.existsSync(file)) fs.rmSync(file); });

/** Replaces the two game files from staged copies (temporary names in the same folders, then renames). */
async function installPair(p, stagedAsar, exeBuf, { asarSha, exeSha }) {
  const tmpAsar = `${p.asar}.wlfmod-tmp`, tmpExe = `${p.exe}.wlfmod-tmp`;
  for (const t of [tmpAsar, tmpExe]) if (fs.existsSync(t)) refuse(`leftover temporary file ${t}; remove it and try again`);
  try {
    copyFileSynced(stagedAsar, tmpAsar);
    writeFileSynced(tmpExe, exeBuf);
    keepMode(p.asar, tmpAsar); keepMode(p.exe, tmpExe);
    if (await sha256File(tmpAsar) !== asarSha || await sha256File(tmpExe) !== exeSha) refuse('staged copies in the game folder do not match (hash mismatch)');
    assertGameNotRunning();
    renameRetrying(tmpAsar, p.asar);
    renameRetrying(tmpExe, p.exe);
  } finally {
    for (const t of [tmpAsar, tmpExe]) removeRetrying(t);
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Commands

/**
 * Reads the installed game without changing anything: whether the archive and the exe match, whether the mod is in it, which backup
 * (if any) belongs to it, the game version and the settings built into the installed mod.
 */
export async function inspect({ game, backup, hash = true }) {
  const p = paths(game);
  for (const f of [p.asar, p.exe]) if (!fs.existsSync(f)) refuse(`game file not found: ${f}`);
  const header = readHeader(p.asar);
  const exeBuf = fs.readFileSync(p.exe);
  const embedded = exeIntegrity(exeBuf).hash;
  const modded = archiveHasMod(p.asar);
  const consistent = embedded === header.hash;
  let version = null;
  try { version = JSON.parse(readArchiveFile(p.asar, 'package.json', header).toString('utf8')).version; } catch { /* unknown */ }
  const out = { p, header, embedded, exeBuf, modded, consistent, version, config: modded ? installedConfig(p.asar) : null,
    build: modded ? installedBuild(p.asar, header) : null, ours: null, original: null };
  if (hash) {
    out.asarSha = await sha256File(p.asar); out.exeSha = sha256(exeBuf);
    const all = backupManifests(backup);
    out.ours = all.find(b => b.m.patched && b.m.patched.asar.sha256 === out.asarSha && b.m.patched.exe.sha256 === out.exeSha) ?? null;
    out.original = all.find(b => b.m.original.asar.sha256 === out.asarSha && b.m.original.exe.sha256 === out.exeSha) ?? null;
  }
  return out;
}

export async function status({ game, backup }) {
  const { header, embedded, exeBuf, modded, consistent, ours, original, build } = await inspect({ game, backup });
  let state;
  if (!consistent) state = 'INCONSISTENT: archive and exe hash do not match (the game will refuse to start). Run revert, or Steam "Verify integrity of game files".';
  else if (modded && ours) state = `MODDED (applied by this tool; backup ${path.relative(PROJECT, ours.dir) || ours.dir})`;
  else if (modded) state = 'MODDED, but not matching any backup here';
  else if (original) state = `ORIGINAL (backup available: ${path.relative(PROJECT, original.dir) || original.dir})`;
  else state = 'ORIGINAL (no backup yet: run backup or apply)';
  log(`game folder : ${game}`);
  log(`archive     : header ${header.hash}`);
  log(`exe expects : ${embedded}`);
  log(`fuses       : ${exeFuses(exeBuf)}`);
  log(`state       : ${state}`);
  if (modded) {
    const mine = modBuild(), cmp = compareBuild(build, mine);
    log(`mod in game : ${describeBuild(build)}${build ? ` (${build.code})` : ''}; this checkout: version ${mine.version} (${mine.code}): `
      + ({ same: 'up to date', older: 'older, run update', different: 'a different build, run update', newer: 'newer than this checkout; leave it' })[cmp]);
  }
  return { modded, consistent, ours: !!ours, original: !!original };
}

export async function apply({ game, backup, config: configFile, work }) {
  const p = paths(game);
  const config = loadConfig(configFile);
  log(`config: ${JSON.stringify(config)}`);
  // 1. The game as found must be original and self-consistent.
  const header = readHeader(p.asar);
  const exeOrig = fs.readFileSync(p.exe);
  const integ = exeIntegrity(exeOrig);
  const fuses = exeFuses(exeOrig);
  if (fuses[4] !== '1' || fuses[5] !== '1') refuse(`exe fuses changed since the investigation (${fuses}); stopping`);
  if (archiveHasMod(p.asar)) refuse('the mod is already applied (run revert first, or status to see the state)');
  if (integ.hash !== header.hash) refuse('the archive does not match the exe hash: not an original install. Use Steam "Verify integrity of game files" first.');
  assertGameNotRunning();
  // 2. Backup first, checked by SHA-256.
  const b = await makeBackup(game, backup);
  log(`backup: ${b.reused ? 're-checked' : 'made and checked'} ${b.dir}`);
  try {
    return await applyFromBackup({ game, p, config, header, exeOrig, integ, b, work });
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function applyFromBackup({ game, p, source = p.asar, config, header, exeOrig, integ, b, work }) {
  // 3. Extract, check every anchor, patch.
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  const src = path.join(work, 'src'), out = path.join(work, 'out');
  fs.mkdirSync(out, { recursive: true });
  log('extracting archive...');
  asar.uncacheAll(); // the archive library caches each archive's table of contents by path; a file replaced at that path must be read afresh
  asar.extractAll(source, src);
  const assets = path.join(src, 'dist', 'assets');
  const candidates = fs.readdirSync(assets).filter(f => f.endsWith('.js')).filter(f => fs.readFileSync(path.join(assets, f), 'utf8').includes(HOOK_ANCHOR));
  if (candidates.length !== 1) refuse(`expected exactly one script with ${HOOK_ANCHOR}, found ${candidates.length}`);
  const mainFile = path.join(assets, candidates[0]);
  const mainSrc = fs.readFileSync(mainFile, 'utf8');
  const problems = mainProblems(mainSrc);
  if (problems.length) refuse(`the game's code is not what the mod expects (${candidates[0]}):\n  - ${problems.join('\n  - ')}`);
  const editor = fs.readdirSync(assets).filter(f => /^WorldEditor-.*\.js$/.test(f));
  const editorSrc = editor.length === 1 ? fs.readFileSync(path.join(assets, editor[0]), 'utf8') : '';
  if (!editorSrc.includes('kind:"player.set"')) refuse('editor screen (WorldEditor) not found as expected');
  const off = gameOff(mainSrc, editorSrc);
  for (const [k, why] of Object.entries(off)) log(`${FEATURES[k]}: left out, the game changed (${why}); everything else installs`);
  if (fs.existsSync(path.join(assets, 'wlf-mod.js'))) refuse('dist/assets/wlf-mod.js already exists in the archive');
  const indexFile = path.join(src, 'dist', 'index.html');
  fs.writeFileSync(mainFile, patchMain(mainSrc, off));
  log('match day extras, instant results and Stick to my tactic: hooks added');
  if (!off.scorebook) log('scorebook: season change copy added');
  fs.writeFileSync(indexFile, patchIndex(fs.readFileSync(indexFile, 'utf8')));
  fs.writeFileSync(path.join(assets, 'wlf-mod.js'), buildPanel(config, off));
  log(`patched ${path.relative(src, mainFile)}, dist/index.html; added dist/assets/wlf-mod.js`);
  // 4. Repack and check the new archive completely.
  const stagedAsar = path.join(out, 'app.asar');
  log('packing archive...');
  await asar.createPackageWithOptions(src, stagedAsar, { unpackDir: UNPACK_DIR });
  const newHeader = readHeader(stagedAsar);
  if (JSON.stringify(unpackedList(newHeader.json)) !== JSON.stringify(unpackedList(header.json))) refuse('repacked archive unpacks a different set of files than the original');
  for (const rel of unpackedList(newHeader.json)) {
    const a = fs.readFileSync(path.join(`${stagedAsar}.unpacked`, ...rel.split('/'))), o = fs.readFileSync(path.join(p.unpacked, ...rel.split('/')));
    if (!a.equals(o)) refuse(`unpacked file ${rel} differs from the installed one`);
  }
  const files = verifyArchiveIntegrity(stagedAsar, `${stagedAsar}.unpacked`);
  log(`new archive: ${files} files, every integrity hash re-checked; header ${newHeader.hash}`);
  // 5. The exe: only the 64-character hash changes.
  const exeNew = Buffer.from(exeOrig);
  exeNew.write(newHeader.hash, integ.offset, 'latin1');
  let diff = 0;
  for (let i = 0; i < exeNew.length; i++) if (exeNew[i] !== exeOrig[i]) { if (i < integ.offset || i >= integ.offset + 64) refuse('exe change outside the hash'); diff++; }
  if (exeIntegrity(exeNew).hash !== newHeader.hash) refuse('exe hash write failed');
  log(`exe: ${diff} bytes differ, all inside the 64-byte hash at offset ${integ.offset}`);
  // 6. Install. The files about to be installed are recorded first, so a half-finished install can be recognised (repair).
  if (progress.beforeInstall) progress.beforeInstall(); // may refuse (the launch wrapper's time limit), with nothing changed yet
  assertGameNotRunning();
  const asarSha = await sha256File(stagedAsar), exeSha = sha256(exeNew);
  const manifestFile = path.join(b.dir, 'manifest.json');
  progress.installing = true;
  try {
    b.manifest.pending = { startedAt: new Date().toISOString(), asar: { sha256: asarSha }, exe: { sha256: exeSha } };
    fs.writeFileSync(manifestFile, JSON.stringify(b.manifest, null, 2) + '\n');
    try {
      await installPair(p, stagedAsar, exeNew, { asarSha, exeSha });
    } catch (e) {
      // Put the originals back if anything went wrong after the first rename.
      if (await sha256File(p.asar) !== b.manifest.original.asar.sha256 || await sha256File(p.exe) !== b.manifest.original.exe.sha256) {
        await restoreFromBackup(p, b.dir, b.manifest).catch(err => log(`!! restore failed: ${err.message}. Use Steam "Verify integrity of game files".`));
      }
      delete b.manifest.pending;
      fs.writeFileSync(manifestFile, JSON.stringify(b.manifest, null, 2) + '\n');
      throw e;
    }
    // 7. Re-verify what is installed.
    await verify({ game, quiet: true, expect: { asarSha, exeSha } });
    delete b.manifest.pending;
    b.manifest.patched = { appliedAt: new Date().toISOString(), headerHash: newHeader.hash, mainScript: candidates[0], config,
      asar: { sha256: asarSha, size: fs.statSync(p.asar).size }, exe: { sha256: exeSha, size: exeNew.length } };
    fs.writeFileSync(manifestFile, JSON.stringify(b.manifest, null, 2) + '\n');
  } finally {
    progress.installing = false;
  }
  log('APPLIED and verified.');
  return { asarSha, exeSha, headerHash: newHeader.hash, backupDir: b.dir };
}

/**
 * Replaces the mod in the game with this program's (another version or build, or other settings). The new files are built from the
 * verified backup of this game version's originals, without touching the game; only then are they swapped in, as an install does.
 * So if anything fails before the swap, the game keeps the mod it had; if the swap itself fails, the originals are put back. Either
 * way the game's archive and exe still match, and the game starts.
 */
export async function update({ game, backup, config: configFile, work }) {
  const p = paths(game);
  const config = loadConfig(configFile);
  log(`config: ${JSON.stringify(config)}`);
  const now = readHeader(p.asar), exeNow = fs.readFileSync(p.exe);
  if (exeIntegrity(exeNow).hash !== now.hash) refuse('update: the archive does not match the exe hash; run repair, or Steam "Verify integrity of game files"');
  if (!archiveHasMod(p.asar)) refuse('update: the mod is not in the game (apply installs it)');
  assertGameNotRunning();
  const asarSha = await sha256File(p.asar), exeSha = sha256(exeNow);
  let found = backupManifests(backup).find(x => x.m.patched && x.m.patched.asar.sha256 === asarSha && x.m.patched.exe.sha256 === exeSha);
  if (!found) refuse('update: the installed files match no backup here, so the originals to build from are missing. Nothing changed.');
  found = await adoptBackup(found, backup);
  const b = { dir: found.dir, manifest: found.m };
  const bAsar = path.join(b.dir, 'app.asar'), bExe = path.join(b.dir, EXE_NAME);
  if (await sha256File(bAsar) !== b.manifest.original.asar.sha256 || await sha256File(bExe) !== b.manifest.original.exe.sha256) refuse(`backup ${b.dir} is damaged (hash mismatch); not updating. Nothing changed.`);
  const exeOrig = fs.readFileSync(bExe), integ = exeIntegrity(exeOrig), header = readHeader(bAsar);
  const fuses = exeFuses(exeOrig);
  if (fuses[4] !== '1' || fuses[5] !== '1') refuse(`exe fuses changed since the investigation (${fuses}); stopping`);
  if (integ.hash !== header.hash) refuse(`backup ${b.dir}: its archive does not match its exe`);
  log(`update: building the new mod from the original files in ${b.dir} (checked by SHA-256); the game is not touched until the swap`);
  try {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
    const orig = path.join(work, 'orig'), source = path.join(orig, 'app.asar');
    fs.mkdirSync(orig, { recursive: true });
    try { fs.linkSync(bAsar, source); } catch { copyFileSynced(bAsar, source); } // read only; a link saves copying the archive
    if (fs.existsSync(p.unpacked)) fs.cpSync(p.unpacked, `${source}.unpacked`, { recursive: true }); // the mod never changes these
    return await applyFromBackup({ game, p, source, config, header, exeOrig, integ, b, work: path.join(work, 'build') });
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

export async function verify({ game, quiet = false, expect = null }) {
  const p = paths(game);
  const header = readHeader(p.asar);
  const exeBuf = fs.readFileSync(p.exe);
  if (exeIntegrity(exeBuf).hash !== header.hash) refuse('verify: the exe hash does not match the archive header');
  const files = verifyArchiveIntegrity(p.asar, p.unpacked);
  if (!archiveHasMod(p.asar)) refuse('verify: the mod is not in the archive');
  const hdr = readHeader(p.asar);
  const mains = [...walkHeader(hdr.json)].filter(([f]) => /^dist\/assets\/[^/]+\.js$/.test(f)).map(([f]) => f)
    .filter(f => readArchiveFile(p.asar, f, hdr).toString('utf8').includes('__wlfModOrigPrepareNextMatchParts'));
  if (mains.length !== 1) refuse(`verify: expected the hook in exactly one script, found ${mains.length}`);
  const main = readArchiveFile(p.asar, mains[0], hdr).toString('utf8');
  if (countOf(main, STORE_CODE) !== 1) refuse('verify: store exposure missing');
  if (countOf(main, HOOK_CODE) !== 1) refuse('verify: the pre-match hook is not this build\'s');
  if (countOf(main, ADVANCE_CODE) !== 1) refuse('verify: the calendar advance trigger is not this build\'s');
  if (countOf(main, SETTLE_CODE) !== 1) refuse('verify: the career load trigger is not this build\'s');
  if (countOf(main, AFTER_MATCH_CODE) !== 1) refuse('verify: the after-match step is not this build\'s');
  const panel = readArchiveFile(p.asar, 'dist/assets/wlf-mod.js', hdr);
  if (!panelOff(panel).injury && countOf(main, '__wlfModInjury=') !== 1) refuse('verify: the injury line is missing');
  if (!panel || !panel.toString('utf8').includes('installPreMatch(globalThis')) refuse('verify: the panel does not register the pre-match bless');
  const build = installedBuild(p.asar, hdr);
  if (compareBuild(build) !== 'same') refuse(`verify: the mod in the game is ${describeBuild(build)}${build ? ` (${build.code})` : ''}, not this one (version ${modBuild().version}, ${modBuild().code})`);
  if (expect) {
    if (await sha256File(p.asar) !== expect.asarSha || sha256(exeBuf) !== expect.exeSha) refuse('verify: installed files are not the ones staged');
  }
  if (!quiet) log(`verify: OK. exe hash matches header ${header.hash}; ${files} files pass integrity; hook in ${mains[0]}; panel present; mod version ${build.version} (${build.code}).`);
  return { files, main: mains[0] };
}

async function restoreFromBackup(p, dir, manifest) {
  const bAsar = path.join(dir, 'app.asar'), bExe = path.join(dir, EXE_NAME);
  if (await sha256File(bAsar) !== manifest.original.asar.sha256 || await sha256File(bExe) !== manifest.original.exe.sha256) refuse(`backup ${dir} is damaged (hash mismatch); not restoring. Use Steam "Verify integrity of game files".`);
  const tmpAsar = `${p.asar}.wlfmod-tmp`, tmpExe = `${p.exe}.wlfmod-tmp`;
  for (const t of [tmpAsar, tmpExe]) removeRetrying(t);
  const was = progress.installing;
  try {
    copyFileSynced(bAsar, tmpAsar); copyFileSynced(bExe, tmpExe);
    keepMode(p.asar, tmpAsar); keepMode(p.exe, tmpExe);
    if (await sha256File(tmpAsar) !== manifest.original.asar.sha256 || await sha256File(tmpExe) !== manifest.original.exe.sha256) refuse('restore staging hash mismatch');
    assertGameNotRunning();
    progress.installing = true;
    renameRetrying(tmpAsar, p.asar);
    renameRetrying(tmpExe, p.exe);
  } finally {
    progress.installing = was;
    for (const t of [tmpAsar, tmpExe]) removeRetrying(t);
  }
  if (await sha256File(p.asar) !== manifest.original.asar.sha256 || await sha256File(p.exe) !== manifest.original.exe.sha256) refuse('after restore the files do not match the originals');
}

export async function revert({ game, backup }) {
  const p = paths(game);
  assertGameNotRunning();
  const asarSha = await sha256File(p.asar), exeSha = await sha256File(p.exe);
  const all = backupManifests(backup);
  if (all.some(b => b.m.original.asar.sha256 === asarSha && b.m.original.exe.sha256 === exeSha)) { log('revert: the game files are already the originals; nothing to do.'); return { changed: false }; }
  let b = all.find(x => x.m.patched && x.m.patched.asar.sha256 === asarSha && x.m.patched.exe.sha256 === exeSha);
  if (!b) refuse('revert: the installed files match no backup here (the game may have been updated). Nothing changed. Use Steam "Verify integrity of game files" to get the original files.');
  b = await adoptBackup(b, backup);
  await restoreFromBackup(p, b.dir, b.m);
  b.m.patched = null;
  b.m.revertedAt = new Date().toISOString();
  fs.writeFileSync(b.file, JSON.stringify(b.m, null, 2) + '\n');
  log(`REVERTED: app.asar and exe are byte-identical to the backup in ${b.dir}.`);
  return { changed: true };
}

/**
 * Only for a half-finished install or restore by this tool (stopped between swapping the archive and the exe): when the archive and
 * the exe don't match, and each is one this tool recorded for the same backup (original, patched or pending), puts the originals
 * back. Anything else is refused, changing nothing. Removes this tool's own leftover temporary files first.
 */
export async function repair({ game, backup }) {
  const p = paths(game);
  const header = readHeader(p.asar);
  const exeBuf = fs.readFileSync(p.exe);
  if (exeIntegrity(exeBuf).hash === header.hash) return { changed: false };
  assertGameNotRunning();
  for (const t of [`${p.asar}.wlfmod-tmp`, `${p.exe}.wlfmod-tmp`]) removeRetrying(t);
  const asarSha = await sha256File(p.asar), exeSha = sha256(exeBuf);
  const known = (m, part, sha) => [m.original, m.patched, m.pending].some(x => x && x[part] && x[part].sha256 === sha);
  let b = backupManifests(backup).find(x => known(x.m, 'asar', asarSha) && known(x.m, 'exe', exeSha));
  if (!b) refuse('the archive and the exe do not match, and not as a half-finished install by this tool. Nothing changed. Use Steam "Verify integrity of game files".');
  b = await adoptBackup(b, backup);
  await restoreFromBackup(p, b.dir, b.m);
  b.m.patched = null;
  delete b.m.pending;
  b.m.repairedAt = new Date().toISOString();
  fs.writeFileSync(b.file, JSON.stringify(b.m, null, 2) + '\n');
  log(`REPAIRED: put back the originals from ${b.dir}.`);
  return { changed: true, dir: b.dir };
}

// ---------------------------------------------------------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { cmd: argv[0], game: DEFAULT_GAME, backup: path.join(PROJECT, 'backup'), config: path.join(PROJECT, 'wlf-mod.config.json'), work: path.join(PROJECT, '.work', 'apply') };
  for (let i = 1; i < argv.length; i++) {
    const k = argv[i];
    if (!['--game', '--backup', '--config', '--work'].includes(k) || argv[i + 1] === undefined) refuse(`unknown or incomplete option ${k}`);
    args[k.slice(2)] = path.resolve(argv[++i]);
  }
  return args;
}

export async function cli(argv) {
  const args = parseArgs(argv);
  const cmds = { status, update, backup: async a => { assertGameNotRunning(); const b = await makeBackup(a.game, a.backup); log(`backup ${b.reused ? 're-checked' : 'made and checked'}: ${b.dir}`); }, apply, revert, verify,
    repair: async a => { const r = await repair(a); if (!r.changed) log('repair: the archive and the exe match; nothing to do.'); } };
  if (cmds[args.cmd] && !args.game) refuse('no game folder: pass --game DIR, or set WLF_MOD_GAME_DIR, or put {"gameDir": "..."} in local.json');
  if (!cmds[args.cmd]) { log('usage: node tools/patch.mjs status|backup|apply|update|revert|verify|repair [--game DIR] [--backup DIR] [--config FILE]'); process.exit(2); }
  await cmds[args.cmd](args);
}

