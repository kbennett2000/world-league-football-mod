// Inbox read after a match: which letters are marked, when, and that nothing else is ever touched.
// The game side is a stub of the store whose adoptLiveResult and inbox actions behave as the game's (docs/developers/FINDINGS.md 10),
// patched by the real patcher, with the real src/wlf-mod.js registered on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/patcher.mjs';

globalThis.__WLF_MOD_TEST__ = true;
const mod = await import('../src/wlf-mod.js');
const CONFIG = mod.BUILT_IN_CONFIG;

const STORE = '(class S{static state=null;static match=null;static date="2030-03-27";static notices=0;static saves=0;static notifyMuted=!1;'
  + 'static liveOn=!1;static liveScreenHeld=!1;static saveBlocked=!1;static placeholder=!1;static slicing=!1;static sharedClock=!1;'
  + 'static notify(){if(!this.notifyMuted)this.notices++}static currentDate(){return this.date}static nextUserMatch(){return this.match}'
  + 'static liveEdit(a){return{success:!1,key:"ledit.error.unknown"}}static liveEditStatus(){return{block:null}}'
  + 'static*advanceCalendarToParts(a,t=!1,o=!1){this.date=a}static async settleGuarded(){}static*prepareNextMatchParts(){return!0}'
  + 'static adoptLiveResult(a,t,o){if(!this.state)return!1;const n=this.nextUserMatch();if(!n||n.id!==a||n.played)return!1;n.played=!0;'
  + 'for(const l of this.newLetters||[])this.state.inboxMessages.unshift(l);return!0}'
  + 'static saveLightAndNotify(){this.saves++;this.notify()}'
  + 'static markInboxMessagesRead(a){if(this.markThrows)throw new Error("store busy");if(!this.state?.inboxMessages)return;const t=new Set(a);let o=!1;'
  + 'for(const n of this.state.inboxMessages)t.has(n.id)&&!n.read&&(n.read=!0,o=!0);o&&this.saveLightAndNotify()}'
  + 'static markAllInboxMessagesRead(){this.state.inboxMessages.forEach(m=>m.read=!0);this.saveLightAndNotify()}'
  + 'static peekPreWalkStop(){return this.preWalk}'
  // the injure check and translator the patcher also needs (shaped as in the game)
  + 'static{const K=["knee"],M=210,L="en",C=t=>null;function w(e,a,t=L){const o=C(t),n=t==="tr"?1:0;return e}function inj(e,a,t){return K.includes(a.injury)?Y(a.days,[1,M])?1:2:3}function Y(){}}})';

function memoryStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
}
/** A clock the test moves by hand; setInterval callbacks run when time passes. */
function fakeTimers() {
  let t = 1000, next = 1;
  const jobs = new Map();
  return {
    now: () => t,
    setInterval: (fn, ms) => { const id = next++; jobs.set(id, { fn, ms, at: t + ms }); return id; },
    clearInterval: id => { jobs.delete(id); },
    advance(ms) {
      const end = t + ms;
      for (;;) {
        const due = [...jobs.entries()].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, j] = due; t = j.at; j.at += j.ms; j.fn();
        if (!jobs.has(id)) continue;
      }
      t = end;
    },
    get running() { return jobs.size; },
  };
}
function logger() { const lines = []; return { lines, info: l => lines.push(l), warn: l => lines.push(`WARN ${l}`) }; }

const letter = (id, extra = {}) => ({ id, kind: 'BOARD_NOTE', category: 'GENERAL', from: 'assistant', date: '2030-03-27', read: false, priority: 'NORMAL', params: { n: 1 }, ...extra });

/** A patched store with the real after-match step registered, a career with letters and one match today. */
function career({ letters = [], newLetters = [], settings = null, config = CONFIG } = {}) {
  delete globalThis.__wlfModAfterMatch;
  const S = new Function(`return ${P.patchMain(STORE)}`)();
  S.state = { userTeamId: 'c1', inboxMessages: letters, elevenToPick: false };
  S.match = { id: 'f1', date: '2030-03-27', played: false };
  S.newLetters = newLetters;
  const storage = memoryStorage();
  if (settings) storage.setItem(mod.SETTINGS_KEY, JSON.stringify(settings));
  const timers = fakeTimers(), log = logger();
  const handles = [];
  globalThis.__wlfModAfterMatch = (store, fixtureId) => { handles.push(mod.startAfterMatch(store, fixtureId, { config, storage, timers, log })); };
  return { S, timers, log, handles, storage };
}
const snapshot = s => JSON.parse(JSON.stringify(s.inboxMessages.map(({ read, ...rest }) => rest)));

test('after his match: every unread letter up to the match day is marked read with the game\'s own action, one save, one log line', () => {
  const old = letter('old', { date: '2030-03-01' }), seen = letter('seen', { read: true }), future = letter('future', { date: '2030-03-28' });
  const { S, timers, log } = career({ letters: [old, seen, future], newLetters: [letter('result'), letter('board', { priority: 'HIGH' })] });
  const before = snapshot(S.state);
  assert.equal(S.adoptLiveResult('f1', {}, true), true, 'the game\'s result is unchanged');
  assert.equal(S.state.inboxMessages.filter(m => !m.read).length, 4, 'nothing marked inside the game\'s own step');
  timers.advance(400);
  assert.deepEqual(S.state.inboxMessages.filter(m => !m.read).map(m => m.id), ['future'], 'all but the letter dated tomorrow');
  assert.equal(S.saves, 1, 'one light save, as the game\'s action does');
  timers.advance(5000);
  assert.deepEqual(log.lines, ['[wlf-mod] inbox after match f1: 3 marked read']);
  assert.equal(timers.running, 0, 'the watch has ended');
  const after = snapshot(S.state);
  assert.deepEqual(after.slice(2), before, 'only the read flag changed (letters written by the match aside)');
});

test('late letters in the same processing are caught; nothing is marked while the game is still processing', () => {
  const { S, timers, log } = career({ newLetters: [letter('result')] });
  S.slicing = true; // the round is processed in slices, the match screen still up
  S.adoptLiveResult('f1', {}, true);
  timers.advance(60_000);
  assert.equal(S.state.inboxMessages[0].read, false, 'not while slicing');
  S.state.inboxMessages.unshift(letter('press'));
  S.slicing = false;
  timers.advance(400);
  assert.deepEqual(S.state.inboxMessages.map(m => m.read), [true, true]);
  timers.advance(1200);
  S.notifyMuted = true; S.state.inboxMessages.unshift(letter('late')); // a last bit of processing writes one more
  timers.advance(800);
  assert.equal(S.state.inboxMessages[0].read, false, 'not while the game is busy');
  S.notifyMuted = false;
  timers.advance(400);
  assert.equal(S.state.inboxMessages[0].read, true, 'the late letter is marked too');
  timers.advance(10_000);
  assert.deepEqual(log.lines, ['[wlf-mod] inbox after match f1: 3 marked read']);
});

test('letters that need a decision Continue waits for are left unread and named in the log; answered ones are marked', () => {
  const decisions = [
    letter('eleven', { kind: 'PICK_ELEVEN' }),
    letter('reg', { kind: 'REGISTRATION_DUE', actions: [{ actionType: 'REGISTRATION_CONFIRM' }] }),
    letter('euro', { kind: 'EURO_REGISTRATION_READY', actions: [{ actionType: 'EURO_REGISTRATION_CONFIRM' }] }),
    letter('sign', { kind: 'DEAL_PLAYER_REPLY', actions: [{ actionType: 'SIGN_CONFIRM' }, { actionType: 'WALK_AWAY' }] }),
    letter('loan', { kind: 'LOAN_OPTION_DECISION', actions: [{ actionType: 'EXERCISE_LOAN_OPTION' }, { actionType: 'DECLINE_LOAN_OPTION' }] }),
    letter('contract_renewal_final_2030', { kind: 'CONTRACT_RENEWAL', actions: [{ actionType: 'ACCEPT_RENEWAL' }] }),
    letter('mandatory', { kind: 'SOMETHING_NEW' }), // the game itself says Continue waits for it
  ];
  const answered = letter('sign2', { kind: 'DEAL_PLAYER_REPLY', actions: [{ actionType: 'SIGN_CONFIRM' }], resolvedActionId: 'SIGN_CONFIRM' });
  const offer = letter('offer', { kind: 'RIVAL_BID', actions: [{ actionType: 'ACCEPT' }, { actionType: 'REJECT' }] }); // read, it no longer holds Continue
  const renewal = letter('contract_renewal_2030', { kind: 'CONTRACT_RENEWAL', actions: [{ actionType: 'ACCEPT_RENEWAL' }] }); // not the final one
  const { S, timers, log } = career({ letters: [...decisions, answered, offer, renewal] });
  S.state.elevenToPick = true;
  S.preWalk = { kind: 'STOP', stop: { kind: 'MESSAGE', messageId: 'mandatory' }, mandatory: true };
  const actionsBefore = JSON.stringify(S.state.inboxMessages.map(m => [m.actions, m.resolvedActionId]));
  S.adoptLiveResult('f1', {}, true);
  timers.advance(5000);
  assert.deepEqual(S.state.inboxMessages.filter(m => m.read).map(m => m.id), ['sign2', 'offer', 'contract_renewal_2030']);
  assert.equal(JSON.stringify(S.state.inboxMessages.map(m => [m.actions, m.resolvedActionId])), actionsBefore, 'nothing answered');
  assert.match(log.lines[0], /^\[wlf-mod\] inbox after match f1: 3 marked read; left for you to answer: PICK_ELEVEN, REGISTRATION_DUE, EURO_REGISTRATION_READY, DEAL_PLAYER_REPLY, LOAN_OPTION_DECISION, CONTRACT_RENEWAL, SOMETHING_NEW$/);
  assert.equal(mod.isDecisionLetter({ elevenToPick: false }, decisions[0]), false, 'the eleven letter only while the game asks for it');
});

test('switches off: nothing is marked and nothing is logged (wlf-mod.config.json, and the panel switch winning)', () => {
  let c = career({ newLetters: [letter('a')], config: { ...CONFIG, inboxAfterMatch: false } });
  c.S.adoptLiveResult('f1', {}, true); c.timers.advance(10_000);
  assert.equal(c.S.state.inboxMessages[0].read, false); assert.deepEqual(c.log.lines, []); assert.equal(c.timers.running, 0);
  c = career({ newLetters: [letter('a')], settings: { inboxAfterMatch: false } });
  c.S.adoptLiveResult('f1', {}, true); c.timers.advance(10_000);
  assert.equal(c.S.state.inboxMessages[0].read, false, 'the panel switch off');
  c = career({ newLetters: [letter('a')], settings: { inboxAfterMatch: true }, config: { ...CONFIG, inboxAfterMatch: false } });
  c.S.adoptLiveResult('f1', {}, true); c.timers.advance(1000);
  assert.equal(c.S.state.inboxMessages[0].read, true, 'the panel switch on wins over the config default');
});

test('no marking outside his matches: other results, a repeat, calendar days, match setup, loading, and an already played match', () => {
  const { S, timers, log } = career({ letters: [letter('a')] });
  assert.equal(S.adoptLiveResult('other', {}, true), false, 'not his next match');
  S.advanceCalendarTo?.('2030-03-27');
  for (const _ of S.prepareNextMatchParts()) { /* match setup */ }
  S.settleGuarded();
  timers.advance(60_000);
  assert.equal(S.state.inboxMessages[0].read, false);
  assert.equal(timers.running, 0); assert.deepEqual(log.lines, []);
  S.match.played = true;
  assert.equal(S.adoptLiveResult('f1', {}, true), false, 'a result the game does not adopt');
  timers.advance(60_000);
  assert.equal(S.state.inboxMessages[0].read, false);
  S.state = null;
  assert.equal(S.adoptLiveResult('f1', {}, true), false, 'no career');
});

test('the watch stops, marking nothing more, when the calendar moves on, a new match is pending, or another career is loaded', () => {
  let c = career({ newLetters: [letter('a')] });
  c.S.slicing = true; c.S.adoptLiveResult('f1', {}, true); c.timers.advance(800);
  c.S.date = '2030-03-28'; c.S.state.inboxMessages.unshift(letter('tomorrow', { date: '2030-03-28' })); c.S.slicing = false;
  c.timers.advance(5000);
  assert.deepEqual(c.S.state.inboxMessages.map(m => m.read), [false, false]);
  assert.deepEqual(c.log.lines, ['[wlf-mod] inbox after match f1: 0 marked read']);
  c = career({ newLetters: [letter('a')] });
  c.S.slicing = true; c.S.adoptLiveResult('f1', {}, true); c.S.state.pendingMatch = { fixtureId: 'f2' }; c.S.slicing = false; c.timers.advance(5000);
  assert.equal(c.S.state.inboxMessages[0].read, false, 'new match pending');
  c = career({ newLetters: [letter('a')] });
  c.S.slicing = true; c.S.adoptLiveResult('f1', {}, true);
  const other = { userTeamId: 'c9', inboxMessages: [letter('x')] }; c.S.state = other; c.S.slicing = false; c.timers.advance(5000);
  assert.equal(other.inboxMessages[0].read, false, 'another career');
  assert.match(c.log.lines[0], /another career was loaded/);
});

test('a shared (multiplayer) career is left alone; errors never break the game\'s result and stop the watch', () => {
  let c = career({ newLetters: [letter('a')] });
  c.S.sharedClock = true;
  assert.equal(c.S.adoptLiveResult('f1', {}, true), true);
  c.timers.advance(5000);
  assert.equal(c.S.state.inboxMessages[0].read, false);
  assert.deepEqual(c.log.lines, ['[wlf-mod] inbox after match f1: skipped, shared career']);
  c = career({ newLetters: [letter('a')] });
  c.S.markThrows = true;
  assert.equal(c.S.adoptLiveResult('f1', {}, true), true);
  c.timers.advance(5000);
  assert.match(c.log.lines[0], /^WARN \[wlf-mod\] inbox after match f1: error store busy/);
  assert.equal(c.timers.running, 0);
  // the hook itself throwing (or the step not loaded) never changes the game's answer
  c = career({ newLetters: [letter('a')] });
  globalThis.__wlfModAfterMatch = () => { throw new Error('boom'); };
  const warn = console.warn; const seen = []; console.warn = l => seen.push(l);
  try {
    assert.equal(c.S.adoptLiveResult('f1', {}, true), true);
    c.S.match.played = false; delete globalThis.__wlfModAfterMatch;
    assert.equal(c.S.adoptLiveResult('f1', {}, true), true);
  } finally { console.warn = warn; }
  assert.match(seen[0], /\[wlf-mod\] inbox after match: error Error: boom/);
  assert.equal(seen[1], '[wlf-mod] inbox after match: not loaded');
});

test('a new match before the last watch ended ends that watch first (its line is logged), then watches the new one', () => {
  const { S, timers, log } = career({ newLetters: [letter('a')] });
  S.slicing = true; S.adoptLiveResult('f1', {}, true);
  S.match = { id: 'f2', date: '2030-03-27', played: false }; S.newLetters = [letter('b')];
  S.slicing = false; S.adoptLiveResult('f2', {}, true);
  timers.advance(5000);
  assert.deepEqual(log.lines, ['[wlf-mod] inbox after match f1: 0 marked read (stopped)', '[wlf-mod] inbox after match f2: 2 marked read']);
});

test('inboxToMark and markInboxNow: plain rules, and a store without the action changes nothing', () => {
  const state = { inboxMessages: [letter('a'), letter('b', { read: true }), letter('c', { date: '2030-04-01' }), { id: 7 }, null, letter('d', { date: undefined })] };
  assert.deepEqual(mod.inboxToMark(state, '2030-03-27').ids, ['a', 'd']);
  assert.deepEqual(mod.markInboxNow({ state }, '2030-03-27'), { marked: 0, left: [] });
  assert.equal(state.inboxMessages[0].read, false);
  assert.deepEqual(mod.markInboxNow({ state: null, markInboxMessagesRead() { throw new Error('x'); } }, '2030-03-27'), { marked: 0, left: [] });
});

test('installAfterMatch registers the step where the patched game looks for it, with the settings it is given', () => {
  const target = {};
  mod.installAfterMatch(target, { ...CONFIG, inboxAfterMatch: false }, null);
  assert.equal(typeof target.__wlfModAfterMatch, 'function');
  assert.equal(target.__wlfModAfterMatch({ state: { inboxMessages: [] } }, 'f1'), undefined, 'off: returns at once');
});
