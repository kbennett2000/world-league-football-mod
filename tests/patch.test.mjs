// The patch transforms against a stub of the game's store class, and the fail-closed checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as P from '../tools/patch.mjs';

// A stub with the same shape as the game's store: the anchors are written exactly as they appear in the game's main script.
const STUB = '(class S{static state=null;static match=null;static calls=[];static muted=[];static notices=0;static notifyMuted=!1;'
  + 'static notify(){if(!this.notifyMuted)this.notices++}'
  + 'static liveEdit(a){this.calls.push(a);this.muted.push(this.notifyMuted);if(this.throws||this.throwOn&&(a.deed===this.throwOn||a.id===this.throwOn))throw new TypeError("Cannot set properties of undefined (setting \'values\')");'
  + 'if(this.state&&this.state.pendingMatch)return{success:!1,key:"ledit.block.match"};const k=this.refuse&&this.refuse[a.deed];if(k)return{success:!1,key:k};this.notify();return{success:!0}}'
  + 'static liveEditStatus(){return{block:this.block||null}}static nextUserMatch(){return this.match}static*advance(){yield 1;yield 2}'
  + 'static liveOn=!1;static liveScreenHeld=!1;static saveBlocked=!1;static placeholder=!1;static date="2030-03-27";static currentDate(){return this.date}'
  + 'static*advanceCalendarToParts(a,t=!1,o=!1){if(!this.state||a<this.date)return;yield"day";if(this.inner){const i=this.inner;this.inner=null;yield*this.advanceCalendarToParts(i)}this.date=a}'
  + 'static advanceCalendarTo(a,t=!1){const g=this.advanceCalendarToParts(a,t);for(;!g.next().done;);}'
  + 'static async settleGuarded(){this.settled=(this.settled|0)+1}'
  + 'static*prepareNextMatchParts(){if(!this.state)return!1;const m=this.nextUserMatch();if(m&&m.date&&m.date>this.date)yield*this.advanceCalendarToParts(m.date,!0);yield*this.advance();return!0}'
  + 'static prepareNextMatch(){const a=this.prepareNextMatchParts();let t=a.next();for(;!t.done;)t=a.next();return t.value}'
  // adoptLiveResult as the game's: true only for the user's own next match, not yet played (it then writes the result's letters)
  + 'static adoptLiveResult(a,t,o){if(!this.state)return!1;const n=this.nextUserMatch();if(!n||n.id!==a||n.played)return!1;if(this.adoptThrows)throw new Error("adopt failed");'
  + 'n.played=!0;for(const l of this.newLetters||[])this.state.inboxMessages.unshift(l);return!0}'
  // the inbox actions as the game's (markInboxMessagesRead: read = true for those ids, then a light save and a refresh)
  + 'static slicing=!1;static sharedClock=!1;static saves=0;static saveLightAndNotify(){this.saves++;this.notify()}'
  + 'static markInboxMessagesRead(a){if(!this.state?.inboxMessages)return;const t=new Set(a);let o=!1;for(const n of this.state.inboxMessages)t.has(n.id)&&!n.read&&(n.read=!0,o=!0);o&&this.saveLightAndNotify()}'
  + 'static markAllInboxMessagesRead(){!this.state||!this.state.inboxMessages||(this.state.inboxMessages.forEach(m=>m.read=!0),this.saveLightAndNotify())}'
  + 'static peekPreWalkStop(){return this.preWalk}'
  // the injury list, the longest time out, the translator and the injure check, shaped as in the game (top level there; a static block here)
  + 'static{const K=["hamstring","knee","concussion"],M=210,L="en",C=t=>null;function w(e,a,t=L){const o=C(t),n=t==="tr"?1:0;return{"health.kind.hamstring":"Hamstring injury","health.kind.knee":"Knee injury"}[e]??e}'
  + 'function inj(e,a,t){return K.includes(a.injury)?Y(a.days,[1,M])?1:2:3}function Y(v,[a,b]){return Number.isInteger(v)&&v>=a&&v<=b}}})';

const load = () => { delete globalThis.__wlfModStore; delete globalThis.__wlfModPreMatch; delete globalThis.__wlfModSquadFirst; delete globalThis.__wlfModAfterMatch; delete globalThis.__wlfModInjury; return new Function(`return ${P.patchMain(STUB)}`)(); };

test('store is exposed to the panel', () => {
  const S = load();
  assert.equal(globalThis.__wlfModStore, S);
});

test('pre-match hook: four squad deeds for your club when a match is prepared', () => {
  const S = load();
  S.state = { userTeamId: 'u1' };
  S.match = { id: 'f1', played: false };
  const gen = S.prepareNextMatchParts();
  const yields = [];
  let step = gen.next();
  while (!step.done) { yields.push(step.value); step = gen.next(); }
  assert.deepEqual(yields, [1, 2], "the game's own preparation steps still run");
  assert.equal(step.value, true);
  assert.deepEqual(S.calls, ['heal', 'bans', 'energy', 'morale'].map(deed => ({ kind: 'club.squad', id: 'u1', deed })));
  assert.deepEqual(S.muted, [true, true, true, true], 'screens are not refreshed after every edit');
  assert.equal(S.notifyMuted, false, 'the mute is lifted afterwards');
  assert.equal(S.notices, 1, 'one refresh at the end');
});

test('pre-match hook: the pre-match bless runs after heal, bans, energy and morale, inside the same muted step', () => {
  const S = load();
  S.state = { userTeamId: 'u1' };
  S.match = { id: 'f1', played: false };
  const seen = [];
  globalThis.__wlfModPreMatch = (store, match) => { seen.push({ store, match, deeds: S.calls.length, muted: S.notifyMuted }); store.liveEdit({ kind: 'player.set', id: 'x' }); return 1; };
  try { assert.equal(S.prepareNextMatch(), true); } finally { delete globalThis.__wlfModPreMatch; }
  assert.equal(seen.length, 1);
  assert.equal(seen[0].store, S);
  assert.equal(seen[0].match, S.match);
  assert.equal(seen[0].deeds, 4, 'after the four deeds');
  assert.equal(seen[0].muted, true);
  assert.deepEqual(S.calls.map(c => c.deed ?? c.kind), ['heal', 'bans', 'energy', 'morale', 'player.set']);
  assert.equal(S.notices, 1);
  assert.equal(S.notifyMuted, false);
});

test('pre-match hook: the squad steps (stay young) run first, before heal, inside the same muted step; their text joins the line; an error in them never stops the rest', () => {
  const S = load();
  S.state = { userTeamId: 'u1' };
  S.match = { id: 'f1', played: false };
  const seen = [];
  globalThis.__wlfModSquadFirst = (store, match) => { seen.push({ store, match, deeds: S.calls.length, muted: S.notifyMuted }); store.liveEdit({ kind: 'player.set', id: 'old', age: 25 }); return { changed: 1, text: 'stay young 1' }; };
  let lines;
  try { lines = captureLog(() => assert.equal(S.prepareNextMatch(), true)); } finally { delete globalThis.__wlfModSquadFirst; }
  assert.equal(seen.length, 1); assert.equal(seen[0].store, S); assert.equal(seen[0].match, S.match);
  assert.equal(seen[0].deeds, 0, 'before heal'); assert.equal(seen[0].muted, true);
  assert.deepEqual(S.calls.map(c => c.deed ?? c.kind), ['player.set', 'heal', 'bans', 'energy', 'morale']);
  assert.equal(S.notices, 1);
  const t1 = lines.map(l => l.text).join('\n');
  assert.ok(t1.includes('f1: stay young 1, heal ok, bans ok, energy ok, morale ok'), t1);
  const S2 = load();
  S2.state = { userTeamId: 'u1' };
  S2.match = { id: 'f1', played: false };
  globalThis.__wlfModSquadFirst = () => { throw new Error('squad steps failed'); };
  try { lines = captureLog(() => assert.equal(S2.prepareNextMatch(), true)); } finally { delete globalThis.__wlfModSquadFirst; }
  assert.deepEqual(S2.calls.map(c => c.deed), ['heal', 'bans', 'energy', 'morale'], 'heal, bans, energy and morale still run');
  assert.match(lines.map(l => l.text).join('\n'), /squad steps error Error: squad steps failed/);
  assert.equal(S2.notifyMuted, false);
});

test('pre-match hook + the real pre-match bless (src/wlf-mod.js): squad blessed, no names, second time nothing', async () => {
  globalThis.__WLF_MOD_TEST__ = true;
  const mod = await import('../src/wlf-mod.js');
  const S = load();
  const prof = () => ({ version: 2, source: 'wlf', rating: 60, values: Object.fromEntries(mod.ABILITIES.map(k => [k, 60])), components: {} });
  S.state = { userTeamId: 'u1', playersMap: { u1: [{ id: 'a', name: 'A One', lastName: 'One', rating: 60, abilityProfile: prof() }, { id: 'b', name: 'B Two', lastName: 'Two', rating: 50 }], o: [{ id: 'z', name: 'Other', rating: 40 }] } };
  S.match = { id: 'f1', played: false };
  const edit = S.liveEdit;
  S.liveEdit = function (a) { // apply like the game's editor does
    const r = edit.call(this, a);
    if (a.kind === 'player.set') {
      const p = this.state.playersMap.u1.find(x => x.id === a.id);
      for (const k of ['rating', 'potential', 'weakFoot', 'reputation']) if (k in a) p[k] = a[k];
      p.formScore = a.form;
      if (a.abilities) p.abilityProfile = { ...p.abilityProfile, values: { ...p.abilityProfile.values, ...a.abilities }, components: { ...a.components } };
    }
    return r;
  };
  mod.installPreMatch(globalThis, mod.BUILT_IN_CONFIG, null);
  try {
    S.prepareNextMatch();
    const sets = S.calls.filter(c => c.kind === 'player.set');
    assert.deepEqual(sets.map(c => c.id), ['a', 'b'], 'your first team only');
    for (const c of sets) for (const k of ['name', 'lastName', 'firstName']) assert.equal(k in c, false);
    assert.equal('abilities' in sets[1], false, 'rating only where abilities cannot be edited');
    assert.equal(S.state.playersMap.u1[0].name, 'A One');
    assert.equal(S.notices, 1);
    S.calls.length = 0;
    S.prepareNextMatch();
    assert.deepEqual(S.calls.map(c => c.deed ?? c.kind), ['heal', 'bans', 'energy', 'morale'], 'already blessed: no player.set sent');
    S.calls.length = 0;
    S.state.pendingMatch = { fixtureId: 'f1' };
    S.state.playersMap.u1[0].rating = 70;
    S.prepareNextMatch();
    assert.equal(S.calls.length, 0, 'resuming a match: nothing at all');
  } finally { delete globalThis.__wlfModPreMatch; }
});

test('pre-match hook: skipped when it must not run', () => {
  const S = load();
  assert.equal(S.prepareNextMatch(), false, 'no career');
  S.state = { userTeamId: 'u1', pendingMatch: { fixtureId: 'f1' } };
  S.match = { id: 'f1', played: false };
  assert.equal(S.prepareNextMatch(), true);
  assert.equal(S.calls.length, 0, 'resuming an interrupted match');
  let blessCalls = 0;
  globalThis.__wlfModPreMatch = () => { blessCalls++; return 0; };
  S.state = { userTeamId: 'u1' };
  S.match = { id: 'f1', played: true };
  S.prepareNextMatch();
  S.match = null;
  S.prepareNextMatch();
  S.state = { userTeamId: null };
  S.match = { id: 'f2', played: false };
  S.prepareNextMatch();
  assert.equal(S.calls.length, 0, 'played match, no match, no club');
  delete globalThis.__wlfModPreMatch;
  assert.equal(blessCalls, 0, 'the pre-match bless is not called either');
  assert.equal(S.notices, 0, 'and nothing is refreshed');
});

test('pre-match hook: an error in the mod never breaks the match', () => {
  const S = load();
  S.state = { userTeamId: 'u1' };
  S.match = { id: 'f1', played: false };
  S.throws = true;
  captureLog(() => assert.equal(S.prepareNextMatch(), true));
  assert.equal(S.notifyMuted, false, 'the mute is lifted even after an error');
  S.throws = false;
  globalThis.__wlfModPreMatch = () => { throw new Error('bless failed'); };
  try { captureLog(() => assert.equal(S.prepareNextMatch(), true)); } finally { delete globalThis.__wlfModPreMatch; }
  assert.equal(S.notifyMuted, false);
  assert.ok(S.notices >= 1, 'the deeds that worked are still shown');
});

// The hook as shipped in the previous build (installed 09:57): every step inside one try.
const PREVIOUS_HOOK = 'static*prepareNextMatchParts(){const r=yield*this.__wlfModOrigPrepareNextMatchParts();if(r)this.__wlfModBeforeMatch();return r}'
  + 'static __wlfModBeforeMatch(){const q=this.notifyMuted;let n=0;try{const s=this.state,m=this.nextUserMatch();if(!s||!s.userTeamId||!m||m.played||(s.pendingMatch&&s.pendingMatch.fixtureId===m.id))return;'
  + 'this.notifyMuted=!0;for(const d of["heal","bans","energy","morale"])this.liveEdit({kind:"club.squad",id:s.userTeamId,deed:d})?.success&&n++;'
  + 'const b=globalThis.__wlfModPreMatch;if(typeof b=="function")n+=b(this,m)|0}catch(e){console.warn("[wlf-mod] beforeMatch",e)}'
  + 'finally{this.notifyMuted=q;if(n)try{this.notify()}catch(e){console.warn("[wlf-mod] notify",e)}}}'
  + 'static*__wlfModOrigPrepareNextMatchParts(){';
const loadPrevious = () => new Function(`return ${STUB.replace(P.HOOK_ANCHOR, PREVIOUS_HOOK)}`)();

/** Runs fn with console.info and console.warn captured. Returns [{level, text}]. */
function captureLog(fn) {
  const out = [], info = console.info, warn = console.warn;
  console.info = (...a) => out.push({ level: 'info', text: a.join(' ') });
  console.warn = (...a) => out.push({ level: 'warn', text: a.join(' ') });
  try { fn(); } finally { console.info = info; console.warn = warn; }
  return out;
}

test('REPRO (previous build): one step that throws stops every later step, on this match and every later one', () => {
  const S = loadPrevious();
  S.state = { userTeamId: 'u1' };
  S.match = { id: 'f1', played: false };
  let blessed = 0;
  globalThis.__wlfModPreMatch = () => { blessed++; return 0; };
  S.throwOn = 'heal';
  try {
    for (let i = 0; i < 3; i++) captureLog(() => S.prepareNextMatch());
  } finally { delete globalThis.__wlfModPreMatch; }
  assert.deepEqual(S.calls.map(c => c.deed), ['heal', 'heal', 'heal'], 'bans, energy and morale never sent');
  assert.equal(blessed, 0, 'the bless never ran');
});

test('REGRESSION: each pre-match step is independent; a throwing step never stops the others, on any match', () => {
  for (const bad of ['heal', 'bans', 'energy', 'morale']) {
    const S = load();
    S.state = { userTeamId: 'u1' };
    S.match = { id: 'f1', played: false };
    let blessed = 0;
    globalThis.__wlfModPreMatch = () => { blessed++; return 2; };
    S.throwOn = bad;
    let log;
    try {
      log = captureLog(() => { for (let i = 0; i < 3; i++) assert.equal(S.prepareNextMatch(), true); });
    } finally { delete globalThis.__wlfModPreMatch; }
    assert.deepEqual(S.calls.map(c => c.deed), Array(3).fill(['heal', 'bans', 'energy', 'morale']).flat(), `${bad} throws: all four sent every match`);
    assert.equal(blessed, 3, `${bad} throws: bless still runs every match`);
    assert.equal(S.notifyMuted, false);
    assert.equal(S.notices, 3, 'the steps that worked are shown, once per match');
    assert.equal(log.length, 3, 'one line per run');
    for (const l of log) {
      assert.equal(l.level, 'warn', 'a run with an error is a warning');
      assert.match(l.text, new RegExp(`^\\[wlf-mod\\] pre-match \\[setup\\] f1: .*${bad} error TypeError: Cannot set properties of undefined`));
      for (const ok of ['heal', 'bans', 'energy', 'morale'].filter(d => d !== bad)) assert.match(l.text, new RegExp(`${ok} ok`));
      assert.match(l.text, /bless 2 changed$/);
    }
  }
});

test('REGRESSION: a throwing bless never stops the deeds; the deeds run first and are logged', () => {
  const S = load();
  S.state = { userTeamId: 'u1' };
  S.match = { id: 'f1', played: false };
  globalThis.__wlfModPreMatch = () => { throw new Error('bless failed'); };
  let log;
  try { log = captureLog(() => { S.prepareNextMatch(); S.prepareNextMatch(); }); } finally { delete globalThis.__wlfModPreMatch; }
  assert.equal(S.calls.length, 8, 'four deeds on both matches');
  assert.equal(S.notices, 2);
  assert.match(log[1].text, /heal ok, bans ok, energy ok, morale ok, bless error Error: bless failed/);
  assert.equal(log[1].level, 'warn');
});

test('pre-match log: every step result, refusals told apart from "nothing to change", skips say why', () => {
  const S = load();
  S.state = { userTeamId: 'u1' };
  S.match = { id: 'f1', played: false };
  S.refuse = { heal: 'ledit.club.error.squad.heal', bans: 'ledit.club.error.squad.bans', energy: 'ledit.error.value' };
  let log = captureLog(() => S.prepareNextMatch());
  assert.deepEqual(log, [{ level: 'warn', text: '[wlf-mod] pre-match [setup] f1: heal nothing to change, bans nothing to change, energy refused (ledit.error.value), morale ok, bless not loaded' }]);
  S.refuse = null;
  S.calls.length = 0;
  for (const [setup, text, level] of [
    [() => { S.state.pendingMatch = { fixtureId: 'old' }; }, '[setup] f1: skipped, match old is pending', 'info'],
    [() => { S.state.pendingMatch = { fixtureId: 'f1' }; }, '[setup] f1: skipped, resuming it', 'info'],
    [() => { S.liveOn = true; }, '[setup] f1: skipped, a live match is on', 'info'],
    [() => { S.liveScreenHeld = true; }, '[setup] f1: skipped, a live match is on', 'info'],
    [() => { S.saveBlocked = true; }, '[setup] f1: skipped, saving is blocked', 'warn'],
    [() => { S.block = 'ledit.block.shared'; }, '[setup] f1: skipped, editor blocked (ledit.block.shared)', 'warn'],
    [() => { S.match = { id: 'f1', played: true }; }, '[setup] skipped, no match to play', 'info'],
  ]) {
    S.match = { id: 'f1', played: false }; delete S.state.pendingMatch; S.liveOn = S.liveScreenHeld = S.saveBlocked = false; S.block = null;
    setup();
    log = captureLog(() => S.prepareNextMatch());
    assert.deepEqual(log, [{ level, text: `[wlf-mod] pre-match ${text}` }]);
  }
  assert.equal(S.calls.length, 0, 'nothing sent in any of those cases');
  S.match = { id: 'f1', played: false }; S.block = null;
  let asked = 0; // the game's own preparation asks first; the mod's lookup then fails
  S.nextUserMatch = () => { if (++asked > 1) throw new Error('calendar'); return S.match; };
  log = captureLog(() => assert.equal(S.prepareNextMatch(), true));
  assert.equal(log[0].level, 'warn');
  assert.match(log[0].text, /^\[wlf-mod\] pre-match \[setup\] error Error: calendar/);
});

// ---------------------------------------------------------------------------------------------------------------------------
// Match-day triggers. A squad the deeds really change, the way the game's club.squad deeds do (OHn): a deed with nothing to
// change is refused with ledit.club.error.squad.<deed>.

// The build installed at 10:47: independent steps, but only run at match setup.
const BUILD_1047_HOOK = 'static*prepareNextMatchParts(){const r=yield*this.__wlfModOrigPrepareNextMatchParts();if(r)this.__wlfModBeforeMatch();return r}'
  + 'static __wlfModErr(e){try{return"error "+(e&&e.stack?String(e.stack).split("\\n").slice(0,4).map(l=>l.trim()).join(" <- "):String(e)).slice(0,500)}catch{return"error"}}'
  + 'static __wlfModLog(t,w){try{(w?console.warn:console.info)("[wlf-mod] pre-match "+t)}catch{}}'
  + 'static __wlfModBeforeMatch(){let s,m;try{s=this.state;m=s&&s.userTeamId?this.nextUserMatch():void 0}catch(e){return this.__wlfModLog("next match: "+this.__wlfModErr(e),1)}'
  + 'if(!s||!s.userTeamId||!m)return this.__wlfModLog("skipped: no match for your club");if(m.played)return this.__wlfModLog(m.id+": skipped, already played");'
  + 'if(s.pendingMatch&&s.pendingMatch.fixtureId===m.id)return this.__wlfModLog(m.id+": skipped, resuming it");'
  + 'const q=this.notifyMuted,o=[];let n=0,w=0;this.notifyMuted=!0;try{for(const d of["heal","bans","energy","morale"]){let x;'
  + 'try{const a=this.liveEdit({kind:"club.squad",id:s.userTeamId,deed:d}),k=String(a&&a.key||"no result");'
  + 'if(a&&a.success){n++;x="ok"}else if(k==="ledit.club.error.squad."+d)x="nothing to change";else{w=1;x="refused ("+k+")"}}catch(e){w=1;x=this.__wlfModErr(e)}o.push(d+" "+x)}'
  + 'try{const b=globalThis.__wlfModPreMatch;if(typeof b=="function"){const c=b(this,m)|0;n+=c;o.push("bless "+c+" changed")}else o.push("bless not loaded")}catch(e){w=1;o.push("bless "+this.__wlfModErr(e))}'
  + '}finally{this.notifyMuted=q;if(n)try{this.notify()}catch(e){w=1;o.push("refresh "+this.__wlfModErr(e))}'
  + 'this.__wlfModLog(m.id+(s.pendingMatch?" (another match pending: "+s.pendingMatch.fixtureId+")":"")+": "+o.join(", "),w)}}'
  + 'static*__wlfModOrigPrepareNextMatchParts(){';

/** A store on 2030-03-27 with one injured, banned, tired, unhappy player, and the next match on 2030-03-31. */
function matchDayStore(S) {
  const hurt = () => ({ id: 'p1', injury: { type: 'knee' }, injuredWeeks: 2, suspendedMatches: 1, energy: 71, morale: 40 });
  S.state = { userTeamId: 'u1', playersMap: { u1: [hurt(), { id: 'p2', energy: 100, morale: 100 }] } };
  S.date = '2030-03-27';
  S.match = { id: 'fx_league_r2_m4', date: '2030-03-31', played: false };
  const record = S.liveEdit;
  S.liveEdit = function (a) {
    const r = record.call(this, a);
    if (!r.success || a.kind !== 'club.squad') return r;
    let n = 0;
    for (const p of this.state.playersMap[a.id]) {
      if (a.deed === 'heal' && (p.injury || p.injuredWeeks)) { delete p.injury; p.injuredWeeks = 0; n++; }
      if (a.deed === 'bans' && p.suspendedMatches) { p.suspendedMatches = 0; n++; }
      if (a.deed === 'energy' && (p.energy ?? 100) < 100) { p.energy = 100; n++; }
      if (a.deed === 'morale' && (p.morale ?? 100) < 100) { p.morale = 100; n++; }
    }
    return n ? r : { success: false, key: `ledit.club.error.squad.${a.deed}` };
  };
  return S.state.playersMap.u1[0];
}
const walkTo = (S, until) => { while (S.date < until) { const [y, m, d] = S.date.split('-').map(Number); S.advanceCalendarTo(new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10), true); } };
const fresh = p => !p.injury && !p.injuredWeeks && !p.suspendedMatches && p.energy === 100 && p.morale === 100;

test('REPRO (10:47 build): a Continue walk that lands on match day leaves the squad injured and tired until match setup', () => {
  const S = new Function(`return ${STUB.replace(P.HOOK_ANCHOR, BUILD_1047_HOOK)}`)();
  const p = matchDayStore(S);
  const log = captureLog(() => walkTo(S, '2030-03-31'));
  assert.equal(S.date, '2030-03-31', 'on match day');
  assert.equal(S.calls.length, 0, 'no reset sent');
  assert.equal(log.length, 0, 'and no [wlf-mod] line: what the log showed after "[wlf] days: 4 from 2030-03-27"');
  assert.equal(p.injuredWeeks, 2);
  assert.equal(p.energy, 71);
  captureLog(() => S.prepareNextMatch());
  assert.ok(fresh(p), 'only entering the match did it');
});

test('TRIGGER advance: a walk landing on match day resets the squad at once, with one [advance] line and no lines on other days', () => {
  const S = load();
  const p = matchDayStore(S);
  let blessed = 0;
  globalThis.__wlfModPreMatch = () => { blessed++; return 0; };
  let log;
  try { log = captureLog(() => walkTo(S, '2030-03-31')); } finally { delete globalThis.__wlfModPreMatch; }
  assert.ok(fresh(p), 'healed, unbanned, full energy and morale on the match-day squad screen');
  assert.equal(blessed, 1, 'the pre-match bless runs too');
  assert.deepEqual(log, [{ level: 'info', text: '[wlf-mod] pre-match [advance] fx_league_r2_m4: heal ok, bans ok, energy ok, morale ok, bless 0 changed' }]);
  assert.equal(S.notices, 1);
  assert.equal(S.notifyMuted, false);
});

test('TRIGGER advance: one jump straight to match day, overdue match, nested advances, no date change, and inside match setup', () => {
  let S = load();
  let p = matchDayStore(S);
  let log = captureLog(() => S.advanceCalendarTo('2030-03-31', true));
  assert.ok(fresh(p));
  assert.equal(log.length, 1);
  S = load(); p = matchDayStore(S);
  S.match.date = '2030-03-29';
  captureLog(() => S.advanceCalendarTo('2030-03-30'));
  assert.ok(fresh(p), 'a match dated before the new day, still unplayed, counts as due');
  S = load(); p = matchDayStore(S);
  S.inner = '2030-03-30'; // the game advancing again inside an advance: only the outermost one fires
  log = captureLog(() => S.advanceCalendarTo('2030-03-31'));
  assert.equal(log.length, 1);
  assert.equal(S.calls.length, 4);
  S = load(); p = matchDayStore(S);
  S.date = '2030-03-31';
  log = captureLog(() => S.advanceCalendarTo('2030-03-31'));
  assert.equal(log.length, 0, 'no date change: not a landing');
  S = load(); p = matchDayStore(S);
  log = captureLog(() => S.prepareNextMatch()); // match setup advances the calendar to the match date itself
  assert.deepEqual(log.map(l => l.text.split(' ')[2]), ['[setup]'], 'one line, from setup, not a second one from the advance inside it');
  assert.ok(fresh(p));
});

test('TRIGGER advance: never while a match is pending or live, or while the game is still processing matches', () => {
  for (const [why, set, expect] of [
    ['pending', S => { S.state.pendingMatch = { fixtureId: 'fx_league_r2_m4' }; }, 'skipped, resuming it'],
    ['other pending', S => { S.state.pendingMatch = { fixtureId: 'cup_x' }; }, 'skipped, match cup_x is pending'],
    ['live', S => { S.liveOn = true; }, 'skipped, a live match is on'],
    ['processing', S => { S.notifyMuted = true; }, 'skipped, the game is still processing matches'],
  ]) {
    const S = load();
    const p = matchDayStore(S);
    set(S);
    const log = captureLog(() => S.advanceCalendarTo('2030-03-31'));
    assert.equal(S.calls.length, 0, why);
    assert.equal(p.energy, 71, why);
    assert.deepEqual(log.map(l => l.text), [`[wlf-mod] pre-match [advance] fx_league_r2_m4: ${expect}`], why);
  }
});

test('TRIGGER load: a career loaded or continued on match day is reset after the game settles it; on other days it only says so', async () => {
  let S = load();
  let p = matchDayStore(S);
  S.date = '2030-03-31';
  let log = [];
  const info = console.info, warn = console.warn;
  console.info = console.warn = (...a) => log.push(a.join(' '));
  try {
    await S.settleGuarded();
    assert.equal(S.settled, 1, "the game's own settle step still runs, first");
    assert.ok(fresh(p));
    assert.deepEqual(log, ['[wlf-mod] pre-match [load] fx_league_r2_m4: heal ok, bans ok, energy ok, morale ok, bless not loaded']);
    S = load(); p = matchDayStore(S); log = [];
    await S.settleGuarded();
    assert.equal(S.calls.length, 0);
    assert.deepEqual(log, ['[wlf-mod] pre-match [load] not a match day (next fx_league_r2_m4 on 2030-03-31)']);
    S = load(); p = matchDayStore(S); S.date = '2030-03-31'; S.state.pendingMatch = { fixtureId: 'fx_league_r2_m4' }; log = [];
    await S.settleGuarded();
    assert.equal(S.calls.length, 0, 'a match left pending (it will be resumed) is never touched');
    assert.deepEqual(log, ['[wlf-mod] pre-match [load] fx_league_r2_m4: skipped, resuming it']);
    S = load(); S.placeholder = true; S.state = { userTeamId: '' }; log = [];
    await S.settleGuarded();
    assert.deepEqual(log, ['[wlf-mod] pre-match [load] skipped, no club']);
  } finally { console.info = info; console.warn = warn; }
});

test('TRIGGER setup: still runs at match setup, and every trigger is safe to repeat on the same day', async () => {
  const S = load();
  const p = matchDayStore(S);
  const log = [];
  const info = console.info;
  console.info = (...a) => log.push(a.join(' '));
  try {
    S.advanceCalendarTo('2030-03-31', true);
    await S.settleGuarded();
    S.prepareNextMatch();
    S.prepareNextMatch();
  } finally { console.info = info; }
  assert.ok(fresh(p));
  assert.deepEqual(log, [
    '[wlf-mod] pre-match [advance] fx_league_r2_m4: heal ok, bans ok, energy ok, morale ok, bless not loaded',
    '[wlf-mod] pre-match [load] fx_league_r2_m4: heal nothing to change, bans nothing to change, energy nothing to change, morale nothing to change, bless not loaded',
    '[wlf-mod] pre-match [setup] fx_league_r2_m4: heal nothing to change, bans nothing to change, energy nothing to change, morale nothing to change, bless not loaded',
    '[wlf-mod] pre-match [setup] fx_league_r2_m4: heal nothing to change, bans nothing to change, energy nothing to change, morale nothing to change, bless not loaded',
  ]);
  assert.equal(S.notices, 1, 'screens refreshed only when something changed');
});

test('patchMain fails closed: twice, missing anchor, duplicated anchor', () => {
  assert.throws(() => P.patchMain(P.patchMain(STUB)), P.Refusal);
  assert.throws(() => P.patchMain(STUB.replace(P.ADVANCE_ANCHOR, 'static*advanceCalendarToParts(a,t=!1){')), P.Refusal);
  assert.throws(() => P.patchMain(STUB.replace(P.SETTLE_ANCHOR, 'static async settleGuardedX(){')), P.Refusal);
  assert.throws(() => P.patchMain(STUB.replace('prepareNextMatchParts(){', 'prepareNextMatchPartz(){')), P.Refusal);
  assert.throws(() => P.patchMain(STUB.replace('static liveEdit(a){', 'static liveEditX(a){')), P.Refusal);
  assert.throws(() => P.patchMain(STUB + STUB), P.Refusal);
});

test('mainProblems lists every missing anchor', () => {
  const problems = P.mainProblems(STUB);
  assert.ok(problems.some(p => p.startsWith('club money action')));
  assert.ok(problems.some(p => p.startsWith('the 24 abilities')));
  assert.ok(problems.some(p => p.startsWith('money cap')));
  assert.ok(!problems.some(p => p.startsWith('screen refresh')), 'the stub has notify and notifyMuted like the game');
  assert.ok(P.mainProblems(STUB.replace('static notifyMuted=!1;', '')).some(p => p.startsWith('screen refresh mute')));
  assert.ok(!problems.some(p => p.startsWith('pre-match hook anchor')));
  assert.ok(P.mainProblems(P.patchMain(STUB)).includes('the mod is already in this script'));
});

test('team injury: the patch hands the panel the game\'s own list, longest time out and translated names; fails closed', () => {
  load();
  const g = globalThis.__wlfModInjury;
  assert.deepEqual(g.kinds(), ['hamstring', 'knee', 'concussion']);
  assert.equal(g.maxDays(), 210);
  assert.equal(g.label('hamstring'), 'Hamstring injury');
  assert.equal(g.label('concussion'), 'health.kind.concussion', 'a name the translator lacks comes back as its key (the panel then shows "Concussion")');
  const at = P.injuryInsert(STUB);
  assert.equal(at.code, 'globalThis.__wlfModInjury={kinds:()=>K,maxDays:()=>M,label:k=>w("health.kind."+k)};');
  // the list and the limit are read from the check itself, so a renamed list or a new limit follows the game
  assert.match(P.injuryInsert(STUB.replace('M=210', 'M=365').replace('Y(a.days,[1,M])', 'Y(a.days,[1,Q])').replace('M=365', 'Q=365')).code, /maxDays:\(\)=>Q/);
  // missing or changed: team injury is left out by itself (gameOff says why); it is no reason to refuse the install
  for (const broken of [STUB.replace('K.includes(a.injury)', 'K.has(a.injury)'), STUB.replace('function w(e,a,t=L)', 'function w(e,a)'), STUB.replace('function inj(e,a,t)', 'function inj(e,a,t,o)')]) {
    assert.ok(P.gameOff(broken).injury && P.injuryInsert(broken).problem.startsWith('team injury:'));
    assert.ok(!P.mainProblems(broken).some(p => p.startsWith('team injury:')));
    const out = P.patchMain(broken);
    assert.ok(!out.includes('__wlfModInjury=') && out.includes(P.HOOK_CODE));
  }
  const twice = STUB.replace('function Y(', 'function inj2(e,a,t){return K.includes(a.injury)?Y(a.days,[1,M])?1:2:3}function Y(');
  assert.ok(P.gameOff(twice).injury);
  assert.equal(P.injuryInsert(twice).problem, 'team injury: expected exactly 1 player.injure check, found 2');
});

test('patchIndex adds the panel once', () => {
  const html = '<head>\n    <script type="module" crossorigin src="/assets/index-AbC.js"></script>\n</head>';
  const out = P.patchIndex(html);
  assert.equal(out, '<head>\n    <script type="module" crossorigin src="/assets/index-AbC.js"></script>\n    <script type="module" src="/assets/wlf-mod.js"></script>\n</head>');
  assert.throws(() => P.patchIndex(out), P.Refusal);
  assert.throws(() => P.patchIndex('<head></head>'), P.Refusal);
  assert.throws(() => P.patchIndex(html + html), P.Refusal);
});

test('exeIntegrity finds exactly one record', () => {
  const h = 'a'.repeat(64);
  const rec = `[{"file":"resources\\\\app.asar","alg":"SHA256","value":"${h}"}]`;
  const buf = Buffer.from(`xx${rec}yy`, 'latin1');
  const r = P.exeIntegrity(buf);
  assert.equal(r.hash, h);
  assert.equal(buf.toString('latin1', r.offset, r.offset + 64), h);
  assert.throws(() => P.exeIntegrity(Buffer.from(rec + rec, 'latin1')), P.Refusal);
  assert.throws(() => P.exeIntegrity(Buffer.from('nothing', 'latin1')), P.Refusal);
});

test('config validation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlfmod-cfg-'));
  const good = JSON.parse(fs.readFileSync(path.join(P.PROJECT, 'wlf-mod.config.json'), 'utf8'));
  const write = obj => { const f = path.join(dir, `${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify(obj)); return f; };
  try {
    assert.deepEqual(P.loadConfig(write(good)), good);
    for (const bad of [
      { ...good, curseLastName: '' }, { ...good, blessLastName: 'x'.repeat(41) }, { ...good, blessLastName: '42' },
      { ...good, cachingTarget: 2e9 + 1 }, { ...good, cachingTarget: 1.5 }, { ...good, invertAggression: true },
      { ...good, blessAggression: 'yes' }, { ...good, blessAggression: 0 }, { ...good, curseAggression: 100 }, { ...good, curseAggression: 50.5 },
      (({ blessAggression, ...rest }) => rest)(good),
      { ...good, extra: 1 }, { ...good, hotkey: 'M' }, { ...good, preMatchBless: 'yes' }, (({ preMatchBless, ...rest }) => rest)(good),
    ]) assert.throws(() => P.loadConfig(write(bad)), P.Refusal, JSON.stringify(bad));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Match day extras: the two optional wrappers (runEngine, liveMatchSetup), shaped as the game's.
const ENGINE_STUB = 'static engineRuns=[];static runEngine(a,t,o){this.engineRuns.push({fixture:a.id,input:t,user:o});return{score:[0,0]}}'
  + 'static setupInput=null;static liveMatchSetup(){if(!this.state)return null;const a=this.nextUserMatch();return{fixture:a,input:this.setupInput,seed:7}}';
const STUB_X = STUB.replace('static slicing=!1;', ENGINE_STUB + 'static slicing=!1;');
const loadX = (src = STUB_X) => { delete globalThis.__wlfModStore; delete globalThis.__wlfModMatchExtras; return new Function(`return ${P.patchMain(src)}`)(); };

test('match day extras: both hooks go in; the instant result and the match setup hand his match to __wlfModMatchExtras', () => {
  assert.equal(P.matchExtrasProblem(STUB_X), null);
  const patched = P.patchMain(STUB_X);
  assert.ok(patched.includes(P.ENGINE_CODE) && patched.includes(P.SETUP_CODE));
  const S = loadX();
  const calls = [];
  const input = { home: { spirit: 1 }, away: { spirit: 1 } }, changed = { home: { spirit: 4 }, away: { spirit: 1 } };
  globalThis.__wlfModMatchExtras = (store, f, i, how) => { calls.push([store === S, f.id, i === input, how]); return changed; };
  S.runEngine({ id: 'ai_v_ai' }, input, false); // no manager's club: not handed over
  S.runEngine({ id: 'mine' }, input, true);
  assert.deepEqual(calls, [[true, 'mine', true, 'instant']]);
  assert.equal(S.engineRuns[0].input, input, 'other clubs play the game\'s own setup');
  assert.equal(S.engineRuns[1].input, changed, 'his match plays the changed copy');
  S.state = {}; S.match = { id: 'mine' }; S.setupInput = input;
  const r = S.liveMatchSetup();
  assert.equal(r.input, changed);
  assert.deepEqual(calls[1], [true, 'mine', true, 'live']);
  globalThis.__wlfModMatchExtras = () => undefined; // nothing on: the game's own setup
  assert.equal(S.liveMatchSetup().input, input);
  delete globalThis.__wlfModMatchExtras; // panel not loaded
  assert.equal(S.liveMatchSetup().input, input);
  assert.deepEqual(S.runEngine({ id: 'mine' }, input, true), { score: [0, 0] });
});

test('match day extras: an error in the extras is logged and the match plays the game\'s own setup', () => {
  const S = loadX();
  const input = { home: {}, away: {} };
  globalThis.__wlfModMatchExtras = () => { throw new Error('boom'); };
  const warn = console.warn, seen = [];
  console.warn = m => seen.push(m);
  try { S.runEngine({ id: 'mine' }, input, true); } finally { console.warn = warn; }
  assert.equal(S.engineRuns.at(-1).input, input);
  assert.match(seen[0], /^\[wlf-mod\] match day extras: error Error: boom/);
});

test('match day extras are core: a missing or doubled anchor keeps the mod out of the game (patchMain itself leaves them out)', () => {
  for (const broken of [STUB_X.replace('static runEngine(a,t,o){', 'static runEngine(a,t){'), STUB_X.replace('static liveMatchSetup(){', 'static liveMatchSetupX(){'), STUB, STUB_X.replace('static slicing=!1;', 'static liveMatchSetup(){return null}static slicing=!1;')]) {
    assert.match(P.matchExtrasProblem(broken), /^match day extras left out: expected exactly 1 of/);
    const out = P.patchMain(broken);
    assert.ok(!out.includes('__wlfModOrigRunEngine') && !out.includes('__wlfModOrigLiveMatchSetup'));
    assert.ok(out.includes(P.HOOK_CODE) && out.includes(P.AFTER_MATCH_CODE) && out.includes(P.STORE_CODE), 'the rest of the mod is patched as before');
    assert.ok(P.mainProblems(broken).some(p => p.startsWith('match day extras left out: ')), 'the install refuses');
  }
});

test('config: match day extras off by default; strengths checked; an older settings file gets the defaults', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlf-x-'));
  const f = path.join(dir, 'c.json');
  const base = JSON.parse(fs.readFileSync(path.join(P.PROJECT, 'wlf-mod.config.json'), 'utf8'));
  try {
    assert.equal(base.runUpTheScore, 'off'); assert.equal(base.weakenOpponent, 'off'); assert.equal(base.curseOpponent, false);
    const old = { ...base }; for (const k of ['runUpTheScore', 'weakenOpponent', 'curseOpponent', 'runUpStrength', 'weakenStrength']) delete old[k];
    fs.writeFileSync(f, JSON.stringify(old));
    const c = P.loadConfig(f);
    assert.deepEqual([c.runUpTheScore, c.weakenOpponent, c.curseOpponent, c.runUpStrength, c.weakenStrength], ['off', 'off', false, P.DEFAULT_RUN_UP, P.DEFAULT_WEAKEN]);
    for (const bad of [{ runUpTheScore: 'max' }, { weakenOpponent: true }, { curseOpponent: 'yes' }, { runUpStrength: { low: 1.5, medium: 2 } },
      { runUpStrength: { low: 0.5, medium: 2, high: 3 } }, { runUpStrength: { low: 2, medium: 3, high: 25 } }, { weakenStrength: { low: 0.8, medium: 0.6, high: 0 } },
      { weakenStrength: { low: 1.2, medium: 0.6, high: 0.4 } }, { weakenStrength: [0.8, 0.6, 0.4] }]) {
      fs.writeFileSync(f, JSON.stringify({ ...base, ...bad }));
      assert.throws(() => P.loadConfig(f), P.Refusal, JSON.stringify(bad));
    }
    fs.writeFileSync(f, JSON.stringify({ ...base, runUpTheScore: 'high', runUpStrength: { low: 2, medium: 5, high: 10 } }));
    assert.equal(P.loadConfig(f).runUpStrength.high, 10);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Scorebook (FINDINGS 13): the season change wrapper, the game's competition names, and the load and advance calls.
const BOOK_STUB = STUB.replace('static peekPreWalkStop(){', 'static*seasonTurnParts(){if(!this.state)return!1;const a=yield"end";this.sent=a;this.state.fixtures=[];yield"new";if(this.turnThrows)throw new Error("turn failed");this.state.seasonYear++;return!0}'
  + 'static peekState(){return this.state}static peekPreWalkStop(){')
  .replace('function inj(e,a,t){', 'function xl(e,a=S.peekState()?.leagues,t){const o=a?.find(d=>d.id===e);if(o)return Cc(o,t);if(e.startsWith("youth:"))return"Youth";return e.toUpperCase()}function Cc(o){return o.name}function inj(e,a,t){');
const loadBook = () => { delete globalThis.__wlfModCompName; delete globalThis.__wlfModScorebook; return new Function(`return ${P.patchMain(BOOK_STUB)}`)(); };

test('scorebook: the season change tells the book at every step (with the ending season) and once at the end; it passes values, throws and early ends through', () => {
  const S = loadBook(), seen = [];
  globalThis.__wlfModScorebook = (s, phase, year) => seen.push(`${phase}:${year}:${s.state.fixtures.length}`);
  S.state = { seasonYear: 2030, fixtures: [1, 2], leagues: [{ id: 'nat_x', name: 'X League' }] };
  const g = S.seasonTurnParts();
  assert.equal(g.next().value, 'end');
  assert.equal(g.next('hello').value, 'new');
  assert.equal(S.sent, 'hello');
  const end = g.next();
  assert.deepEqual([end.done, end.value, S.state.seasonYear], [true, true, 2031]);
  assert.deepEqual(seen, ['turn:2030:2', 'turn:2030:2', 'turn:2030:0', 'turned:2030:0']);
  assert.equal(globalThis.__wlfModCompName('nat_x'), 'X League');
  assert.equal(globalThis.__wlfModCompName('cup_y'), 'CUP_Y');
  // A throw inside the game's season change still reaches the caller; a caller that stops early closes the game's generator.
  S.turnThrows = true; S.state.fixtures = [1];
  const t = S.seasonTurnParts(); t.next(); t.next();
  assert.throws(() => t.next(), /turn failed/);
  S.turnThrows = false;
  const r = S.seasonTurnParts(); r.next();
  assert.deepEqual(r.return('stop'), { value: 'stop', done: true });
  // A book that throws never stops the season change.
  globalThis.__wlfModScorebook = () => { throw new Error('book broke'); };
  const warn = console.warn; const lines = []; console.warn = x => lines.push(String(x));
  try { const q = S.seasonTurnParts(); let x = q.next(); while (!x.done) x = q.next(); assert.equal(x.value, true); } finally { console.warn = warn; }
  assert.ok(lines.length && lines.every(l => l.includes('[wlf-mod] scorebook: error')));
});

test('scorebook: told after every outermost calendar advance and after a career is loaded', async () => {
  const S = loadBook(), seen = [];
  globalThis.__wlfModScorebook = (s, phase) => seen.push(phase);
  S.state = { userTeamId: 'me', seasonYear: 2030, fixtures: [] };
  S.inner = '2030-03-29';
  S.advanceCalendarTo('2030-03-28');
  assert.deepEqual(seen, ['advance']);
  await S.settleGuarded();
  assert.deepEqual(seen, ['advance', 'load']);
  globalThis.__wlfModScorebook = () => { throw new Error('x'); };
  S.advanceCalendarTo('2030-04-02'); await S.settleGuarded(); // never in the game's way
  assert.equal(S.settled, 2);
});

test('scorebook pieces are optional: without the season change or the competition names both are left out and the rest goes in', () => {
  for (const src of [STUB, BOOK_STUB.replace('static*seasonTurnParts(){', 'static*seasonTurnParts2(){'), BOOK_STUB.replace('function xl(e,a=S.peekState()', 'function xl(e,a=S.peekState2()')]) {
    const out = P.patchMain(src);
    assert.ok(!out.includes('__wlfModOrigSeasonTurnParts') && !out.includes('__wlfModCompName='));
    assert.ok(out.includes('__wlfModOrigSettleGuarded'));
    assert.match(P.scorebookInsert(src).problem, /scorebook season change copy left out/);
  }
  assert.equal(P.scorebookInsert(BOOK_STUB).problem, undefined);
});

// Instant results and Stick to my tactic (FINDINGS 15): the pieces as the game writes them, around the match day extras stub.
const INSTANT_BITS = 'static playMatchWithoutScreen(){return!1}'
  + 'static holidayStep(c,u){this.completeLiveMatch(c.fixture.id,gq(u,c.resume),!1)}'
  + 'static bannedMatchPlayed(a){const t=this.nextUserMatch();const r={},i=null;const s=gq(r,i);if(!s)throw 1;return s}';
const ENGINE_BITS = 'function shots(u,Fe,J){const ct=u[Fe].score-u[1-Fe].score,Ot=ct>=3?Math.pow(.84,ct-2):1;return J*Ot*1}'
  + 'class E{setTactics(a,t,o=!0,n="manager"){return!0}}';
const withInstant = src => `${ENGINE_BITS};const X=${src.replace('static slicing=!1;', () => INSTANT_BITS + 'static slicing=!1;')};function gq(i,r){return i}export{gq as ru,X as S};`;
test('instant results: one store method plays all three no-screen paths, the export the match screen calls goes through it, and the tactic guard goes in; fails closed', () => {
  const src = withInstant(STUB_X), ins = P.instantInsert(src);
  assert.deepEqual([ins.problem, ins.quick, ins.alias], [undefined, 'gq', 'ru']);
  const out = P.patchMain(src);
  for (const want of ['this.completeLiveMatch(c.fixture.id,this.__wlfModQuickRun(u,c.resume),!1)', 'r=this.__wlfModExtras(t,r,"banned");const s=this.__wlfModQuickRun(r,i);',
    P.SHOTS_CODE, P.STICK_CODE, '__wlfModInstantRun as ru', P.instantTopCode('gq') + 'export{', P.quickRunCode('gq') + P.NO_SCREEN_ANCHOR]) assert.ok(out.includes(want), want);
  for (const broken of [src.replace(P.SHOTS_ANCHOR, ',Ot=1;return J*Ot*'), src.replace(P.STICK_ANCHOR, 'setTactics(a,t){'), src.replace('gq as ru', 'gq as ru,gq as rv'), src.replace('gq(u,c.resume)', 'gz(u,c.resume)'), STUB_X]) {
    assert.match(P.instantInsert(broken).problem, /^instant results left out: /);
    const o = P.patchMain(broken);
    assert.ok(!o.includes('__wlfModQuickRun') && !o.includes('wlfStick') && !o.includes('wlfShots'), 'all of it left out together');
    assert.ok(o.includes(P.ENGINE_CODE) && o.includes(P.SETUP_CODE), 'the extras still go in');
  }
});
test('instant results: the holiday\'s quick match is found by its shape, whatever the bundle names its setup and input (January 2027 build)', () => {
  const src = withInstant(STUB_X).replace('static holidayStep(c,u){this.completeLiveMatch(c.fixture.id,gq(u,c.resume),!1)}',
    'static holidayStep(){const l=this.liveMatchSetup("simulate");if(l){const d=l.userSide===0?"home":"away",u={...l.input};this.completeLiveMatch(l.fixture.id,gq(u,l.resume),!1)}}');
  assert.deepEqual([P.instantInsert(src).problem, P.instantInsert(src).quick], [undefined, 'gq']);
  const out = P.patchMain(src);
  assert.ok(out.includes('this.completeLiveMatch(l.fixture.id,this.__wlfModQuickRun(u,l.resume),!1)') && !out.includes('gq(u,l.resume)'));
  for (const broken of [src.replace('gq(u,l.resume)', 'gq(u,c.resume)'), src.replace('completeLiveMatch(l.fixture.id,gq(u,l.resume),!1)', 'completeLiveMatch(l.fixture.id,gq(u,l.resume),!0)'),
    src.replace('static bannedMatchPlayed', 'static holidayStep2(){this.completeLiveMatch(m.fixture.id,gq(v,m.resume),!1)}static bannedMatchPlayed')])
    assert.match(P.instantInsert(broken).problem, /^instant results left out: expected exactly 1 holiday match, found [02]$/);
});
// The December 2026 build (1.4.0-6, header fbf9770509a5): the match setup takes a="watch", the quick engine's shot rate has no
// slowing when far ahead (wlfShots multiplies it), and the names around them are new.
const SETUP_NEW = 'static liveMatchSetup(a="watch"){if(!this.state||a!=="simulate"&&this.banned)return null;return{fixture:this.nextUserMatch(),input:this.setupInput,seed:7,how:a}}';
const ENGINE_BITS_NEW = 'function h4(e,a){const i={...e.home},l={...e.away},c=[{input:i},{input:l}],ca=x=>({pass:0});'
  + 'let _a=[ca(c[0]),ca(c[1])];const je=(ze,va,ga)=>{const Nt=_a[ze],rt=_a[1-ze],kt=va[ze].attack-va[1-ze].defence;return 2*Math.exp(kt)};'
  + 'return{rates:[je(0,[{attack:1,defence:1},{attack:1,defence:1}],[0,0]),je(1,[{attack:1,defence:1},{attack:1,defence:1}],[0,0])]}}'
  + 'class E{setTactics(a,t,o=!0,n="manager"){return!0}}';
const BITS_NEW = INSTANT_BITS.replace('gq(u,c.resume)', 'h4(u,c.resume)').replace('const r={},i=null;const s=gq(r,i);if(!s)throw 1;return s', 'const r={},s=null;const i=h4(r,s);if(!i)throw 1;return i');
const withNew = () => `${ENGINE_BITS_NEW};const X=${STUB_X.replace(/static liveMatchSetup\(\)\{.*?seed:7\}\}/, SETUP_NEW).replace('static slicing=!1;', () => BITS_NEW + 'static slicing=!1;')};export{h4 as y7,X as S};`;
test('the December 2026 build: the match setup keeps its parameter, the shot strength multiplies the new shot rate, the ban plays through the mod', async () => {
  const src = withNew();
  assert.equal(P.matchExtrasProblem(src), null);
  const ins = P.instantInsert(src);
  assert.deepEqual([ins.problem, ins.quick, ins.alias], [undefined, 'h4', 'y7']);
  const out = P.patchMain(src);
  for (const want of ['static __wlfModOrigLiveMatchSetup(a="watch"){', 'return (typeof c[ze].input.wlfShots=="number"?c[ze].input.wlfShots:1)*2*Math.exp(kt)',
    'r=this.__wlfModExtras(t,r,"banned");const i=this.__wlfModQuickRun(r,s);if(!', '__wlfModInstantRun as y7']) assert.ok(out.includes(want), want);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlf-new-'));
  try {
    fs.writeFileSync(path.join(dir, 'm.mjs'), out);
    delete globalThis.__wlfModStore;
    const m = await import(pathToFileURL(path.join(dir, 'm.mjs')).href);
    const S = m.S, seen = [];
    S.state = {}; S.match = { id: 'mine' }; S.setupInput = { home: {}, away: {} };
    globalThis.__wlfModMatchExtras = (store, f, i, how) => { seen.push(how); return { home: { wlfShots: 12 }, away: { wlfShots: 0.1 } }; };
    assert.equal(S.liveMatchSetup().how, 'watch', 'called with nothing, the game\'s default stands');
    S.banned = true;
    assert.equal(S.liveMatchSetup(), null);
    const r = S.liveMatchSetup('simulate');
    assert.deepEqual([r.how, r.input.home.wlfShots, seen], ['simulate', 12, ['live', 'live']]);
    globalThis.__wlfModInstant = () => null;
    const plain = m.y7({ home: {}, away: {} }), strong = m.y7({ home: { wlfShots: 12 }, away: { wlfShots: 0.1 } });
    assert.deepEqual(plain.rates, [2, 2]);
    assert.deepEqual(strong.rates.map(x => +x.toFixed(6)), [24, 0.2]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); delete globalThis.__wlfModMatchExtras; delete globalThis.__wlfModInstant; }
  for (const broken of [src.replace('kt=va[ze].attack-va[1-ze].defence;return ', 'kt=va[ze].attack;return '), src.replace('let _a=[ca(c[0]),ca(c[1])]', 'let _a=[ca(c[0]),ca(c[0])]'),
    src.replace('static bannedMatchPlayed(', 'static bannedMatch(')]) {
    assert.match(P.instantInsert(broken).problem, /^instant results left out: /);
    const o = P.patchMain(broken);
    assert.ok(!o.includes('__wlfModQuickRun') && !o.includes('wlfShots') && o.includes(P.SETUP_CODE));
  }
});

test('instant results: the store method plays the setup the panel gives, or the game\'s own; an error never stops the match', () => {
  const runs = [];
  const S = new Function('gq', `return (class S{${P.quickRunCode('gq')}})`)((i, r) => (runs.push([i, r]), { score: [1, 0] }));
  const input = { home: {}, away: {} }, changed = { home: { wlfShots: 12 }, away: { wlfShots: 0.05 } };
  delete globalThis.__wlfModInstant;
  S.__wlfModQuickRun(input, 'res');
  const done = [];
  globalThis.__wlfModInstant = (store, i) => (store === S && i === input ? { input: changed, done: (o, ms) => done.push([o.score.join('-'), typeof ms]) } : undefined);
  S.__wlfModQuickRun(input);
  globalThis.__wlfModInstant = () => undefined;
  S.__wlfModQuickRun(input);
  globalThis.__wlfModInstant = () => { throw new Error('boom'); };
  const warn = console.warn, seen = []; console.warn = m => seen.push(m);
  try { S.__wlfModQuickRun(input); } finally { console.warn = warn; delete globalThis.__wlfModInstant; }
  assert.deepEqual(runs.map(([i, r]) => [i === input ? 'own' : i === changed ? 'changed' : '?', r]), [['own', 'res'], ['changed', undefined], ['own', undefined], ['own', undefined]]);
  assert.deepEqual(done, [['1-0', 'number']]);
  assert.match(seen[0], /^\[wlf-mod\] instant result: error Error: boom/);
});
test('stick to my tactic: the engine refuses changes it makes by itself for a marked side; his own changes and the other side\'s go through', () => {
  const E = new Function(`return (class E{constructor(i){this.input=i;this.done=[]}${P.STICK_CODE}this.done.push([a,t.mentality,n]);return!0}})`)();
  const e = new E({ home: { wlfStick: true }, away: {} });
  const r = [e.setTactics(0, { mentality: 'DEFENSIVE' }, !0, 'assistant'), e.setTactics(0, { mentality: 'ATTACKING' }), e.setTactics(1, { mentality: 'DEFENSIVE' }, !0, 'assistant')];
  assert.deepEqual(r, [false, true, true]);
  assert.deepEqual(e.done, [[0, 'ATTACKING', 'manager'], [1, 'DEFENSIVE', 'assistant']]);
  assert.equal(new E({ home: {}, away: {} }).setTactics(0, { mentality: 'DEFENSIVE' }, !0, 'assistant'), true, 'unmarked: as the game');
});
