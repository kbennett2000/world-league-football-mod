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

// Keep this club miserable (FINDINGS 16).
function clubs() {
  const make = (club, n) => Array.from({ length: n }, (_, i) => ({ id: `${club}${i}`, name: `${club} ${i}`, morale: 80 }));
  const players = { me: make('m', 3), ai: make('a', 4), other: make('o', 2) };
  const sent = [];
  const store = {
    state: { careerSeed: 42, userTeamId: 'me', teams: [{ id: 'me', name: 'Harbour Town' }, { id: 'ai', name: 'Millbrook' }, { id: 'other', name: 'Oak Vale' }], playersMap: players },
    liveEditStatus: () => ({ block: null }),
    liveEdit(a) {
      sent.push(a);
      const p = Object.values(players).flat().find(q => q.id === a.id);
      if (!p) return { success: false, key: 'ledit.error.notFound' };
      if (a.kind === 'player.set') { if (!(a.morale >= 10 && a.morale <= 100)) return { success: false, key: 'ledit.error.value' }; p.morale = a.morale; return { success: true }; }
      if (a.kind === 'player.settle') { if (!p.unsettled && !p.transferRequest) return { success: false, key: 'ledit.player.error.settled' }; p.unsettled = false; delete p.unsettledReason; return { success: true }; }
      return { success: false, key: 'ledit.error.unknown' };
    },
  };
  return { store, players, sent };
}
test('keep miserable: per career, survives a reload of the storage, any club, on and off', () => {
  const st = memory(), s = { careerSeed: 42 };
  assert.deepEqual(mod.miserableClubs(st, s), []);
  mod.setMiserable(st, s, 'ai', true); mod.setMiserable(st, s, 'me', true); mod.setMiserable(st, s, 'ai', true);
  assert.deepEqual(mod.miserableClubs(st, s), ['ai', 'me']);
  assert.deepEqual(mod.miserableClubs(st, { careerSeed: 7 }), [], 'another career has its own list');
  assert.deepEqual(mod.miserableClubs(memory({ [mod.MISERABLE_KEY]: st.getItem(mod.MISERABLE_KEY) }), s), ['ai', 'me'], 'kept in storage');
  mod.setMiserable(st, s, 'ai', false);
  assert.deepEqual(mod.miserableClubs(st, s), ['me']);
  assert.deepEqual(mod.miserableClubs(memory({ [mod.MISERABLE_KEY]: 'not json' }), s), []);
});
test('keep miserable: lowest morale through the editor, unsettled, never a transfer request; only the chosen clubs; again on match days; off settles them', () => {
  const { store, players, sent } = clubs(), st = memory();
  mod.setMiserable(st, store.state, 'ai', true);
  const lines = [];
  const r = mod.runMiserableAll(store, st, { log: { info: l => lines.push(l), warn: l => lines.push(l) } });
  assert.deepEqual(r, { changed: 4, text: 'keep miserable 4', warn: false });
  assert.ok(players.ai.every(p => p.morale === 10 && p.unsettled === true && p.unsettledReason.key === 'request.why.DISPUTE' && !p.transferRequest));
  assert.ok(players.me.every(p => p.morale === 80 && !p.unsettled) && players.other.every(p => p.morale === 80 && !p.unsettled), 'other clubs untouched');
  assert.ok(sent.every(a => a.kind === 'player.set' && Object.keys(a).join() === 'kind,id,morale'), 'morale only, through the editor');
  assert.deepEqual(lines, ['[wlf-mod] keep miserable: Millbrook: 4 made miserable']);
  // The game takes "unsettled" away and morale recovers; a new signing arrives. The next match day puts it all back.
  players.ai[0].unsettled = false; players.ai[1].morale = 45; players.ai.push({ id: 'a9', name: 'New signing', morale: 90 });
  assert.equal(mod.runMiserableAll(store, st, { log: quiet }).changed, 3);
  assert.ok(players.ai.every(p => p.morale === 10 && p.unsettled));
  assert.equal(mod.runMiserableAll(store, st, { log: quiet }).changed, 0, 'nothing to do the same day');
  // Off: settled again with the game's own action.
  mod.setMiserable(st, store.state, 'ai', false);
  sent.length = 0;
  assert.equal(mod.settleClub(store, 'ai'), 5);
  assert.ok(sent.every(a => a.kind === 'player.settle') && players.ai.every(p => !p.unsettled));
  assert.equal(mod.runMiserableAll(store, st, { log: quiet }), null, 'no club chosen: nothing');
  store.state.pendingMatch = { fixtureId: 'f' };
  mod.setMiserable(st, store.state, 'ai', true);
  assert.match(mod.runMiserableAll(store, st, { log: quiet }).text, /^keep miserable skipped/);
});
test('keep miserable on his own club wins over Keep everyone happy and the match-day morale step (it runs after the bless)', () => {
  const { store, players } = clubs(), st = memory();
  mod.saveSetting(st, 'keepHappy', true, CONFIG); mod.saveSetting(st, 'preMatchBless', false, CONFIG);
  mod.setMiserable(st, store.state, 'me', true);
  players.me[0].unsettled = true;
  assert.equal(mod.runSquadFirst(store, { id: 'f' }, CONFIG, st, { log: quiet }).changed, 0, 'keep happy does not settle his miserable club');
  assert.equal(players.me[0].unsettled, true);
  const t = {}; mod.installPreMatch(t, CONFIG, st);
  for (const p of players.me) p.morale = 100; // the game's morale step, just before
  const info = console.info; console.info = () => {};
  try { t.__wlfModPreMatch(store, { id: 'f' }); } finally { console.info = info; }
  assert.ok(players.me.every(p => p.morale === 10 && p.unsettled), 'back to the lowest after the morale step');
});

// Between matches: the same squad steps (not the bless, heal, bans or energy) once the calendar has stopped moving.
function betweenCareer(extra = {}) {
  const players = [{ id: 'a', name: 'Moody', age: 26, unsettled: true, morale: 55 }, { id: 'b', name: 'Fine', age: 22, morale: 70 }];
  const sent = [];
  const store = {
    state: { careerSeed: 7, userTeamId: 'me', teams: [{ id: 'me', name: 'Us' }], playersMap: { me: players } },
    liveEditStatus: () => ({ block: null }), notified: 0, notify() { this.notified++; },
    liveEdit(a) {
      sent.push(a.kind + (a.deed ? ':' + a.deed : '') + (a.id && a.kind.startsWith('player') ? ':' + a.id : ''));
      const p = players.find(q => q.id === a.id);
      if (a.kind === 'player.settle') { if (!p.unsettled) return { success: false, key: 'ledit.player.error.settled' }; p.unsettled = false; return { success: true }; }
      if (a.kind === 'player.set') { p.age = a.age ?? p.age; if (a.morale) p.morale = a.morale; return { success: true }; }
      if (a.kind === 'club.squad' && a.deed === 'morale') {
        const low = players.filter(q => q.morale < (q.unsettled ? 59 : 100));
        if (!low.length) return { success: false, key: 'ledit.club.error.squad.morale' };
        for (const q of low) q.morale = q.unsettled ? 59 : 100; return { success: true };
      }
      return { success: false, key: 'ledit.error.unknown' };
    },
    ...extra,
  };
  return { store, players, sent };
}
const bothOn = () => { const st = happyOn(); mod.saveSetting(st, 'stayYoung', true, CONFIG); return st; };

test('between matches: keep happy, its morale step and stay young run on any day; one line, and nothing at all the second time', () => {
  const { store, players, sent } = betweenCareer();
  const lines = [], log = { info: l => lines.push(l), warn: l => lines.push('WARN ' + l) };
  const r = mod.runBetweenMatches(store, CONFIG, bothOn(), { log });
  assert.deepEqual(sent, ['player.settle:a', 'player.set:a', 'club.squad:morale'], 'settle, then the age, then the morale step; no heal, bans, energy or bless');
  assert.equal(r.changed, 3);
  assert.ok(players.every(p => !p.unsettled && p.morale === 100 && p.age <= 25));
  assert.equal(lines.at(-1), '[wlf-mod] between matches: keep happy 1, stay young 1, morale ok');
  assert.equal(store.notified, 1, 'the screens are refreshed (the Unhappy tab)');
  lines.length = 0; sent.length = 0;
  assert.equal(mod.runBetweenMatches(store, CONFIG, bothOn(), { log }).changed, 0);
  assert.deepEqual(lines, [], 'no log line when nothing changed');
  assert.deepEqual(sent, ['club.squad:morale'], 'only the morale check, which finds nothing to do');
  assert.equal(store.notified, 1);
});

test('between matches: nothing in a shared career, during a match, an unfinished match, with saving blocked, or with everything off', () => {
  for (const [label, extra, st] of [['shared', { sharedClock: true }, bothOn()], ['live', { liveOn: true }, bothOn()], ['blocked', { saveBlocked: true }, bothOn()],
    ['editor', { liveEditStatus: () => ({ block: 'ledit.block.shared' }) }, bothOn()], ['off', {}, memory()]]) {
    const { store, sent } = betweenCareer(extra);
    mod.runBetweenMatches(store, CONFIG, st, { log: quiet });
    assert.deepEqual(sent, [], label);
  }
  const { store, sent } = betweenCareer(); store.state.pendingMatch = { fixtureId: 'f' };
  assert.equal(mod.runBetweenMatches(store, CONFIG, bothOn(), { log: quiet }), null); assert.deepEqual(sent, [], 'pending');
});

test('between matches: his own club kept miserable stays miserable (no settle, no morale step)', () => {
  const st = bothOn(); const { store, players, sent } = betweenCareer();
  mod.setMiserable(st, store.state, 'me', true);
  mod.runBetweenMatches(store, CONFIG, st, { log: quiet });
  assert.ok(!sent.includes('player.settle:a') && !sent.includes('club.squad:morale'));
  assert.ok(players.every(p => p.unsettled && p.morale === 10), 'lowest morale and unsettled');
});

test('between matches: runs once the calendar has stopped (after the last advance), never during the walk or inside the season change', () => {
  let now = 0; const due = [];
  const timers = { setTimeout: (f, ms) => { const t = { f, at: now + ms }; due.push(t); return t; }, clearTimeout: t => { const i = due.indexOf(t); if (i >= 0) due.splice(i, 1); } };
  const tick = ms => { now += ms; for (const t of [...due].sort((x, y) => x.at - y.at)) if (t.at <= now && due.includes(t)) { due.splice(due.indexOf(t), 1); t.f(); } };
  const runs = []; const store = { state: {}, walking: false };
  const b = mod.createBetweenMatches({ run: s => runs.push(s), timers, wait: 1000 });
  for (let d = 0; d < 5; d++) { b.poke(store, 'advance'); tick(300); }
  assert.equal(runs.length, 0, 'not while days keep coming');
  tick(1000); assert.equal(runs.length, 1, 'once after the walk stops');
  store.walking = true; b.poke(store, 'advance'); tick(5000); assert.equal(runs.length, 1, 'waits while the game says it is walking');
  store.walking = false; tick(1000); assert.equal(runs.length, 2);
  b.poke(store, 'turn'); tick(3000); b.poke(store, 'turn'); tick(3000); assert.equal(runs.length, 2, 'never inside the season change, even with a slow step');
  b.poke(store, 'turned'); tick(999); assert.equal(runs.length, 2); tick(1); assert.equal(runs.length, 3, 'once right after it ends');
  store.liveOn = true; b.poke(store, 'load'); tick(2000); assert.equal(runs.length, 3, 'not during a live match');
  store.liveOn = false; tick(1000); assert.equal(runs.length, 4);
});

test('installBetweenMatches registers the timer; the scorebook hook the game calls pokes it', () => {
  const target = {};
  mod.installBetweenMatches(target, CONFIG, null, { wait: 50 });
  assert.equal(typeof target.__wlfModBetween, 'function');
  let poked = 0; target.__wlfModBetween = () => { poked++; };
  mod.installScorebook(target, CONFIG, null, mod.memoryBookDb());
  target.__wlfModScorebook({ state: null }, 'advance');
  assert.equal(poked, 1);
});
