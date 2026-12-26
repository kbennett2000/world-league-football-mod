// Match day extras, the panel's side: which matches get them, what changes in the setup copy, and that nothing the game holds is
// touched (the career check through the real game code is in docs/developers/TESTING.md).
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.__WLF_MOD_TEST__ = true;
const mod = await import('../src/wlf-mod.js');
const CONFIG = mod.BUILT_IN_CONFIG;

const player = (id, r = 80) => ({ id, rating: r, weakFoot: 4, form: 7, energy: 100, abilityProfile: { version: 2, source: 'wlf', rating: r,
  values: Object.fromEntries(mod.ABILITIES.map(k => [k, r])), components: Object.fromEntries(mod.COMPONENTS.map(k => [k, r])) } });
const side = (club, spirit = 1.02) => ({ id: club, spirit, starters: Array.from({ length: 11 }, (_, i) => player(`${club}${i}`)), bench: Array.from({ length: 7 }, (_, i) => player(`${club}b${i}`)) });
const store = (extra = {}) => ({ state: { userTeamId: 'me' }, sharedClock: false, ...extra });
const ALL = { runUpTheScore: 'high', weakenOpponent: 'high', curseOpponent: true };

test('nothing on, or not his match: the game\'s own setup', () => {
  const input = { home: side('me'), away: side('ai') };
  assert.equal(mod.matchExtras(store(), { id: 'f', homeTeamId: 'me', awayTeamId: 'ai' }, input, mod.loadSettings(null, CONFIG), CONFIG), null, 'all off by default');
  assert.equal(mod.matchExtras(store(), { id: 'f', homeTeamId: 'x', awayTeamId: 'ai' }, input, ALL, CONFIG), null, 'other clubs\' matches');
  assert.equal(mod.matchExtras({ state: {} }, { id: 'f', homeTeamId: 'me', awayTeamId: 'ai' }, input, ALL, CONFIG), null, 'no club');
});

for (const mine of ['home', 'away']) {
  test(`his club ${mine}: run up raises his spirit, weaken lowers theirs, curse gives every player of theirs the curse's stats; the setup handed in is untouched`, () => {
    const theirs = mine === 'home' ? 'away' : 'home';
    const input = { seed: 9, [mine]: side('me', 1.02), [theirs]: side('ai', 1.0) };
    const fx = { id: 'f', homeTeamId: mine === 'home' ? 'me' : 'ai', awayTeamId: mine === 'home' ? 'ai' : 'me' };
    const before = JSON.stringify(input);
    const r = mod.matchExtras(store(), fx, input, ALL, CONFIG);
    assert.equal(JSON.stringify(input), before, 'nothing in the given setup (or the career objects it points at) changed');
    assert.equal(r.input[mine].spirit, 1.02 * 4); assert.equal(r.input[theirs].spirit, 1.0 * 0.4);
    assert.equal(r.input.seed, 9);
    const cursed = [...r.input[theirs].starters, ...r.input[theirs].bench];
    assert.equal(cursed.length, 18);
    for (const p of cursed) {
      assert.equal(p.rating, 1); assert.equal(p.weakFoot, 1); assert.equal(p.form, 1);
      for (const k of mod.ABILITIES) assert.equal(p.abilityProfile.values[k], k === 'aggression' ? CONFIG.curseAggression : 1, k);
      for (const k of mod.COMPONENTS) assert.equal(p.abilityProfile.components[k], 1, k);
      assert.ok(!input[theirs].starters.includes(p) && !input[theirs].bench.includes(p), 'a new object, never the career\'s');
    }
    assert.equal(r.input[theirs].starters[3].id, 'ai3', 'same players, same names');
    assert.equal(r.input[mine].starters[0], input[mine].starters[0], 'his own players are not copied or changed');
    assert.match(r.line, new RegExp(`^f \\(${mine}\\): run up the score high \\(team spirit x4\\), weaken the team I'm playing high \\(their team spirit x0.4\\), curse the team I'm playing \\(18 players, this match only\\)$`));
  });
}

test('each strength takes its number from the settings file; a missing spirit counts as 1; shared careers are skipped', () => {
  const cfg = { ...CONFIG, runUpStrength: { low: 1.2, medium: 2, high: 7 }, weakenStrength: { low: 0.9, medium: 0.5, high: 0.1 } };
  const fx = { id: 'f', homeTeamId: 'me', awayTeamId: 'ai' };
  for (const [level, up, down] of [['low', 1.2, 0.9], ['medium', 2, 0.5], ['high', 7, 0.1]]) {
    const r = mod.matchExtras(store(), fx, { home: { ...side('me'), spirit: undefined }, away: side('ai', 1) }, { runUpTheScore: level, weakenOpponent: level, curseOpponent: false }, cfg);
    assert.equal(r.input.home.spirit, up); assert.equal(r.input.away.spirit, down);
    assert.equal(r.input.away.starters[0].rating, 80, 'curse off: their players unchanged');
  }
  const only = mod.matchExtras(store(), fx, { home: side('me', 1), away: side('ai', 1) }, { runUpTheScore: 'off', weakenOpponent: 'off', curseOpponent: true }, CONFIG);
  assert.equal(only.input.home.spirit, 1); assert.equal(only.input.away.spirit, 1); assert.equal(only.input.away.bench[0].rating, 1);
  const shared = mod.matchExtras(store({ sharedClock: true }), fx, { home: side('me'), away: side('ai') }, ALL, CONFIG);
  assert.equal(shared.input, null); assert.match(shared.line, /skipped, shared career/);
});

test('a player whose abilities can\'t be read still gets the curse\'s rating, weak foot and form', () => {
  const p = { id: 'x', rating: 70, weakFoot: 3, form: 6 };
  assert.deepEqual(mod.cursedEntry(p, CONFIG), { id: 'x', rating: 1, weakFoot: 1, form: 1 });
  assert.deepEqual(p, { id: 'x', rating: 70, weakFoot: 3, form: 6 });
});

test('installed for the game: settings read at each match, one log line per match and way it is played', () => {
  const mem = new Map(), storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
  const target = {};
  mod.installMatchExtras(target, CONFIG, storage);
  const fx = { id: 'f', homeTeamId: 'me', awayTeamId: 'ai' }, input = { home: side('me', 1), away: side('ai', 1) };
  const info = console.info, lines = [];
  console.info = m => lines.push(m);
  try {
    assert.equal(target.__wlfModMatchExtras(store(), fx, input, 'live'), undefined, 'off: the game\'s own setup');
    assert.equal(mod.saveSetting(storage, 'runUpTheScore', 'medium', CONFIG).ok, true);
    const a = target.__wlfModMatchExtras(store(), fx, input, 'live'), b = target.__wlfModMatchExtras(store(), fx, input, 'live');
    assert.equal(a.home.spirit, 2.5); assert.equal(b.home.spirit, 2.5);
    target.__wlfModMatchExtras(store(), fx, input, 'instant');
  } finally { console.info = info; }
  assert.deepEqual(lines, ['[wlf-mod] match day extras [live] f (home): run up the score medium (team spirit x2.5)',
    '[wlf-mod] match day extras [instant] f (home): run up the score medium (team spirit x2.5)']);
});

test('settings: off by default, saved like the switches, bad values refused', () => {
  const mem = new Map(), storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
  const s = mod.loadSettings(storage, CONFIG);
  assert.deepEqual([s.runUpTheScore, s.weakenOpponent, s.curseOpponent], ['off', 'off', false]);
  assert.equal(mod.saveSetting(storage, 'weakenOpponent', 'low', CONFIG).settings.weakenOpponent, 'low');
  assert.equal(mod.saveSetting(storage, 'curseOpponent', true, CONFIG).settings.curseOpponent, true);
  assert.equal(mod.saveSetting(storage, 'runUpTheScore', 'max', CONFIG).ok, false);
  assert.equal(mod.saveSetting(storage, 'curseOpponent', 'on', CONFIG).ok, false);
  const again = mod.loadSettings(storage, CONFIG);
  assert.deepEqual([again.runUpTheScore, again.weakenOpponent, again.curseOpponent], ['off', 'low', true]);
  assert.deepEqual([mod.resetSettings(storage, CONFIG).weakenOpponent], ['off']);
  mem.set(mod.SETTINGS_KEY, JSON.stringify({ runUpTheScore: 'ultra', curseOpponent: 1 }));
  assert.deepEqual([mod.loadSettings(storage, CONFIG).runUpTheScore, mod.loadSettings(storage, CONFIG).curseOpponent], ['off', false], 'invalid saved values ignored');
});

test('the game check: the extras are available only when both hooks are in the game', () => {
  assert.equal(mod.matchExtrasAvailable({ __wlfModOrigRunEngine() {}, __wlfModOrigLiveMatchSetup() {} }), true);
  assert.equal(mod.matchExtrasAvailable({ __wlfModOrigRunEngine() {} }), false);
  assert.equal(mod.matchExtrasAvailable(null), false);
});

// Instant results and Stick to my tactic (FINDINGS 15).
const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
test('instant results: with an extra on, each side gets its own shot strength; all off, the game\'s own setup', () => {
  const input = { seed: 3, home: side('ai'), away: side('me') };
  const before = JSON.stringify(input);
  assert.equal(mod.instantPlan(store(), input, mod.loadSettings(null, CONFIG)), null, 'all off: the quick engine plays as it is');
  assert.equal(mod.instantPlan(store(), { home: side('x'), away: side('ai') }, ALL), null, 'not his match');
  assert.equal(mod.instantPlan(store({ sharedClock: true }), input, ALL), null, 'shared career');
  const p = mod.instantPlan(store(), input, ALL);
  assert.deepEqual([p.input.away.wlfShots, p.input.home.wlfShots, p.side], [1.5, 0.05, 'away'], 'run up high x1.5 with the bless on; weaken high x0.1, curse halves it');
  assert.equal(mod.instantPlan(store(), input, { ...ALL, preMatchBless: false }).input.away.wlfShots, 4, 'run up high x4 with the bless off');
  assert.equal(JSON.stringify(input), before, 'the setup handed in is untouched');
  assert.deepEqual(['low', 'medium'].map(l => mod.instantPlan(store(), input, { runUpTheScore: l, weakenOpponent: l }).input.away.wlfShots), [1.1, 1.25]);
  assert.deepEqual(['low', 'medium'].map(l => mod.instantPlan(store(), input, { runUpTheScore: l, weakenOpponent: l, preMatchBless: false }).input.away.wlfShots), [2, 3]);
  assert.equal(mod.instantPlan(store(), input, { curseOpponent: true }).input.home.wlfShots, 0.5);
  const st = mod.instantPlan(store(), input, { stickToTactic: true });
  assert.deepEqual([st.input.away.wlfStick, st.input.away.quickPlan, 'wlfShots' in st.input.away, 'wlfStick' in st.input.home], [true, 'STICK', false, false], 'stick only: his side on stick to plan, no strengths');
});
test('instant results: the quick engine plays the other side\'s own players, and with the bless on both sides\' own team spirit', () => {
  const input = { seed: 3, home: { ...side('ai'), spirit: 1.2 }, away: { ...side('me'), spirit: 0.9 } }, fx = { id: 'f', homeTeamId: 'ai', awayTeamId: 'me' };
  const before = JSON.stringify(input);
  const live = mod.matchExtras(store(), fx, input, ALL, CONFIG).input;
  assert.ok(live.home.starters[0].rating === 1 && live.away.spirit > 0.9 && live.home.spirit < 1.2, 'the watched match plays the extras');
  const blessed = mod.instantPlan(store(), live, ALL).input, plain = mod.instantPlan(store(), live, { ...ALL, preMatchBless: false }).input;
  assert.deepEqual([blessed.home.starters, blessed.home.bench, blessed.home.spirit, blessed.away.spirit], [input.home.starters, input.home.bench, 1.2, 0.9]);
  assert.deepEqual([plain.home.starters, plain.away.spirit, plain.home.spirit], [input.home.starters, live.away.spirit, live.home.spirit]);
  assert.ok(!('wlfOwn' in blessed.home) && !('wlfOwn' in blessed.away) && !('wlfOwn' in plain.home), 'the game never sees wlfOwn in an instant result');
  assert.equal(JSON.stringify(input), before);
});
test('stick to my tactic: only his side is marked, only when the switch is on; installed hook marks the live setup', () => {
  const input = { home: side('me'), away: side('ai') }, fx = { id: 'f', homeTeamId: 'me', awayTeamId: 'ai' };
  assert.equal(mod.stickTactic(store(), fx, input, mod.loadSettings(null, CONFIG)), null, 'off by default');
  const s = mod.stickTactic(store(), fx, input, { stickToTactic: true });
  assert.deepEqual([s.home.wlfStick, s.away.wlfStick, input.home.wlfStick], [true, undefined, undefined]);
  assert.equal(mod.stickTactic(store(), { id: 'g', homeTeamId: 'x', awayTeamId: 'ai' }, input, { stickToTactic: true }), null, 'not his match');
  const t = {}, storage = memory(), lines = [], info = console.info; console.info = l => lines.push(l);
  try {
    mod.installMatchExtras(t, CONFIG, storage);
    assert.equal(t.__wlfModMatchExtras(store(), fx, input, 'live'), undefined, 'nothing on: the game\'s own setup');
    assert.equal(t.__wlfModInstant(store(), input), undefined);
    mod.saveSetting(storage, 'stickToTactic', true, CONFIG); mod.saveSetting(storage, 'runUpTheScore', 'high', CONFIG);
    const live = t.__wlfModMatchExtras(store(), fx, input, 'live');
    assert.equal(live.home.wlfStick, true); assert.ok(live.home.spirit > input.home.spirit, 'extras and stick together');
    const plan = t.__wlfModInstant(store(), input);
    plan.done({ score: [31, 0] }, 4);
  } finally { console.info = info; }
  assert.ok(lines.some(l => l === '[wlf-mod] stick to my tactic [live] f: his own tactic changes only'));
  assert.ok(lines.some(l => l === '[wlf-mod] instant result: 31-0 in 4 ms (shots: his side x1.5, the other x1), his tactic kept'), lines.join(' | '));
  assert.equal(mod.loadSettings(null, CONFIG).stickToTactic, false);
  assert.equal(mod.saveSetting(storage, 'stickToTactic', 'yes', CONFIG).ok, false);
});
