// Team injury: the panel's side, against a stand-in store whose player.injure behaves as the game's editor action (checked list
// and day limit; an existing injury is replaced), and an injury source made from the patcher's own exposure line.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/patcher.mjs';

globalThis.__WLF_MOD_TEST__ = true;
const mod = await import('../src/wlf-mod.js');

const KINDS = ['hamstring', 'adductor', 'quadriceps', 'calf', 'ankle', 'knee', 'foot', 'back', 'shoulder', 'concussion'];
const NAMES = { hamstring: 'Hamstring injury', adductor: 'Groin injury', knee: 'Knee injury', concussion: 'Concussion' };

/** The object the patched main script puts on globalThis, built from the patcher's real line. */
function source(kinds = KINDS, max = 210, names = NAMES) {
  const tr = k => names[k.replace('health.kind.', '')] ?? k;
  const target = {};
  new Function('list', 'max', 'tr', 'globalThis', P.injuryCode('list', 'max', 'tr'))(kinds, max, tr, target);
  return target.__wlfModInjury;
}

function makeStore({ block = null, refuse = [], throwOn = [], next = { id: 'fx1', date: '2030-04-02', played: false } } = {}) {
  const day = '2030-03-27';
  const P_ = (id, name, extra = {}) => ({ id, name, position: 'MF', rating: 70, ...extra });
  const state = {
    userTeamId: 'me',
    teams: [{ id: 'me', name: 'Home Town' }, { id: 'ai', name: 'Rivals City' }, { id: 'empty', name: 'Nobody FC' }],
    playersMap: {
      me: [P_('m1', 'Keeper One', { position: 'GK' }), P_('m2', 'Back Two')],
      ai: [P_('a1', 'Fit Player'), P_('a2', 'Hurt Already', { injury: { type: 'knee', until: '2030-05-01', weeksRemaining: 5, days: 35 }, injuredWeeks: 5 }),
        P_('a3', 'Refused Player'), P_('a4', 'Thrower')],
      empty: [],
    },
    freeAgents: [],
  };
  const calls = [];
  return {
    state, calls,
    nextUserMatch: () => next,
    liveEditStatus: () => ({ block, mark: { count: 1 } }),
    liveEdit(a) {
      calls.push(structuredClone(a));
      if (throwOn.includes(a.id)) throw new TypeError('boom');
      if (refuse.includes(a.id)) return { success: false, key: 'ledit.error.notFound' };
      // the game's player.injure, as read from the game's code (FINDINGS 11)
      if (a.kind !== 'player.injure') return { success: false, key: 'ledit.error.unknown' };
      if (!KINDS.includes(a.injury)) return { success: false, key: 'ledit.error.value' };
      if (!Number.isInteger(a.days) || a.days < 1 || a.days > 210) return { success: false, key: 'ledit.error.value' };
      const p = Object.values(state.playersMap).flat().find(x => x.id === a.id);
      p.injuredWeeks = Math.ceil(a.days / 7);
      p.injury = { type: a.injury, until: `+${a.days}d from ${day}`, weeksRemaining: p.injuredWeeks, days: a.days };
      return { success: true, key: 'ledit.player.done.injure' };
    },
  };
}

test('the injury list, names and longest time out come from the game; names fall back to a plain word', () => {
  const r = mod.injuryRules(source());
  assert.equal(r.ok, true);
  assert.equal(r.maxDays, 210);
  assert.deepEqual(r.kinds.map(k => k.id), KINDS, 'same order as the game editor offers them');
  assert.deepEqual(r.kinds.slice(0, 2), [{ id: 'hamstring', label: 'Hamstring injury' }, { id: 'adductor', label: 'Groin injury' }]);
  assert.equal(r.kinds.find(k => k.id === 'calf').label, 'Calf', 'no translated name: the game id, capitalised');
  // a list the game changes is followed, not a copy
  assert.deepEqual(mod.injuryRules(source(['knee', 'wrist'], 90)).kinds.map(k => k.id), ['knee', 'wrist']);
  assert.equal(mod.injuryRules(source(['knee'], 90)).maxDays, 90);
  assert.deepEqual(mod.INJURY_START, { kind: 'hamstring', days: 14 }, 'the game editor starts at hamstring, 14 days');
});

test('a missing or changed injury list is reported, never thrown, and nothing is sent', () => {
  const bad = [
    [undefined, 'was not found'],
    [{}, 'was not found'],
    [source('hamstring'), 'is not what the mod expects'],
    [source([]), 'is not what the mod expects'],
    [source(['knee', 7]), 'is not what the mod expects'],
    [source(['knee', 'knee']), 'is not what the mod expects'],
    [source(['knee', 'bad name']), 'is not what the mod expects'],
    [source(KINDS, 0), 'longest injury'],
    [source(KINDS, 1.5), 'longest injury'],
    [source(KINDS, '210'), 'longest injury'],
    [{ kinds: () => { throw new Error('gone'); }, maxDays: () => 210 }, 'error gone'],
  ];
  for (const [src, why] of bad) {
    const r = mod.injuryRules(src);
    assert.equal(r.ok, false);
    assert.ok(r.error.startsWith("Team injury isn't available: ") && r.error.includes(why), r.error);
    const s = makeStore();
    const run = mod.runTeamInjury(s, 'ai', 'hamstring', 14, r);
    assert.equal(run.ok, false);
    assert.deepEqual(run.lines, [r.error]);
    assert.equal(s.calls.length, 0);
  }
  // a translator that throws only loses the names
  const r = mod.injuryRules({ kinds: () => ['knee'], maxDays: () => 30, label: () => { throw new Error('x'); } });
  assert.deepEqual(r, { ok: true, kinds: [{ id: 'knee', label: 'Knee' }], maxDays: 30 });
  // the rest of the panel still works without it
  delete globalThis.__wlfModInjury;
  assert.equal(mod.injuryRules().ok, false);
  const s = makeStore();
  s.liveEdit = a => { s.calls.push(a); return { success: true }; };
  assert.equal(mod.runTeam(s, 'ai', 'bless', 'bless').done, 4);
});

test('time out: a whole number of days from 1 to the game\'s limit; anything else refused', () => {
  assert.deepEqual(mod.checkDays(1, 210), { ok: true, days: 1 });
  assert.deepEqual(mod.checkDays(210, 210), { ok: true, days: 210 });
  assert.deepEqual(mod.checkDays('14', 210), { ok: true, days: 14 });
  assert.deepEqual(mod.checkDays(' 30 ', 210), { ok: true, days: 30 });
  for (const v of [0, 211, -1, 1.5, '1.5', '', ' ', 'abc', '14 days', '1e2', NaN, Infinity, null, undefined, true, '0x10']) {
    const r = mod.checkDays(v, 210);
    assert.equal(r.ok, false, String(v));
    assert.equal(r.error, 'Time out must be a whole number of days from 1 to 210.');
  }
  assert.equal(mod.checkDays(91, 90).ok, false, 'follows the limit given');
});

test('team injure: one player.injure per first-team player, exactly as the game editor sends it', () => {
  const s = makeStore();
  const r = mod.runTeamInjury(s, 'ai', 'concussion', 21, mod.injuryRules(source()));
  assert.deepEqual(s.calls, ['a1', 'a2', 'a3', 'a4'].map(id => ({ kind: 'player.injure', id, injury: 'concussion', days: 21 })));
  assert.deepEqual(mod.injurePayload({ id: 'x' }, 'knee', 7), { kind: 'player.injure', id: 'x', injury: 'knee', days: 7 });
  assert.equal(r.ok, true);
  assert.equal(r.done, 4);
  assert.equal(r.lines[0], 'Rivals City: 4 of 4 players injured (Concussion, 21 days); 1 already injured had their injury replaced by this one.');
  assert.ok(s.state.playersMap.ai.every(p => p.injury.type === 'concussion' && p.injury.days === 21 && p.injuredWeeks === 3));
  // his own club works the same way; an empty club sends nothing
  assert.equal(mod.runTeamInjury(s, 'me', 'hamstring', 14, mod.injuryRules(source())).done, 2);
  const e = makeStore();
  assert.equal(mod.runTeamInjury(e, 'empty', 'knee', 7, mod.injuryRules(source())).lines[0], 'Nobody FC: 0 of 0 players injured (Knee injury, 7 days).');
  assert.equal(e.calls.length, 0);
});

test('already injured: the new injury replaces the old one (type, length and end date), as in the game editor', () => {
  const s = makeStore();
  const before = structuredClone(s.state.playersMap.ai[1]);
  assert.equal(before.injury.type, 'knee');
  mod.runTeamInjury(s, 'ai', 'ankle', 3, mod.injuryRules(source()));
  const after = s.state.playersMap.ai[1];
  assert.deepEqual([after.injury.type, after.injury.days, after.injuredWeeks], ['ankle', 3, 1], 'shorter than before: still replaced');
  assert.ok(mod.isInjured(before) && !mod.isInjured({}) && mod.isInjured({ injuredWeeks: 2 }));
});

test('one player refused or throwing never stops the rest; both are listed', () => {
  const s = makeStore({ refuse: ['a3'], throwOn: ['a4'] });
  const r = mod.runTeamInjury(s, 'ai', 'knee', 10, mod.injuryRules(source()));
  assert.equal(s.calls.length, 4);
  assert.equal(r.ok, false);
  assert.equal(r.done, 2);
  assert.equal(r.failed, 2);
  assert.deepEqual(r.lines, [
    'Rivals City: 2 of 4 players injured (Knee injury, 10 days); 1 already injured had their injury replaced by this one, 2 failed.',
    'Refused Player: refused (ledit.error.notFound)',
    'Thrower: error (boom)',
  ]);
});

test('bad input is refused before anything is sent', () => {
  const rules = mod.injuryRules(source());
  for (const [club, kind, days, line] of [
    ['ai', 'wrist', 14, '"wrist" is not one of the game\'s injuries.'],
    ['ai', 'knee', 0, 'Time out must be a whole number of days from 1 to 210.'],
    ['ai', 'knee', 211, 'Time out must be a whole number of days from 1 to 210.'],
    ['ai', 'knee', '2.5', 'Time out must be a whole number of days from 1 to 210.'],
    ['nope', 'knee', 14, 'Club not found.'],
  ]) {
    const s = makeStore();
    const r = mod.runTeamInjury(s, club, kind, days, rules);
    assert.deepEqual([r.ok, r.lines], [false, [line]]);
    assert.equal(s.calls.length, 0);
  }
  const m = makeStore({ block: 'ledit.block.match' });
  assert.deepEqual(mod.runTeamInjury(m, 'ai', 'knee', 14, rules).lines, ['Not available while a match is on.']);
  assert.equal(m.calls.length, 0);
});

test('confirm note: only for his own club, saying the match-day boost heals them on his next match day', () => {
  const s = makeStore();
  assert.equal(mod.ownClubNote(s, 'ai'), '');
  assert.equal(mod.ownClubNote(s, 'me'), "\nThis is your club: the mod's match-day boost heals every injury in your squad on your next match day (2030-04-02), so this injury ends then and won't make anyone miss a match.");
  assert.match(mod.ownClubNote(makeStore({ next: null }), 'me'), /on your next match day, so/);
  const t = makeStore();
  t.nextUserMatch = () => { throw new Error('x'); };
  assert.match(mod.ownClubNote(t, 'me'), /^\nThis is your club/);
  assert.equal(mod.ownClubNote(null, 'me'), '');
});
