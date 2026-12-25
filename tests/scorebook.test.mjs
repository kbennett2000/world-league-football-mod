// Scorebook (FINDINGS 13): the copy of every final score, its storage, and how it follows loaded saves.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.__WLF_MOD_TEST__ = true;
const M = await import('../src/wlf-mod.js');

// A made-up career: two clubs of ours, a league and a cup. Fixtures are shaped as the game's.
const fx = (id, date, home, away, extra = {}) => ({ id, leagueId: 'nat_a', date, homeTeamId: home, awayTeamId: away, played: false, ...extra });
const done = (f, hs, as, extra = {}) => Object.assign(f, { played: true, homeScore: hs, awayScore: as, ...extra });
function career(seed = 42) {
  return {
    careerSeed: seed, seasonYear: 2030, calendarDate: '2030-08-20', userTeamId: 'c_me',
    teams: [{ id: 'c_me', name: 'Harbour Town' }, { id: 'c_b', name: 'Millbrook' }, { id: 'c_c', name: 'Oak Vale' }, { id: 'c_d', name: 'Riverside' }],
    fixtures: [done(fx('f1', '2030-08-10', 'c_me', 'c_b'), 2, 1), done(fx('f2', '2030-08-10', 'c_c', 'c_d'), 0, 0), fx('f3', '2030-08-24', 'c_b', 'c_me'), fx('f4', '2030-08-24', 'c_d', 'c_c')],
    friendlies: [done(fx('y1', '2030-07-15', 'c_me', 'c_d', { leagueId: 'friendly' }), 3, 3)],
    cups: [{ id: 'k', fixtures: [done(fx('k1', '2030-08-14', 'c_d', 'c_me', { leagueId: 'cup_k', duration: 120, penaltyScore: '5-4', winnerTeamId: 'c_me' }), 1, 1)] }],
    seasonHistory: [],
  };
}
const storeOf = state => ({ state, placeholder: false, currentDate() { return this.state.calendarDate; } });
const quiet = () => { const lines = []; return { lines, log: { info: t => lines.push(t), warn: t => lines.push(`WARN ${t}`) } }; };
const makeBook = (db = M.memoryBookDb(), extra = {}) => { const q = quiet(); return { db, q, book: M.createScorebook({ db, wait: 1, compName: id => ({ nat_a: 'A League', cup_k: 'K Cup' })[id] ?? id, log: q.log, ...extra }) }; };
const brief = m => `${m.date} ${m.homeName} ${M.scoreText(m)} ${m.awayName}`;

test('resultRow: final scores only, awarded scores win, extra time and penalties, the day it was played', () => {
  assert.equal(M.resultRow(fx('a', '2030-01-01', 'x', 'y')), null);
  assert.equal(M.resultRow({ ...fx('a', '2030-01-01', 'x', 'y'), played: true }), null, 'played but no score');
  assert.deepEqual(M.resultRow(done(fx('a', '2030-01-01T15:00', 'x', 'y'), 2, 0)), { date: '2030-01-01', comp: 'nat_a', home: 'x', away: 'y', hs: 2, as: 0, x: '' });
  assert.equal(M.resultRow(done(fx('a', '2030-01-01', 'x', 'y', { awardedHomeScore: 3, awardedAwayScore: 0 }), 1, 1)).hs, 3);
  assert.equal(M.resultRow(done(fx('a', '2030-01-01', 'x', 'y', { duration: 120 }), 1, 2)).x, 'e');
  assert.equal(M.resultRow(done(fx('a', '2030-01-01', 'x', 'y', { duration: 120, penaltyScore: '4-3' }), 1, 1)).x, 'ep4-3');
  assert.equal(M.resultRow(done(fx('a', '2030-01-01', 'x', 'y', { shootout: { home: 2, away: 4 } }), 0, 0)).x, 'p2-4');
  assert.equal(M.resultRow(done(fx('a', undefined, 'x', 'y'), 1, 0), '2030-05-05').date, '2030-05-05', 'no date: the day it was copied');
  assert.equal(M.scoreText({ hs: 1, as: 1, x: 'ep4-3' }), '1-1 aet, pens 4-3');
  assert.equal(M.scoreText({ hs: 0, as: 0, x: 'p2-4' }), '0-0 pens 2-4');
  assert.equal(M.scoreText({ hs: 2, as: 1, x: 'e' }), '2-1 aet');
});

test('fixtureLists: league, friendlies, cups (held and sealed too), club world, play-offs', () => {
  const s = career();
  s.cups[0].heldFixtures = [fx('h', '', 'a', 'b')]; s.cups[0].seal = { fixtures: [fx('s', '', 'a', 'b')] };
  s.clubWorld = { fixtures: [fx('w', '', 'a', 'b')] }; s.divisionPlayoffs = { fixtures: [fx('p', '', 'a', 'b')] };
  assert.deepEqual(M.fixtureLists(s).map(l => l[0].id), ['f1', 'y1', 'k1', 's', 'h', 'w', 'p']);
  assert.deepEqual(M.fixtureLists(null), []);
  assert.equal(M.seasonOf({ id: '2031_loc_r1', localSeason: 2031, date: '2031-03-01' }, 2030), 2030, 'a calendar-year league goes by its date');
  assert.equal(M.seasonOf({ date: '2030-07-01' }, 2029), 2030);
  assert.equal(M.dateSeason('2031-06-30'), 2030);
  assert.equal(M.seasonOf({}, 2030), 2030);
  assert.equal(M.seasonOf({ id: '2031_nat_a_r1_m0' }, 2030), 2031);
  assert.equal(M.seasonOf({ id: '1999_x' }, 2030), 2030);
  assert.equal(M.careerKey({ careerSeed: 7 }), '7');
  assert.equal(M.careerKey({}), '');
});

test('seasonFingerprint changes when any champion differs', () => {
  const h = { seasonYear: 2030, nationalChampions: [{ leagueId: 'nat_a', championId: 'c_me' }], cupChampions: [{ competitionId: 'cup_k', winnerId: 'c_b' }] };
  const a = M.seasonFingerprint(h);
  assert.match(a, /^[0-9a-f]{8}$/);
  assert.equal(M.seasonFingerprint(structuredClone(h)), a);
  assert.notEqual(M.seasonFingerprint({ ...h, cupChampions: [{ competitionId: 'cup_k', winnerId: 'c_c' }] }), a);
  assert.equal(M.seasonFingerprint(undefined), null);
});

test('load: every played match of the career is copied, with names; nothing waits; his and another club in date order', async () => {
  const { book, q } = makeBook();
  const s = career(), store = storeOf(s);
  assert.equal(book.handle(store, 'load'), undefined);
  await book.idle();
  assert.deepEqual(await book.seasons('42'), [2030]);
  assert.deepEqual((await book.matches('42', 2030, 'c_me')).map(brief),
    ['2030-07-15 Harbour Town 3-3 Riverside', '2030-08-10 Harbour Town 2-1 Millbrook', '2030-08-14 Riverside 1-1 aet, pens 5-4 Harbour Town']);
  assert.deepEqual((await book.matches('42', 2030, 'c_c')).map(m => `${brief(m)} (${m.compName})`), ['2030-08-10 Oak Vale 0-0 Riverside (A League)']);
  assert.match(q.lines.join('\n'), /\[wlf-mod\] scorebook: career loaded: 3 match days copied \(2030\)/);
  assert.ok(!s.liveEdits, 'nothing in the career changes');
});

test('advance: new results are copied a moment later, each only once; two careers never mix', async () => {
  const { book, db } = makeBook();
  const s = career(), store = storeOf(s);
  book.handle(store, 'load'); await book.idle();
  done(s.fixtures[2], 0, 4); done(s.fixtures[3], 1, 0); s.calendarDate = '2030-08-24';
  book.handle(store, 'advance'); book.handle(store, 'advance'); await book.idle();
  assert.deepEqual((await book.matches('42', 2030, 'c_me')).map(brief).slice(-1), ['2030-08-24 Millbrook 0-4 Harbour Town']);
  book.handle(store, 'advance'); await book.idle();
  assert.equal((await book.matches('42', 2030, null)).length, 6, 'no row twice');
  // Another career (another seed) has its own book.
  const t = career(99); t.fixtures[0].homeScore = 9;
  book.handle(storeOf(t), 'advance'); await book.idle(); // first sight of a career counts as loading it
  assert.equal((await book.matches('99', 2030, 'c_me'))[1].hs, 9);
  assert.equal((await book.matches('42', 2030, 'c_me'))[1].hs, 2);
  assert.deepEqual([...new Set([...db.seasons.values()].map(m => m.career))].sort(), ['42', '99']);
});

test('season change: the lists the game lets go of are kept and copied once at the end; the season is fingerprinted', async () => {
  const { book, q } = makeBook();
  const s = career(), store = storeOf(s);
  book.handle(store, 'load'); await book.idle();
  done(s.fixtures[2], 1, 2); done(s.fixtures[3], 2, 2);
  // The game's season change: the steps first see the old lists, then the lists are replaced, the season moves on.
  book.handle(store, 'turn', 2030);
  const old = s.fixtures;
  s.fixtures = [fx('2031_n1', '2031-08-09', 'c_me', 'c_c')]; s.cups = []; s.friendlies = [];
  book.handle(store, 'turn', 2030);
  book.handle(store, 'advance'); // ignored while the season changes
  s.seasonYear = 2031; s.seasonHistory.unshift({ seasonYear: 2030, nationalChampions: [{ leagueId: 'nat_a', championId: 'c_me' }] });
  book.handle(store, 'turned', 2030);
  await book.idle();
  assert.equal(old.length, 4);
  assert.deepEqual((await book.matches('42', 2030, 'c_c')).map(brief), ['2030-08-10 Oak Vale 0-0 Riverside', '2030-08-24 Riverside 2-2 Oak Vale']);
  assert.equal((await book.matches('42', 2030, 'c_me')).length, 4);
  assert.match(q.lines.join('\n'), /season 2030 kept: 1 match days copied at the season change/);
  // New season results go into the new season.
  done(s.fixtures[0], 1, 0); s.calendarDate = '2031-08-09';
  book.handle(store, 'advance'); await book.idle();
  assert.deepEqual(await book.seasons('42'), [2031, 2030]);
  assert.deepEqual((await book.matches('42', 2031, 'c_me')).map(brief), ['2031-08-09 Harbour Town 1-0 Oak Vale']);
});

test('an earlier save: matches that no longer happened are dropped, the next season too; a save from another timeline drops that season', async () => {
  const { book } = makeBook();
  const s = career(), store = storeOf(s);
  book.handle(store, 'load'); await book.idle();
  const earlier = structuredClone(s); // saved before the 24th
  done(s.fixtures[2], 1, 2); done(s.fixtures[3], 2, 2); s.calendarDate = '2030-08-24';
  book.handle(store, 'advance'); await book.idle();
  book.handle(store, 'turn', 2030);
  s.fixtures = [done(fx('2031_n1', '2031-08-09', 'c_me', 'c_c'), 1, 0)]; s.cups = []; s.friendlies = []; s.seasonYear = 2031; s.calendarDate = '2031-08-09';
  s.seasonHistory.unshift({ seasonYear: 2030, nationalChampions: [{ leagueId: 'nat_a', championId: 'c_me' }] });
  book.handle(store, 'turned', 2030); await book.idle();
  const later = structuredClone(s);
  assert.deepEqual(await book.seasons('42'), [2031, 2030]);
  // Load the earlier save (another object, as a load gives).
  store.state = structuredClone(earlier);
  book.handle(store, 'load'); await book.idle();
  assert.deepEqual(await book.seasons('42'), [2030]);
  assert.equal((await book.matches('42', 2030, null)).length, 4, 'the two matches of the 24th are gone');
  // In this save the 24th goes differently: the book follows.
  done(store.state.fixtures[2], 5, 0); store.state.calendarDate = '2030-08-24';
  book.handle(store, 'advance'); await book.idle();
  assert.deepEqual((await book.matches('42', 2030, 'c_me')).map(brief).slice(-1), ['2030-08-24 Millbrook 5-0 Harbour Town']);
  // A save of the next season from the first timeline: its record of 2030 matches the fingerprint the book made... once that season
  // was turned in this timeline. This timeline never turned it, so the book's 2030 has no fingerprint yet and is kept.
  store.state = structuredClone(later);
  book.handle(store, 'load'); await book.idle();
  assert.deepEqual(await book.seasons('42'), [2031, 2030]);
  // A save where 2030 ended with another champion than the one the book saw: 2030 is dropped.
  const other = structuredClone(later); other.seasonHistory[0].nationalChampions[0].championId = 'c_b';
  store.state = other;
  book.handle(store, 'load'); await book.idle();
  assert.deepEqual(await book.seasons('42'), [2031]);
});

test('switched off, no career or a placeholder: nothing is copied; a broken store never reaches the game', async () => {
  let on = false;
  const { book, db } = makeBook(M.memoryBookDb(), { enabled: () => on });
  const s = career();
  book.handle(storeOf(s), 'load'); await book.idle();
  assert.equal(db.days.size, 0);
  on = true;
  book.handle({ state: { ...career(), careerSeed: undefined }, currentDate: () => '' }, 'load');
  book.handle({ state: career(), placeholder: true }, 'load');
  book.handle(null, 'load'); book.handle({}, 'advance');
  await book.idle();
  assert.equal(db.days.size, 0);
  const broken = { ...M.memoryBookDb(), metas: async () => { throw new Error('disk full'); } };
  const { book: b2, q } = makeBook(broken);
  assert.doesNotThrow(() => b2.handle(storeOf(career()), 'load'));
  await b2.idle();
  assert.match(q.lines.join('\n'), /WARN \[wlf-mod\] scorebook: error Error: disk full/);
});

test('installScorebook registers the hook and the panel\'s book; the setting turns it off', async () => {
  const target = {};
  const mem = new Map(), storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
  const db = M.memoryBookDb();
  const get = M.installScorebook(target, M.BUILT_IN_CONFIG, storage, db);
  assert.equal(target.__wlfModBook, get);
  assert.equal(M.loadSettings(storage).scorebook, true, 'on by default');
  M.saveSetting(storage, 'scorebook', false);
  target.__wlfModScorebook(storeOf(career()), 'load'); await get().idle();
  assert.equal(db.days.size, 0);
  M.saveSetting(storage, 'scorebook', true);
  target.__wlfModScorebook(storeOf(career()), 'load'); await get().idle();
  assert.equal(db.days.size, 3);
  assert.doesNotThrow(() => target.__wlfModScorebook(undefined, 'turn'));
});

// A small stand-in for the browser's IndexedDB (only what indexedBookDb uses), to check the database layer itself.
function fakeIndexedDB() {
  const cmp = (a, b) => {
    if (Array.isArray(a) && Array.isArray(b)) { for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = cmp(a[i], b[i]); if (c) return c; } return a.length - b.length; }
    const rank = v => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return a < b ? -1 : a > b ? 1 : 0;
  };
  class Range { constructor(lo, hi) { this.lo = lo; this.hi = hi; } includes(k) { return cmp(k, this.lo) >= 0 && cmp(k, this.hi) <= 0; } }
  globalThis.IDBKeyRange = { bound: (lo, hi) => new Range(lo, hi) };
  const dbs = new Map();
  const req = (run) => { const r = { readyState: 'pending' }; queueMicrotask(() => { r.result = run(); r.readyState = 'done'; r.onsuccess?.(); }); return r; };
  return {
    dbs,
    open(name) {
      const r = { readyState: 'pending' };
      setTimeout(() => {
        let db = dbs.get(name); const fresh = !db;
        if (!db) { db = { stores: new Map() }; dbs.set(name, db); }
        const api = {
          objectStoreNames: { contains: n => db.stores.has(n) },
          createObjectStore: (n, { keyPath }) => db.stores.set(n, { keyPath, rows: new Map() }),
          transaction(names) {
            const tx = { objectStore(n) {
              const s = db.stores.get(n), keyOf = v => s.keyPath.map(p => v[p]), id = k => JSON.stringify(k);
              const match = k => [...s.rows.values()].filter(v => (k instanceof Range ? k.includes(keyOf(v)) : cmp(keyOf(v), k) === 0));
              return {
                put: v => req(() => { s.rows.set(id(keyOf(v)), structuredClone(v)); }),
                get: k => req(() => structuredClone(match(k)[0])),
                getAll: k => req(() => match(k).sort((a, b) => cmp(keyOf(a), keyOf(b))).map(v => structuredClone(v))),
                delete: k => req(() => { for (const v of match(k)) s.rows.delete(id(keyOf(v))); }),
              };
            } };
            setTimeout(() => tx.oncomplete?.(), 5);
            assert.ok(names.every(n => db.stores.has(n)));
            return tx;
          },
        };
        r.result = api;
        if (fresh) r.onupgradeneeded?.();
        r.onsuccess?.();
      }, 0);
      return r;
    },
  };
}

test('indexedBookDb: its own database, one record per career and season and per match day; the book works the same on it', async () => {
  const idb = fakeIndexedDB();
  const db = M.indexedBookDb(idb);
  const { book } = makeBook(db);
  const s = career(), store = storeOf(s);
  book.handle(store, 'load'); await book.idle();
  assert.deepEqual([...idb.dbs.keys()], ['wlf-mod-scorebook']);
  const stores = idb.dbs.get('wlf-mod-scorebook').stores;
  assert.deepEqual([...stores.keys()], ['seasons', 'days']);
  assert.equal(stores.get('days').rows.size, 3);
  const day = [...stores.get('days').rows.values()][0];
  assert.deepEqual(Object.keys(day).sort(), ['career', 'date', 'rows', 'season']);
  const meta = [...stores.get('seasons').rows.values()][0];
  assert.deepEqual(Object.keys(meta).sort(), ['career', 'clubs', 'comps', 'fp', 'season']);
  assert.deepEqual((await book.matches('42', 2030, 'c_me')).map(brief)[1], '2030-08-10 Harbour Town 2-1 Millbrook');
  const earlier = structuredClone(s);
  done(s.fixtures[2], 1, 2); s.calendarDate = '2030-08-24';
  book.handle(store, 'advance'); await book.idle();
  assert.equal(stores.get('days').rows.size, 4);
  store.state = earlier; book.handle(store, 'load'); await book.idle();
  assert.equal(stores.get('days').rows.size, 3);
  await db.deleteSeason('42', 2030);
  assert.equal(stores.get('days').rows.size + stores.get('seasons').rows.size, 0);
});

test('a league on a calendar year: loading a save keeps the results the save no longer holds of the other competitions', async () => {
  const { book } = makeBook();
  const loc = (id, date, h, a, hs, as) => done(fx(id, date, h, a, { leagueId: 'loc_z', localSeason: Number(date.slice(0, 4)) }), hs, as);
  const s = career();
  s.fixtures.push(loc('2030_z1', '2030-09-01', 'c_c', 'c_d', 4, 0), loc('2030_z2', '2030-11-01', 'c_d', 'c_c', 1, 0));
  const store = storeOf(s);
  book.handle(store, 'load'); await book.idle();
  // The calendar-year league starts its next season in January: its old matches leave the career, the July-to-June season goes on.
  s.fixtures = s.fixtures.filter(f => f.leagueId !== 'loc_z');
  s.fixtures.push(loc('2031_z1', '2031-02-01', 'c_c', 'c_d', 2, 2));
  s.calendarDate = '2031-02-01';
  store.state = structuredClone(s); // saved and loaded again
  book.handle(store, 'load'); await book.idle();
  assert.deepEqual((await book.matches('42', 2030, 'c_c')).map(brief),
    ['2030-08-10 Oak Vale 0-0 Riverside', '2030-09-01 Oak Vale 4-0 Riverside', '2030-11-01 Riverside 1-0 Oak Vale', '2031-02-01 Oak Vale 2-2 Riverside']);
});
