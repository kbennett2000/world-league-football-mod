// The squad steps that run before the match-day heal/bans/energy/morale: Stay young. The career check through the real game code
// (an old squad kept at the chosen age across the game's own season change) is in docs/developers/TESTING.md.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.__WLF_MOD_TEST__ = true;
const mod = await import('../src/wlf-mod.js');
const CONFIG = mod.BUILT_IN_CONFIG;

const memory = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const on = (age = 25) => { const st = memory(); mod.saveSetting(st, 'stayYoung', true, CONFIG); mod.saveSetting(st, 'stayYoungAge', age, CONFIG); return st; };
const quiet = { info() {}, warn() {} };

// A stand-in store whose player.set behaves as the game's for age (15-45 accepted, written to the player).
function career(ages, extra = {}) {
  const mine = ages.map((age, i) => ({ id: `p${i}`, name: `Player ${i}`, age }));
  const other = [{ id: 'x0', name: 'Other', age: 36 }];
  const sent = [];
  const store = {
    state: { userTeamId: 'me', playersMap: { me: mine, ai: other } },
    liveEditStatus: () => ({ block: null }),
    liveEdit(a) {
      sent.push(a);
      const p = [...mine, ...other].find(q => q.id === a.id);
      if (a.kind !== 'player.set' || !p) return { success: false, key: 'ledit.error.notFound' };
      if (!Number.isInteger(a.age) || a.age < 15 || a.age > 45) return { success: false, key: 'ledit.error.value' };
      p.age = a.age;
      return { success: true };
    },
    ...extra,
  };
  return { store, mine, other, sent };
}

test('settings: off and 25 by default, saved like the other switches, the age 18-40 only', () => {
  const st = memory();
  let s = mod.loadSettings(st, CONFIG);
  assert.equal(s.stayYoung, false); assert.equal(s.stayYoungAge, 25);
  assert.equal(CONFIG.stayYoung, false, 'off in the built-in config'); assert.equal(CONFIG.stayYoungAge, 25);
  assert.ok(mod.saveSetting(st, 'stayYoung', true, CONFIG).ok);
  for (const [v, want] of [['30', 30], [18, 18], [40, 40], [' 22 ', 22]]) assert.equal(mod.saveSetting(st, 'stayYoungAge', v, CONFIG).settings.stayYoungAge, want);
  for (const bad of [17, 41, 25.5, 'abc', '', null, '30x']) assert.equal(mod.saveSetting(st, 'stayYoungAge', bad, CONFIG).ok, false, String(bad));
  assert.equal(mod.saveSetting(st, 'stayYoung', 'yes', CONFIG).ok, false);
  s = mod.loadSettings(st, CONFIG);
  assert.equal(s.stayYoung, true); assert.equal(s.stayYoungAge, 22);
  assert.equal(mod.loadSettings(memory({ [mod.SETTINGS_KEY]: JSON.stringify({ stayYoungAge: 99 }) }), CONFIG).stayYoungAge, 25, 'a bad saved age is ignored');
  assert.equal(mod.loadSettings(null, { ...CONFIG, stayYoung: true, stayYoungAge: 30 }).stayYoungAge, 30, 'the settings file sets the start');
  assert.equal(mod.resetSettings(st, CONFIG).stayYoung, false, 'Reset to defaults');
});

test('only his first-team players older than the age get player.set {age}; the younger and the same age are left alone', () => {
  const { store, mine, other, sent } = career([19, 25, 26, 31, 38]);
  assert.deepEqual(mod.stayYoungPayloads(store.state, 25), [{ kind: 'player.set', id: 'p2', age: 25 }, { kind: 'player.set', id: 'p3', age: 25 }, { kind: 'player.set', id: 'p4', age: 25 }]);
  assert.deepEqual(mod.stayYoungPayloads(store.state, 17), [], 'an age outside 18-40 sends nothing');
  const r = mod.runSquadFirst(store, { id: 'f', played: false }, CONFIG, on(25), { log: quiet });
  assert.equal(r.changed, 3); assert.equal(r.text, 'stay young 3');
  assert.deepEqual(mine.map(p => p.age), [19, 25, 25, 25, 25]);
  assert.equal(other[0].age, 36, 'other clubs untouched');
  assert.ok(sent.every(a => Object.keys(a).sort().join() === 'age,id,kind'), 'nothing but the age is sent');
  sent.length = 0;
  assert.equal(mod.runSquadFirst(store, { id: 'f' }, CONFIG, on(25), { log: quiet }).changed, 0, 'second run: nothing to change');
  assert.equal(sent.length, 0);
});

test('one [wlf-mod] line names who was changed; nothing written when nobody needed it', () => {
  const lines = [];
  const log = { info: l => lines.push(l), warn: l => lines.push('WARN ' + l) };
  const { store } = career([24, 33]);
  mod.runSquadFirst(store, null, CONFIG, on(25), { log });
  assert.deepEqual(lines, ['[wlf-mod] stay young: 1 set to 25: Player 1 (33)']);
  mod.runSquadFirst(store, null, CONFIG, on(25), { log });
  assert.equal(lines.length, 1);
});

test('off, a match being resumed, a live match, a blocked editor or no career: nothing is sent', () => {
  for (const [label, extra, settings, match] of [
    ['switch off', {}, memory(), null],
    ['pending match', { state: { userTeamId: 'me', pendingMatch: { fixtureId: 'f' }, playersMap: { me: [{ id: 'a', age: 33 }] } } }, on(), { id: 'f' }],
    ['live match', { liveOn: true }, on(), null],
    ['editor blocked', { liveEditStatus: () => ({ block: 'ledit.block.match' }) }, on(), null],
    ['no career', { state: {} }, on(), null],
  ]) {
    const { store, sent } = career([33], extra);
    mod.runSquadFirst(store, match, CONFIG, settings, { log: quiet });
    assert.equal(sent.length, 0, label);
  }
});

test('a refused or throwing player never stops the others, and the step never throws', () => {
  const { store, mine } = career([30, 31, 32]);
  const real = store.liveEdit.bind(store);
  store.liveEdit = a => { if (a.id === 'p0') throw new Error('boom'); if (a.id === 'p1') return { success: false, key: 'ledit.error.value' }; return real(a); };
  const lines = [];
  const r = mod.runSquadFirst(store, null, CONFIG, on(25), { log: { info: l => lines.push(l), warn: l => lines.push('WARN ' + l) } });
  assert.equal(r.changed, 1); assert.equal(r.warn, true);
  assert.deepEqual(mine.map(p => p.age), [30, 31, 25]);
  assert.match(lines[0], /^WARN \[wlf-mod\] stay young: 1 set to 25: Player 2 \(32\); not changed: Player 0: error \(boom\); Player 1: refused \(ledit\.error\.value\)$/);
});

test('installSquadFirst registers the step where the patched game calls it', () => {
  const target = {};
  mod.installSquadFirst(target, CONFIG, on(25));
  const { store, mine } = career([40]);
  const r = target.__wlfModSquadFirst(store, { id: 'f' });
  assert.equal(r.changed, 1); assert.equal(mine[0].age, 25);
});

test('settings file: stayYoung and stayYoungAge are checked; an older file without them gets off and 25', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const P = await import('../src/patcher.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlfm-sy-'));
  const file = path.join(dir, 'c.json');
  const base = JSON.parse(fs.readFileSync(new URL('../wlf-mod.config.json', import.meta.url), 'utf8'));
  try {
    const old = { ...base }; delete old.stayYoung; delete old.stayYoungAge;
    fs.writeFileSync(file, JSON.stringify(old));
    const cfg = P.loadConfig(file);
    assert.equal(cfg.stayYoung, false); assert.equal(cfg.stayYoungAge, 25);
    for (const bad of [17, 41, 30.5, '30']) {
      fs.writeFileSync(file, JSON.stringify({ ...base, stayYoungAge: bad }));
      assert.throws(() => P.loadConfig(file), /stayYoungAge/, String(bad));
    }
    fs.writeFileSync(file, JSON.stringify({ ...base, stayYoung: 'yes' }));
    assert.throws(() => P.loadConfig(file), /stayYoung/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Keep everyone happy: a stand-in whose player.settle behaves as the game's editor (p$n): it refuses a settled player, and otherwise
// clears the transfer request and its reason, the unsettled flag and its reason, a promised sale and the story (a dispute).
function unhappyCareer(players, extra = {}) {
  const sent = [];
  const store = {
    state: { userTeamId: 'me', playersMap: { me: players, ai: [{ id: 'x0', name: 'Other', unsettled: true }] } },
    liveEditStatus: () => ({ block: null }),
    liveEdit(a) {
      sent.push(a);
      const p = Object.values(this.state.playersMap).flat().find(q => q.id === a.id);
      if (a.kind === 'player.set' && p) { p.age = a.age; return { success: true }; }
      if (a.kind !== 'player.settle' || !p) return { success: false, key: 'ledit.error.notFound' };
      if (!(p.transferRequest || p.unsettled || p.story || p.promisedSale)) return { success: false, key: 'ledit.player.error.settled' };
      p.transferRequest = false; delete p.requestReason; p.unsettled = false; delete p.unsettledReason; delete p.promisedSale; delete p.story;
      return { success: true };
    },
    ...extra,
  };
  return { store, sent };
}
const happyOn = () => { const st = memory(); mod.saveSetting(st, 'keepHappy', true, CONFIG); return st; };

test('keep everyone happy: off by default, saved like the other switches', () => {
  const st = memory();
  assert.equal(mod.loadSettings(st, CONFIG).keepHappy, false); assert.equal(CONFIG.keepHappy, false);
  assert.ok(mod.saveSetting(st, 'keepHappy', true, CONFIG).ok);
  assert.equal(mod.loadSettings(st, CONFIG).keepHappy, true);
  assert.equal(mod.saveSetting(st, 'keepHappy', 1, CONFIG).ok, false);
  assert.equal(mod.resetSettings(st, CONFIG).keepHappy, false);
});

test('keep everyone happy: one player.settle for each of his players in a dispute, on a transfer request or unsettled; the content are left alone', () => {
  const players = [
    { id: 'a', name: 'Dispute', story: { kind: 'dispute', club: 'me', since: '2026-08-01' }, transferRequest: true, requestReason: { key: 'request.why.DISPUTE' }, isTransferListed: true },
    { id: 'b', name: 'Wants Out', unsettled: true, unsettledReason: { key: 'request.why.CONTRACT' }, transferRequest: true, requestReason: { key: 'request.why.CONTRACT' } },
    { id: 'c', name: 'Unsettled', unsettled: true, unsettledReason: { key: 'request.why.AGENT_LEAK' } },
    { id: 'd', name: 'Content' },
    { id: 'e', name: 'Other Story', story: { kind: 'loanLove', club: 'x' } },
  ];
  assert.deepEqual(players.map(mod.unhappyReasons), [['dispute', 'transfer request'], ['transfer request', 'unsettled'], ['unsettled'], [], []]);
  const { store, sent } = unhappyCareer(players);
  const lines = [];
  const r = mod.runSquadFirst(store, null, CONFIG, happyOn(), { log: { info: l => lines.push(l), warn: l => lines.push('WARN ' + l) } });
  assert.deepEqual(sent, ['a', 'b', 'c'].map(id => ({ kind: 'player.settle', id })));
  assert.equal(r.changed, 3); assert.equal(r.text, 'keep happy 3');
  assert.ok(players.every(p => !mod.unhappyReasons(p).length), 'nobody left unhappy');
  assert.equal(players[0].isTransferListed, true, 'a transfer listing (his own choice) is kept, as the game\'s Settle keeps it');
  assert.deepEqual(players[4].story, { kind: 'loanLove', club: 'x' }, 'a story that is not a dispute is left alone');
  assert.equal(store.state.playersMap.ai[0].unsettled, true, 'other clubs untouched');
  assert.deepEqual(lines, ['[wlf-mod] keep everyone happy: 3 settled: Dispute (dispute, transfer request), Wants Out (transfer request, unsettled), Unsettled (unsettled)']);
  sent.length = 0;
  assert.equal(mod.runSquadFirst(store, null, CONFIG, happyOn(), { log: quiet }).changed, 0); assert.equal(sent.length, 0, 'nothing sent the second time');
});

test('keep everyone happy runs before stay young; a refused or throwing player stops nothing; off, live or pending: nothing sent', () => {
  const players = [{ id: 'a', name: 'A', age: 33, unsettled: true }, { id: 'b', name: 'B', unsettled: true }, { id: 'c', name: 'C', transferRequest: true }];
  const { store, sent } = unhappyCareer(players);
  const real = store.liveEdit.bind(store);
  store.liveEdit = a => { if (a.kind === 'player.settle' && a.id === 'b') throw new Error('boom'); return real(a); };
  const st = happyOn(); mod.saveSetting(st, 'stayYoung', true, CONFIG);
  const r = mod.runSquadFirst(store, null, CONFIG, st, { log: quiet });
  assert.deepEqual(sent.map(a => a.kind + ':' + a.id), ['player.settle:a', 'player.settle:c', 'player.set:a'], 'b threw inside the editor; a and c still settled, then stay young');
  assert.equal(r.text, 'keep happy 2, stay young 1'); assert.equal(r.warn, true);
  assert.equal(players[0].unsettled, false); assert.equal(players[2].transferRequest, false); assert.equal(players[0].age, 25);
  for (const [label, extra, settings] of [['off', {}, memory()], ['live', { liveOn: true }, happyOn()], ['pending', { state: { userTeamId: 'me', pendingMatch: { fixtureId: 'f' }, playersMap: { me: [{ id: 'z', unsettled: true }] } } }, happyOn()]]) {
    const u = unhappyCareer([{ id: 'z', unsettled: true }], extra);
    mod.runSquadFirst(u.store, null, CONFIG, settings, { log: quiet });
    assert.equal(u.sent.length, 0, label);
  }
});
