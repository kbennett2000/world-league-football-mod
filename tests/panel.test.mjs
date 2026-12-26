// Panel logic against a stub game store (no game, no real storage).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

globalThis.__WLF_MOD_TEST__ = true;
const mod = await import('../src/wlf-mod.js');
const { ABILITIES, COMPONENTS, BUILT_IN_CONFIG } = mod;
const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = JSON.parse(fs.readFileSync(path.join(PROJECT, 'wlf-mod.config.json'), 'utf8'));

const v2 = (rating = 70) => ({ version: 2, source: 'wlf', rating, values: Object.fromEntries(ABILITIES.map(k => [k, 60])), components: { firstTouch: 60 } });
const P = (id, name, firstName, rating, extra = {}) => ({ id, name, firstName, lastName: name.split(' ').slice(-1)[0], rating, potential: rating + 5, age: 25, position: 'MF', ...extra });

function makeStore({ block = null, mark = { count: 3 }, fail = false } = {}) {
  const state = {
    userTeamId: 't1',
    teams: [
      { id: 't1', name: 'Ankara FC', reputation: 70, budget: 12345678.6 },
      { id: 't2', name: 'Ankaragücü Spor', reputation: 80, budget: 5e6 },
      { id: 't3', name: 'Lisboa', reputation: 60, budget: 2e9 },
    ],
    playersMap: {
      t1: [
        P('p1', 'Çağlar Söyüncü', 'Çağlar', 80, { abilityProfile: v2(80) }),
        P('p2', 'Legacy Player', 'Legacy', 60),
        P('p3', 'Ref Player', 'Ref', 65, { abilityProfile: { ref: 1, version: 2, source: 'wlf', rating: 65 } }),
        P('p4', 'Old Profile', 'Old', 55, { abilityProfile: { version: 1, source: 'open-football', sourceId: 7, rating: 12, values: {} } }),
        P('p5', 'Averyveryveryverylongfirstnamexxxxxxxxxx Long', 'Averyveryveryverylongfirstnamexxxxxxxxxx', 50, { abilityProfile: v2(50) }),
        { id: 'p6', name: 'Mononym', lastName: 'Mononym', rating: 58, abilityProfile: v2(58) },
      ],
      t2: [P('p7', 'Can Ankara', 'Can', 77, { abilityProfile: v2(77) })],
      t3: [],
    },
    freeAgents: [P('f1', 'Free Caglar', 'Free', 40)],
  };
  const calls = [];
  return {
    state, calls,
    liveEdit(a) { calls.push(structuredClone(a)); return fail ? { success: false, key: 'ledit.error.value' } : { success: true, key: 'ledit.player.done.set' }; },
    liveEditStatus() { return { block, mark }; },
  };
}

function memoryStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}

test('built-in defaults equal wlf-mod.config.json', () => {
  assert.deepEqual(BUILT_IN_CONFIG, CONFIG);
  assert.equal(CONFIG.curseLastName, 'curse');
  assert.equal(CONFIG.blessLastName, 'bless');
  assert.equal(CONFIG.blessAggression, 99);
  assert.equal(CONFIG.curseAggression, 99);
  assert.equal('invertAggression' in CONFIG, false, 'replaced by the two aggression settings');
  assert.equal(CONFIG.includeReputation, true);
  assert.equal(CONFIG.cachingTarget, 2000000000);
  assert.equal(CONFIG.preMatchBless, true);
});

test('search: by name, accent-insensitive, 2+ characters, rating order, free agents', () => {
  const { state } = makeStore();
  assert.deepEqual(mod.searchPlayers(state, 'c'), []);
  assert.deepEqual(mod.searchPlayers(state, ' '), []);
  const hits = mod.searchPlayers(state, 'cag');
  assert.deepEqual(hits.map(h => h.player.id), ['p1', 'f1']);
  assert.equal(hits[0].club, 'Ankara FC');
  assert.equal(hits[1].club, 'Free agent');
  assert.equal(hits[1].clubId, null);
  assert.deepEqual(mod.searchPlayers(state, 'SÖYÜN').map(h => h.player.id), ['p1']);
  assert.deepEqual(mod.searchPlayers(state, 'ankara').map(h => h.player.id), ['p7']);
});

test('search: at most 30 results', () => {
  const { state } = makeStore();
  state.playersMap.t3 = Array.from({ length: 40 }, (_, i) => P(`x${i}`, `Test Name${i}`, 'Test', i));
  const hits = mod.searchPlayers(state, 'test');
  assert.equal(hits.length, 30);
  assert.equal(hits[0].player.rating, 39);
  assert.equal(hits[29].player.rating, 10);
});

test('club search and club player list', () => {
  const { state } = makeStore();
  assert.deepEqual(mod.searchClubs(state, 'ankaragucu').map(t => t.id), ['t2']);
  assert.deepEqual(mod.searchClubs(state, 'ank').map(t => t.id), ['t2', 't1']);
  assert.deepEqual(mod.searchClubs(state, 'a'), []);
  assert.deepEqual(mod.clubPlayers(state, 't1').map(p => p.id), ['p1', 'p3', 'p2', 'p6', 'p4', 'p5']);
  assert.deepEqual(mod.clubPlayers(state, 'nope'), []);
  assert.equal(mod.findPlayer(state, 'f1').clubId, null);
  assert.equal(mod.findPlayer(state, 'p7').clubId, 't2');
  assert.equal(mod.findPlayer(state, 'zz'), null);
});

test('names: rebuilt from first name + new last name, with the 1-40 and 2-48 limits', () => {
  assert.deepEqual(mod.buildName({ firstName: 'Ali' }, 'curse'), { ok: true, lastName: 'curse', name: 'Ali curse' });
  assert.deepEqual(mod.buildName({ firstName: '  Ali  ' }, '  bless   me '), { ok: true, lastName: 'bless me', name: 'Ali bless me' });
  assert.equal(mod.buildName({ firstName: 'Ali' }, '').ok, false);
  assert.equal(mod.buildName({ firstName: 'Ali' }, '   ').ok, false);
  assert.equal(mod.buildName({ firstName: 'Ali' }, '123').ok, false, 'needs a letter');
  assert.equal(mod.buildName({ firstName: 'A' }, 'x'.repeat(40)).ok, true, '40-character last name is fine');
  assert.equal(mod.buildName({ firstName: 'A' }, 'x'.repeat(41)).ok, false, '41-character last name is refused');
  assert.equal(mod.buildName({ firstName: 'a'.repeat(7) }, 'b'.repeat(40)).name.length, 48);
  assert.equal(mod.buildName({ firstName: 'a'.repeat(7) }, 'b'.repeat(40)).ok, true, '48-character full name is fine');
  assert.equal(mod.buildName({ firstName: 'a'.repeat(8) }, 'b'.repeat(40)).ok, false, '49-character full name is refused');
  assert.equal(mod.buildName({}, 'x').ok, false, 'a 1-character full name is refused');
  assert.deepEqual(mod.buildName({}, 'xy'), { ok: true, lastName: 'xy', name: 'xy' });
  assert.deepEqual(mod.buildName({ firstName: '' }, 'curse'), { ok: true, lastName: 'curse', name: 'curse' });
});

const allAbilities = v => Object.fromEntries(ABILITIES.map(k => [k, v]));
const allComponents = v => Object.fromEntries(COMPONENTS.map(k => [k, v]));

test('bless payload (v2 profile): max stats, aggression 99 (blessAggression), reputation 100', () => {
  const { state } = makeStore();
  const r = mod.playerPayload(state.playersMap.t1[0], 'bless', 'bless', CONFIG);
  assert.equal(r.ok, true);
  assert.equal(r.ratingOnly, false);
  assert.deepEqual(r.payload, {
    kind: 'player.set', id: 'p1', name: 'Çağlar bless', lastName: 'bless',
    rating: 99, potential: 99, weakFoot: 5, form: 10, reputation: 100,
    abilities: allAbilities(99), components: allComponents(99),
  });
});

test('curse payload (v2 profile): min stats, aggression 99 (curseAggression, unchanged), reputation 0', () => {
  const { state } = makeStore();
  const r = mod.playerPayload(state.playersMap.t1[0], 'curse', 'curse', CONFIG);
  assert.deepEqual(r.payload, {
    kind: 'player.set', id: 'p1', name: 'Çağlar curse', lastName: 'curse',
    rating: 1, potential: 1, weakFoot: 1, form: 1, reputation: 0,
    abilities: { ...allAbilities(1), aggression: 99 }, components: allComponents(1),
  });
});

test('settings: blessAggression and curseAggression (1-99) set aggression on their own; includeReputation off', () => {
  const { state } = makeStore();
  const p = state.playersMap.t1[0];
  const cfg = { ...CONFIG, blessAggression: 40, curseAggression: 7, includeReputation: false };
  const b = mod.playerPayload(p, 'bless', 'bless', cfg).payload;
  assert.equal(b.abilities.aggression, 40);
  assert.equal(b.abilities.pace, 99, 'the other abilities still go to the maximum');
  assert.equal('reputation' in b, false);
  const c = mod.playerPayload(p, 'curse', 'curse', cfg).payload;
  assert.equal(c.abilities.aggression, 7);
  assert.equal(c.abilities.pace, 1);
  for (const bad of [0, 100, 50.5, '50', undefined]) {
    assert.equal(mod.aggressionFor({ blessAggression: bad }, true), 99, `bless falls back to the maximum for ${bad}`);
    assert.equal(mod.aggressionFor({ curseAggression: bad }, false), 1, `curse falls back to the minimum for ${bad}`);
  }
});

test('rating-only fallback: no profile, catalogue reference, version-1 profile', () => {
  const { state } = makeStore();
  for (const id of ['p2', 'p3', 'p4']) {
    const p = mod.findPlayer(state, id).player;
    assert.equal(mod.canEditAbilities(p), false, id);
    const r = mod.playerPayload(p, 'bless', 'bless', CONFIG);
    assert.equal(r.ratingOnly, true);
    assert.deepEqual(r.payload, { kind: 'player.set', id, name: `${p.firstName} bless`, lastName: 'bless', rating: 99, potential: 99, weakFoot: 5, form: 10, reputation: 100 });
  }
  assert.equal(mod.canEditAbilities(state.playersMap.t1[0]), true);
});

test('curse/bless one player through the store', () => {
  const s = makeStore();
  const r = mod.runPlayer(s, 'p1', 'curse', 'doom', CONFIG);
  assert.equal(r.ok, true);
  assert.equal(s.calls.length, 1);
  assert.deepEqual(s.calls[0], mod.playerPayload(s.state.playersMap.t1[0], 'curse', 'doom', CONFIG).payload);
  assert.equal(s.calls[0].name, 'Çağlar doom');
  const f = mod.runPlayer(s, 'f1', 'bless', 'bless', CONFIG);
  assert.equal(f.ok, true);
  assert.match(f.lines[0], /rating only/);
  assert.equal(s.calls[1].id, 'f1');
  assert.equal(mod.runPlayer(s, 'p1', 'bless', '', CONFIG).ok, false);
  assert.equal(s.calls.length, 2, 'invalid name sends nothing');
});

test('team bless and team curse: one player.set per first-team player, refused names reported', () => {
  for (const mode of ['bless', 'curse']) {
    const s = makeStore();
    const last = `${mode}-long-name`;
    const ok = makeStore();
    assert.equal(mod.runTeam(ok, 't1', mode, mode, CONFIG).done, 6, 'default names fit even a 40-character first name');
    const r = mod.runTeam(s, 't1', mode, last, CONFIG);
    const ids = s.calls.map(c => c.id);
    assert.deepEqual(ids, ['p1', 'p2', 'p3', 'p4', 'p6'], 'p5: 40-character first name + 15-character last name exceeds 48');
    for (const c of s.calls) assert.deepEqual(c, mod.playerPayload(mod.findPlayer(s.state, c.id).player, mode, last, CONFIG).payload);
    assert.equal(s.calls[0].name, `Çağlar ${last}`);
    assert.equal(r.done, 5);
    assert.equal(r.failed, 1);
    assert.match(r.lines[0], new RegExp(`Ankara FC: 5 of 6 players ${mode === 'bless' ? 'blessed' : 'cursed'} \\(3 rating only\\), 1 failed`));
    assert.match(r.lines[1], /Averyvery.*must be 2-48/);
  }
  const s = makeStore();
  assert.equal(mod.runTeam(s, 't3', 'bless', 'bless', CONFIG).done, 0);
  assert.equal(mod.runTeam(s, 'nope', 'bless', 'bless', CONFIG).ok, false);
  assert.equal(mod.runTeam(s, 't1', 'bless', '9', CONFIG).ok, false);
  assert.equal(s.calls.length, 0);
});

test('ca-ching: sets your club to 2,000,000,000 once, never lowers it', () => {
  const s = makeStore();
  const r = mod.runCaching(s, CONFIG);
  assert.equal(r.ok, true);
  assert.deepEqual(s.calls, [{ kind: 'club.cash', id: 't1', mode: 'set', amount: 2000000000 }]);
  s.state.teams[0].budget = 2000000000;
  assert.equal(mod.runCaching(s, CONFIG).ok, false);
  s.state.teams[0].budget = 2100000000;
  assert.equal(mod.runCaching(s, CONFIG).ok, false);
  assert.equal(s.calls.length, 1);
  s.state.userTeamId = null;
  assert.equal(mod.runCaching(s, CONFIG).ok, false);
  assert.equal(mod.cachingPayload(makeStore().state, { ...CONFIG, cachingTarget: 2e9 + 1 }).ok, false);
});

test('blocked editor (match on, no career): nothing is sent', () => {
  const s = makeStore({ block: 'ledit.block.match' });
  assert.deepEqual(mod.runPlayer(s, 'p1', 'bless', 'bless', CONFIG).lines, ['Not available while a match is on.']);
  assert.equal(mod.runTeam(s, 't1', 'bless', 'bless', CONFIG).ok, false);
  assert.equal(mod.runCaching(s, CONFIG).ok, false);
  assert.equal(s.calls.length, 0);
  assert.equal(mod.blockReason(undefined), 'The game is still loading.');
});

test('game refusals are reported, not hidden', () => {
  const s = makeStore({ fail: true });
  const r = mod.runPlayer(s, 'p1', 'bless', 'bless', CONFIG);
  assert.equal(r.ok, false);
  assert.match(r.lines[0], /refused \(ledit\.error\.value\)/);
});

test('settings: save, reload, refuse bad names, reset to defaults', () => {
  const st = memoryStorage();
  const D = { curseLastName: 'curse', blessLastName: 'bless', blessAggression: 99, curseAggression: 99, preMatchBless: true, logoPreview: true, inboxAfterMatch: true, runUpTheScore: 'off', weakenOpponent: 'off', curseOpponent: false, stayYoung: false, stayYoungAge: 25, keepHappy: false, stickToTactic: false, simDecisions: false, scorebook: true };
  assert.deepEqual(mod.loadSettings(st, CONFIG), D);
  assert.equal(mod.saveSetting(st, 'curseLastName', '  Doom   Bringer ', CONFIG).ok, true);
  assert.deepEqual(JSON.parse(st.getItem(mod.SETTINGS_KEY)), { ...D, curseLastName: 'Doom Bringer' });
  assert.deepEqual(mod.loadSettings(st, CONFIG), { ...D, curseLastName: 'Doom Bringer' });
  assert.equal(mod.saveSetting(st, 'blessLastName', '', CONFIG).ok, false);
  assert.equal(mod.saveSetting(st, 'blessLastName', 'x'.repeat(41), CONFIG).ok, false);
  assert.equal(mod.saveSetting(st, 'other', 'x', CONFIG).ok, false);
  assert.equal(mod.loadSettings(st, CONFIG).blessLastName, 'bless', 'refused names change nothing');
  assert.deepEqual(mod.resetSettings(st, CONFIG), D);
  assert.equal(st.getItem(mod.SETTINGS_KEY), null, 'reset removes the mod key');
  st.setItem(mod.SETTINGS_KEY, '{broken');
  assert.deepEqual(mod.loadSettings(st, CONFIG), D);
  st.setItem(mod.SETTINGS_KEY, JSON.stringify({ curseLastName: 'y'.repeat(41), blessLastName: 'Holy', preMatchBless: 'no' }));
  assert.deepEqual(mod.loadSettings(st, CONFIG), { ...D, blessLastName: 'Holy' }, 'a non-boolean preMatchBless is ignored');
  assert.deepEqual(mod.loadSettings(st, { ...CONFIG, curseLastName: 'hex' }).curseLastName, 'hex', 'config default used when nothing valid is saved');
});

test('settings: bless and curse aggression follow the same pattern, and Curse, Bless and the pre-match bless use them', () => {
  const st = memoryStorage();
  for (const bad of ['0', '100', '5.5', 'abc', '', 0, 100, 5.5, true]) {
    assert.equal(mod.saveSetting(st, 'blessAggression', bad, CONFIG).ok, false, `refused: ${JSON.stringify(bad)}`);
  }
  assert.equal(st.getItem(mod.SETTINGS_KEY), null, 'nothing saved by a refused value');
  assert.equal(mod.saveSetting(st, 'blessAggression', ' 60 ', CONFIG).settings.blessAggression, 60, 'the panel box gives text');
  assert.equal(mod.saveSetting(st, 'curseAggression', 12, CONFIG).settings.curseAggression, 12);
  assert.deepEqual(mod.loadSettings(st, CONFIG), { curseLastName: 'curse', blessLastName: 'bless', blessAggression: 60, curseAggression: 12, preMatchBless: true, logoPreview: true, inboxAfterMatch: true, runUpTheScore: 'off', weakenOpponent: 'off', curseOpponent: false, stayYoung: false, stayYoungAge: 25, keepHappy: false, stickToTactic: false, simDecisions: false, scorebook: true });
  assert.equal(mod.saveSetting(st, 'blessLastName', 'Holy', CONFIG).settings.blessAggression, 60, 'saving a name keeps the aggression');
  const eff = mod.effectiveConfig(CONFIG, mod.loadSettings(st, CONFIG));
  const s = gameLikeStore();
  mod.runPlayer(s, 'p1', 'bless', 'Holy', eff);
  mod.runTeam(s, 't2', 'curse', 'curse', eff);
  assert.equal(s.calls[0].abilities.aggression, 60, 'Bless');
  assert.equal(s.calls[1].abilities.aggression, 12, 'Team curse');
  s.calls.length = 0;
  mod.runPreMatchBless(s, MATCH, CONFIG, st);
  assert.ok(s.calls.length > 0 && s.calls.filter(c => c.abilities).every(c => c.abilities.aggression === 60), 'pre-match bless uses the saved setting');
  st.setItem(mod.SETTINGS_KEY, JSON.stringify({ blessAggression: 0, curseAggression: 'x' }));
  assert.deepEqual([mod.loadSettings(st, CONFIG).blessAggression, mod.loadSettings(st, CONFIG).curseAggression], [99, 99], 'invalid saved values are ignored');
  assert.deepEqual([mod.loadSettings(st, { ...CONFIG, blessAggression: 30 }).blessAggression], [30], 'config default used when nothing valid is saved');
  mod.saveSetting(st, 'blessAggression', 5, CONFIG);
  assert.equal(mod.resetSettings(st, CONFIG).blessAggression, 99, 'reset goes back to the config default');
});

test('REGRESSION: players blessed with aggression 1 by the previous build are raised to 99 on the next match day, then left alone', () => {
  const s = gameLikeStore();
  const oldBless = { ...CONFIG, blessAggression: 1 }; // what the previous build's bless (invertAggression) wrote
  mod.runPreMatchBless(s, MATCH, oldBless, memoryStorage());
  const v2 = s.state.playersMap.t1.filter(p => mod.canEditAbilities(p));
  assert.ok(v2.length >= 3 && v2.every(p => p.abilityProfile.values.aggression === 1));
  s.calls.length = 0;
  assert.equal(mod.runPreMatchBless(s, MATCH, CONFIG, memoryStorage()), v2.length, 'only aggression differs, and that is enough');
  assert.deepEqual(s.calls.map(c => c.id), v2.map(p => p.id));
  assert.ok(v2.every(p => p.abilityProfile.values.aggression === 99));
  s.calls.length = 0;
  assert.equal(mod.runPreMatchBless(s, MATCH, CONFIG, memoryStorage()), 0);
  assert.equal(s.calls.length, 0, 'next match day: already blessed');
});

test('settings: the pre-match bless switch follows the same pattern', () => {
  const st = memoryStorage();
  assert.equal(mod.loadSettings(st, { ...CONFIG, preMatchBless: false }).preMatchBless, false, 'config default off');
  assert.equal(mod.saveSetting(st, 'preMatchBless', 'off', CONFIG).ok, false, 'only on or off');
  assert.equal(st.getItem(mod.SETTINGS_KEY), null);
  assert.equal(mod.saveSetting(st, 'preMatchBless', false, CONFIG).ok, true);
  assert.equal(mod.loadSettings(st, CONFIG).preMatchBless, false);
  assert.equal(mod.saveSetting(st, 'blessLastName', 'Holy', CONFIG).settings.preMatchBless, false, 'saving a name keeps the switch');
  assert.equal(mod.saveSetting(st, 'preMatchBless', true, { ...CONFIG, preMatchBless: false }).settings.preMatchBless, true);
  mod.saveSetting(st, 'preMatchBless', false, CONFIG);
  assert.equal(mod.resetSettings(st, CONFIG).preMatchBless, true, 'reset goes back to the config default');
});

// What the game's editor does with a player.set (pHn in the game's main script): where each value is stored.
function gameLikeStore(opts) {
  const s = makeStore(opts);
  const plain = s.liveEdit;
  s.liveEdit = a => {
    const r = plain(a);
    if (!r.success || a.kind !== 'player.set') return r;
    const p = mod.findPlayer(s.state, a.id).player;
    // The game validates abilities only as "version 2 and not a catalogue reference" (sHe), then writes in this order...
    if ((a.abilities || a.components) && (!p.abilityProfile || p.abilityProfile.version !== 2 || (p.abilityProfile.ref === 1 && p.abilityProfile.source === 'wlf'))) {
      return { success: false, key: 'ledit.player.error.noAbilities' };
    }
    for (const k of ['name', 'lastName', 'rating', 'potential', 'weakFoot', 'reputation']) if (k in a) p[k] = a[k];
    if (a.abilities || a.components) {
      // ...and rebuilds the profile with its profile reader (sb), which returns nothing for a profile it does not accept:
      // `const T = sb(k); T.values = ...` then throws, after rating and potential were already written.
      const k = p.abilityProfile;
      const accepted = k.source === 'wlf' && typeof k.rating === 'number' && k.rating >= 1 && k.rating <= 100 && k.values && typeof k.values === 'object';
      if (!accepted) throw new TypeError("Cannot set properties of undefined (setting 'values')");
      p.abilityProfile = { ...p.abilityProfile, values: { ...p.abilityProfile.values, ...a.abilities }, components: { ...p.abilityProfile.components, ...a.components } };
    }
    if ('form' in a) { p.formScore = a.form; p.recentRatings = [a.form]; }
    return r;
  };
  return s;
}
const MATCH = { id: 'fx1', played: false };
const NAME_FIELDS = ['name', 'lastName', 'firstName'];

test('statsPayload: exactly the panel bless, without any name field', () => {
  const { state } = makeStore();
  for (const p of state.playersMap.t1) {
    const stats = mod.statsPayload(p, 'bless', CONFIG);
    const full = mod.playerPayload(p, 'bless', 'bless', CONFIG);
    for (const k of NAME_FIELDS) assert.equal(k in stats.payload, false, `${p.id}: ${k}`);
    if (full.ok) {
      const { name, lastName, ...rest } = full.payload;
      assert.deepEqual(stats.payload, rest, `${p.id}: same stats as the panel's Bless`);
    }
    assert.equal(stats.ratingOnly, !mod.canEditAbilities(p), `${p.id}: rating-only fallback kept`);
  }
  assert.equal(mod.statsPayload(state.playersMap.t1[4], 'bless', CONFIG).ok, true, 'a name too long for a new last name is still blessed (no renaming)');
  const cfg = { ...CONFIG, blessAggression: 40, includeReputation: false };
  const b = mod.statsPayload(state.playersMap.t1[0], 'bless', cfg).payload;
  assert.equal(b.abilities.aggression, 40);
  assert.equal('reputation' in b, false, 'the current bless settings apply');
});

test('pre-match bless: one player.set per first-team player of your club, no names, nobody renamed', () => {
  const s = gameLikeStore();
  const before = s.state.playersMap.t1.map(p => ({ id: p.id, name: p.name, firstName: p.firstName, lastName: p.lastName }));
  const n = mod.runPreMatchBless(s, MATCH, CONFIG, memoryStorage());
  assert.equal(n, 6);
  assert.deepEqual(s.calls.map(c => c.id), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'], 'only playersMap[userTeamId], every player');
  for (const c of s.calls) {
    assert.equal(c.kind, 'player.set');
    for (const k of NAME_FIELDS) assert.equal(k in c, false, `${c.id}: no ${k} in the payload`);
    assert.deepEqual(c, mod.statsPayload(mod.findPlayer(s.state, c.id).player, 'bless', CONFIG).payload);
  }
  assert.equal('abilities' in s.calls[1], false, 'rating only for a player whose abilities cannot be edited');
  assert.deepEqual(s.state.playersMap.t1.map(p => ({ id: p.id, name: p.name, firstName: p.firstName, lastName: p.lastName })), before);
  assert.equal(s.state.playersMap.t1[0].rating, 99);
});

test('pre-match bless: players already at the blessed values are skipped; nothing sent when nothing changes', () => {
  const s = gameLikeStore();
  mod.runPreMatchBless(s, MATCH, CONFIG, memoryStorage());
  s.calls.length = 0;
  assert.equal(mod.runPreMatchBless(s, MATCH, CONFIG, memoryStorage()), 0);
  assert.equal(s.calls.length, 0, 'second run: everything already blessed');
  assert.equal(mod.preMatchBlessPayloads(s.state, CONFIG).skipped, 6);
  // After a match the game lowers form (average of recent ratings) for one player, and another loses a point of one ability.
  s.state.playersMap.t1[2].formScore = 7.4;
  s.state.playersMap.t1[0].abilityProfile.values.pace = 98;
  mod.runPreMatchBless(s, MATCH, CONFIG, memoryStorage());
  assert.deepEqual(s.calls.map(c => c.id), ['p1', 'p3'], 'only the players with something to change');
  s.calls.length = 0;
  s.state.playersMap.t1[5].abilityProfile.components.agility = 50;
  mod.runPreMatchBless(s, MATCH, CONFIG, memoryStorage());
  assert.deepEqual(s.calls.map(c => c.id), ['p6'], 'components count too');
  s.calls.length = 0;
  s.state.playersMap.t1[0].abilityProfile.values.aggression = 1;
  mod.runPreMatchBless(s, MATCH, CONFIG, memoryStorage());
  assert.deepEqual(s.calls.map(c => c.id), ['p1'], 'aggression is checked against the blessed value (99)');
  assert.equal(s.calls[0].abilities.aggression, 99);
});

test('pre-match bless: skipped when resuming a match, for a played match and with no match', () => {
  const s = gameLikeStore();
  s.state.pendingMatch = { fixtureId: 'fx1' };
  assert.equal(mod.runPreMatchBless(s, MATCH, CONFIG, memoryStorage()), 0, 'resuming');
  delete s.state.pendingMatch;
  assert.equal(mod.runPreMatchBless(s, { id: 'fx1', played: true }, CONFIG, memoryStorage()), 0, 'played');
  assert.equal(mod.runPreMatchBless(s, null, CONFIG, memoryStorage()), 0, 'no match');
  s.state.userTeamId = null;
  assert.equal(mod.runPreMatchBless(s, MATCH, CONFIG, memoryStorage()), 0, 'no club');
  assert.equal(s.calls.length, 0);
});

test('pre-match bless: setting off means nothing is sent', () => {
  const s = gameLikeStore();
  const st = memoryStorage();
  mod.saveSetting(st, 'preMatchBless', false, CONFIG);
  assert.equal(mod.runPreMatchBless(s, MATCH, CONFIG, st), 0, 'switched off in the panel');
  assert.equal(mod.runPreMatchBless(s, MATCH, { ...CONFIG, preMatchBless: false }, memoryStorage()), 0, 'off in wlf-mod.config.json');
  assert.equal(s.calls.length, 0);
  assert.equal(mod.runPreMatchBless(s, MATCH, { ...CONFIG, preMatchBless: false }, (mod.saveSetting(st, 'preMatchBless', true, CONFIG), st)), 6, 'the panel switch wins over the config default');
});

test('pre-match bless: blocked editor sends nothing; refusals are counted and warned, not thrown', () => {
  const b = gameLikeStore({ block: 'ledit.block.match' });
  assert.equal(mod.runPreMatchBless(b, MATCH, CONFIG, memoryStorage()), 0);
  assert.equal(b.calls.length, 0);
  const f = makeStore({ fail: true });
  const warn = console.warn; const warned = []; console.warn = m => warned.push(m);
  try { assert.equal(mod.runPreMatchBless(f, MATCH, CONFIG, memoryStorage()), 0); } finally { console.warn = warn; }
  assert.equal(f.calls.length, 6);
  assert.equal(warned.length, 6);
  assert.match(warned[0], /pre-match bless p1: refused \(ledit\.error\.value\)/);
});

/** Runs fn with console.info and console.warn captured. Returns the lines. */
function captureLog(fn) {
  const out = [], info = console.info, warn = console.warn;
  console.info = (...a) => out.push(a.join(' '));
  console.warn = (...a) => out.push(a.join(' '));
  try { return { result: fn(), lines: out }; } finally { console.info = info; console.warn = warn; }
}
// A version-2 profile the game's editor lets through its first check but its profile reader does not accept.
const odd = rating => ({ version: 2, source: 'import', rating, values: Object.fromEntries(ABILITIES.map(k => [k, 60])) });

test('REPRO (previous build): an ability edit the game cannot finish throws out of liveEdit, half done', () => {
  const s = gameLikeStore();
  const p = P('px', 'Odd Profile', 'Odd', 70, { abilityProfile: odd(70) });
  s.state.playersMap.t1.push(p);
  // What the previous build sent for this player: abilities, because it only checked "version 2 and not a reference".
  const previousPayload = { kind: 'player.set', id: 'px', rating: 1, potential: 1, weakFoot: 1, form: 1, abilities: allAbilities(1) };
  assert.throws(() => s.liveEdit(previousPayload), TypeError);
  assert.equal(p.rating, 1, 'rating already written');
  assert.equal(p.abilityProfile.values.passing, 60, 'abilities not');
});

test('REGRESSION: canEditAbilities follows the game\'s profile reader, so such players get the rating-only payload', () => {
  for (const [why, profile] of [
    ['source not wlf', odd(70)],
    ['rating above 100', { ...v2(70), rating: 120 }],
    ['rating missing', { ...v2(70), rating: undefined }],
    ['no values', { version: 2, source: 'wlf', rating: 70 }],
    ['catalogue reference', { ...v2(70), ref: 1 }],
  ]) {
    const p = P('px', 'Odd Profile', 'Odd', 70, { abilityProfile: profile });
    assert.equal(mod.canEditAbilities(p), false, why);
    assert.equal(mod.statsPayload(p, 'bless', CONFIG).ratingOnly, true, why);
  }
  assert.equal(mod.canEditAbilities(P('ok', 'Fine One', 'Fine', 70, { abilityProfile: v2(70) })), true);
  const s = gameLikeStore();
  s.state.playersMap.t1.push(P('px', 'Odd Profile', 'Odd', 70, { abilityProfile: odd(70) }));
  const r = mod.runPlayer(s, 'px', 'curse', 'curse', CONFIG);
  assert.equal(r.ok, true, 'the game accepts the rating-only curse');
  assert.match(r.lines[0], /rating only/);
});

test('REGRESSION: pre-match bless goes on past a player whose edit throws, and says which one', () => {
  const s = gameLikeStore();
  const edit = s.liveEdit;
  s.liveEdit = a => { if (a.id === 'p1') throw new TypeError('boom'); return edit(a); };
  const { result, lines } = captureLog(() => mod.runPreMatchBless(s, MATCH, CONFIG, memoryStorage()));
  assert.equal(result, 5, 'the five other players are blessed');
  assert.deepEqual(s.calls.map(c => c.id), ['p2', 'p3', 'p4', 'p5', 'p6']);
  assert.deepEqual(lines, ['[wlf-mod] pre-match bless p1: error (boom)']);
});

test('REGRESSION: the panel reports an edit that throws instead of escaping (Curse, Bless, team, ca-ching)', () => {
  const s = makeStore();
  s.liveEdit = () => { throw new TypeError("Cannot set properties of undefined (setting 'values')"); };
  const one = mod.runPlayer(s, 'p1', 'curse', 'curse', CONFIG);
  assert.equal(one.ok, false);
  assert.match(one.lines[0], /error \(Cannot set properties/);
  const team = mod.runTeam(s, 't1', 'curse', 'curse', CONFIG);
  assert.equal(team.failed, 6);
  assert.equal(mod.runCaching(s, CONFIG).ok, false);
});

test('pre-match bless leaves players you cursed alone (setting or config curse name, any case)', () => {
  const s = gameLikeStore();
  const storage = memoryStorage();
  mod.saveSetting(storage, 'curseLastName', 'doom', CONFIG);
  s.state.playersMap.t1[0].lastName = 'curse'; // cursed under the config name
  s.state.playersMap.t1[1].lastName = 'DOOM'; // cursed under the panel's saved name
  const { result, lines } = captureLog(() => mod.runPreMatchBless(s, MATCH, CONFIG, storage));
  assert.equal(result, 4);
  assert.deepEqual(s.calls.map(c => c.id), ['p3', 'p4', 'p5', 'p6']);
  assert.deepEqual(lines, ['[wlf-mod] pre-match bless: 2 cursed player(s) left as they are']);
  assert.equal(s.state.playersMap.t1[0].rating, 80, 'the cursed player is not blessed back');
});

test('pre-match bless: registered where the patched game looks for it', () => {
  const target = {};
  mod.installPreMatch(target, CONFIG, memoryStorage());
  const s = gameLikeStore();
  assert.equal(target.__wlfModPreMatch(s, MATCH), 6);
});

test('pre-match bless is fast: a 40-player squad, payloads built and checked', () => {
  const s = gameLikeStore();
  s.state.playersMap.t1 = Array.from({ length: 40 }, (_, i) => P(`b${i}`, `Big Squad${i}`, 'Big', 60, { abilityProfile: v2(60) }));
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) mod.preMatchBlessPayloads(s.state, CONFIG);
  const each = (performance.now() - t0) / 100;
  assert.ok(each < 5, `building and checking 40 payloads took ${each.toFixed(3)} ms`);
});

test('hotkey parsing and money format', () => {
  assert.deepEqual(mod.parseHotkey('Ctrl+Shift+M'), { ctrl: true, shift: true, alt: false, key: 'm' });
  assert.equal(mod.money(2e9), '€2,000,000,000');
});

test('config from wlf-mod.config.json is baked into the built panel', async () => {
  const { buildPanel } = await import('../tools/patch.mjs');
  const cfg = { ...CONFIG, curseLastName: 'hexed', blessLastName: 'saint', blessAggression: 70 };
  const out = buildPanel(cfg);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlfmod-test-'));
  try {
    const file = path.join(dir, 'wlf-mod.mjs');
    fs.writeFileSync(file, out);
    const built = await import(pathToFileURL(file).href);
    assert.deepEqual(built.BUILT_IN_CONFIG, cfg);
    assert.equal(built.playerPayload({ id: 'q', firstName: 'Q', abilityProfile: { version: 2 } }, 'bless', built.BUILT_IN_CONFIG.blessLastName, built.BUILT_IN_CONFIG).payload.name, 'Q saint');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
