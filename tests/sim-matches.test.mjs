// Sim the next matches: the loop over the game's Continue walk and the instant result, with a stand-in store that behaves as the
// game's for the calls the loop makes. The run through the real game code (batches that finish and stop, the decisions made, a
// season from its first day) is in docs/developers/TESTING.md.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.__WLF_MOD_TEST__ = true;
const mod = await import('../src/wlf-mod.js');

const day = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// A career with his matches every 7 days from 2026-08-08 (the last on the season's last day or after), and a queue of stops the
// Continue walk lands on before each match day. A stop stays until it is dealt with when `block` is set.
function career({ matches = 6, stops = [], extra = {} } = {}) {
  const fixtures = Array.from({ length: matches }, (_, i) => ({ id: `f${i}`, leagueId: 'lg', homeTeamId: i % 2 ? 'ai' : 'me', awayTeamId: i % 2 ? 'me' : 'ai', date: day('2026-08-08', 7 * i), played: false }));
  const calls = [];
  const store = {
    state: { userTeamId: 'me', seasonYear: 2026, manager: { contract: { clubId: 'me', untilSeason: 2026 } }, teams: [{ id: 'me', name: 'Us' }, { id: 'ai', name: 'Them' }], fixtures, cups: [], inboxMessages: [], incomingOffers: [], playersMap: { me: [{ id: 'p1', name: 'Loan Man' }] }, progressStop: undefined },
    date: '2026-08-01', stops: [...stops], walks: 0,
    liveEdit() { return { success: true }; }, liveEditStatus: () => ({ block: null, mark: true }),
    __wlfModQuickRun: () => ({ score: [3, 1] }),
    currentDate() { return this.date; },
    nextUserMatch() { return this.state.fixtures.find(f => !f.played) ?? null; },
    clearWalkStop() {}, walkStopped: () => false,
    async guardedStep(fn) { await fn(); return 'DONE'; },
    async continueStepwise() {
      this.walks++;
      while (this.stops.length) {
        const next = this.stops[0];
        if (next.msg && !this.state.inboxMessages.includes(next.msg)) this.state.inboxMessages.push(next.msg);
        if (next.offer && !this.state.incomingOffers.includes(next.offer)) this.state.incomingOffers.push(next.offer);
        if (!next.block || !next.cleared) { if (!next.block) this.stops.shift(); this.state.progressStop = next.stop; return; }
        this.stops.shift();
      }
      const m = this.nextUserMatch();
      if (m && m.date > this.date) this.date = m.date;
      this.state.progressStop = { kind: 'MATCH_DAY' };
    },
    liveMatchSetup() { const f = this.nextUserMatch(); return f ? { fixture: f, seed: 1, userSide: f.homeTeamId === 'me' ? 0 : 1, input: { home: {}, away: {} } } : null; },
    beginLiveMatch(id) { calls.push(['begin', id]); },
    holdForLiveScreen() {}, releaseLiveScreen() { calls.push(['release']); },
    async completeLiveMatchInSlices(id, res) { const f = this.state.fixtures.find(x => x.id === id); f.played = true; [f.homeScore, f.awayScore] = f.homeTeamId === 'me' ? res.score : [res.score[1], res.score[0]]; calls.push(['done', id]); },
    quickEleven() { calls.push(['quickEleven']); return { success: true }; },
    autoRegister() { calls.push(['autoRegister']); return { success: true }; },
    autoRegisterEuro() { calls.push(['autoRegisterEuro']); return { success: true }; },
    // As the game's: most buttons return nothing and only mark the letter answered; accepting the renewal extends his contract.
    resolveInboxAction(id, action) { calls.push(['resolve', id, action]); const m = this.state.inboxMessages.find(x => x.id === id); if (m) { m.resolvedActionId = action; if (m.actions.find(a => a.id === action)?.actionType === 'ACCEPT_RENEWAL') this.state.manager.contract.untilSeason++; } return undefined; },
    rejectTransferOffer(id) { calls.push(['reject', id]); return { success: true }; },
    declineLoanOption(id) { calls.push(['declineLoan', id]); return { success: true }; },
    markInboxMessageRead(id) { calls.push(['read', id]); },
    deadlineDayBrief: () => ({ available: false }),
    ...extra,
  };
  // A blocking stop clears once the matching action was taken.
  const clear = () => { for (const s of store.stops) if (s.block && s.clearedBy && calls.some(c => c.join(':').startsWith(s.clearedBy))) s.cleared = true; };
  for (const k of ['quickEleven', 'autoRegister', 'resolveInboxAction', 'rejectTransferOffer', 'markInboxMessageRead']) { const f = store[k]; store[k] = (...a) => { const r = f.apply(store, a); clear(); return r; }; }
  return { store, calls };
}
const fast = { pause: async () => {}, now: () => 0 };
const msg = (id, kind, actions = []) => ({ id, kind, actions: actions.map((t, i) => ({ id: `${id}-a${i}`, actionType: t })) });

test('Sim the next matches: plays the asked number of matches the instant way, with the screen\'s own calls, and lists them', async () => {
  const { store, calls } = career();
  const out = await mod.simMatches(store, { count: 3, ...fast });
  assert.equal(out.played.length, 3);
  assert.equal(out.stopped, null);
  assert.deepEqual(out.played.map(m => m.text), ['2026-08-08 v Them (lg): W 3-1', '2026-08-15 at Them (lg): W 3-1', '2026-08-22 v Them (lg): W 3-1']);
  assert.deepEqual(calls.filter(c => c[0] === 'begin').length, 3);
  assert.equal(calls.filter(c => c[0] === 'release').length, 3, 'the live screen is released after every match');
  const lines = mod.simLines(out, 3);
  assert.match(lines[0], /^Sim the next matches: 3 of 3 played/);
});

test('Sim the next matches, decisions off: stops at the first decision with the reason in plain words; letters with nothing to answer are read', async () => {
  const { store, calls } = career({ stops: [
    { stop: { kind: 'MESSAGE', messageId: 'n1' }, msg: msg('n1', 'CUP_DRAW') },
    { stop: { kind: 'MESSAGE', messageId: 'e1' }, msg: msg('e1', 'TACTICS_TOUR'), block: true, clearedBy: 'quickEleven' }] });
  const out = await mod.simMatches(store, { count: 3, ...fast });
  assert.equal(out.played.length, 0);
  assert.equal(out.stopped, 'The game wants you to pick your starting eleven.');
  assert.equal(out.read, 1);
  assert.deepEqual(calls.find(c => c[0] === 'read'), ['read', 'n1']);
  assert.ok(!calls.some(c => c[0] === 'quickEleven'), 'nothing decided with the switch off');
  assert.match(mod.simLines(out, 3).at(-1), /^Stopped: The game wants you to pick your starting eleven\.$/);
});

test('Sim the next matches, decisions on: each decision made with the game\'s own action, and listed', async () => {
  const offer = { id: 'o1', fromTeamName: 'Rich FC', playerName: 'Star', playerId: 'p9' };
  const { store, calls } = career({ stops: [
    { stop: { kind: 'MESSAGE', messageId: 'e1' }, msg: msg('e1', 'PICK_ELEVEN'), block: true, clearedBy: 'quickEleven' },
    { stop: { kind: 'MESSAGE', messageId: 'r1' }, msg: msg('r1', 'REGISTRATION_DUE', ['REGISTRATION_CONFIRM']), block: true, clearedBy: 'autoRegister' },
    { stop: { kind: 'OFFER', messageId: 'offer:o1' }, offer, block: true, clearedBy: 'reject' },
    { stop: { kind: 'MESSAGE', messageId: 'c1' }, msg: msg('c1', 'CONTRACT_RENEWAL', ['ACCEPT_RENEWAL', 'ACKNOWLEDGE']), block: true, clearedBy: 'resolve:c1' },
    { stop: { kind: 'MESSAGE', messageId: 'f1' }, msg: msg('f1', 'FRIENDLY_OFFERS', ['FRIENDLY_OFFER']) }] });
  const out = await mod.simMatches(store, { count: 2, decide: true, ...fast });
  assert.equal(out.played.length, 2);
  assert.equal(out.stopped, null);
  assert.deepEqual(out.decisions, [
    "Picked your starting eleven with the game's Quick XI (your tactic kept).",
    "Filled in your league registration with the game's own suggestion.",
    "Turned down Rich FC's offer for Star.",
    "Accepted the board's new contract for you (until 2028)."]);
  assert.deepEqual(out.left, ['A letter needs an answer: friendly offers.'], 'a letter that does not hold up Continue is left unanswered');
  assert.deepEqual(calls.filter(c => ['quickEleven', 'autoRegister', 'reject', 'resolve'].includes(c[0])),
    [['quickEleven'], ['autoRegister'], ['resolve', 'r1', 'r1-a0'], ['reject', 'o1'], ['resolve', 'c1', 'c1-a0']]);
  const lines = mod.simLines(out, 2);
  assert.ok(lines.indexOf('Decisions made for you:') > lines.findIndex(l => l.startsWith('2. ')), 'decisions listed under the scores');
});

test('Sim the next matches, decisions on: stops on what it does not cover, on a refusal, and never loops', async () => {
  // Not covered (an office visit) stops at once.
  let { store } = career({ stops: [{ stop: { kind: 'VISIT', messageId: 'v1' }, msg: msg('v1', 'OFFICE_INVITE', ['TALK']) }] });
  let out = await mod.simMatches(store, { count: 2, decide: true, ...fast });
  assert.equal(out.played.length, 0);
  assert.match(out.stopped, /office door\. Not one of the decisions made for you/);
  // A letter that needs an answer and still holds up Continue after being left once.
  ({ store } = career({ stops: [{ stop: { kind: 'MESSAGE', messageId: 'p1' }, msg: msg('p1', 'PRESS_QUESTION', ['ANSWER']), block: true }] }));
  out = await mod.simMatches(store, { count: 2, decide: true, ...fast });
  assert.match(out.stopped, /press question\. It still holds up Continue/);
  assert.ok(store.walks <= 3, 'no loop');
  // The game refuses the action.
  ({ store } = career({ stops: [{ stop: { kind: 'MESSAGE', messageId: 'e1' }, msg: msg('e1', 'PICK_ELEVEN'), block: true }], extra: { quickEleven: () => ({ success: false, key: 'eleven.quick.noPlayers' }) } }));
  out = await mod.simMatches(store, { count: 2, decide: true, ...fast });
  assert.equal(out.stopped, 'The game wants you to pick your starting eleven. The game refused to pick your eleven (no players).');
  // A button the game takes without answering the letter (nothing returned, letter still open) counts as refused.
  ({ store } = career({ stops: [{ stop: { kind: 'MESSAGE', messageId: 'c1' }, msg: msg('c1', 'CONTRACT_RENEWAL', ['ACCEPT_RENEWAL']), block: true }], extra: { resolveInboxAction: () => undefined } }));
  out = await mod.simMatches(store, { count: 2, decide: true, ...fast });
  assert.equal(out.stopped, 'The board offers you a new contract. The game refused to accept your new contract (letter still open).');
  // An action that is taken but does not clear the stop.
  ({ store } = career({ stops: [{ stop: { kind: 'MESSAGE', messageId: 'e1' }, msg: msg('e1', 'PICK_ELEVEN'), block: true }] }));
  out = await mod.simMatches(store, { count: 2, decide: true, ...fast });
  assert.match(out.stopped, /starting eleven\. It still holds up Continue after the decision made for you/);
  // A signing waiting for a contract offer is not finished for him.
  ({ store } = career({ stops: [{ stop: { kind: 'CONTRACT_OFFER', playerId: 'p5' } }] }));
  out = await mod.simMatches(store, { count: 2, decide: true, ...fast });
  assert.match(out.stopped, /offer the player a contract\. Not one of the decisions made for you/);
});

test('Sim the next matches: a registration still waiting for its confirm on match day comes before the kick-off', async () => {
  const reg = msg('r9', 'REGISTRATION_READY', ['REGISTRATION_CONFIRM']); reg.date = '2026-08-01';
  let { store, calls } = career();
  store.state.inboxMessages.push(reg); store.date = '2026-08-08';
  let out = await mod.simMatches(store, { count: 1, ...fast });
  assert.equal(out.played.length, 0);
  assert.equal(out.stopped, 'Your league registration needs filling in.');
  reg.resolvedActionId = undefined;
  ({ store, calls } = career()); store.state.inboxMessages.push(reg); store.date = '2026-08-08';
  out = await mod.simMatches(store, { count: 1, decide: true, ...fast });
  assert.equal(out.played.length, 1);
  assert.deepEqual(out.decisions, ["Filled in your league registration with the game's own suggestion."]);
  assert.ok(calls.findIndex(c => c[0] === 'autoRegister') < calls.findIndex(c => c[0] === 'begin'));
});

test('Sim the next matches: Stop between matches, the season\'s last match, and past it only when asked', async () => {
  let { store } = career();
  let n = 0;
  let out = await mod.simMatches(store, { count: 5, shouldStop: () => store.state.fixtures.filter(f => f.played).length >= 2 && ++n > 0, ...fast });
  assert.equal(out.played.length, 2);
  assert.equal(out.stopped, 'You pressed Stop.');
  // Season end: two matches before 30 June, the rest after.
  const late = () => { const c = career({ matches: 4 }); c.store.state.fixtures.forEach((f, i) => { f.date = i < 2 ? `2027-06-${20 + i}` : `2027-07-${10 + i}`; }); c.store.date = '2027-06-19'; return c; };
  ({ store } = late());
  out = await mod.simMatches(store, { count: 4, seasonEnd: true, ...fast });
  assert.equal(out.played.length, 2);
  assert.equal(out.stopped, "The season's last match is played.");
  ({ store } = late());
  out = await mod.simMatches(store, { count: 4, seasonEnd: false, decide: true, ...fast });
  assert.equal(out.played.length, 4, 'the number box goes past the season with the switch on');
  assert.equal(mod.matchesLeft(late().store), 2);
});

test('Sim the next matches: refuses to start when it cannot run, and stops when the game does not play the match', async () => {
  assert.equal(mod.simBlock(null), 'The game is still loading.');
  let { store } = career();
  assert.equal(mod.simBlock(store), null);
  store.state.holiday = { until: 'x' };
  assert.match(mod.simBlock(store), /holiday/);
  ({ store } = career()); store.sharedClock = true;
  assert.match(mod.simBlock(store), /shared/);
  ({ store } = career()); delete store.__wlfModQuickRun;
  assert.match(mod.simBlock(store), /instant result code has changed/);
  ({ store } = career()); store.state.pendingMatch = { fixtureId: 'f0' };
  assert.match(mod.simBlock(store), /A match is on/);
  ({ store } = career({ extra: { liveMatchSetup: () => null } }));
  const out = await mod.simMatches(store, { count: 2, ...fast });
  assert.match(out.stopped, /would not set up the match/);
  ({ store } = career({ extra: { async guardedStep() { return 'RESTORED'; } } }));
  const o2 = await mod.simMatches(store, { count: 2, ...fast });
  assert.match(o2.stopped, /error moving the calendar and went back to its last save/);
});

test('Sim the next matches: the decisions switch is a saved setting, off by default', () => {
  const m = new Map(), st = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
  assert.equal(mod.loadSettings(st, mod.BUILT_IN_CONFIG).simDecisions, false);
  assert.equal(mod.saveSetting(st, 'simDecisions', true, mod.BUILT_IN_CONFIG).ok, true);
  assert.equal(mod.loadSettings(st, mod.BUILT_IN_CONFIG).simDecisions, true);
  assert.equal(mod.saveSetting(st, 'simDecisions', 'yes', mod.BUILT_IN_CONFIG).ok, false);
});
