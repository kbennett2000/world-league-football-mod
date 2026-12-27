// WLF mod panel: curse, bless, team curse, team bless and ca-ching for World League Football, plus the pre-match squad bless.
// Loaded by the game as /assets/wlf-mod.js (a <script type="module"> added to dist/index.html by tools/patch.mjs).
// It talks to the game only through the store the patch exposes as globalThis.__wlfModStore, and changes the career only through
// the game's own editor entry point, store.liveEdit(action), so the game's checks, recalculation and saving all apply.
// The logic is plain functions (exported for tests/panel.test.mjs). The panel itself mounts only in a browser.

/** Defaults from wlf-mod.config.json, written in here by tools/patch.mjs at apply time. */
export const BUILT_IN_CONFIG = /*WLF_MOD_CONFIG_START*/{"curseLastName":"curse","blessLastName":"bless","blessAggression":99,"curseAggression":99,"includeReputation":true,"cachingTarget":2000000000,"hotkey":"Ctrl+Shift+M","preMatchBless":true,"logoPreview":true,"inboxAfterMatch":true,"runUpTheScore":"off","weakenOpponent":"off","curseOpponent":false,"runUpStrength":{"low":1.5,"medium":2.5,"high":4},"weakenStrength":{"low":0.8,"medium":0.6,"high":0.4},"stayYoung":false,"stayYoungAge":25,"keepHappy":false,"stickToTactic":false,"simDecisions":false,"scorebook":true}/*WLF_MOD_CONFIG_END*/;
// The features the installer left out because the game changed ({feature: why}; filled in by the patcher like the config above).
// Only the core keeps the whole mod out of a game; each of these is left out by itself, with one line in the panel and the log.
export const GAME_OFF = /*WLF_MOD_OFF_START*/{}/*WLF_MOD_OFF_END*/;
export const OFF_TEXT = {
  inbox: 'Mark my inbox read after each match and Make the decisions for me are off because the game changed.',
  logos: 'Logo preview is off because the game changed.',
  injury: 'Team injure is off because the game changed.',
  bulk: 'Bulk edit teams is off because the game changed.',
  scorebook: "The scorebook's copy at the season change is off because the game changed (it still copies on load and after each day).",
};
/** The panel's plain lines for the features left out. */
export const offLines = (off = GAME_OFF) => Object.keys(off ?? {}).filter(k => OFF_TEXT[k]).map(k => OFF_TEXT[k]);
/** One [wlf-mod] log line per feature left out. */
export function logOff(off = GAME_OFF, log = console) {
  for (const k of Object.keys(off ?? {})) if (OFF_TEXT[k]) { try { log.warn(`[wlf-mod] ${k}: off, the game changed (${String(off[k]).slice(0, 200)})`); } catch { /* no console */ } }
}

/** The game's 24 abilities and 9 ability components (checked against the game's own lists by the patcher). */
export const ABILITIES = ['pace', 'accel', 'stamina', 'strength', 'aerial', 'passing', 'vision', 'crossing', 'dribbling', 'technique',
  'finishing', 'longShots', 'tackling', 'marking', 'offBall', 'composure', 'aggression', 'decisions', 'reflexes', 'handling',
  'gkPositioning', 'kicking', 'freeKick', 'penalty'];
export const COMPONENTS = ['heading', 'jumping', 'firstTouch', 'goalkeeperAerial', 'positioning', 'workRate', 'agility', 'oneOnOnes',
  'commandOfArea'];

/** The game's limits (docs/developers/FINDINGS.md 7.2, 7.3, 7.5). */
export const LIMITS = {
  name: [2, 48], namePart: [1, 40],
  rating: [1, 99], ability: [1, 99], weakFoot: [1, 5], form: [1, 10], reputation: [0, 100],
  money: 2000000000,
};

export const SETTINGS_KEY = 'wlf-mod.settings';

// ---------------------------------------------------------------------------------------------------------------------------
// Search and lists

/** The game editor's search key: lower case, accents removed. */
export function normalize(text) {
  return String(text ?? '').toLocaleLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

/** Players whose name contains the query (2+ characters), best rating first, at most `limit`, like the game's editor search. */
export function searchPlayers(state, query, limit = 30) {
  const q = normalize(String(query ?? '').trim());
  if (!state || q.length < 2) return [];
  const clubName = new Map((state.teams ?? []).map(t => [t.id, t.name]));
  const hits = [];
  for (const [teamId, list] of Object.entries(state.playersMap ?? {})) {
    for (const p of list ?? []) if (normalize(p.name).includes(q)) hits.push({ player: p, clubId: teamId, club: clubName.get(teamId) ?? '' });
  }
  for (const p of state.freeAgents ?? []) if (normalize(p.name).includes(q)) hits.push({ player: p, clubId: null, club: 'Free agent' });
  hits.sort((a, b) => (b.player.rating ?? 0) - (a.player.rating ?? 0));
  return hits.slice(0, limit);
}

/** Clubs whose name contains the query (2+ characters), highest reputation first, at most `limit`. */
export function searchClubs(state, query, limit = 30) {
  const q = normalize(String(query ?? '').trim());
  if (!state || q.length < 2) return [];
  return (state.teams ?? []).filter(t => normalize(t.name).includes(q))
    .sort((a, b) => (b.reputation ?? 0) - (a.reputation ?? 0)).slice(0, limit);
}

/** Every first-team player of a club (state.playersMap[teamId]), best rating first. */
export function clubPlayers(state, teamId) {
  return [...(state?.playersMap?.[teamId] ?? [])].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
}

/** A player by id, with the club whose list holds them. */
export function findPlayer(state, id) {
  for (const [teamId, list] of Object.entries(state?.playersMap ?? {})) {
    const player = (list ?? []).find(p => p.id === id);
    if (player) return { player, clubId: teamId };
  }
  const free = (state?.freeAgents ?? []).find(p => p.id === id);
  return free ? { player: free, clubId: null } : null;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Names

/** Collapses whitespace and trims, as the game does. */
export function cleanName(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

/** Whether text (already cleaned) fits [min, max] characters and has at least one letter: the game's rule (K9). */
export function nameFits(text, [min, max]) {
  return typeof text === 'string' && text.length >= min && text.length <= max && /\p{L}/u.test(text);
}

/** Checks a last name typed by the user (1-40 characters, at least one letter). */
export function checkLastName(lastName) {
  const last = cleanName(lastName);
  if (!nameFits(last, LIMITS.namePart)) return { ok: false, error: `Last name must be ${LIMITS.namePart[0]}-${LIMITS.namePart[1]} characters and contain a letter.` };
  return { ok: true, lastName: last };
}

/** The new name fields for a player: first name kept, last name replaced, full name rebuilt (2-48 characters). */
export function buildName(player, lastName) {
  const last = checkLastName(lastName);
  if (!last.ok) return last;
  const first = cleanName(player?.firstName);
  const name = first ? `${first} ${last.lastName}` : last.lastName;
  if (!nameFits(name, LIMITS.name)) return { ok: false, error: `Full name "${name}" must be ${LIMITS.name[0]}-${LIMITS.name[1]} characters.` };
  return { ok: true, lastName: last.lastName, name };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Payloads

/**
 * Whether the game's editor can change this player's abilities. It mirrors both of the game's checks: the editor refuses a profile
 * that is not version 2 or is a catalogue reference (ref 1), and it then rebuilds the profile with the game's profile reader, which
 * only accepts a version-2 profile from source "wlf" with a rating of 1-100 and a values object. A profile that passes the first
 * check but not the second makes the game's editor throw halfway through (rating and potential written, abilities not), so such
 * players get the rating-only payload instead.
 */
export function canEditAbilities(player) {
  const k = player?.abilityProfile;
  if (!k || typeof k !== 'object' || k.version !== 2 || k.source !== 'wlf' || k.ref === 1) return false;
  if (typeof k.rating !== 'number' || !Number.isFinite(k.rating) || k.rating < 1 || k.rating > 100) return false;
  return !!k.values && typeof k.values === 'object' && !Array.isArray(k.values);
}

/** The liveEdit action for curse ('curse') or bless ('bless') of one player. Returns {ok, payload, ratingOnly} or {ok:false, error}. */
export function playerPayload(player, mode, lastName, config = BUILT_IN_CONFIG) {
  const stats = statsPayload(player, mode, config);
  if (!stats.ok) return stats;
  const names = buildName(player, lastName);
  if (!names.ok) return names;
  const { kind, id, ...rest } = stats.payload;
  return { ok: true, payload: { kind, id, name: names.name, lastName: names.lastName, ...rest }, ratingOnly: stats.ratingOnly };
}

/** The aggression bless or curse sets: blessAggression / curseAggression from the settings, or the ability's max / min if unset. */
export function aggressionFor(config, bless) {
  const v = config?.[bless ? 'blessAggression' : 'curseAggression'];
  return validAggression(v) ? v : bless ? LIMITS.ability[1] : LIMITS.ability[0];
}

const validAggression = v => Number.isInteger(v) && v >= LIMITS.ability[0] && v <= LIMITS.ability[1];

/** The config with the panel's saved aggression settings applied (what Curse, Bless and the pre-match bless use). */
export function effectiveConfig(config, settings) {
  return { ...config, blessAggression: settings.blessAggression, curseAggression: settings.curseAggression };
}

/** The stat changes of curse or bless for one player, with no name fields (nobody is renamed). Returns {ok, payload, ratingOnly}. */
export function statsPayload(player, mode, config = BUILT_IN_CONFIG) {
  if (mode !== 'curse' && mode !== 'bless') return { ok: false, error: `Unknown action ${mode}` };
  if (!player || typeof player.id !== 'string') return { ok: false, error: 'No player' };
  const bless = mode === 'bless';
  const hi = LIMITS.ability[1], lo = LIMITS.ability[0];
  const top = bless ? hi : lo;
  const payload = {
    kind: 'player.set', id: player.id,
    rating: bless ? LIMITS.rating[1] : LIMITS.rating[0],
    potential: bless ? LIMITS.rating[1] : LIMITS.rating[0],
    weakFoot: bless ? LIMITS.weakFoot[1] : LIMITS.weakFoot[0],
    form: bless ? LIMITS.form[1] : LIMITS.form[0],
  };
  if (config.includeReputation) payload.reputation = bless ? LIMITS.reputation[1] : LIMITS.reputation[0];
  const ratingOnly = !canEditAbilities(player);
  if (!ratingOnly) {
    const abilities = {};
    for (const key of ABILITIES) abilities[key] = top;
    // Aggression is temperament (more fouls and cards when high), so it has its own setting for bless and for curse (1-99).
    abilities.aggression = aggressionFor(config, bless);
    const components = {};
    for (const key of COMPONENTS) components[key] = top;
    payload.abilities = abilities;
    payload.components = components;
  }
  return { ok: true, payload, ratingOnly };
}

/**
 * Whether a player already holds every value a player.set payload would write, read where the game's editor writes them
 * (rating, potential, weakFoot, reputation on the player; form as formScore; abilities and components in abilityProfile).
 * When true, sending the payload would change nothing.
 */
export function alreadyAt(player, payload) {
  for (const key of ['rating', 'potential', 'weakFoot', 'reputation']) if (key in payload && player?.[key] !== payload[key]) return false;
  if ('form' in payload && player?.formScore !== payload.form) return false;
  const profile = player?.abilityProfile;
  for (const [key, value] of Object.entries(payload.abilities ?? {})) if (profile?.values?.[key] !== value) return false;
  for (const [key, value] of Object.entries(payload.components ?? {})) if (profile?.components?.[key] !== value) return false;
  return true;
}

/** Whether a player carries one of the curse last names (the panel's setting or the config's), so the panel cursed him. */
export function isCursed(player, curseNames) {
  const last = typeof player?.lastName === 'string' ? player.lastName.trim().toLowerCase() : '';
  return !!last && curseNames.some(n => typeof n === 'string' && n.trim().toLowerCase() === last);
}

/**
 * The pre-match bless actions for the user's first-team squad (playersMap[userTeamId]): one per player not already blessed.
 * Players the panel cursed (last name = a curse last name) are left alone, so the next match does not undo a curse.
 */
export function preMatchBlessPayloads(state, config = BUILT_IN_CONFIG, curseNames = [config.curseLastName]) {
  const payloads = [];
  let skipped = 0, cursed = 0;
  for (const player of state?.playersMap?.[state?.userTeamId] ?? []) {
    if (isCursed(player, curseNames)) { cursed++; continue; }
    const built = statsPayload(player, 'bless', config);
    if (!built.ok) continue;
    if (alreadyAt(player, built.payload)) skipped++;
    else payloads.push(built.payload);
  }
  return { payloads, skipped, cursed };
}

/**
 * Pre-match bless, called by the patched game right before each of the user's matches (after heal, bans, energy and morale).
 * Sends nothing when the setting is off, when the match is being resumed or is already played, or when the editor is blocked.
 * Returns how many players the game changed.
 */
export function runPreMatchBless(store, match, config = BUILT_IN_CONFIG, storage = null) {
  const settings = loadSettings(storage, config);
  if (!settings.preMatchBless) return 0;
  const state = store?.state;
  if (!state?.userTeamId || !match || match.played || (state.pendingMatch && state.pendingMatch.fixtureId === match.id)) return 0;
  const block = store.liveEditStatus?.()?.block;
  if (block) { console.warn(`[wlf-mod] pre-match bless: editor blocked (${block})`); return 0; }
  const { payloads, cursed } = preMatchBlessPayloads(state, effectiveConfig(config, settings), [settings.curseLastName, config.curseLastName]);
  if (cursed) console.info(`[wlf-mod] pre-match bless: ${cursed} cursed player(s) left as they are`);
  let done = 0;
  // Each player on his own: one refused or failing player never stops the rest.
  for (const payload of payloads) {
    const result = safeEdit(store, payload);
    if (result?.success) done++;
    else console.warn(`[wlf-mod] pre-match bless ${payload.id}: ${describeResult(result)}`);
  }
  return done;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Squad steps that run before the match-day heal/bans/energy/morale (globalThis.__wlfModSquadFirst), and once when switched on.

/** Stay young: the ages the panel accepts (the game's editor accepts 15-45). */
export const STAY_YOUNG_AGES = [18, 40];
export const validStayYoungAge = n => Number.isInteger(n) && n >= STAY_YOUNG_AGES[0] && n <= STAY_YOUNG_AGES[1];

/** One player.set {age} for each first-team player of the user's club older than `age`. Younger players are left alone. */
export function stayYoungPayloads(state, age) {
  if (!validStayYoungAge(age)) return [];
  return (state?.playersMap?.[state?.userTeamId] ?? [])
    .filter(p => p && typeof p.id === 'string' && Number.isFinite(p.age) && p.age > age)
    .map(p => ({ kind: 'player.set', id: p.id, age }));
}

/**
 * Keep everyone happy: what holds a player's morale down and stops contract talks (the game caps morale at 49 for a dispute or a
 * transfer request, 59 when unsettled, and a player on a transfer request refuses to discuss a contract). Returns the reasons, or [].
 */
export function unhappyReasons(p) {
  const why = [];
  if (p?.story?.kind === 'dispute') why.push('dispute');
  if (p?.transferRequest) why.push('transfer request');
  if (p?.unsettled) why.push('unsettled');
  return why;
}

/** The game's own editor action that ends all three (player.settle), for each unhappy first-team player of the user's club. */
export function keepHappyPayloads(state) {
  return (state?.playersMap?.[state?.userTeamId] ?? []).filter(p => p && typeof p.id === 'string' && unhappyReasons(p).length).map(p => ({ kind: 'player.settle', id: p.id }));
}

/** Keep everyone happy now: {changed, line, warn} (line is null when nobody was unhappy). Each player on his own. */
export function runKeepHappy(store) {
  const state = store?.state;
  const byId = new Map((state?.playersMap?.[state?.userTeamId] ?? []).map(p => [p.id, p]));
  const done = [], refused = [];
  for (const payload of keepHappyPayloads(state)) {
    const p = byId.get(payload.id), why = unhappyReasons(p).join(', ');
    const result = safeEdit(store, payload);
    if (result?.success) done.push(`${p?.name ?? payload.id} (${why})`);
    else refused.push(`${p?.name ?? payload.id}: ${describeResult(result)}`);
  }
  if (!done.length && !refused.length) return { changed: 0, line: null };
  const parts = [];
  if (done.length) parts.push(`${done.length} settled: ${done.join(', ')}`);
  if (refused.length) parts.push(`not changed: ${refused.join('; ')}`);
  return { changed: done.length, line: `keep everyone happy: ${parts.join('; ')}`, warn: refused.length > 0 };
}

// Keep this club miserable (FINDINGS 16): every first-team player of each chosen club kept at the game's lowest morale (10, through
// the editor's player.set, so the career is marked edited as by any editor change) and unsettled (the game has no editor action that
// unsettles a player, so the flag is set on the player with the game's own reason "Fallen out with the club"). Never a transfer
// request, so the club doesn't empty out. The game takes "unsettled" away by itself after a while; the mod puts it back on each of his
// match days (after the game's own morale step and the pre-match bless) and once straight away. The chosen clubs are kept per career
// in the mod's settings storage. Turning a club off settles its players with the game's own action (player.settle).
export const MISERABLE_KEY = 'wlf-mod-miserable';
export const MISERABLE = { morale: 10, reason: 'request.why.DISPUTE' };
/** The clubs kept miserable in this career (ids). */
export function miserableClubs(storage, state) {
  const career = careerKey(state);
  if (!career) return [];
  try { const all = JSON.parse(storage?.getItem(MISERABLE_KEY) ?? '{}'); return Array.isArray(all?.[career]) ? all[career].filter(id => typeof id === 'string') : []; } catch { return []; }
}
/** Turns one club on or off for this career. Returns the new list. */
export function setMiserable(storage, state, clubId, on) {
  const career = careerKey(state);
  if (!career || typeof clubId !== 'string') return [];
  let all = {};
  try { all = JSON.parse(storage?.getItem(MISERABLE_KEY) ?? '{}') ?? {}; } catch { all = {}; }
  const now = new Set(Array.isArray(all[career]) ? all[career] : []);
  if (on) now.add(clubId); else now.delete(clubId);
  if (now.size) all[career] = [...now]; else delete all[career];
  storage?.setItem(MISERABLE_KEY, JSON.stringify(all));
  return [...now];
}
/** Makes every first-team player of one club miserable now: {changed, line, warn}. Each player on his own. */
export function runMiserable(store, clubId) {
  const state = store?.state, club = (state?.teams ?? []).find(t => t.id === clubId);
  if (!club) return { changed: 0, line: null };
  let changed = 0; const refused = [];
  for (const p of state.playersMap?.[clubId] ?? []) {
    if (!p || typeof p.id !== 'string') continue;
    let did = false;
    if ((p.morale ?? 100) > MISERABLE.morale) {
      const r = safeEdit(store, { kind: 'player.set', id: p.id, morale: MISERABLE.morale });
      if (r?.success) did = true; else { refused.push(`${p.name ?? p.id}: ${describeResult(r)}`); continue; }
    }
    if (!p.unsettled) { p.unsettled = true; p.unsettledReason = { key: MISERABLE.reason }; did = true; }
    if (did) changed++;
  }
  const parts = [`${club.name}: ${changed} made miserable`];
  if (refused.length) parts.push(`not changed: ${refused.join('; ')}`);
  return { changed, line: changed || refused.length ? `keep miserable: ${parts.join('; ')}` : null, warn: refused.length > 0 };
}
/** Settles every unsettled player of one club with the game's own action (when a club is turned off). */
export function settleClub(store, clubId) {
  let done = 0;
  for (const p of store?.state?.playersMap?.[clubId] ?? []) {
    if (!p || !unhappyReasons(p).length) continue;
    if (safeEdit(store, { kind: 'player.settle', id: p.id })?.success) done++;
  }
  return done;
}
/** Every chosen club made miserable again (on his match days and when one is switched on). Returns {changed, text, warn} or null. */
export function runMiserableAll(store, storage, { log = console } = {}) {
  const ids = miserableClubs(storage, store?.state);
  if (!ids.length) return null;
  const block = squadStepBlock(store);
  if (block) return { changed: 0, text: `keep miserable skipped (${block})` };
  let changed = 0, warn = false;
  for (const id of ids) {
    try {
      const r = runMiserable(store, id);
      changed += r.changed;
      if (r.line) { (r.warn ? log.warn : log.info).call(log, `[wlf-mod] ${r.line}`); warn ||= !!r.warn; }
    } catch (e) { warn = true; try { log.warn(`[wlf-mod] keep miserable ${id}: error ${String(e?.message ?? e).slice(0, 200)}`); } catch { /* no log */ } }
  }
  return { changed, text: `keep miserable ${changed}`, warn };
}

/** Why the squad steps can't run now (no career, editor blocked, a match live or pending), or null. */
export function squadStepBlock(store) {
  const state = store?.state;
  if (!state?.userTeamId) return 'No career is open.';
  if (state.pendingMatch) return 'Not while a match is unfinished.';
  if (store.liveOn || store.liveScreenHeld) return 'Not available while a match is on.';
  return blockReason(store);
}

/** Stay young now: {changed, line} (line is null when nobody needed changing). Each player on his own. */
export function runStayYoung(store, age) {
  const state = store?.state;
  const byId = new Map((state?.playersMap?.[state?.userTeamId] ?? []).map(p => [p.id, p]));
  const done = [], refused = [];
  for (const payload of stayYoungPayloads(state, age)) {
    const p = byId.get(payload.id), was = p?.age;
    const result = safeEdit(store, payload);
    if (result?.success) done.push(`${p?.name ?? payload.id} (${was})`);
    else refused.push(`${p?.name ?? payload.id}: ${describeResult(result)}`);
  }
  if (!done.length && !refused.length) return { changed: 0, line: null };
  const parts = [];
  if (done.length) parts.push(`${done.length} set to ${age}: ${done.join(', ')}`);
  if (refused.length) parts.push(`not changed: ${refused.join('; ')}`);
  return { changed: done.length, line: `stay young: ${parts.join('; ')}`, warn: refused.length > 0 };
}

/**
 * The squad steps, called by the patched game on match days before heal, bans, energy and morale (and by the panel when a step is
 * switched on). Returns {changed, text, warn} for the game's pre-match line; each step writes its own [wlf-mod] line naming who was
 * changed. A failing step never stops the others, nor the game's steps after these.
 */
export function runSquadFirst(store, match, config = BUILT_IN_CONFIG, storage = null, { log = console } = {}) {
  const settings = loadSettings(storage, config);
  if (!settings.stayYoung && !settings.keepHappy) return null;
  if (match && (match.played || store?.state?.pendingMatch)) return null;
  const block = squadStepBlock(store);
  if (block) return { changed: 0, text: `squad steps skipped (${block})` };
  let changed = 0, warn = false;
  const text = [];
  // Keep everyone happy first, so the match day's morale step after these can take morale to 100. Not when his own club is kept
  // miserable: that wins.
  if (settings.keepHappy && !miserableClubs(storage, store?.state).includes(store?.state?.userTeamId)) {
    try {
      const r = runKeepHappy(store);
      changed += r.changed;
      text.push(`keep happy ${r.changed}`);
      if (r.line) { (r.warn ? log.warn : log.info).call(log, `[wlf-mod] ${r.line}`); warn ||= !!r.warn; }
    } catch (e) { warn = true; text.push(`keep happy error ${String(e?.message ?? e).slice(0, 200)}`); }
  }
  if (settings.stayYoung) {
    try {
      const r = runStayYoung(store, settings.stayYoungAge);
      changed += r.changed;
      text.push(`stay young ${r.changed}`);
      if (r.line) { (r.warn ? log.warn : log.info).call(log, `[wlf-mod] ${r.line}`); warn ||= !!r.warn; }
    } catch (e) { warn = true; text.push(`stay young error ${String(e?.message ?? e).slice(0, 200)}`); }
  }
  return { changed, text: text.join(', '), warn };
}

/** Registers the squad steps where the patched game looks for them (globalThis.__wlfModSquadFirst). */
export function installSquadFirst(target, config = BUILT_IN_CONFIG, storage = null) {
  target.__wlfModSquadFirst = (store, match) => runSquadFirst(store, match, config, storage);
}

// Between matches: stay young, keep everyone happy (with the morale step that goes with it) and keep miserable also run once the
// calendar has finished moving (after Continue stops, on whatever day), once after the season change has ended, and after a career
// is loaded, so nothing that turns bad between matches (above all at the summer's season change) stays visible until the next match
// day. The game's hooks that already tell the panel about each calendar advance, load and season change step (the scorebook's)
// poke a timer; the run comes `wait` ms after the last poke, and only when the game is idle: never during the walk, the season
// change, a live or unfinished match, the game's own processing, a shared career or while saving is blocked. The bless, heal, bans
// and energy stay on match days. One log line only when something changed.
export const BETWEEN = { wait: 1200 };

/** Whether the game is still busy (walking, changing season, playing or processing a match): the run waits for it. */
export function gameBusy(store, turning = false) {
  return !!(turning || store?.walking || store?.notifyMuted || store?.liveOn || store?.liveScreenHeld || store?.__wlfModPreparing
    || store?.state?.pendingMatch);
}

/** The between-matches run itself. Quiet (null) when it can't or needn't run; one line when something changed. */
export function runBetweenMatches(store, config = BUILT_IN_CONFIG, storage = null, { log = console } = {}) {
  const state = store?.state;
  if (!state?.userTeamId || state.manager?.sacked || store.sharedClock || store.placeholder || store.saveBlocked || squadStepBlock(store)) return null;
  const settings = loadSettings(storage, config);
  const own = miserableClubs(storage, state).includes(state.userTeamId);
  const parts = [];
  let changed = 0, warn = false;
  const first = runSquadFirst(store, null, config, storage, { log });
  if (first?.changed) { changed += first.changed; parts.push(first.text); }
  warn ||= !!first?.warn;
  if (settings.keepHappy && !own) {
    try {
      const r = store.liveEdit({ kind: 'club.squad', id: state.userTeamId, deed: 'morale' });
      if (r?.success) { changed++; parts.push('morale ok'); } else if (String(r?.key ?? '') !== 'ledit.club.error.squad.morale') { warn = true; parts.push(`morale refused (${r?.key ?? 'no result'})`); }
    } catch (e) { warn = true; parts.push(`morale error ${String(e?.message ?? e).slice(0, 200)}`); }
  }
  const mis = runMiserableAll(store, storage, { log });
  if (mis?.changed) { changed += mis.changed; parts.push(mis.text); }
  warn ||= !!mis?.warn;
  if (changed || warn) {
    try { (warn ? log.warn : log.info).call(log, `[wlf-mod] between matches: ${parts.join(', ')}`); } catch { /* no log */ }
    try { store.notify?.(); } catch { /* the screens refresh on their own later */ }
  }
  return { changed, warn };
}

/** The timer the game's hooks poke (phase 'advance', 'load', 'turn', 'turned'); runs once the game has been idle for `wait` ms. */
export function createBetweenMatches({ run, timers = globalThis, wait = BETWEEN.wait } = {}) {
  let timer = null, store = null, turning = false;
  const fire = () => {
    timer = null;
    if (!store) return;
    if (gameBusy(store, turning)) { timer = timers.setTimeout(fire, wait); return; }
    try { run(store); } catch { /* never in the game's way */ }
  };
  return {
    poke(s, phase) {
      store = s;
      if (phase === 'turn') turning = true; else if (phase === 'turned') turning = false;
      if (timer) timers.clearTimeout(timer);
      timer = timers.setTimeout(fire, wait);
    },
    pending: () => timer !== null,
  };
}

export function installBetweenMatches(target, config = BUILT_IN_CONFIG, storage = null, opts = {}) {
  const b = createBetweenMatches({ run: store => runBetweenMatches(store, config, storage), ...opts });
  target.__wlfModBetween = (store, phase) => { try { b.poke(store, phase); } catch { /* never in the game's way */ } };
  return b;
}

/** Registers the pre-match bless where the patched game looks for it (globalThis.__wlfModPreMatch). */
export function installPreMatch(target, config = BUILT_IN_CONFIG, storage = null) {
  // Keep miserable runs last of the match day's steps, after the game's morale step and the bless, so it wins over both for his club.
  target.__wlfModPreMatch = (store, match) => {
    let n = runPreMatchBless(store, match, config, storage) | 0;
    try { n += runMiserableAll(store, storage)?.changed ?? 0; } catch (e) { try { console.warn(`[wlf-mod] keep miserable: error ${String(e?.message ?? e).slice(0, 200)}`); } catch { /* no console */ } }
    return n;
  };
}

/** The liveEdit action for ca-ching: the user's club's money set to the target (2,000,000,000), or a reason it is not needed. */
export function cachingPayload(state, config = BUILT_IN_CONFIG) {
  const target = config.cachingTarget;
  if (!Number.isSafeInteger(target) || target < 1 || target > LIMITS.money) return { ok: false, error: 'cachingTarget is out of range' };
  const clubId = state?.userTeamId;
  const club = clubId ? (state.teams ?? []).find(t => t.id === clubId) : undefined;
  if (!club) return { ok: false, error: 'You are not managing a club.' };
  if (Math.round(club.budget ?? 0) >= target) return { ok: false, error: `${club.name} already has ${money(club.budget)}.` };
  return { ok: true, payload: { kind: 'club.cash', id: club.id, mode: 'set', amount: target }, club };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Running actions against the game store

/** Why editing is blocked right now (no career, shared career, a match on), or null. */
export function blockReason(store) {
  if (!store || typeof store.liveEdit !== 'function') return 'The game is still loading.';
  const status = typeof store.liveEditStatus === 'function' ? store.liveEditStatus() : null;
  const key = status?.block;
  if (!key) return null;
  return {
    'ledit.block.noCareer': 'No career is open.',
    'ledit.block.shared': 'Not available in a shared (multiplayer) career.',
    'ledit.block.match': 'Not available while a match is on.',
  }[key] ?? key;
}

function describeResult(result) {
  if (result?.success) return 'done';
  if (result?.error) return `error (${result.error})`;
  return result?.key ? `refused (${result.key})` : 'refused';
}

/** store.liveEdit, but an exception thrown inside the game's editor comes back as a failed result instead of escaping. */
export function safeEdit(store, payload) {
  try {
    return store.liveEdit(payload);
  } catch (e) {
    return { success: false, error: String(e?.message ?? e).slice(0, 300) };
  }
}

/** Curse or bless one player. Returns {ok, lines}. */
export function runPlayer(store, playerId, mode, lastName, config = BUILT_IN_CONFIG) {
  const block = blockReason(store);
  if (block) return { ok: false, lines: [block] };
  const found = findPlayer(store.state, playerId);
  if (!found) return { ok: false, lines: ['Player not found.'] };
  const built = playerPayload(found.player, mode, lastName, config);
  if (!built.ok) return { ok: false, lines: [`${found.player.name}: ${built.error}`] };
  const before = found.player.name;
  const result = safeEdit(store, built.payload);
  const note = built.ratingOnly ? ' (rating only: the game does not allow editing this player\'s abilities)' : '';
  return { ok: !!result?.success, lines: [`${before} → ${built.payload.name}: ${describeResult(result)}${note}`] };
}

/** Curse or bless every first-team player of a club. Returns {ok, done, failed, lines}. */
export function runTeam(store, teamId, mode, lastName, config = BUILT_IN_CONFIG) {
  const block = blockReason(store);
  if (block) return { ok: false, done: 0, failed: 0, lines: [block] };
  const state = store.state;
  const club = (state.teams ?? []).find(t => t.id === teamId);
  if (!club) return { ok: false, done: 0, failed: 0, lines: ['Club not found.'] };
  const check = checkLastName(lastName);
  if (!check.ok) return { ok: false, done: 0, failed: 0, lines: [check.error] };
  const players = [...(state.playersMap?.[teamId] ?? [])];
  const lines = [];
  let done = 0, failed = 0, ratingOnly = 0;
  for (const p of players) {
    const built = playerPayload(p, mode, lastName, config);
    if (!built.ok) { failed++; lines.push(`${p.name}: ${built.error}`); continue; }
    const result = safeEdit(store, built.payload);
    if (result?.success) { done++; if (built.ratingOnly) ratingOnly++; }
    else { failed++; lines.push(`${p.name}: ${describeResult(result)}`); }
  }
  lines.unshift(`${club.name}: ${done} of ${players.length} players ${mode === 'bless' ? 'blessed' : 'cursed'}`
    + (ratingOnly ? ` (${ratingOnly} rating only)` : '') + (failed ? `, ${failed} failed` : '') + '.');
  return { ok: failed === 0, done, failed, lines };
}

/** Ca-ching: raise the user's club money to the target. */
export function runCaching(store, config = BUILT_IN_CONFIG) {
  const block = blockReason(store);
  if (block) return { ok: false, lines: [block] };
  const built = cachingPayload(store.state, config);
  if (!built.ok) return { ok: false, lines: [built.error] };
  const result = safeEdit(store, built.payload);
  return { ok: !!result?.success, lines: [`${built.club.name}: money set to ${money(built.payload.amount)}: ${describeResult(result)}`] };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Team injury: the game editor's player.injure action for every first-team player of a club. The injuries, the longest time out and
// the injury names come from the game itself (globalThis.__wlfModInjury, put there by the patched main script: FINDINGS 11).

/** The game editor's starting choice (its injury dropdown and days box start here). */
export const INJURY_START = { kind: 'hamstring', days: 14 };

const plainKind = k => k.charAt(0).toUpperCase() + k.slice(1).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

/** The game's injuries and day limit: {ok, kinds: [{id, label}], maxDays} or {ok: false, error}. Never throws. */
export function injuryRules(source = globalThis.__wlfModInjury) {
  const fail = why => ({ ok: false, error: `Team injury isn't available: ${why}.` });
  try {
    if (!source || typeof source.kinds !== 'function' || typeof source.maxDays !== 'function') return fail('the game\'s injury list was not found');
    const list = source.kinds(), maxDays = source.maxDays();
    if (!Array.isArray(list) || !list.length || !list.every(k => typeof k === 'string' && /^[A-Za-z][\w-]*$/.test(k)) || new Set(list).size !== list.length) {
      return fail('the game\'s injury list is not what the mod expects');
    }
    if (!Number.isInteger(maxDays) || maxDays < 1) return fail('the game\'s longest injury is not what the mod expects');
    const kinds = list.map(id => {
      let label;
      try { label = typeof source.label === 'function' ? source.label(id) : undefined; } catch { label = undefined; }
      const good = typeof label === 'string' && label.trim() && !label.startsWith('health.kind.');
      return { id, label: good ? label.trim() : plainKind(id) };
    });
    return { ok: true, kinds, maxDays };
  } catch (e) {
    return fail(`error ${String(e?.message ?? e).slice(0, 200)}`);
  }
}

/** A time out in days, as the game editor allows it: a whole number from 1 to maxDays. */
export function checkDays(value, maxDays) {
  const n = typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(n) || n < 1 || n > maxDays) return { ok: false, error: `Time out must be a whole number of days from 1 to ${maxDays}.` };
  return { ok: true, days: n };
}

/** The game editor's injure action for one player (an existing injury is replaced by this one, as in the editor). */
export function injurePayload(player, injury, days) {
  return { kind: 'player.injure', id: player.id, injury, days };
}

export const isInjured = p => !!(p?.injury || p?.injuredWeeks);

/** For the confirm step: a note when the club is the user's own, whose match-day boost heals every injury on the next match day. */
export function ownClubNote(store, clubId) {
  const state = store?.state;
  if (!state || clubId !== state.userTeamId) return '';
  let next;
  try { next = typeof store.nextUserMatch === 'function' ? store.nextUserMatch() : undefined; } catch { next = undefined; }
  const when = next && !next.played && next.date ? ` (${next.date})` : '';
  return `\nThis is your club: the mod's match-day boost heals every injury in your squad on your next match day${when}, so this injury ends then and won't make anyone miss a match.`;
}

/** Injure every first-team player of a club. Returns {ok, done, failed, lines}. */
export function runTeamInjury(store, teamId, injury, days, rules = injuryRules()) {
  const block = blockReason(store);
  if (block) return { ok: false, done: 0, failed: 0, lines: [block] };
  if (!rules.ok) return { ok: false, done: 0, failed: 0, lines: [rules.error] };
  const state = store.state;
  const club = (state.teams ?? []).find(t => t.id === teamId);
  if (!club) return { ok: false, done: 0, failed: 0, lines: ['Club not found.'] };
  const kind = rules.kinds.find(k => k.id === injury);
  if (!kind) return { ok: false, done: 0, failed: 0, lines: [`"${injury}" is not one of the game's injuries.`] };
  const d = checkDays(days, rules.maxDays);
  if (!d.ok) return { ok: false, done: 0, failed: 0, lines: [d.error] };
  const players = [...(state.playersMap?.[teamId] ?? [])];
  const lines = [];
  let done = 0, failed = 0, replaced = 0;
  for (const p of players) {
    const was = isInjured(p);
    const result = safeEdit(store, injurePayload(p, kind.id, d.days));
    if (result?.success) { done++; if (was) replaced++; }
    else { failed++; lines.push(`${p.name}: ${describeResult(result)}`); }
  }
  lines.unshift(`${club.name}: ${done} of ${players.length} players injured (${kind.label}, ${d.days} days)`
    + (replaced ? `; ${replaced} already injured had their injury replaced by this one` : '') + (failed ? `, ${failed} failed` : '') + '.');
  return { ok: failed === 0, done, failed, lines };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Match day extras: run up the score (his team's team spirit raised), weaken the team he plays (its team spirit lowered) and curse
// the team he plays for that match only (every player of theirs who can appear plays with the curse's stats). The game hands each
// match setup of a manager's club to __wlfModMatchExtras (the patched liveMatchSetup and runEngine); a changed COPY is returned and
// played. Nothing the career holds is changed: the setup's player entries are new objects, and every changed one is replaced, never
// edited. A saved match keeps no setup, so a resumed match is set up (and changed) again the same way.

export const LEVELS = ['off', 'low', 'medium', 'high'];
export const DEFAULT_RUN_UP = { low: 1.5, medium: 2.5, high: 4 };
export const DEFAULT_WEAKEN = { low: 0.8, medium: 0.6, high: 0.4 };

const strengthOf = (table, fallback, level) => {
  const v = table?.[level];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback[level];
};

/** A copy of one player's match entry with the curse's stats (rating, weak foot, form, every ability and component at the minimum). */
export function cursedEntry(p, config = BUILT_IN_CONFIG) {
  const out = { ...p, rating: LIMITS.rating[0], weakFoot: LIMITS.weakFoot[0], form: LIMITS.form[0] };
  const k = p?.abilityProfile;
  if (k && typeof k === 'object' && k.values && typeof k.values === 'object') {
    const values = { ...k.values };
    for (const key of ABILITIES) if (key in values) values[key] = LIMITS.ability[0];
    if ('aggression' in values) values.aggression = aggressionFor(config, false);
    const profile = { ...k, values };
    if (k.components && typeof k.components === 'object') {
      profile.components = { ...k.components };
      for (const key of COMPONENTS) if (key in profile.components) profile.components[key] = LIMITS.ability[0];
    }
    out.abilityProfile = profile;
  }
  return out;
}

/**
 * The match setup to play for this fixture: a changed copy when the fixture is his club's and an extra is on, else null (play the
 * game's own). `settings` are the panel's (loadSettings). Returns { input, line } or null.
 */
export function matchExtras(store, fixture, input, settings, config = BUILT_IN_CONFIG) {
  const s = store?.state, me = s?.userTeamId;
  if (!me || !fixture || !input?.home || !input?.away) return null;
  const mine = fixture.homeTeamId === me ? 'home' : fixture.awayTeamId === me ? 'away' : null;
  if (!mine) return null;
  const runUp = LEVELS.includes(settings?.runUpTheScore) ? settings.runUpTheScore : 'off';
  const weaken = LEVELS.includes(settings?.weakenOpponent) ? settings.weakenOpponent : 'off';
  const curse = settings?.curseOpponent === true;
  if (runUp === 'off' && weaken === 'off' && !curse) return null;
  if (store.sharedClock) return { input: null, line: `${fixture.id}: skipped, shared career` };
  const theirs = mine === 'home' ? 'away' : 'home';
  const out = { ...input, home: { ...input.home }, away: { ...input.away } };
  // The game's own values, for the quick engine (instantPlan): wlfOwn holds the spirit and players this copy replaced.
  const own = k => (out[k].wlfOwn ??= { spirit: input[k].spirit, starters: input[k].starters, bench: input[k].bench });
  const parts = [];
  const spirit = side => (typeof side.spirit === 'number' && Number.isFinite(side.spirit) && side.spirit > 0 ? side.spirit : 1);
  if (runUp !== 'off') {
    const k = strengthOf(config.runUpStrength, DEFAULT_RUN_UP, runUp);
    own(mine); out[mine].spirit = spirit(input[mine]) * k;
    parts.push(`run up the score ${runUp} (team spirit x${k})`);
  }
  if (weaken !== 'off') {
    const k = strengthOf(config.weakenStrength, DEFAULT_WEAKEN, weaken);
    own(theirs); out[theirs].spirit = spirit(input[theirs]) * k;
    parts.push(`weaken the team I'm playing ${weaken} (their team spirit x${k})`);
  }
  if (curse) {
    const side = out[theirs];
    own(theirs);
    side.starters = (input[theirs].starters ?? []).map(p => cursedEntry(p, config));
    side.bench = (input[theirs].bench ?? []).map(p => cursedEntry(p, config));
    parts.push(`curse the team I'm playing (${side.starters.length + side.bench.length} players, this match only)`);
  }
  return { input: out, line: `${fixture.id} (${mine === 'home' ? 'home' : 'away'}): ${parts.join(', ')}` };
}

/** Registers __wlfModMatchExtras for the patched game. One log line per match (per fixture and way it is played). */
export function installMatchExtras(target, config = BUILT_IN_CONFIG, storage = null) {
  const logged = new Set();
  const say = (key, line) => { if (!logged.has(key)) { logged.add(key); try { console.info(line); } catch { /* no console */ } } };
  target.__wlfModMatchExtras = (store, fixture, input, how) => {
    const settings = loadSettings(storage, config);
    const r = matchExtras(store, fixture, input, settings, config);
    if (r) say(`${fixture?.id}:${how}`, `[wlf-mod] match day extras [${how}] ${r.line}`);
    const stuck = stickTactic(store, fixture, r?.input ?? input, settings);
    if (stuck) { say(`${fixture?.id}:${how}:stick`, `[wlf-mod] stick to my tactic [${how}] ${fixture.id}: his own tactic changes only`); return stuck; }
    return r?.input ?? undefined;
  };
  target.__wlfModInstant = (store, input, probe) => {
    const t0 = Date.now(), plan = instantPlan(store, input, loadSettings(storage, config), probe, config), took = Date.now() - t0;
    const aim = p => (p.target === null ? '' : `, aimed at ${p.target} for his side (game's own ${p.base}, expected ${p.expected}, dial ${p.dial}, ${p.tried} seed${p.tried === 1 ? '' : 's'} tried, measured in ${took} ms)`);
    if (plan) plan.done = (result, ms) => { try { console.info(`[wlf-mod] instant result: ${result?.score?.[0]}-${result?.score?.[1]} in ${ms} ms${plan.mine === null ? '' : ` (shots: his side x${plan.mine}, the other x${plan.theirs}${aim(plan)})`}${plan.input[plan.side].wlfStick ? ', his tactic kept' : ''}`); } catch { /* no console */ } };
    return plan ?? undefined;
  };
}

// Stick to my tactic (FINDINGS 15): the engine refuses every tactic change it makes by itself (the assistant's game management by
// score and minute, the answer to a red card, the pre-set automatic tactics) for a side whose match setup carries wlfStick. Changes
// he makes himself during the match go through and then stick. Only his club's side is marked; the other club's own changes stay.
const sideOf = (store, input) => {
  const me = store?.state?.userTeamId;
  return !me || !input?.home || !input?.away ? null : input.home.id === me ? 'home' : input.away.id === me ? 'away' : null;
};
/** A copy of the match setup with his side marked to keep his tactic, or null (switch off, not his match, shared career). */
export function stickTactic(store, fixture, input, settings) {
  if (settings?.stickToTactic !== true || store?.sharedClock || !input?.home || !input?.away) return null;
  const me = store?.state?.userTeamId;
  const mine = fixture ? (fixture.homeTeamId === me ? 'home' : fixture.awayTeamId === me ? 'away' : null) : sideOf(store, input);
  if (!mine) return null;
  return { ...input, [mine]: { ...input[mine], wlfStick: true } };
}

// Instant results (FINDINGS 15): the Instant result button, holiday and a touchline ban play his match without the screen, which the
// game does with its quick engine. Since the December 2026 update that engine follows the two teams closely, so fixed strengths
// gave 7-0 against a strong club and 56-0 against a weak one. Instead, each match is measured first: the patched game hands over a
// probe that runs its quick engine on a setup (a few milliseconds each), and the mod finds, on one dial, the strengths at which his
// side is expected to score the target for the extras that are on. The dial goes through, in order: his shot rate from x0.1 up to
// x1 (the game's own everything else), both teams' spirit (his up to x4, theirs down to x0.4), his shot rate from x1 up to x6, then
// the curse's stats blended into the other side's players. The real match then plays at that point with its own seed, so the score
// varies naturally around the target. One draw of the quick engine spreads widely (25 to 52 at the same point), so the mod then
// settles the score: it tries up to INSTANT.tries seeds at that point (the match's own first) and plays the first one whose score
// is a win inside the band, the target +-15% (30 to 40 with everything on high), or the closest of them if none is. The other
// side's shots are cut by Weaken and Curse as before, so they score close to nothing.
// Targets: every extra on high aims at INSTANT.target goals; fewer or lower extras aim between the game's own expectation and that,
// by the square root of their share of the points (Run up and Weaken 1/2/3 for low/medium/high, the curse 3), so the first steps
// show clearly: low on both goes about half way, medium two thirds, the curse alone 58%. Where the game's own expectation is
// already at or above a target below high, his side plays as it would (only the other side's shots are cut). With every extra off
// the game's quick engine plays as it is (with his side on "stick to plan" when Stick to my tactic is on).
export const INSTANT = {
  target: 35, points: { off: 0, low: 1, medium: 2, high: 3 }, cursePoints: 3,
  theirShots: { off: 1, low: 0.6, medium: 0.3, high: 0.1 }, curseShots: 0.5,
  seeds: 6, steps: 7, dial: [0, 4], band: 0.15, tries: 12,
};
const MAX_POINTS = INSTANT.points.high * 2 + INSTANT.cursePoints;
/** A copy of one player's match entry part way to the curse's stats (t from 0, his own, to 1, the curse's). */
export function blendedEntry(p, t, config = BUILT_IN_CONFIG) {
  if (t <= 0) return p;
  const c = cursedEntry(p, config);
  if (t >= 1) return c;
  const mix = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.round(a + (b - a) * t) : b);
  const out = { ...p, rating: mix(p.rating, c.rating), weakFoot: mix(p.weakFoot, c.weakFoot), form: mix(p.form, c.form) };
  if (c.abilityProfile && p.abilityProfile) {
    const k = p.abilityProfile, values = { ...k.values };
    for (const key of Object.keys(c.abilityProfile.values)) values[key] = mix(k.values[key], c.abilityProfile.values[key]);
    out.abilityProfile = { ...k, values };
    if (k.components && c.abilityProfile.components) {
      out.abilityProfile.components = { ...k.components };
      for (const key of Object.keys(c.abilityProfile.components)) out.abilityProfile.components[key] = mix(k.components[key], c.abilityProfile.components[key]);
    }
  }
  return out;
}
/** The setup at point k of the dial (see above), from the game's own setup `own`. */
export function dialSetup(own, mine, k, theirShots, config = BUILT_IN_CONFIG) {
  const theirs = mine === 'home' ? 'away' : 'home', clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const shots = k < 1 ? 0.1 + 0.9 * clamp(k, 0, 1) : k < 2 ? 1 : Math.pow(6, clamp(k - 2, 0, 1));
  const lift = clamp(k - 1, 0, 1), t = clamp(k - 3, 0, 1);
  const spirit = side => (typeof side.spirit === 'number' && Number.isFinite(side.spirit) && side.spirit > 0 ? side.spirit : 1);
  const out = { ...own, [mine]: { ...own[mine], wlfShots: +shots.toFixed(3) }, [theirs]: { ...own[theirs], wlfShots: theirShots } };
  if (lift > 0) { out[mine].spirit = spirit(own[mine]) * Math.pow(4, lift); out[theirs].spirit = spirit(own[theirs]) * Math.pow(0.4, lift); }
  if (t > 0) { out[theirs].starters = (own[theirs].starters ?? []).map(p => blendedEntry(p, t, config)); out[theirs].bench = (own[theirs].bench ?? []).map(p => blendedEntry(p, t, config)); }
  return out;
}
/** His side's expected goals for a setup: the mean over INSTANT.seeds runs of the quick engine (seeds taken from the match's). */
export function expectedGoals(probe, inp, mine) {
  const at = mine === 'home' ? 0 : 1, base = (Number(inp.seed) >>> 0) || 1;
  let sum = 0;
  for (let j = 0; j < INSTANT.seeds; j++) sum += Number(probe({ ...inp, seed: (base + 7919 * (j + 1)) >>> 0 })?.score?.[at]) || 0;
  return sum / INSTANT.seeds;
}
/** The band an aimed score is settled into: the target +-INSTANT.band, rounded (30 to 40 for the full target of 35). */
export const instantBand = target => [Math.round(target * (1 - INSTANT.band)), Math.round(target * (1 + INSTANT.band))];
/** The setup with the first seed (the match's own, then others) whose score is a win for his side inside the band, or the one
 *  closest to the target if none of INSTANT.tries is; `tried` is how many seeds it ran. */
export function settleSeed(probe, inp, mine, target) {
  const at = mine === 'home' ? 0 : 1, [lo, hi] = instantBand(target), base = (Number(inp.seed) >>> 0) || 1;
  let best = null, bestMiss = Infinity, j = 0;
  for (; j < INSTANT.tries; j++) {
    const cand = j === 0 ? inp : { ...inp, seed: (base + 104729 * j) >>> 0 };
    const score = probe(cand)?.score, g = Number(score?.[at]) || 0, o = Number(score?.[1 - at]) || 0;
    if (g >= lo && g <= hi && g > o) return { input: cand, tried: j + 1 };
    const miss = Math.abs(g - target) + (g > o ? 0 : 1000);
    if (miss < bestMiss) { best = cand; bestMiss = miss; }
  }
  return { input: best ?? inp, tried: j };
}
/** How to play a match of his without the screen: {input, mine, theirs, target, expected}, or null for the game's own quick engine.
 *  `probe(setup)` runs the game's quick engine on a setup (given by the patched game); without it the dial stays at the spirit step. */
export function instantPlan(store, input, settings, probe = null, config = BUILT_IN_CONFIG) {
  const mine = sideOf(store, input);
  if (!mine || store?.sharedClock) return null;
  const runUp = LEVELS.includes(settings?.runUpTheScore) ? settings.runUpTheScore : 'off';
  const weaken = LEVELS.includes(settings?.weakenOpponent) ? settings.weakenOpponent : 'off';
  const curse = settings?.curseOpponent === true, stick = settings?.stickToTactic === true;
  const extras = runUp !== 'off' || weaken !== 'off' || curse;
  if (!extras && !stick) return null;
  const theirs = mine === 'home' ? 'away' : 'home';
  // The game's own setup: the extras' changes to the live setup (team spirit, the curse's players) are taken back out.
  const own = { ...input, [mine]: { ...input[mine] }, [theirs]: { ...input[theirs] } };
  for (const k of [mine, theirs]) {
    const o = own[k].wlfOwn;
    if (!o) continue;
    delete own[k].wlfOwn;
    if (o.starters !== undefined) { own[k].starters = o.starters; own[k].bench = o.bench; }
    own[k].spirit = o.spirit;
  }
  if (stick) { own[mine].wlfStick = true; own[mine].quickPlan = 'STICK'; }
  if (!extras) return { input: own, mine: null, theirs: null, side: mine };
  const theirShots = +(INSTANT.theirShots[weaken] * (curse ? INSTANT.curseShots : 1)).toFixed(3);
  const points = INSTANT.points[runUp] + INSTANT.points[weaken] + (curse ? INSTANT.cursePoints : 0);
  let k = 2, target = null, expected = null, base = null, aimed = false;
  if (typeof probe === 'function') {
    const at = kk => dialSetup(own, mine, kk, theirShots, config);
    base = expectedGoals(probe, at(1), mine);
    const full = points >= MAX_POINTS;
    target = full ? INSTANT.target : base + (INSTANT.target - base) * Math.sqrt(points / MAX_POINTS);
    if (!full && target <= base) { k = 1; expected = base; }
    else {
      aimed = true;
      let [lo, hi] = INSTANT.dial, glo = expectedGoals(probe, at(lo), mine), ghi = expectedGoals(probe, at(hi), mine);
      if (glo >= target) { k = lo; expected = glo; } else if (ghi <= target) { k = hi; expected = ghi; } else {
        for (let i = 0; i < INSTANT.steps; i++) {
          const mid = (lo + hi) / 2, g = expectedGoals(probe, at(mid), mine);
          if (g < target) { lo = mid; glo = g; } else { hi = mid; ghi = g; }
        }
        k = Math.abs(glo - target) <= Math.abs(ghi - target) ? lo : hi;
        expected = k === lo ? glo : ghi;
      }
    }
  }
  let out = dialSetup(own, mine, k, theirShots, config), tried = 0;
  if (aimed) {
    const settled = settleSeed(probe, out, mine, target);
    out = settled.input; tried = settled.tried;
  }
  return { input: out, mine: out[mine].wlfShots, theirs: theirShots, side: mine, dial: +k.toFixed(3), target: target === null ? null : +target.toFixed(1),
    expected: expected === null ? null : +expected.toFixed(1), base: base === null ? null : +base.toFixed(1), tried };
}

/** Whether the game has the match day extras hooks (they are left out when the game's match setup has changed). */
export const matchExtrasAvailable = store => !!store && typeof store.__wlfModOrigRunEngine === 'function' && typeof store.__wlfModOrigLiveMatchSetup === 'function';

// ---------------------------------------------------------------------------------------------------------------------------
// Sim the next matches (docs/developers/FINDINGS.md section 17): plays his next matches one after another the way the Instant
// result button does, and moves the calendar between them with the game's own Continue walk (continueStepwise), so every
// match-day step (the morale and bless reset, stay young, keep happy, keep miserable, the match day extras, the inbox step, the
// scorebook) runs for each match exactly as when he plays it himself. Continue's walk stops by itself whenever something needs
// him (progressStop: a letter, an offer, a visit, a contract); those stops are the list of decisions. With "Make the decisions
// for me" off the batch stops at every one of them; on, it makes the ones that hold up Continue with the game's own actions
// (keep his squad and his job, change as little as possible) and stops on anything else.

export const SIM = { max: 99, walks: 400, plans: 'FLOW' };

/** The game's letters that hold up Continue until they are dealt with (the walk stops on them again and again). */
const PICK_TEAM = ['TACTICS_TOUR', 'PICK_ELEVEN'];
const letterWords = kind => String(kind || 'letter').toLowerCase().replace(/_/g, ' ');
const teamName = (state, id) => (state?.teams ?? []).find(t => t.id === id)?.name ?? id ?? '';

/** Whether the batch can start: a career with a club of his, the instant result code in place, nothing else going on. */
export function simBlock(store) {
  const block = blockReason(store);
  if (block) return block;
  const s = store.state;
  if (!s?.userTeamId || s.manager?.sacked) return 'You need a club to play matches.';
  if (store.sharedClock) return 'Not available in a shared (multiplayer) career.';
  if (s.holiday) return 'You are on holiday: come back from holiday first.';
  if (typeof store.__wlfModQuickRun !== 'function' || typeof store.continueStepwise !== 'function' || typeof store.liveMatchSetup !== 'function')
    return "Sim the next matches isn't available: the game's instant result code has changed after an update.";
  if (s.pendingMatch || store.liveOn || store.liveScreenHeld) return 'A match is on: finish it first.';
  return null;
}

/** The last day of the season his club is playing (the game's season ends on 30 June). */
export const seasonLastDay = state => `${(state?.seasonYear ?? 0) + 1}-06-30`;

/** How many matches he has left this season (league, cups and Europe), counting only those already in the calendar. */
export function matchesLeft(store) {
  const s = store?.state; if (!s?.userTeamId) return 0;
  const last = seasonLastDay(s), me = s.userTeamId;
  return fixtureLists(s).flat().filter(f => f && !f.played && (f.homeTeamId === me || f.awayTeamId === me) && (!f.date || f.date <= last)).length;
}

/** What one stop of the Continue walk is: nothing (a normal day or match day), a letter to read, or a decision, in plain words. */
export function classifyStop(store) {
  const s = store.state, stop = s?.progressStop;
  if (!stop || stop.kind === 'DAY' || stop.kind === 'MATCH_DAY') return { normal: true };
  const id = typeof stop.messageId === 'string' ? stop.messageId : '';
  const msg = id ? (s.inboxMessages ?? []).find(m => m.id === id) : null;
  const offerId = id.startsWith('offer:') ? id.slice(6) : msg?.offerId;
  const offer = offerId ? (s.incomingOffers ?? []).find(o => o.id === offerId) : null;
  const base = { stop, msg, offer, key: `${JSON.stringify(stop)}@${store.currentDate()}` };
  if (stop.kind === 'OFFER' || (msg && offer && (msg.actions ?? []).some(a => a.actionType === 'SELL_PLAYER')))
    return { ...base, what: 'offer', text: offer ? `${offer.fromTeamName ?? 'A club'} made an offer for ${offer.playerName ?? 'one of your players'}.` : 'A club made an offer for one of your players.' };
  if (stop.kind === 'CONTRACT_OFFER') return { ...base, what: 'contract-offer', text: 'A signing is waiting for you to offer the player a contract.' };
  if (stop.kind === 'VISIT') return { ...base, what: 'visit', text: 'Someone is at your office door.' };
  if (stop.kind === 'JOB_OFFERS') return { ...base, what: 'job', text: 'Another club wants you as its manager.' };
  if (stop.kind !== 'MESSAGE' || !msg) return { ...base, what: 'other', text: `The game stopped for you (${letterWords(stop.kind)}).` };
  const kind = msg.kind ?? '';
  const acts = (msg.actions ?? []).map(a => a.actionType);
  if (PICK_TEAM.includes(kind)) return { ...base, what: 'pick-team', text: 'The game wants you to pick your starting eleven.' };
  if (/^REGISTRATION_/.test(kind)) return { ...base, what: 'registration', text: 'Your league registration needs filling in.' };
  if (/^EURO_REGISTRATION_/.test(kind)) return { ...base, what: 'euro-registration', text: 'Your European registration needs filling in.' };
  if (kind === 'CONTRACT_RENEWAL' && acts.includes('ACCEPT_RENEWAL')) return { ...base, what: 'renewal', text: 'The board offers you a new contract.' };
  if (kind === 'DEAL_PLAYER_REPLY' && acts.includes('SIGN_CONFIRM')) return { ...base, what: 'sign', text: `${msg.params?.player ?? 'A player'} has agreed to sign: the signing waits for you to confirm it.` };
  if (kind === 'LOAN_OPTION_DECISION') return { ...base, what: 'loan-option', text: 'You can buy a player you have on loan.' };
  if (!acts.length) return { ...base, what: 'letter', text: `A letter: ${letterWords(kind)}.` };
  return { ...base, what: 'answer', text: `A letter needs an answer: ${letterWords(kind)}.` };
}

const okResult = r => !!r && r.success !== false;
const why = r => String(r?.key ?? r?.message ?? 'refused').replace(/^.*\./, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const actionOf = (msg, type) => (msg?.actions ?? []).find(a => a.actionType === type);
/**
 * Presses one of a letter's buttons with the game's resolveInboxAction. Many of its actions return nothing and only mark the letter
 * answered (resolvedActionId), so that is what counts; a result with success false, or a letter left unanswered, is a refusal.
 */
function letterAction(store, msg, type) {
  const a = actionOf(msg, type);
  if (!a) return { success: false, key: 'buttonMissing' };
  const r = store.resolveInboxAction(msg.id, a.id);
  if (r && r.success === false) return r;
  const m = (store.state?.inboxMessages ?? []).find(x => x.id === msg.id) ?? msg;
  return r?.success === true || m.resolvedActionId ? { success: true } : { success: false, key: m.outcome?.key ?? 'letterStillOpen' };
}

/**
 * Makes one decision with the game's own action, by the rule: keep his squad and his job, otherwise change as little as possible.
 * Returns { done: text } when made, { leave: text } for a letter that doesn't hold up Continue (left unanswered), or { stop: reason }.
 */
export function makeDecision(store, c) {
  const s = store.state;
  const refused = (what, r) => ({ stop: `${c.text} The game refused to ${what} (${why(r)}).` });
  switch (c.what) {
    case 'pick-team': { const r = store.quickEleven(); return okResult(r) ? { done: 'Picked your starting eleven with the game\'s Quick XI (your tactic kept).' } : refused('pick your eleven', r); }
    case 'registration': case 'euro-registration': {
      const euro = c.what === 'euro-registration', r = euro ? store.autoRegisterEuro() : store.autoRegister();
      if (!okResult(r)) return refused(`fill in your ${euro ? 'European' : 'league'} registration`, r);
      const confirm = (c.msg?.actions ?? []).find(a => /CONFIRM/.test(a.actionType));
      if (confirm) { const k = letterAction(store, c.msg, confirm.actionType); if (!okResult(k)) return refused('confirm the registration', k); }
      return { done: `Filled in your ${euro ? 'European' : 'league'} registration with the game's own suggestion.` };
    }
    case 'renewal': {
      const until = s.manager?.contract?.untilSeason, r = letterAction(store, c.msg, 'ACCEPT_RENEWAL');
      if (okResult(r) && !(store.state.manager?.contract?.untilSeason > until)) return refused('accept your new contract', { key: 'contractUnchanged' });
      return okResult(r) ? { done: `Accepted the board's new contract for you (until ${store.state.manager.contract.untilSeason + 1}).` } : refused('accept your new contract', r);
    }
    case 'sign': { const r = letterAction(store, c.msg, 'SIGN_CONFIRM'); return okResult(r) ? { done: `Finished the signing you had agreed: ${c.msg.params?.player ?? 'the player'}.` } : refused('finish the signing', r); }
    case 'offer': {
      if (!c.offer) return { stop: `${c.text} The offer could not be found.` };
      const r = store.rejectTransferOffer(c.offer.id);
      return okResult(r) ? { done: `Turned down ${c.offer.fromTeamName ?? 'a club'}'s offer for ${c.offer.playerName ?? 'your player'}.` } : refused('turn the offer down', r);
    }
    case 'loan-option': {
      const r = store.declineLoanOption(c.msg.playerId);
      return okResult(r) ? { done: `Turned down the option to buy ${(s.playersMap?.[s.userTeamId] ?? []).find(p => p.id === c.msg.playerId)?.name ?? 'your loan player'}.` } : refused('turn the option down', r);
    }
    case 'letter': store.markInboxMessageRead(c.msg.id); return { read: true };
    default: return { leave: c.text };
  }
}

/** A match of his, from his side: date, competition, opponent, home or away, score. */
export function matchLine(state, f, compName = id => id) {
  const me = state.userTeamId, home = f.homeTeamId === me;
  const hs = f.awardedHomeScore ?? f.homeScore, as = f.awardedAwayScore ?? f.awayScore;
  const [mine, theirs] = home ? [hs, as] : [as, hs];
  const res = mine > theirs ? 'W' : mine < theirs ? 'L' : 'D';
  let comp = f.leagueId; try { comp = compName(f.leagueId) || f.leagueId; } catch { /* the game's name is unavailable */ }
  return { id: f.id, date: f.date, comp, opp: teamName(state, home ? f.awayTeamId : f.homeTeamId), home, mine, theirs, res,
    text: `${f.date ?? ''} ${home ? 'v' : 'at'} ${teamName(state, home ? f.awayTeamId : f.homeTeamId)} (${comp}): ${res} ${mine}-${theirs}` };
}

/** One match of his played the way the Instant result button plays it (the live screen's own calls, with no screen). */
export async function playInstant(store, plan = SIM.plans) {
  if (store.touchlineBanned?.()) {
    const before = store.nextUserMatch();
    let ok = false;
    const g = await store.guardedStep(async () => { ok = !!store.playBannedMatch(); }, null, false);
    if (g !== 'DONE') return { error: 'The game hit an error playing the match and went back to its last save.' };
    return ok && before ? { fixture: before } : { error: 'The game would not play the match while you are banned from the touchline.' };
  }
  // "simulate" is how the game's own no-screen paths ask for it (since the December 2026 update a setup for watching can be refused
  // where a simulated one is not); older builds take no argument and ignore it.
  const setup = store.liveMatchSetup('simulate');
  if (!setup) return { error: 'The game would not set up the match (it may need something from you first).' };
  store.beginLiveMatch(setup.fixture.id, setup.seed, () => ({ at: 0, commands: [] }), undefined, true);
  let g;
  try {
    const side = setup.userSide === 0 ? 'home' : 'away';
    const input = { ...setup.input, seed: setup.seed, [side]: { ...setup.input[side], aiCoach: true, quickPlan: plan } };
    const result = store.__wlfModQuickRun(input, setup.resume);
    store.holdForLiveScreen?.();
    g = await store.guardedStep(() => store.completeLiveMatchInSlices(setup.fixture.id, result, true, true, () => {}), null, true);
  } finally { store.releaseLiveScreen?.(); }
  if (g !== 'DONE') return { error: 'The game hit an error finishing the match and went back to its last save.' };
  return { fixture: setup.fixture };
}

/**
 * Plays his next `count` matches. Between matches the calendar moves with the game's Continue walk. Stops at a decision (or,
 * with decide on, at one it can't make), at the season's last match when seasonEnd is set, when shouldStop() says so (checked
 * between matches), or on anything unexpected. progress(text, result) is called after each step so the panel can show it.
 */
export async function simMatches(store, { count = 1, decide = false, seasonEnd = true, shouldStop = () => false, progress = () => {}, pause = () => new Promise(r => setTimeout(r, 20)), compName = id => id, now = () => Date.now() } = {}) {
  const out = { played: [], decisions: [], left: [], read: 0, stopped: null, ms: 0 };
  const t0 = now(), seen = new Map();
  const stop = reason => { out.stopped = reason; };
  let walks = 0;
  while (out.played.length < count) {
    if (shouldStop()) { stop('You pressed Stop.'); break; }
    const s = store.state;
    if (!s?.userTeamId || s.manager?.sacked) { stop('You no longer manage a club.'); break; }
    const today = store.currentDate(), next = store.nextUserMatch();
    if (next && !next.played && next.date && next.date <= today) {
      if (seasonEnd && next.date > seasonLastDay(s)) { stop("The season's last match is played."); break; }
      const dd = store.deadlineDayBrief?.();
      if (dd && dd.available && !dd.closed && (dd.active || dd.needsPrompt) && !dd.matchDueNow) {
        if (!decide) { stop('Deadline day: the game asks whether you want to follow it hour by hour.'); break; }
        const r = store.markDeadlineDayPrompted();
        if (!okResult(r)) { stop(`Deadline day: the game refused to skip it (${why(r)}).`); break; }
        out.decisions.push('Skipped following deadline day hour by hour.');
        continue;
      }
      // The game's Continue button won't kick off while a registration letter still waits for its confirm.
      const reg = (s.inboxMessages ?? []).find(m => /^(EURO_)?REGISTRATION_/.test(m.kind ?? '') && !m.resolvedActionId && (!m.date || m.date <= today)
        && (m.actions ?? []).some(a => a.actionType === 'REGISTRATION_CONFIRM'));
      if (reg) {
        const c = { stop: { kind: 'MESSAGE', messageId: reg.id }, msg: reg, what: /^EURO_/.test(reg.kind) ? 'euro-registration' : 'registration' };
        c.text = c.what === 'registration' ? 'Your league registration needs filling in.' : 'Your European registration needs filling in.';
        const key = `kickoff:${reg.id}`;
        if (seen.get(key)) { stop(`${c.text} It still holds up the match after the decision made for you.`); break; }
        seen.set(key, 1);
        if (!decide) { stop(c.text); break; }
        const d = makeDecision(store, c);
        if (d.stop) { stop(d.stop); break; }
        out.decisions.push(d.done);
        continue;
      }
      progress(`Playing match ${out.played.length + 1}${count >= SIM.max ? '' : ` of ${count}`}...`, out);
      const r = await playInstant(store);
      if (r.error) { stop(r.error); break; }
      const f = (fixtureLists(store.state).flat().find(x => x?.id === r.fixture.id)) ?? r.fixture;
      if (!f.played) { stop('The match was not recorded as played.'); break; }
      out.played.push(matchLine(store.state, f, compName));
      seen.clear();
      progress(`Match ${out.played.length}${count >= SIM.max ? '' : ` of ${count}`} played.`, out);
      await pause();
      continue;
    }
    if (seasonEnd && (s.postseason || !next || (next.date && next.date > seasonLastDay(s)))) { stop("The season's last match is played."); break; }
    if (++walks > SIM.walks) { stop('The calendar walk went on too long without a match.'); break; }
    let failed = false;
    store.clearWalkStop?.();
    const g = await store.guardedStep(() => store.continueStepwise(undefined, false), () => { failed = true; }, true);
    if (g !== 'DONE' || failed) { stop('The game hit an error moving the calendar and went back to its last save.'); break; }
    if (store.walkStopped?.()) { stop('The calendar walk was stopped.'); break; }
    const c = classifyStop(store);
    if (c.normal) {
      const key = `normal@${store.currentDate()}`;
      if ((seen.get(key) ?? 0) >= 2) { stop('The calendar would not move on.'); break; }
      seen.set(key, (seen.get(key) ?? 0) + 1);
      continue;
    }
    const times = seen.get(c.key) ?? 0;
    seen.set(c.key, times + 1);
    if (times >= 1 && c.what !== 'letter') { stop(`${c.text} It still holds up Continue${decide ? ' after the decision made for you' : ''}, so the batch stopped.`); break; }
    if (times >= 2) { stop(`${c.text} It still holds up Continue, so the batch stopped.`); break; }
    if (c.what === 'letter') { makeDecision(store, c); out.read++; continue; }
    if (!decide) { stop(c.text); break; }
    const d = makeDecision(store, c);
    if (d.stop) { stop(d.stop); break; }
    if (d.done) out.decisions.push(d.done);
    if (d.leave) {
      if (['contract-offer', 'visit', 'job', 'other'].includes(c.what) || times) { stop(`${c.text} Not one of the decisions made for you: over to you.`); break; }
      out.left.push(d.leave);
    }
    progress(`Match ${out.played.length}${count >= SIM.max ? '' : ` of ${count}`}: ${d.done ?? 'carrying on'}`, out);
  }
  out.ms = now() - t0;
  return out;
}

/** The Result box lines for a batch: what was played, the decisions made, and why it stopped. */
export function simLines(out, count, season = false) {
  const lines = [`Sim the next matches: ${out.played.length} ${season ? 'played of the rest of the season' : `of ${count} played`} in ${Math.round(out.ms / 1000)} s.`];
  out.played.forEach((m, i) => lines.push(`${i + 1}. ${m.text}`));
  if (out.decisions.length) { lines.push('Decisions made for you:'); for (const d of out.decisions) lines.push(`- ${d}`); }
  if (out.left.length) { lines.push('Left for you (they did not hold up Continue):'); for (const d of [...new Set(out.left)]) lines.push(`- ${d}`); }
  if (out.stopped) lines.push(`Stopped: ${out.stopped}`);
  return lines;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Scorebook (docs/developers/FINDINGS.md section 13): the mod's own copy of every final score the career holds, so past seasons
// can still be looked up after the game drops them. The career keeps every club's matches for the current season only; at the
// season change (seasonTurnParts) the game replaces the match list and archives only the manager's own club's matches (in its own
// database, which the mod never reads or writes).
//
// It only reads the career (no editor action, so a career is never marked as edited) and keeps its copy in a database of its own
// (BOOK.db, in the game's browser storage, separate from the game's databases and from the career save). One book per career
// (careerSeed). Per career and season one record holds the club and competition names, and one record per match day holds that
// day's scores as compact rows [competition, home, away, home goals, away goals, extra time / penalties].
//
// When it copies: when a career is loaded or continued, after each calendar advance (in idle time, a moment later), and at the
// season change (the wrapper around seasonTurnParts keeps hold of every match list the game replaces while the season changes,
// and copies them once when it ends). A loaded save is the truth for the seasons it still holds: every copied match of those
// seasons on or after the save's earliest match is replaced by the save's own, matches dated after the save's day are dropped,
// and a past season is dropped when the save's record of that season (its champions) differs from the one the book was made with.

export const BOOK = { db: 'wlf-mod-scorebook', version: 1, wait: 1500 };
export const BOOK_NOTE = 'The scorebook only goes back as far as what this career still held on the day you first used it.';

/** Every list of matches the career holds (league, friendlies, cups, club world, division play-offs). */
export function fixtureLists(state) {
  const out = [];
  const add = a => { if (Array.isArray(a) && a.length) out.push(a); };
  if (!state || typeof state !== 'object') return out;
  add(state.fixtures); add(state.friendlies);
  for (const c of Array.isArray(state.cups) ? state.cups : []) { add(c?.fixtures); add(c?.seal?.fixtures); add(c?.heldFixtures); }
  add(state.clubWorld?.fixtures);
  const po = state.divisionPlayoffs;
  if (Array.isArray(po)) for (const p of po) add(p?.fixtures); else if (po && typeof po === 'object') { add(po.fixtures); for (const p of Object.values(po)) add(p?.fixtures); }
  return out;
}

/** A played match's final score: {date, comp, home, away, hs, as, x}, or null. x: '' | 'e' (extra time) | 'p4-3' | 'ep4-3'. */
export function resultRow(f, today = '') {
  if (!f || typeof f !== 'object' || !f.played) return null;
  const hs = f.awardedHomeScore ?? f.homeScore, as = f.awardedAwayScore ?? f.awayScore;
  if (!Number.isFinite(hs) || !Number.isFinite(as) || typeof f.homeTeamId !== 'string' || typeof f.awayTeamId !== 'string') return null;
  let pens = '';
  if (typeof f.penaltyScore === 'string' && /^\d+-\d+$/.test(f.penaltyScore)) pens = f.penaltyScore;
  else if (Array.isArray(f.shootout) && Number.isFinite(f.shootout[0])) pens = `${f.shootout[0]}-${f.shootout[1]}`;
  else if (f.shootout && Number.isFinite(f.shootout.home)) pens = `${f.shootout.home}-${f.shootout.away}`;
  const x = (f.duration > 90 ? 'e' : '') + (pens ? `p${pens}` : '');
  const date = typeof f.date === 'string' && /^\d{4}-\d\d-\d\d/.test(f.date) ? f.date.slice(0, 10) : today;
  return date ? { date, comp: String(f.leagueId ?? ''), home: f.homeTeamId, away: f.awayTeamId, hs, as, x } : null;
}

/** The July-to-June season a day falls in (the game's season changes on 1 July): "2027-03-01" is in 2026. */
export const dateSeason = d => (typeof d === 'string' && /^\d{4}-\d\d/.test(d) ? Number(d.slice(0, 4)) - (d.slice(5, 7) < '07' ? 1 : 0) : NaN);
/**
 * The season (July to June, as the career's) a match counts for: the season its id starts with (the game names every match
 * "<season>_..."), else the season its date falls in, else the career's season. Leagues on a calendar year (localSeason) go by
 * their date, so their matches sit with the other matches played in the same months.
 */
export function seasonOf(f, year) {
  const near = y => Number.isInteger(y) && (!Number.isInteger(year) || Math.abs(y - year) <= 1);
  if (!Number.isInteger(f?.localSeason)) { const y = Number(/^(\d{4})_/.exec(String(f?.id ?? ''))?.[1]); if (near(y)) return y; }
  const d = dateSeason(f?.date);
  return near(d) ? d : year;
}
export const careerKey = state => (state && (typeof state.careerSeed === 'number' || typeof state.careerSeed === 'string') && String(state.careerSeed)) || '';

/** A short fingerprint of how a season ended (its national and cup champions), from the career's season history entry. */
export function seasonFingerprint(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const text = JSON.stringify([entry.seasonYear,
    (entry.nationalChampions ?? []).map(c => [c?.leagueId ?? '', c?.championId ?? c?.champion ?? '']),
    (entry.cupChampions ?? []).map(c => [c?.competitionId ?? '', c?.winnerId ?? c?.winner ?? '']), entry.tier1Champion ?? '']);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
}
const historyOf = (state, season) => (Array.isArray(state?.seasonHistory) ? state.seasonHistory.find(e => e?.seasonYear === season) : undefined);

// One season of the book in memory. Names are kept in lists (rows point into them) that only ever grow within a season.
function bookSeason(career, season, meta) {
  const b = { career, season, clubs: [], comps: [], ci: new Map(), mi: new Map(), days: new Map(), keys: new Set(), fp: meta?.fp ?? null, grew: false };
  for (const [id, name] of meta?.clubs ?? []) { b.ci.set(id, b.clubs.length); b.clubs.push([id, name]); }
  for (const [id, name] of meta?.comps ?? []) { b.mi.set(id, b.comps.length); b.comps.push([id, name]); }
  return b;
}
const metaOf = b => ({ career: b.career, season: b.season, clubs: b.clubs, comps: b.comps, fp: b.fp });
const rowKey = (date, comp, home, away) => `${date}|${comp}|${home}|${away}`;
function addDayRows(b, date, rows) {
  const list = b.days.get(date) ?? [];
  b.days.set(date, list);
  for (const r of rows) {
    const key = rowKey(date, b.comps[r[0]]?.[0], b.clubs[r[1]]?.[0], b.clubs[r[2]]?.[0]);
    if (!b.keys.has(key)) { b.keys.add(key); list.push(r); }
  }
}
function addResult(b, r, names) {
  const key = rowKey(r.date, r.comp, r.home, r.away);
  if (b.keys.has(key)) return false;
  const idx = (map, list, id, name) => {
    let i = map.get(id);
    if (i === undefined) { i = list.length; map.set(id, i); list.push([id, name(id)]); b.grew = true; }
    return i;
  };
  const row = [idx(b.mi, b.comps, r.comp, names.comp), idx(b.ci, b.clubs, r.home, names.club), idx(b.ci, b.clubs, r.away, names.club), r.hs, r.as];
  if (r.x) row.push(r.x);
  b.keys.add(key);
  const list = b.days.get(r.date) ?? [];
  list.push(row);
  b.days.set(r.date, list);
  return true;
}
/** Decodes one season's stored rows for one club (or every club), in date order. */
export function decodeMatches(meta, days, clubId = null) {
  const out = [];
  for (const d of [...days].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    let rows; try { rows = JSON.parse(d.rows); } catch { continue; }
    for (const r of Array.isArray(rows) ? rows : []) {
      const home = meta.clubs[r[1]], away = meta.clubs[r[2]], comp = meta.comps[r[0]];
      if (!home || !away) continue;
      if (clubId && home[0] !== clubId && away[0] !== clubId) continue;
      out.push({ date: d.date, comp: comp?.[0] ?? '', compName: comp?.[1] ?? '', home: home[0], homeName: home[1], away: away[0], awayName: away[1], hs: r[3], as: r[4], x: r[5] ?? '' });
    }
  }
  return out;
}
/** "2-1", "1-1 aet, pens 4-3". */
export function scoreText(m) {
  const pens = /p(\d+-\d+)/.exec(m.x ?? '')?.[1];
  return `${m.hs}-${m.as}${String(m.x ?? '').startsWith('e') ? ' aet' : ''}${pens ? `${String(m.x).startsWith('e') ? ',' : ''} pens ${pens}` : ''}`;
}

/** The book's storage in memory (tests, and when the browser has no database). Values are copied in and out, as a database does. */
export function memoryBookDb() {
  const seasons = new Map(), days = new Map();
  const copy = v => JSON.parse(JSON.stringify(v));
  return {
    seasons, days,
    async metas(career) { return [...seasons.values()].filter(m => m.career === career).map(copy); },
    async putMeta(meta) { seasons.set(`${meta.career}|${meta.season}`, copy(meta)); },
    async getDays(career, season) { return [...days.values()].filter(d => d.career === career && d.season === season).map(copy); },
    async getDay(career, season, date) { const d = days.get(`${career}|${season}|${date}`); return d ? copy(d) : null; },
    async putDays(career, season, list) { for (const d of list) days.set(`${career}|${season}|${d.date}`, copy({ career, season, date: d.date, rows: d.rows })); },
    async deleteDays(career, season, from) { for (const [k, d] of days) if (d.career === career && d.season === season && d.date >= from) days.delete(k); },
    async deleteSeason(career, season) { seasons.delete(`${career}|${season}`); await this.deleteDays(career, season, ''); },
  };
}

/** The book's storage in the browser: its own IndexedDB database (BOOK.db), never the game's. Opened on first use. */
export function indexedBookDb(idb = globalThis.indexedDB, name = BOOK.db) {
  let opening = null;
  const open = () => (opening ??= new Promise((resolve, reject) => {
    const req = idb.open(name, BOOK.version);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('seasons')) db.createObjectStore('seasons', { keyPath: ['career', 'season'] });
      if (!db.objectStoreNames.contains('days')) db.createObjectStore('days', { keyPath: ['career', 'season', 'date'] });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = null; reject(req.error); };
  }));
  const run = async (stores, mode, work) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let out;
      tx.oncomplete = () => resolve(out);
      tx.onerror = tx.onabort = () => reject(tx.error);
      out = work(tx);
    }).then(v => (v && typeof v.result !== 'undefined' && 'readyState' in v ? v.result : v));
  };
  const K = globalThis.IDBKeyRange;
  const dayRange = (career, season, from = '') => K.bound([career, season, from], [career, season, '\uffff']);
  return {
    async metas(career) { return run(['seasons'], 'readonly', tx => tx.objectStore('seasons').getAll(K.bound([career, -Infinity], [career, Infinity]))); },
    async putMeta(meta) { await run(['seasons'], 'readwrite', tx => { tx.objectStore('seasons').put(meta); }); },
    async getDays(career, season) { return run(['days'], 'readonly', tx => tx.objectStore('days').getAll(dayRange(career, season))); },
    async getDay(career, season, date) { return (await run(['days'], 'readonly', tx => tx.objectStore('days').get([career, season, date]))) ?? null; },
    async putDays(career, season, list) { await run(['days'], 'readwrite', tx => { const s = tx.objectStore('days'); for (const d of list) s.put({ career, season, date: d.date, rows: d.rows }); }); },
    async deleteDays(career, season, from) { await run(['days'], 'readwrite', tx => { tx.objectStore('days').delete(dayRange(career, season, from)); }); },
    async deleteSeason(career, season) { await run(['seasons', 'days'], 'readwrite', tx => { tx.objectStore('seasons').delete([career, season]); tx.objectStore('days').delete(dayRange(career, season)); }); },
  };
}

/**
 * The scorebook. handle(store, phase, year) is what the game's hooks call (phase 'load', 'advance', 'turn', 'turned'); it never
 * waits and never throws. All reading and writing happens a moment later, one job at a time. Returns {handle, seasons, matches, idle}.
 */
export function createScorebook({ db, enabled = () => true, compName = id => id, timers = globalThis, log = console, wait = BOOK.wait } = {}) {
  let live = null; // {state, career, books: Map(season → book), seen: WeakSet of fixtures already copied}
  let turn = null; // {year, lists: Set} while a season change runs
  let queue = Promise.resolve();
  let advanceTimer = null;
  const say = (text, warn) => { try { (warn ? log.warn : log.info).call(log, `[wlf-mod] scorebook: ${text}`); } catch { /* no log */ } };
  const job = work => { queue = queue.then(work).catch(e => say(`error ${String(e?.stack ?? e).split('\n').slice(0, 3).join(' <- ').slice(0, 300)}`, true)); return queue; };
  const later = work => new Promise(resolve => { timers.setTimeout(() => resolve(job(work)), 0); });

  const namesFor = state => {
    const teams = new Map((state.teams ?? []).map(t => [t?.id, t?.name]));
    const comps = new Map();
    return {
      club: id => String(teams.get(id) ?? id),
      comp: id => { if (!comps.has(id)) { let n = ''; try { n = compName(id); } catch { /* the game's name for it is unavailable */ } comps.set(id, String(n || id)); } return comps.get(id); },
    };
  };
  const bookFor = async (season, metas) => {
    let b = live.books.get(season);
    if (!b) { b = bookSeason(live.career, season, metas?.get(season) ?? (await db.metas(live.career)).find(m => m.season === season)); live.books.set(season, b); }
    return b;
  };
  // Copies every played match in these lists that this career's book doesn't have yet. Returns the days that changed.
  const absorb = async (lists, year, today, state, metas) => {
    const names = namesFor(state), changed = new Map();
    for (const list of lists) for (const f of list) {
      if (!f || typeof f !== 'object' || live.seen.has(f)) continue;
      const r = resultRow(f, today);
      if (!r) continue;
      live.seen.add(f);
      const b = await bookFor(seasonOf(f, year), metas);
      if (!b.days.has(r.date)) { const old = await db.getDay(live.career, b.season, r.date); if (old) { try { addDayRows(b, r.date, JSON.parse(old.rows)); } catch { /* unreadable day: rewritten */ } } }
      if (addResult(b, r, names)) { if (!changed.has(b)) changed.set(b, new Set()); changed.get(b).add(r.date); }
    }
    return changed;
  };
  const write = async changed => {
    for (const [b, dates] of changed) {
      if (b.grew) { await db.putMeta(metaOf(b)); b.grew = false; }
      await db.putDays(b.career, b.season, [...dates].map(date => ({ date, rows: JSON.stringify(b.days.get(date) ?? []) })));
    }
  };
  const count = changed => [...changed.values()].reduce((a, s) => a + s.size, 0);

  // A career was loaded (or is seen for the first time): the save is the truth for what it holds.
  const load = async (store, state, career) => {
    live = { state, career, books: new Map(), seen: new WeakSet() };
    const today = String(store.currentDate?.() ?? ''), year = state.seasonYear;
    const metas = new Map((await db.metas(career)).map(m => [m.season, m]));
    // For each season and competition the save holds, the day of its first match: from that day on the save has every match of it.
    const lists = fixtureLists(state), first = new Map();
    for (const list of lists) for (const f of list) {
      if (!f || typeof f !== 'object' || typeof f.date !== 'string' || !/^\d{4}-\d\d-\d\d/.test(f.date)) continue;
      const s = seasonOf(f, year), c = String(f.leagueId ?? ''), d = f.date.slice(0, 10);
      if (!first.has(s)) first.set(s, new Map());
      const m = first.get(s);
      if (!m.has(c) || d < m.get(c)) m.set(c, d);
    }
    let dropped = 0;
    for (const [s, meta] of metas) {
      const h = historyOf(state, s), fp = seasonFingerprint(h);
      // A season that hasn't happened in this save, or that ended differently in it: dropped.
      if ((!first.has(s) && s > year && !h) || (fp && meta.fp && fp !== meta.fp)) { await db.deleteSeason(career, s); metas.delete(s); dropped++; continue; }
      if (fp && !meta.fp) await db.putMeta({ ...meta, fp });
      // Matches after the save's day haven't happened in it.
      if (today) await db.deleteDays(career, s, `${today}\u0000`);
      const m = first.get(s);
      if (!m) continue;
      // From each competition's first match in the save on, the save's own matches replace the book's.
      const from = [...m.values()].reduce((a, d) => (d < a ? d : a), '\uffff');
      const comps = (meta.comps ?? []).map(([id]) => m.get(id));
      const pruned = [];
      for (const d of await db.getDays(career, s)) {
        if (d.date < from) continue;
        let rows; try { rows = JSON.parse(d.rows); } catch { rows = []; }
        const keep = rows.filter(r => !(comps[r[0]] !== undefined && d.date >= comps[r[0]]));
        if (keep.length !== rows.length) pruned.push({ date: d.date, rows: JSON.stringify(keep) });
      }
      if (pruned.length) await db.putDays(career, s, pruned);
    }
    for (const s of first.keys()) await bookFor(s, metas);
    const changed = await absorb(lists, year, today, state, metas);
    for (const b of live.books.values()) if (b.grew || !metas.has(b.season)) { await db.putMeta(metaOf(b)); b.grew = false; }
    await write(changed);
    say(`career loaded: ${count(changed)} match days copied (${[...first.keys()].sort().join(', ') || 'no season'})${dropped ? `, ${dropped} season${dropped === 1 ? '' : 's'} from another timeline dropped` : ''}`);
  };
  const advance = async (store, state) => {
    if (!live || live.state !== state) return;
    const changed = await absorb(fixtureLists(state), state.seasonYear, String(store.currentDate?.() ?? ''), state);
    if (changed.size) await write(changed);
  };
  const turned = async (store, state, career, year, lists) => {
    if (!live || live.career !== career) await load(store, state, career);
    if (live.state !== state) live.state = state;
    const changed = await absorb([...lists, ...fixtureLists(state)], year, String(store.currentDate?.() ?? ''), state);
    await write(changed);
    const b = await bookFor(year), fp = seasonFingerprint(historyOf(state, year));
    if (fp && b.fp !== fp) { b.fp = fp; await db.putMeta(metaOf(b)); }
    live.books.delete(year); // a finished season is only read from the database from now on
    say(`season ${year} kept: ${count(changed)} match days copied at the season change`);
  };

  function handle(store, phase, year) {
    try {
      // Inside a season change (tens of thousands of steps): only note the match lists, nothing else.
      if (phase === 'turn' && turn) { for (const list of fixtureLists(store?.state)) turn.lists.add(list); return; }
      if (!enabled()) return;
      const state = store?.state;
      if (!state || store.placeholder) return;
      const career = careerKey(state);
      if (!career) return;
      if (phase === 'turn') {
        if (!turn) turn = { year: Number.isInteger(year) ? year : state.seasonYear, lists: new Set() };
        for (const list of fixtureLists(state)) turn.lists.add(list);
        return;
      }
      if (phase === 'turned') {
        const t = turn ?? { year: Number.isInteger(year) ? year : state.seasonYear, lists: new Set() };
        turn = null;
        later(() => turned(store, state, career, t.year, [...t.lists]));
        return;
      }
      if (turn) return; // nothing else while a season change runs
      if (phase === 'load' || !live || live.state !== state || live.career !== career) {
        live = { state, career, books: new Map(), seen: new WeakSet() }; // claimed now, filled a moment later
        later(() => load(store, state, career));
        return;
      }
      if (phase === 'advance') {
        if (advanceTimer) return;
        advanceTimer = timers.setTimeout(() => { advanceTimer = null; job(() => advance(store, state)); }, wait);
      }
    } catch (e) { say(`error ${String(e?.message ?? e).slice(0, 200)}`, true); }
  }
  return {
    handle,
    /** Waits until every copy asked for so far is written. */
    idle: async () => { while (advanceTimer) await new Promise(r => timers.setTimeout(r, 20)); await new Promise(r => timers.setTimeout(r, 0)); await queue; },
    /** The seasons this career's book holds, newest first. */
    seasons: career => job(async () => (await db.metas(career)).map(m => m.season)).then(s => [...new Set(s)].sort((a, b) => b - a)),
    /** One club's matches in one season, in date order. */
    matches: (career, season, clubId) => job(async () => {
      const meta = (await db.metas(career)).find(m => m.season === season);
      return meta ? decodeMatches(meta, await db.getDays(career, season), clubId) : [];
    }),
  };
}

/** Registers the scorebook the game's hooks call (globalThis.__wlfModScorebook). */
export function installScorebook(target, config = BUILT_IN_CONFIG, storage = null, db = null) {
  let book = null;
  const get = () => {
    if (book) return book;
    let store = db;
    try { store ??= typeof globalThis.indexedDB !== 'undefined' && globalThis.IDBKeyRange ? indexedBookDb() : memoryBookDb(); } catch { store = memoryBookDb(); }
    book = createScorebook({ db: store, enabled: () => loadSettings(storage, config).scorebook,
      compName: id => (typeof globalThis.__wlfModCompName === 'function' ? globalThis.__wlfModCompName(id) : id) });
    return book;
  };
  target.__wlfModScorebook = (store, phase, year) => {
    try { get().handle(store, phase, year); } catch { /* never in the game's way */ }
    try { const b = target.__wlfModBetween; if (typeof b === 'function') b(store, phase); } catch { /* never in the game's way */ }
  };
  target.__wlfModBook = get;
  return get;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Bulk edit teams (docs/developers/FINDINGS.md section 14): a spreadsheet of clubs out, the edited sheet (and logo pictures) back
// in, every change through the game's own club editor actions, and an undo of the last bulk edit.
//
// Files go through the game's own way of opening and saving files: the game's file bridge (window.wlfFiles: the system's save and
// open dialogs, the same the game uses for its career backup). The bridge opens one file, so the sheet and its pictures come in one
// ZIP (or the sheet alone, without logos).

/** The club editor's limits (the game's club limits object and actions; checked by the patcher's anchors). */
export const CLUB_LIMITS = { name: [2, 50], shortName: [2, 4], city: [0, 60], stadiumName: [2, 60], stadiumCapacity: [1000, 105000],
  reputation: [1, 100], passion: [15, 99], ultras: [0, 5], money: [0, 2e9], ownerYearly: [0, 2e9], facility: [1, 5], rivals: 6 };
export const FACILITIES = ['TRAINING', 'COACHING', 'MEDICAL', 'SCOUTING', 'ACADEMY'];
export const LOGO_LIMIT = { bytes: 200 * 1024, side: 512, chars: 32 + Math.ceil((200 * 1024) / 3) * 4 };
const LOGO_RE = /^data:image\/(png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const cap = w => w.charAt(0) + w.slice(1).toLowerCase();
/** The sheet's columns: [key, heading, kind]. The first two are for finding the club; every other one can be changed. */
export const BULK_COLUMNS = [
  ['id', 'Club id', 'id'], ['current', 'Current name', 'info'],
  ['name', 'Name', 'text'], ['shortName', 'Short name (badge letters)', 'short'], ['primaryColor', 'Primary colour', 'colour'],
  ['secondaryColor', 'Secondary colour', 'colour'], ['city', 'City', 'city'], ['stadiumName', 'Stadium', 'text'],
  ['stadiumCapacity', 'Stadium capacity', 'int'], ['reputation', 'Reputation', 'int'], ['passion', 'Fan passion', 'int'],
  ['ultras', 'Ultras', 'int'], ['money', 'Money', 'int'], ['ownerYearly', 'Owner money a year', 'int'],
  ...FACILITIES.map(f => [`facility${cap(f)}`, cap(f), 'facility']), ['rivals', 'Rivals (club ids)', 'rivals'], ['logo', 'Logo file', 'logo'],
];
const ACTION_OF = { name: 'identity', shortName: 'identity', primaryColor: 'identity', secondaryColor: 'identity', city: 'identity', stadiumName: 'identity',
  stadiumCapacity: 'identity', reputation: 'standing', passion: 'standing', ultras: 'standing', money: 'cash', ownerYearly: 'owner', rivals: 'rivals', logo: 'logo' };
for (const f of FACILITIES) ACTION_OF[`facility${cap(f)}`] = 'facilities';
const LABEL = Object.fromEntries(BULK_COLUMNS.map(([k, h]) => [k, h.replace(/ \(.*\)$/, '').toLowerCase()]));

/** A club's values as the sheet shows them (the stadium is the name the editor changes, also during a naming deal). */
export function clubValues(team) {
  const v = {
    id: team.id, current: team.name ?? '', name: team.name ?? '', shortName: team.shortName ?? '', primaryColor: team.primaryColor ?? '',
    secondaryColor: team.secondaryColor ?? '', city: team.city ?? '', stadiumName: team.stadiumNameDeal?.before ?? team.stadiumName ?? '',
    stadiumCapacity: team.stadiumCapacity ?? '', reputation: team.reputation ?? '', passion: team.passion ?? team.fanPassion ?? '',
    ultras: team.ultras ?? 0, money: Math.round(team.budget ?? 0), ownerYearly: Math.round(team.owner?.yearly ?? 0),
    rivals: (team.rivals ?? []).join(' '), logo: '',
  };
  for (const f of FACILITIES) v[`facility${cap(f)}`] = team.facilities?.levels?.[f] ?? '';
  return v;
}

/** The clubs a sheet is for: every club, a league's (by id) or a country's (by code). */
export function bulkClubs(state, scope = null) {
  const teams = (state?.teams ?? []).filter(t => t && typeof t.id === 'string');
  if (!scope) return teams;
  if (scope.kind === 'league') return teams.filter(t => t.leagueId === scope.id);
  if (scope.kind === 'country') return teams.filter(t => t.country === scope.id);
  return [];
}
/** Leagues and countries to pick from, matching a search (league names through the game when it can say them). */
export function bulkScopes(state, query = '', nameOf = id => id) {
  const q = normalize(query);
  const leagues = (state?.leagues ?? []).map(l => ({ kind: 'league', id: l.id, label: (() => { try { return String(nameOf(l.id) || l.name || l.id); } catch { return l.name || l.id; } })(),
    count: (state.teams ?? []).filter(t => t.leagueId === l.id).length }));
  const countries = [...new Set((state?.teams ?? []).map(t => t.country).filter(c => typeof c === 'string' && c))].sort()
    .map(c => ({ kind: 'country', id: c, label: `All clubs from ${c}`, count: (state.teams ?? []).filter(t => t.country === c).length }));
  const all = [...countries, ...leagues].filter(s => s.count > 0);
  return q ? all.filter(s => normalize(s.label).includes(q) || normalize(s.id).includes(q)) : all;
}

// CSV: comma separated, UTF-8 with a byte order mark (so Excel reads the letters right), CRLF line ends, quotes where needed.
const cell = v => { const s = String(v ?? ''); return /[",;\r\n\t]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function sheetText(state, scope = null) {
  const lines = [BULK_COLUMNS.map(([, h]) => cell(h)).join(',')];
  for (const t of bulkClubs(state, scope)) { const v = clubValues(t); lines.push(BULK_COLUMNS.map(([k]) => cell(v[k])).join(',')); }
  return `\ufeff${lines.join('\r\n')}\r\n`;
}
/** Reads a CSV as LibreOffice or Excel writes it (comma, semicolon or tab; quotes; any line ends; with or without a byte order mark). */
export function parseCsv(text) {
  const src = String(text ?? '').replace(/^\ufeff/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const outside = firstLine.replace(/"[^"]*"/g, '');
  const sep = [',', ';', '\t'].map(c => [c, outside.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === sep) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(f => f.trim() !== ''));
}

const tidy = s => String(s ?? '').replace(/\s+/g, ' ').trim();
/** A whole number as a spreadsheet may write it ("1000", "1,000", "1 000", "2E+09"), or null. */
export function sheetNumber(text) {
  const s = String(text ?? '').trim().replace(/\u00a0/g, ' ');
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d{1,3}([,. ']\d{3})+$/.test(s)) return Number(s.replace(/[,. ']/g, ''));
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(s)) { const n = Number(s); return Number.isSafeInteger(n) ? n : null; }
  return null;
}
const fits = (n, [lo, hi]) => Number.isInteger(n) && n >= lo && n <= hi;
const hasLetter = s => /\p{L}/u.test(s);

/**
 * What the edited sheet changes. rows: the parsed CSV (first row: headings). pictures: Map(lower-case file name → prepared logo:
 * {logo} a data URL the game accepts, or {error}). Returns {changes:[{id, name, edits, what}], problems:[text], unchanged, total}.
 * A row with anything it can't use is skipped whole (and said why); a club appears once.
 */
export function bulkPlan(state, rows, pictures = new Map()) {
  const problems = [], changes = [];
  if (!rows.length) return { changes, problems: ['The sheet is empty.'], unchanged: 0, total: 0 };
  const heads = rows[0].map(h => normalize(h).replace(/\s*\(.*\)$/, ''));
  const col = {};
  for (const [k, h] of BULK_COLUMNS) { const i = heads.findIndex(x => x === normalize(h).replace(/\s*\(.*\)$/, '') || x === normalize(k)); if (i >= 0) col[k] = i; }
  if (col.id === undefined) return { changes, problems: ['The sheet has no "Club id" column (save a new sheet from the panel and edit that one).'], unchanged: 0, total: rows.length - 1 };
  const teams = new Map((state?.teams ?? []).map(t => [t.id, t]));
  const seen = new Map();
  let unchanged = 0;
  rows.slice(1).forEach((r, i) => {
    const rowNo = i + 2; // as the spreadsheet numbers it (the headings are row 1)
    const get = k => (col[k] === undefined ? undefined : r[col[k]] ?? '');
    const id = tidy(get('id'));
    const who = `Row ${rowNo}${id ? ` (${id})` : ''}`;
    if (!id) { problems.push(`${who}: no club id.`); return; }
    const team = teams.get(id);
    if (!team) { problems.push(`${who}: unknown club.`); return; }
    if (seen.has(id)) { problems.push(`${who}: ${team.name} is already in row ${seen.get(id)}; this row is skipped.`); return; }
    seen.set(id, rowNo);
    const now = clubValues(team), edits = {}, what = [], bad = [];
    const set = (action, key, value) => { (edits[action] ??= {})[key] = value; };
    for (const [k, , kind] of BULK_COLUMNS) {
      if (kind === 'id' || kind === 'info') continue;
      const raw = get(k);
      if (raw === undefined) continue;
      const text = tidy(raw);
      if (kind === 'logo') {
        if (!text) continue;
        const pic = pictures.get(text.toLowerCase());
        if (!pic) { bad.push(`picture missing (${text})`); continue; }
        if (pic.error) { bad.push(`picture ${text}: ${pic.error}`); continue; }
        if (pic.logo === team.logo) continue;
        edits.logo = pic.logo; what.push('logo'); continue;
      }
      if (text === '' && kind !== 'city') continue; // left empty: no change
      if (kind === 'text' || kind === 'short' || kind === 'city') {
        if (text === tidy(now[k])) continue;
        const lim = CLUB_LIMITS[k];
        if (kind === 'city' && text === '' ) { if (now.city) { set('identity', 'city', ''); what.push('city'); } continue; }
        if (text.length < lim[0] || text.length > lim[1]) { bad.push(`${LABEL[k]} ${text.length > lim[1] ? 'too long' : 'too short'} (${text.length} letters; ${lim[0]}-${lim[1]})`); continue; }
        if (!hasLetter(text)) { bad.push(`${LABEL[k]} needs at least one letter`); continue; }
        if (kind === 'short' && /\s/.test(text)) { bad.push('short name can\'t have spaces'); continue; }
        set('identity', k, text); what.push(LABEL[k]); continue;
      }
      if (kind === 'colour') {
        const c = text.startsWith('#') ? text : `#${text}`;
        if (!/^#[0-9a-fA-F]{6}$/.test(c)) { bad.push(`${LABEL[k]} "${text}" is not a colour like #1A2B3C`); continue; }
        if (c.toUpperCase() === String(now[k]).toUpperCase()) continue;
        set('identity', k, c.toUpperCase()); what.push(LABEL[k]); continue;
      }
      if (kind === 'int' || kind === 'facility') {
        const n = sheetNumber(text), lim = kind === 'facility' ? CLUB_LIMITS.facility : CLUB_LIMITS[k];
        if (n === null || !fits(n, lim)) { bad.push(`${LABEL[k]} "${text}" must be a whole number from ${lim[0]} to ${lim[1]}`); continue; }
        if (n === Number(now[k])) continue;
        if (kind === 'facility') { ((edits.facilities ??= {}).levels ??= {})[FACILITIES.find(f => `facility${cap(f)}` === k)] = n; what.push(LABEL[k]); continue; }
        if (k === 'money') edits.cash = n; else if (k === 'ownerYearly') edits.owner = n; else set(ACTION_OF[k], k, n);
        what.push(LABEL[k]); continue;
      }
      if (kind === 'rivals') {
        const ids = text.split(/[\s,;]+/).filter(Boolean);
        if (ids.join(' ') === now.rivals) continue;
        const wrong = ids.filter(x => x === id || !teams.has(x));
        if (wrong.length) { bad.push(`rivals: ${wrong.map(x => (x === id ? 'the club itself' : `unknown club ${x}`)).join(', ')}`); continue; }
        if (ids.length > CLUB_LIMITS.rivals || new Set(ids).size !== ids.length) { bad.push(`rivals: at most ${CLUB_LIMITS.rivals} different clubs`); continue; }
        edits.rivals = ids; what.push('rivals'); continue;
      }
    }
    if (bad.length) { problems.push(`${who}, ${team.name}: ${bad.join('; ')}.`); return; }
    if (!what.length) { unchanged++; return; }
    changes.push({ id, name: team.name, edits, what });
  });
  return { changes, problems, unchanged, total: rows.length - 1 };
}

/** The summary shown before anything changes. */
export function planSummary(plan) {
  const lines = [];
  lines.push(plan.changes.length ? `${plan.changes.length} club${plan.changes.length === 1 ? '' : 's'} will change:` : 'No club changes.');
  for (const c of plan.changes.slice(0, 40)) lines.push(`  ${c.name}: ${c.what.join(', ')}`);
  if (plan.changes.length > 40) lines.push(`  ... and ${plan.changes.length - 40} more`);
  if (plan.unchanged) lines.push(`${plan.unchanged} row${plan.unchanged === 1 ? '' : 's'} left as they are.`);
  if (plan.problems.length) { lines.push(`${plan.problems.length} row${plan.problems.length === 1 ? '' : 's'} can't be used and will be skipped:`); for (const p of plan.problems) lines.push(`  ${p}`); }
  return lines.join('\n');
}

// The club's values before a bulk edit, for the fields the edit changes (what Undo puts back).
function beforeOf(team, edits) {
  const b = {};
  if (edits.identity) { b.identity = {}; for (const k of Object.keys(edits.identity)) b.identity[k] = k === 'stadiumName' ? (team.stadiumNameDeal?.before ?? team.stadiumName) : (team[k] ?? ''); }
  if (edits.standing) { b.standing = {}; for (const k of Object.keys(edits.standing)) b.standing[k] = k === 'passion' ? (team.passion ?? team.fanPassion) : team[k]; }
  if (edits.cash !== undefined) b.cash = Math.round(team.budget ?? 0);
  if (edits.owner !== undefined) b.owner = Math.round(team.owner?.yearly ?? 0);
  if (edits.facilities) { b.facilities = { levels: {} }; for (const f of Object.keys(edits.facilities.levels)) b.facilities.levels[f] = team.facilities?.levels?.[f]; }
  if (edits.rivals) b.rivals = [...(team.rivals ?? [])];
  if (edits.logo !== undefined) b.logo = team.logo ?? null;
  return b;
}
// The editor actions for one club, in order.
function actionsFor(id, edits) {
  const out = [];
  if (edits.identity && Object.keys(edits.identity).length) out.push(['identity', { kind: 'club.identity', id, ...edits.identity }]);
  if (edits.standing && Object.keys(edits.standing).length) out.push(['standing', { kind: 'club.standing', id, ...edits.standing }]);
  if (edits.cash !== undefined) out.push(['money', { kind: 'club.cash', id, mode: 'set', amount: edits.cash }]);
  if (edits.owner !== undefined) out.push(['owner money', { kind: 'club.owner', id, yearly: edits.owner }]);
  if (edits.facilities) out.push(['facilities', { kind: 'club.facilities', id, levels: edits.facilities.levels }]);
  if (edits.rivals) out.push(['rivals', { kind: 'club.rivals', id, rivals: edits.rivals }]);
  if (edits.logo !== undefined) out.push(['logo', { kind: 'club.logo', id, logo: edits.logo }]);
  return out;
}
// Runs a list of [{id, name, edits}] through the editor, screens refreshed once at the end. Returns {done, failed:[text]}.
function runEdits(store, list) {
  const failed = []; let done = 0;
  const q = store.notifyMuted; store.notifyMuted = true;
  try {
    for (const c of list) {
      let ok = 0;
      for (const [what, payload] of actionsFor(c.id, c.edits)) {
        let r; try { r = store.liveEdit(payload); } catch (e) { r = { success: false, key: `error ${e?.message ?? e}` }; }
        if (r?.success || r?.key === 'ledit.club.error.nothing') ok++;
        else failed.push(`${c.name}: ${what} not changed (${r?.key ?? 'no result'})`);
      }
      if (ok) done++;
    }
  } finally { store.notifyMuted = q; try { store.notify?.(); } catch { /* the game redraws later */ } }
  return { done, failed };
}

/** Where the last bulk edit's undo is kept: the mod's own database (logos are too big for the settings storage), or memory. */
export function memoryUndoDb() { let last = null; return { async get() { return last ? JSON.parse(JSON.stringify(last)) : null; }, async put(v) { last = JSON.parse(JSON.stringify(v)); }, async clear() { last = null; } }; }
export function indexedUndoDb(idb = globalThis.indexedDB, name = 'wlf-mod-bulk-edit') {
  let opening = null;
  const open = () => (opening ??= new Promise((resolve, reject) => {
    const req = idb.open(name, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('undo')) req.result.createObjectStore('undo'); };
    req.onsuccess = () => resolve(req.result); req.onerror = () => { opening = null; reject(req.error); };
  }));
  const run = async (mode, work) => { const db = await open(); return new Promise((resolve, reject) => { const tx = db.transaction(['undo'], mode); let r; tx.oncomplete = () => resolve(r?.result); tx.onerror = tx.onabort = () => reject(tx.error); r = work(tx.objectStore('undo')); }); };
  return { get: async () => (await run('readonly', s => s.get('last'))) ?? null, put: v => run('readwrite', s => s.put(v, 'last')), clear: () => run('readwrite', s => s.delete('last')) };
}

// Nothing during a match: the editor's own block (a pending or live match), and the live match screen.
const bulkBlock = store => blockReason(store) ?? (store?.liveOn || store?.liveScreenHeld ? 'Not available while a match is on.' : null);
/** Applies a plan (after he said yes): saves what Undo needs first, then the editor actions. Returns {ok, lines}. */
export async function applyBulk(store, plan, undoDb) {
  const block = bulkBlock(store);
  if (block) return { ok: false, lines: [block] };
  const teams = new Map((store.state.teams ?? []).map(t => [t.id, t]));
  const list = plan.changes.filter(c => teams.has(c.id));
  if (!list.length) return { ok: false, lines: ['Nothing to change.'] };
  await undoDb.put({ career: careerKey(store.state), at: String(store.currentDate?.() ?? ''), clubs: list.map(c => ({ id: c.id, name: c.name, before: beforeOf(teams.get(c.id), c.edits) })) });
  const r = runEdits(store, list);
  const lines = [`Bulk edit: ${r.done} club${r.done === 1 ? '' : 's'} changed.`];
  if (plan.problems.length) lines.push(`Skipped ${plan.problems.length} row${plan.problems.length === 1 ? '' : 's'}:`, ...plan.problems.map(p => `  ${p}`));
  if (r.failed.length) lines.push('The game refused:', ...r.failed.map(f => `  ${f}`));
  try { console.info(`[wlf-mod] bulk edit: ${r.done} clubs changed${r.failed.length ? `, ${r.failed.length} changes refused` : ''}${plan.problems.length ? `, ${plan.problems.length} rows skipped` : ''}`); } catch { /* no log */ }
  return { ok: !r.failed.length, lines };
}
/** Puts the clubs of the last bulk edit back as they were (this career only). */
export async function undoBulk(store, undoDb) {
  const block = bulkBlock(store);
  if (block) return { ok: false, lines: [block] };
  const last = await undoDb.get();
  if (!last || last.career !== careerKey(store.state)) return { ok: false, lines: ['There is no bulk edit to undo in this career.'] };
  const teams = new Map((store.state.teams ?? []).map(t => [t.id, t]));
  const list = last.clubs.filter(c => teams.has(c.id)).map(c => ({ id: c.id, name: teams.get(c.id).name, edits: c.before }));
  const r = runEdits(store, list);
  await undoDb.clear();
  try { console.info(`[wlf-mod] bulk edit undone: ${r.done} clubs put back`); } catch { /* no log */ }
  return { ok: !r.failed.length, lines: [`Undo: ${r.done} club${r.done === 1 ? '' : 's'} put back as they were.`, ...r.failed.map(f => `  ${f}`)] };
}

// Pictures: what kind a file is from its first bytes, and a logo the game accepts (PNG or WebP, at most 200 KB).
export function pictureType(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? []);
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}
export function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
// The browser's canvas, as the game's own editor uses it to make a crest square and small (keeping transparency).
const browserCanvas = {
  async decode(bytes, mime) { return createImageBitmap(new Blob([bytes], { type: mime })); },
  async encode(img, side, mime, quality) {
    const c = document.createElement('canvas'); c.width = side; c.height = side;
    const g = c.getContext('2d'); const k = Math.min(side / img.width, side / img.height, 1) || 1;
    const w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
    g.drawImage(img, Math.round((side - w) / 2), Math.round((side - h) / 2), w, h);
    const blob = await new Promise(r => c.toBlob(r, mime, quality));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  },
};
/** A logo the game accepts from a picture of any size: {logo} (a data URL) or {error}. */
export async function prepareLogo(bytes, canvas = browserCanvas) {
  const type = pictureType(bytes);
  if (!type) return { error: 'not a PNG, JPEG or WebP picture' };
  if (type !== 'image/jpeg' && bytes.length <= LOGO_LIMIT.bytes) return { logo: `data:${type};base64,${base64(bytes)}` };
  try {
    const img = await canvas.decode(bytes, type);
    for (const side of [LOGO_LIMIT.side, 384, 256, 128]) {
      for (const q of [0.9, 0.82, 0.72, 0.6, 0.48]) {
        const out = await canvas.encode(img, side, 'image/webp', q);
        if (out && out.length <= LOGO_LIMIT.bytes && pictureType(out) === 'image/webp') return { logo: `data:image/webp;base64,${base64(out)}` };
      }
      const png = await canvas.encode(img, side, 'image/png');
      if (png && png.length <= LOGO_LIMIT.bytes && pictureType(png) === 'image/png') return { logo: `data:image/png;base64,${base64(png)}` };
    }
    return { error: 'could not be made small enough' };
  } catch (e) { return { error: `could not be read (${String(e?.message ?? e).slice(0, 80)})` }; }
}
export const logoAccepted = s => typeof s === 'string' && s.length <= LOGO_LIMIT.chars && LOGO_RE.test(s);

/** The files in a ZIP (stored or deflated entries): [{name (without folders), bytes}]. Folders and system files are left out. */
export async function readZip(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('not a ZIP file');
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  if (p === 0xffffffff || count === 0xffff) throw new Error('this ZIP is too large');
  const out = [], utf8 = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('damaged ZIP file');
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true), local = v.getUint32(p + 42, true);
    const full = utf8.decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    const name = full.split('/').pop();
    if (!name || full.endsWith('/') || full.startsWith('__MACOSX/') || name.startsWith('._') || name.startsWith('.')) continue;
    if (v.getUint32(local, true) !== 0x04034b50) throw new Error('damaged ZIP file');
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = b.subarray(start, start + size);
    if (method === 0) out.push({ name, bytes: data.slice() });
    else if (method === 8) out.push({ name, bytes: new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) });
    else throw new Error(`${name} is packed in a way the mod can't read (use a plain ZIP)`);
  }
  return out;
}

/** The loaded file (a CSV, or a ZIP with a CSV and pictures) made ready: {rows, pictures: Map} or {error}. */
export async function readBulkFile(file, canvas = browserCanvas) {
  const name = String(file?.name ?? '');
  const bytes = file?.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file?.bytes ?? []);
  const text = b => new TextDecoder().decode(b);
  if (/\.zip$/i.test(name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    let files; try { files = await readZip(bytes); } catch (e) { return { error: `${name}: ${e.message}` }; }
    const sheets = files.filter(f => /\.csv$/i.test(f.name));
    if (sheets.length !== 1) return { error: sheets.length ? `${name} has ${sheets.length} sheets (.csv); put only one in it.` : `${name} has no sheet (.csv) in it.` };
    const pictures = new Map();
    for (const f of files) if (/\.(png|jpe?g|webp)$/i.test(f.name)) pictures.set(f.name.toLowerCase(), await prepareLogo(f.bytes, canvas));
    return { rows: parseCsv(text(sheets[0].bytes)), pictures, sheet: sheets[0].name };
  }
  return { rows: parseCsv(text(bytes)), pictures: new Map(), sheet: name };
}

// Opening and saving files the game's way: its file bridge (window.wlfFiles: the system's save and open dialogs, as the game uses
// for its career backup). Never a control of the panel's own (a native pop-up control failed in the game under Proton); without the
// bridge the panel says so.
export function filesBridge(win = globalThis) {
  const bridge = win?.wlfFiles;
  if (!bridge || typeof bridge.pick !== 'function' || typeof bridge.keep !== 'function') return null;
  return { keep: (name, bytes) => bridge.keep(name, bytes), pick: exts => bridge.pick(exts.map(e => e.replace(/^\./, ''))) };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Settings (the two default last names, bless and curse aggression, and the on/off switches), kept under one key in the game's
// localStorage

/** The on/off settings. Each is on unless the config or the panel turns it off (a config from before a switch existed has none). */
export const SWITCHES = ['preMatchBless', 'logoPreview', 'inboxAfterMatch', 'scorebook'];
/** The match day extras with four strengths (off, low, medium, high). */
export const LEVEL_SETTINGS = ['runUpTheScore', 'weakenOpponent'];

/** The defaults in effect: saved panel settings over the built-in config. Invalid saved values are ignored. */
export function loadSettings(storage, config = BUILT_IN_CONFIG) {
  const settings = {
    curseLastName: config.curseLastName, blessLastName: config.blessLastName,
    blessAggression: aggressionFor(config, true), curseAggression: aggressionFor(config, false),
  };
  for (const key of SWITCHES) settings[key] = config[key] !== false;
  // The match day extras are off unless the config or the panel turns them on.
  for (const key of LEVEL_SETTINGS) settings[key] = LEVELS.includes(config[key]) ? config[key] : 'off';
  settings.curseOpponent = config.curseOpponent === true;
  // Stay young is off unless the config or the panel turns it on.
  settings.stayYoung = config.stayYoung === true;
  settings.stayYoungAge = validStayYoungAge(config.stayYoungAge) ? config.stayYoungAge : 25;
  settings.keepHappy = config.keepHappy === true;
  settings.stickToTactic = config.stickToTactic === true;
  settings.simDecisions = config.simDecisions === true;
  try {
    const raw = storage?.getItem(SETTINGS_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      for (const key of ['curseLastName', 'blessLastName']) {
        if (typeof saved?.[key] === 'string' && checkLastName(saved[key]).ok) settings[key] = cleanName(saved[key]);
      }
      for (const key of ['blessAggression', 'curseAggression']) if (validAggression(saved?.[key])) settings[key] = saved[key];
      for (const key of SWITCHES) if (typeof saved?.[key] === 'boolean') settings[key] = saved[key];
      for (const key of LEVEL_SETTINGS) if (LEVELS.includes(saved?.[key])) settings[key] = saved[key];
      if (typeof saved?.curseOpponent === 'boolean') settings.curseOpponent = saved.curseOpponent;
      if (typeof saved?.stayYoung === 'boolean') settings.stayYoung = saved.stayYoung;
      if (validStayYoungAge(saved?.stayYoungAge)) settings.stayYoungAge = saved.stayYoungAge;
      if (typeof saved?.keepHappy === 'boolean') settings.keepHappy = saved.keepHappy;
      if (typeof saved?.stickToTactic === 'boolean') settings.stickToTactic = saved.stickToTactic;
      if (typeof saved?.simDecisions === 'boolean') settings.simDecisions = saved.simDecisions;
    }
  } catch { /* unreadable: defaults */ }
  return settings;
}

/** Saves one setting. Returns {ok, settings} or {ok:false, error}; nothing is saved when the value breaks the game's rules. */
export function saveSetting(storage, key, value, config = BUILT_IN_CONFIG) {
  let clean;
  if (key === 'curseLastName' || key === 'blessLastName') {
    const check = checkLastName(value);
    if (!check.ok) return check;
    clean = check.lastName;
  } else if (key === 'blessAggression' || key === 'curseAggression') {
    const n = typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : value;
    if (!validAggression(n)) return { ok: false, error: `Aggression must be a whole number from ${LIMITS.ability[0]} to ${LIMITS.ability[1]}.` };
    clean = n;
  } else if (key === 'stayYoungAge') {
    const n = typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : value;
    if (!validStayYoungAge(n)) return { ok: false, error: `The age must be a whole number from ${STAY_YOUNG_AGES[0]} to ${STAY_YOUNG_AGES[1]}.` };
    clean = n;
  } else if (SWITCHES.includes(key) || key === 'curseOpponent' || key === 'stayYoung' || key === 'keepHappy' || key === 'stickToTactic' || key === 'simDecisions') {
    if (typeof value !== 'boolean') return { ok: false, error: `${key} must be on or off` };
    clean = value;
  } else if (LEVEL_SETTINGS.includes(key)) {
    if (!LEVELS.includes(value)) return { ok: false, error: `${key} must be one of ${LEVELS.join(', ')}` };
    clean = value;
  } else return { ok: false, error: 'Unknown setting' };
  const next = { ...loadSettings(storage, config), [key]: clean };
  storage.setItem(SETTINGS_KEY, JSON.stringify(next));
  return { ok: true, settings: next };
}

/** Back to the built-in defaults: removes the mod's saved settings entirely. */
export function resetSettings(storage, config = BUILT_IN_CONFIG) {
  storage?.removeItem(SETTINGS_KEY);
  return loadSettings(storage, config);
}

export function money(amount) {
  return `€${Math.round(Number(amount) || 0).toLocaleString('en-US')}`;
}

/** Parses "Ctrl+Shift+M" style hotkeys. */
export function parseHotkey(text) {
  const parts = String(text || 'Ctrl+Shift+M').split('+').map(s => s.trim().toLowerCase());
  return { ctrl: parts.includes('ctrl'), shift: parts.includes('shift'), alt: parts.includes('alt'), key: parts[parts.length - 1] };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Inbox read after a match (docs/developers/FINDINGS.md section 10)
//
// The game's Continue button turns into "Inbox (n)" while letters of the last two days are unread and need an answer or are
// important; the Inbox page's "Mark all read" (the store's markAllInboxMessagesRead) clears that. After one of the user's matches,
// once the game has processed the round and written its letters, the mod marks them read with the game's own per-letter action,
// markInboxMessagesRead(ids), which does the same (read = true, then a light save and a screen refresh). Two kinds of letter are
// left as they are: letters dated after the match day (not arrived yet), and the decisions the game holds Continue for until they
// are answered, whether read or not (isDecisionLetter): marking those read would not let the user continue, and leaving them unread
// keeps them in front of him. Nothing is answered, accepted, rejected, dismissed or deleted.

/**
 * Whether a letter is one of the decisions the game makes the user answer before Continue moves on, read or not. Mirrors the
 * game's rules on save-field names (kind, actions[].actionType, resolvedActionId), without their date conditions, so it may keep
 * a few letters unread a little early, never mark one of them read: picking the eleven, squad registration (league and European),
 * a player's "sign now" reply, a loan option, and the manager's own final contract renewal.
 */
export function isDecisionLetter(state, letter) {
  if (!letter || letter.resolvedActionId) return false;
  const has = (...types) => Array.isArray(letter.actions) && letter.actions.some(a => types.includes(a?.actionType));
  switch (letter.kind) {
    case 'PICK_ELEVEN': case 'TACTICS_TOUR': return !!state?.elevenToPick;
    case 'REGISTRATION_DUE': case 'REGISTRATION_READY': case 'REGISTRATION_QUOTA_DUE': case 'REGISTRATION_QUOTA_READY': return has('REGISTRATION_CONFIRM');
    case 'EURO_REGISTRATION_DUE': case 'EURO_REGISTRATION_READY': return has('EURO_REGISTRATION_CONFIRM');
    case 'DEAL_PLAYER_REPLY': return has('SIGN_CONFIRM');
    case 'LOAN_OPTION_DECISION': return has('EXERCISE_LOAN_OPTION', 'DECLINE_LOAN_OPTION');
    case 'CONTRACT_RENEWAL': return typeof letter.id === 'string' && letter.id.startsWith('contract_renewal_final_') && has('ACCEPT_RENEWAL');
    default: return false;
  }
}

/** The unread letters to mark read (ids) and those left for the user (left): dated up to `upTo` (YYYY-MM-DD), decisions kept. */
export function inboxToMark(state, upTo, keepIds = new Set()) {
  const ids = [], left = [];
  for (const letter of state?.inboxMessages ?? []) {
    if (!letter || letter.read || typeof letter.id !== 'string') continue;
    if (upTo && typeof letter.date === 'string' && letter.date > upTo) continue;
    if (keepIds.has(letter.id) || isDecisionLetter(state, letter)) left.push(letter);
    else ids.push(letter.id);
  }
  return { ids, left };
}

/** One pass: marks the letters read through the game's own action. Returns {marked, left}: how many the game marked, and the rest. */
export function markInboxNow(store, upTo) {
  const state = store?.state;
  if (!state?.inboxMessages || typeof store.markInboxMessagesRead !== 'function') return { marked: 0, left: [] };
  const keep = new Set();
  try { // the game's own word on the decision Continue waits for (without changing anything)
    const stop = typeof store.peekPreWalkStop === 'function' ? store.peekPreWalkStop() : null;
    if (stop?.mandatory && stop.stop?.kind === 'MESSAGE' && typeof stop.stop.messageId === 'string') keep.add(stop.stop.messageId);
  } catch { /* no answer: the kind rules still apply */ }
  const { ids, left } = inboxToMark(state, upTo, keep);
  if (!ids.length) return { marked: 0, left };
  store.markInboxMessagesRead(ids);
  const want = new Set(ids);
  let marked = 0;
  for (const letter of store.state?.inboxMessages ?? []) if (want.has(letter?.id) && letter.read) marked++;
  return { marked, left };
}

export const AFTER_MATCH = { tick: 400, settle: 3000, most: 60 * 60 * 1000 };

/**
 * Called by the patched game (globalThis.__wlfModAfterMatch) right after it adopted the result of one of the user's matches. Watches
 * until the game has finished processing the round (it may do that in slices, while the match screen is still up), marking the
 * letters read whenever it is not busy, and goes on for `settle` ms after the last change so that letters written a little later
 * in the same processing are caught too. It stops early, marking nothing more, when the date changes (the calendar moved on), a
 * new match is pending, or another career is loaded. At the end it logs one line: "[wlf-mod] inbox after match <fixture>: <n>
 * marked read" and, when some were left, which kinds. Returns a handle with stop() (for tests).
 */
export function startAfterMatch(store, fixtureId, { config = BUILT_IN_CONFIG, storage = null, timers = globalThis, log = console, timing = AFTER_MATCH } = {}) {
  if (!loadSettings(storage, config).inboxAfterMatch) return null;
  const state = store?.state;
  if (!state || store.sharedClock) { if (state) log.info(`[wlf-mod] inbox after match ${fixtureId}: skipped, shared career`); return null; }
  let day;
  try { day = store.currentDate(); } catch { return null; }
  const now = () => (typeof timers.now === 'function' ? timers.now() : Date.now());
  const started = now(), leftKinds = new Map();
  let marked = 0, quietSince = null, timer = null, done = false, why = '';
  const finish = reason => {
    if (done) return;
    done = true; why = reason;
    if (timer !== null) timers.clearInterval(timer);
    const kinds = [...leftKinds].map(([k, n]) => (n > 1 ? `${k} x${n}` : k)).join(', ');
    log.info(`[wlf-mod] inbox after match ${fixtureId}: ${marked} marked read${kinds ? `; left for you to answer: ${kinds}` : ''}${why ? ` (${why})` : ''}`);
    if (active === handle) active = null;
  };
  const tick = () => {
    if (done) return;
    try {
      if (store.state !== state) return finish('another career was loaded');
      if (store.currentDate() !== day) return finish('');
      if (state.pendingMatch && state.pendingMatch.fixtureId !== fixtureId) return finish('');
      if (now() - started > timing.most) return finish('stopped waiting');
      if (store.slicing || store.notifyMuted) { quietSince = null; return; } // still processing the round
      const r = markInboxNow(store, day);
      marked += r.marked;
      leftKinds.clear();
      for (const letter of r.left) leftKinds.set(letter.kind, (leftKinds.get(letter.kind) ?? 0) + 1);
      if (r.marked || quietSince === null) quietSince = now();
      else if (now() - quietSince >= timing.settle) finish('');
    } catch (e) {
      log.warn(`[wlf-mod] inbox after match ${fixtureId}: error ${String(e?.message ?? e).slice(0, 200)}`);
      done = true;
      if (timer !== null) timers.clearInterval(timer);
      if (active === handle) active = null;
    }
  };
  const handle = { stop: () => finish('stopped'), tick, get done() { return done; }, get marked() { return marked; } };
  if (active) active.stop(); // a new match before the last one's watch ended
  active = handle;
  timer = timers.setInterval(tick, timing.tick);
  return handle;
}
let active = null;

/** Registers the after-match inbox step where the patched game looks for it (globalThis.__wlfModAfterMatch). */
export function installAfterMatch(target, config = BUILT_IN_CONFIG, storage = null) {
  target.__wlfModAfterMatch = (store, fixtureId) => { startAfterMatch(store, fixtureId, { config, storage }); };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Full-size club logos on mouse over (docs/developers/FINDINGS.md section 9)
//
// The game draws every club crest with one component: a box (class wlf-crestbox, the club's name as its title) holding either an
// <img> of the club's logo or, when there is none, a badge drawn as vector art (<svg viewBox="0 0 100 100">). The <img> already
// loads the whole picture and only shows it small, so the full-size original is that same picture at its natural size. The live
// match board draws crests as plain <img>s of its own (a class with "crest" in it, or the same pictures). One set of listeners on
// the document finds the crest under the mouse with closest(), so crests added later need nothing, and long tables cost nothing:
// no listener per logo and no scan of the page. The preview is one fixed element that ignores the mouse (pointer-events: none),
// is never focused, and is hidden when the mouse leaves the crest, the crest leaves the page or moves away, the window loses
// focus, or Escape is pressed.

export const LOGO = { vector: 512, margin: 12, offset: 18, pad: 8, delay: 120 };
const BADGE_OUTLINE = 'M7 25 L94 17'; // the start of the game's drawn badge (its first path), also inside an SVG picture of it

/** Whether a picture address is one the game uses for a club crest (see FINDINGS 9.1), when the <img> has no crest class. */
export function isCrestSource(src, knownLogo = () => false) {
  if (typeof src !== 'string' || !src) return false;
  if (/^wlf:\/\/mods\/[a-z0-9.-]+\/logos\//i.test(src)) return true;
  if (/^(?:[a-z]+:\/\/[^/]+)?\/logos\/[a-z0-9_]+\.(?:webp|png)(?:[?#].*)?$/i.test(src)) return true;
  if (/^data:image\/svg\+xml/i.test(src)) {
    let text = src;
    try { text = decodeURIComponent(src); } catch { /* keep as is */ }
    return text.includes(BADGE_OUTLINE);
  }
  return /^data:image\/(?:png|webp);base64,/i.test(src) && !!knownLogo(src);
}

const classOf = el => String(el?.className?.baseVal ?? el?.className ?? '');

/**
 * The club crest an element belongs to, or null: {anchor, img} for a picture, {anchor, svg} for a drawn badge. `anchor` is the element
 * the mouse must stay over. Elements of the mod's own panel and preview are never crests.
 */
export function crestAt(target, knownLogo) {
  const el = target?.nodeType === 1 ? target : target?.parentElement;
  if (!el || typeof el.closest !== 'function') return null;
  if (el.closest('#wlfm, #wlfm-logo, #wlfm-toggle')) return null;
  const box = el.closest('.wlf-crestbox');
  if (box) {
    const img = box.querySelector('img');
    if (img) return { anchor: box, img };
    const svg = box.querySelector('svg');
    return svg ? { anchor: box, svg } : null;
  }
  if (el.tagName === 'IMG' && (/crest/i.test(classOf(el)) || isCrestSource(el.getAttribute('src'), knownLogo))) return { anchor: el, img: el };
  return null;
}

/** A picture's size shrunk (never grown) to fit inside the window less the margins and the frame. */
export function fitSize(width, height, winWidth, winHeight, { margin = LOGO.margin, pad = LOGO.pad, border = 1 } = {}) {
  const w = Math.max(1, width), h = Math.max(1, height), frame = 2 * margin + 2 * pad + 2 * border;
  const room = [Math.max(16, winWidth - frame), Math.max(16, winHeight - frame)];
  const scale = Math.min(1, room[0] / w, room[1] / h);
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), scale };
}

/** Where the preview goes: beside the cursor (right and below), flipped left or up when it would leave the window, kept inside it. */
export function placeBeside(x, y, boxWidth, boxHeight, winWidth, winHeight, { offset = LOGO.offset, margin = LOGO.margin } = {}) {
  let left = x + offset, top = y + offset;
  if (left + boxWidth > winWidth - margin) left = x - offset - boxWidth;
  if (top + boxHeight > winHeight - margin) top = y - offset - boxHeight;
  left = Math.max(margin, Math.min(left, winWidth - margin - boxWidth));
  top = Math.max(margin, Math.min(top, winHeight - margin - boxHeight));
  return { left: Math.round(left), top: Math.round(top) };
}

/** The size a crest has at full resolution: the picture's own pixels, or LOGO.vector for vector art. Null while unknown. */
export function naturalSize(hit, vector = LOGO.vector) {
  if (hit.svg) {
    const vb = hit.svg.viewBox?.baseVal;
    const ratio = vb && vb.width > 0 && vb.height > 0 ? vb.height / vb.width : 1;
    return { width: vector, height: Math.round(vector * ratio), vector: true };
  }
  const src = hit.img.currentSrc || hit.img.getAttribute('src') || '';
  const w = hit.img.naturalWidth, h = hit.img.naturalHeight;
  if (/^data:image\/svg\+xml/i.test(src) || /\.svg(?:[?#].*)?$/i.test(src)) {
    const ratio = w > 0 && h > 0 ? h / w : 1;
    return { width: vector, height: Math.round(vector * ratio), vector: true };
  }
  return w > 0 && h > 0 ? { width: w, height: h, vector: false } : null;
}

/**
 * Installs the preview on a document. `enabled()` is read on each hover (the panel's switch). Returns {hide, uninstall, state()} for
 * tests. Works with any DOM that has the standard events and elements (the game's page, or the tests' small fake).
 */
export function installLogoPreview({ doc, win, enabled = () => true, knownLogo = () => false, timing = LOGO } = {}) {
  let root = null, current = null, pending = null, watch = null, frame = null;
  const pointer = { x: 0, y: 0 };
  const listeners = [];
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); listeners.push([target, type, fn, opts]); };
  const box = () => {
    if (root?.isConnected) return root;
    root = doc.createElement('div');
    root.id = 'wlfm-logo';
    root.setAttribute('aria-hidden', 'true');
    root.style.cssText = `position:fixed;left:0;top:0;z-index:2147483646;pointer-events:none;display:none;padding:${timing.pad}px;`
      + 'background:#0b0e12e8;border:1px solid #333c49;border-radius:10px;box-shadow:0 8px 32px #000a;box-sizing:content-box;'
      + 'user-select:none;contain:layout paint';
    doc.body.appendChild(root);
    return root;
  };
  const clearPending = () => { if (pending) { win.clearTimeout(pending.timer); pending = null; } };
  const hide = () => {
    clearPending();
    if (watch !== null) { win.clearInterval(watch); watch = null; }
    if (frame !== null) { win.cancelAnimationFrame?.(frame); frame = null; }
    if (current) {
      current = null;
      if (root) { root.style.display = 'none'; root.replaceChildren(); }
    }
  };
  const inside = (el) => {
    if (!el?.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && pointer.x >= r.left - 1 && pointer.x <= r.right + 1 && pointer.y >= r.top - 1 && pointer.y <= r.bottom + 1;
  };
  const place = () => {
    frame = null;
    if (!current?.size) return;
    const outer = { w: current.size.width + 2 * timing.pad + 2, h: current.size.height + 2 * timing.pad + 2 };
    const at = placeBeside(pointer.x, pointer.y, outer.w, outer.h, win.innerWidth, win.innerHeight, timing);
    root.style.left = `${at.left}px`;
    root.style.top = `${at.top}px`;
  };
  const schedulePlace = () => { if (frame === null) frame = win.requestAnimationFrame ? win.requestAnimationFrame(place) : (place(), null); };
  const sizeTo = (natural) => {
    if (!current || !natural) return;
    current.size = fitSize(natural.width, natural.height, win.innerWidth, win.innerHeight, timing);
    const shown = current.shown;
    shown.setAttribute('width', String(current.size.width));
    shown.setAttribute('height', String(current.size.height));
    shown.style.width = `${current.size.width}px`;
    shown.style.height = `${current.size.height}px`;
    root.style.display = 'block';
    place();
  };
  const show = (hit) => {
    pending = null;
    if (!enabled() || !inside(hit.anchor)) return;
    const el = box();
    let shown;
    if (hit.svg) {
      shown = hit.svg.cloneNode(true);
      // Its colours come from the game's style sheet by class; written onto the copy so it looks the same anywhere on the page.
      try {
        const from = [hit.svg, ...hit.svg.querySelectorAll('*')], to = [shown, ...shown.querySelectorAll('*')];
        from.forEach((node, i) => {
          const cs = win.getComputedStyle(node);
          if (cs.fill) to[i].style.fill = cs.fill;
          if (cs.stroke && cs.stroke !== 'none') to[i].style.stroke = cs.stroke;
        });
      } catch { /* keep the classes' colours */ }
      shown.removeAttribute('class');
      shown.setAttribute('aria-hidden', 'true');
      shown.style.display = 'block';
    } else {
      shown = doc.createElement('img');
      shown.alt = '';
      shown.draggable = false;
      shown.decoding = 'async';
      shown.style.display = 'block';
      shown.style.objectFit = 'contain';
      shown.src = hit.img.currentSrc || hit.img.src;
    }
    el.replaceChildren(shown);
    current = { anchor: hit.anchor, shown, size: null };
    const known = naturalSize(hit, timing.vector);
    if (known) sizeTo(known);
    else {
      const mine = current;
      shown.addEventListener('load', () => { if (current === mine) sizeTo(naturalSize({ img: shown }, timing.vector)); }, { once: true });
      shown.addEventListener('error', () => { if (current === mine) hide(); }, { once: true });
    }
    // While shown, one cheap check of this one crest: still on the page, still under the mouse, switch still on.
    watch = win.setInterval(() => { if (!current || !inside(current.anchor) || !enabled()) hide(); }, 150);
  };
  const over = (e) => {
    const hit = crestAt(e.target, knownLogo);
    if (!hit) return;
    if ((current && current.anchor === hit.anchor) || (pending && pending.hit.anchor === hit.anchor)) return;
    if (!enabled()) return;
    hide();
    pointer.x = e.clientX; pointer.y = e.clientY;
    pending = { hit, timer: win.setTimeout(() => show(hit), timing.delay) };
  };
  const out = (e) => {
    const anchor = current?.anchor ?? pending?.hit.anchor;
    if (!anchor) return;
    const to = e.relatedTarget;
    if (to && typeof anchor.contains === 'function' && anchor.contains(to)) return;
    hide();
  };
  const move = (e) => {
    if (!current && !pending) return;
    pointer.x = e.clientX; pointer.y = e.clientY;
    if (current) schedulePlace();
  };
  const opts = { capture: true, passive: true };
  on(doc, 'pointerover', over, opts);
  on(doc, 'pointerout', out, opts);
  on(doc, 'pointermove', move, opts);
  on(doc, 'pointerdown', hide, opts);
  on(doc, 'keydown', (e) => { if (e.key === 'Escape') hide(); }, opts);
  on(doc, 'visibilitychange', hide, opts);
  on(win, 'blur', hide, opts);
  return {
    hide,
    uninstall: () => { hide(); for (const [t, type, fn, o] of listeners) t.removeEventListener(type, fn, o); root?.remove(); },
    state: () => ({ shown: !!current, pending: !!pending, anchor: current?.anchor ?? null, size: current?.size ?? null, root, watching: watch !== null }),
  };
}

/** A lookup of the logos clubs carry in the career (team.logo), rebuilt when the club list changes or is older than maxAge ms. */
export function careerLogos(storeOf, now = () => Date.now(), maxAge = 5000) {
  let teams = null, length = -1, at = 0, set = new Set();
  return (src) => {
    const t = storeOf()?.state?.teams;
    if (!Array.isArray(t)) return false;
    if (t !== teams || t.length !== length || now() - at > maxAge) { // a logo changed in the editor shows up within maxAge
      teams = t; length = t.length; at = now();
      set = new Set(t.map(c => c?.logo).filter(l => typeof l === 'string' && l.startsWith('data:image/')));
    }
    return set.has(src);
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// The panel (browser only)

function mountPanel(config) {
  const doc = document;
  const storage = (() => { try { return window.localStorage; } catch { return null; } })();
  const store = () => globalThis.__wlfModStore;
  const ui = { open: false, playerQuery: '', clubQuery: '', playerId: null, clubId: null, confirm: null, lines: [], settingsMsg: '' };
  // The scorebook's choices (club and season) and what was last read from the book; read again when the panel opens.
  const bk = { query: '', clubId: null, season: null, career: '', seasons: null, asked: '', key: '', rows: null };
  // Bulk edit: the clubs the sheet is for (null: all), the search for a league or country, and the undo store.
  const bulk = { scope: null, query: '', busy: false, undo: null, hasUndo: null };
  // Sim the next matches: running or not, Stop asked, the progress line, and the number typed in the box.
  const sim = { busy: false, stop: false, progress: '', count: '' };
  const undoDb = () => (bulk.undo ??= (() => { try { return typeof indexedDB !== 'undefined' ? indexedUndoDb() : memoryUndoDb(); } catch { return memoryUndoDb(); } })());
  let names = loadSettings(storage, config);
  let curseName = names.curseLastName, blessName = names.blessLastName;
  // The last injury and time out picked (kept while the game is open, like the game editor's own boxes).
  // The injury list is drawn by the panel itself (a button and an in-page list), never a native <select>: a native select opens its
  // choices in a separate pop-up window, which did not work in the game under Proton. `open` survives the panel's redraws.
  const injuryPick = { kind: INJURY_START.kind, days: String(INJURY_START.days), open: false };
  // A mouse button held down inside the panel: the timed refresh waits, so a redraw never lands between mouse down and mouse up
  // (that would swallow the click).
  let pressing = false;

  const style = doc.createElement('style');
  style.textContent = `
#wlfm-toggle{position:fixed;left:8px;bottom:8px;z-index:2147483000;font:600 11px system-ui,sans-serif;padding:4px 8px;border-radius:6px;
  border:1px solid #3a4250;background:#151a21cc;color:#c9d3df;cursor:pointer;opacity:.7}
#wlfm-toggle:hover{opacity:1}
#wlfm{position:fixed;right:16px;top:64px;width:400px;max-height:calc(100vh - 96px);overflow:auto;z-index:2147483000;
  font:13px/1.35 system-ui,sans-serif;color:#dde4ec;background:#12161cf5;border:1px solid #333c49;border-radius:10px;padding:12px;
  box-shadow:0 8px 32px #000a}
#wlfm h2{font-size:15px;margin:0 0 8px;display:flex;justify-content:space-between;align-items:center}
#wlfm h3{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#8b97a6;margin:12px 0 6px}
#wlfm input{width:100%;box-sizing:border-box;background:#0b0e12;color:#e8edf3;border:1px solid #39424f;border-radius:6px;padding:6px 8px;font:inherit}
#wlfm button{font:inherit;border-radius:6px;border:1px solid #415066;background:#1f2835;color:#e8edf3;padding:5px 10px;cursor:pointer}
#wlfm button:hover{background:#2a3646}
#wlfm button.bless{border-color:#2f7a4f;background:#173524}#wlfm button.curse{border-color:#8a3a3a;background:#3a1818}
#wlfm button.cash{border-color:#9a7b2a;background:#3a2f12}#wlfm button.injure{border-color:#8a5a2a;background:#33220f}
#wlfm button.lvl{padding:3px 9px}#wlfm button.lvl.sel{border-color:#6a8bb5;background:#2c4a6e}
#wlfm button.pick{flex:1;text-align:left;background:#0b0e12;border-color:#39424f;display:flex;justify-content:space-between;gap:6px}
#wlfm ul.picklist{margin-top:0}#wlfm ul.picklist li:focus{outline:1px solid #6a8bb5;outline-offset:-1px;background:#223042}
#wlfm input.days{flex:none;width:64px}
#wlfm .row{display:flex;gap:6px;align-items:center;margin:4px 0}#wlfm .row input{flex:1}
#wlfm ul{list-style:none;margin:4px 0;padding:0;max-height:220px;overflow:auto;border:1px solid #262e39;border-radius:6px}
#wlfm li{padding:4px 8px;cursor:pointer;display:flex;justify-content:space-between;gap:8px}#wlfm li:hover,#wlfm li.on{background:#223042}
#wlfm .muted{color:#8b97a6;font-size:12px}#wlfm .warn{color:#f0c36a}#wlfm .err{color:#ff8f8f}
#wlfm .box{border:1px solid #2b3440;border-radius:8px;padding:8px;margin:6px 0;background:#161c24}
#wlfm .log{white-space:pre-wrap;font-size:12px;max-height:160px;overflow:auto}`;
  doc.head.appendChild(style);

  const toggle = doc.createElement('button');
  toggle.id = 'wlfm-toggle';
  toggle.textContent = 'WLF mod';
  toggle.title = `WLF mod panel (${config.hotkey})`;
  const root = doc.createElement('div');
  root.id = 'wlfm';
  root.style.display = 'none';
  // Keys typed in the panel stay in the panel (the game has single-letter and F-key shortcuts).
  for (const type of ['keydown', 'keyup', 'keypress']) root.addEventListener(type, e => e.stopPropagation());
  root.addEventListener('pointerdown', () => { pressing = true; }, true);
  root.addEventListener('mousedown', () => { pressing = true; }, true);
  for (const type of ['pointerup', 'mouseup', 'pointercancel']) window.addEventListener(type, () => { pressing = false; }, true);
  window.addEventListener('blur', e => { if (e.target === window) pressing = false; }); // the window lost focus (not a field in it)
  doc.body.appendChild(toggle);
  doc.body.appendChild(root);

  const h = (tag, props = {}, ...children) => {
    const el = doc.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') el.className = v;
      else if (k === 'checked') el.checked = !!v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v);
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  };

  const setOpen = open => { ui.open = open; root.style.display = open ? 'block' : 'none'; if (open) { bk.seasons = null; bk.asked = ''; bk.key = ''; render(); } };
  toggle.addEventListener('click', () => setOpen(!ui.open));
  const hk = parseHotkey(config.hotkey);
  window.addEventListener('keydown', e => {
    if (e.ctrlKey === hk.ctrl && e.shiftKey === hk.shift && e.altKey === hk.alt && e.key.toLowerCase() === hk.key) {
      e.preventDefault(); e.stopPropagation(); setOpen(!ui.open);
    }
  }, true);

  const ask = (text, run) => { ui.confirm = { text, run }; render(); };
  const firstEditWarning = () => {
    const s = store();
    const status = s && typeof s.liveEditStatus === 'function' ? s.liveEditStatus() : null;
    return status && !status.mark ? '\nThis is the first edit in this career: the game will mark it as edited, and edited careers earn no achievements.' : '';
  };
  const report = result => { ui.lines = result.lines; ui.confirm = null; render(); };
  // An action that throws still closes the confirm and shows the error, instead of leaving the panel stuck on "Yes, do it".
  const runConfirmed = () => {
    let result;
    try { result = ui.confirm.run(); } catch (e) { result = { ok: false, lines: [`Error: ${e?.message ?? e}`] }; console.warn('[wlf-mod] panel action', e); }
    if (result && typeof result.then === 'function') {
      ui.confirm = null; ui.lines = ['Working...']; render();
      result.then(report, e => { console.warn('[wlf-mod] panel action', e); report({ ok: false, lines: [`Error: ${e?.message ?? e}`] }); });
      return;
    }
    report(result);
  };

  let pendingFocus = null;
  const field = (id, value, oninput, placeholder = '') => {
    const el = h('input', { id, value, placeholder, oninput: e => { oninput(e.target.value); pendingFocus = { id, pos: e.target.selectionStart }; render(); } });
    return el;
  };

  // Team injury row in the club box: the game's own injuries, a time out in days, and the button. If the game's list can't be read,
  // a short note replaces the row and the rest of the panel works as before.
  const injuryRow = (club, players) => {
    const rules = injuryRules();
    if (!rules.ok) return h('div', { class: 'muted' }, rules.error);
    if (!rules.kinds.some(k => k.id === injuryPick.kind)) injuryPick.kind = rules.kinds.some(k => k.id === INJURY_START.kind) ? INJURY_START.kind : rules.kinds[0].id;
    const current = rules.kinds.find(k => k.id === injuryPick.kind);
    const choose = id => { injuryPick.kind = id; injuryPick.open = false; pendingFocus = { id: 'wlfm-ik' }; render(); };
    const showList = (open, focusKind) => { injuryPick.open = open; pendingFocus = { id: open ? `wlfm-ik-${focusKind ?? injuryPick.kind}` : 'wlfm-ik' }; render(); };
    const select = h('button', { id: 'wlfm-ik', type: 'button', class: 'pick', title: 'Injury', 'aria-haspopup': 'listbox', 'aria-expanded': String(injuryPick.open),
      onclick: () => showList(!injuryPick.open),
      onkeydown: e => { if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); showList(true); } else if (e.key === 'Escape' && injuryPick.open) { e.preventDefault(); showList(false); } } },
    h('span', {}, current.label), h('span', { class: 'muted' }, injuryPick.open ? '▴' : '▾'));
    const list = injuryPick.open ? h('ul', { id: 'wlfm-ikl', class: 'picklist', role: 'listbox', 'aria-label': 'Injury' }, rules.kinds.map((k, i) => h('li', {
      id: `wlfm-ik-${k.id}`, role: 'option', tabindex: '-1', 'data-kind': k.id, 'aria-selected': String(k.id === injuryPick.kind), class: k.id === injuryPick.kind ? 'on' : '',
      onclick: () => choose(k.id),
      onkeydown: e => {
        const go = j => { e.preventDefault(); doc.getElementById(`wlfm-ik-${rules.kinds[(j + rules.kinds.length) % rules.kinds.length].id}`)?.focus(); };
        if (e.key === 'ArrowDown') go(i + 1); else if (e.key === 'ArrowUp') go(i - 1);
        else if (e.key === 'Home') go(0); else if (e.key === 'End') go(rules.kinds.length - 1);
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(k.id); }
        else if (e.key === 'Escape') { e.preventDefault(); showList(false); }
        else if (e.key === 'Tab') { injuryPick.open = false; pendingFocus = { id: 'wlfm-ik' }; render(); } // Tab then moves on from the button
      } }, k.label))) : null;
    const days = h('input', { id: 'wlfm-id', class: 'days', type: 'number', min: 1, max: rules.maxDays, step: 1, value: injuryPick.days,
      title: `Time out (days, 1-${rules.maxDays})`, oninput: e => { injuryPick.days = e.target.value; } });
    return h('div', {},
      h('div', { class: 'row' }, select, days, h('span', { class: 'muted' }, 'days'), h('button', { class: 'injure', onclick: () => {
        injuryPick.open = false;
        const now = injuryRules();
        if (!now.ok) return report({ lines: [now.error] });
        const kind = now.kinds.find(k => k.id === injuryPick.kind);
        const d = checkDays(injuryPick.days, now.maxDays);
        if (!kind) return report({ lines: [`"${injuryPick.kind}" is not one of the game's injuries.`] });
        if (!d.ok) return report({ lines: [d.error] });
        const hurt = players.filter(isInjured).length;
        ask(`Team injure: injure all ${players.length} players of ${club.name}?\nInjury: ${kind.label}. Time out: ${d.days} days.`
          + (hurt ? `\n${hurt} of them ${hurt === 1 ? 'is' : 'are'} already injured: as in the game's editor, their injury is replaced by this one (new injury, ${d.days} days from today).` : '')
          + ownClubNote(store(), club.id) + firstEditWarning(),
        () => runTeamInjury(store(), club.id, kind.id, d.days, injuryRules()));
      } }, 'Team injure')),
      list,
      h('div', { class: 'muted' }, `Time out 1-${rules.maxDays} days, as in the game's editor. To undo: the game's Editor, Club, Rivals & Squad, Heal everyone.`));
  };

  function render() {
    if (!ui.open) return;
    const s = store();
    const state = s?.state;
    const block = blockReason(s);
    root.replaceChildren();
    root.append(h('h2', {}, 'WLF mod', h('button', { onclick: () => setOpen(false) }, 'Close')));
    if (block) root.append(h('div', { class: 'warn' }, block));
    for (const line of offLines()) root.append(h('div', { class: 'muted' }, line));

    if (ui.confirm) {
      root.append(h('div', { class: 'box' }, h('div', { class: 'warn log' }, ui.confirm.text),
        h('div', { class: 'row' }, h('button', { class: 'bless', onclick: runConfirmed }, 'Yes, do it'),
          h('button', { onclick: () => { ui.confirm = null; render(); } }, 'Cancel'))));
    }

    // Ca-ching (your club)
    const own = state?.userTeamId ? (state.teams ?? []).find(t => t.id === state.userTeamId) : null;
    root.append(h('h3', {}, 'Your club'));
    root.append(h('div', { class: 'row' },
      h('span', { class: 'muted' }, own ? `${own.name}: ${money(own.budget)}` : 'No club'),
      h('button', { class: 'cash', onclick: () => ask(`Ca-ching: set ${own?.name ?? 'your club'}'s money to ${money(config.cachingTarget)}?${firstEditWarning()}`, () => runCaching(store(), config)) }, 'Ca-ching')));

    // Sim the next matches: buttons and a number box (no native select), Stop between matches, the decisions switch.
    root.append(h('h3', {}, 'Sim the next matches'));
    if (sim.busy) {
      root.append(h('div', { class: 'row' }, h('span', { id: 'wlfm-sim-progress', style: 'flex:1' }, sim.progress),
        h('button', { id: 'wlfm-sim-stop', type: 'button', class: 'curse', onclick: () => { sim.stop = true; render(); } }, sim.stop ? 'Stopping...' : 'Stop')),
      h('div', { class: 'muted' }, sim.stop ? 'Stopping after the match being played.' : 'Stop takes effect between matches.'));
    } else {
      const left = s ? matchesLeft(s) : 0;
      const start = (n, season) => {
        const now = store(), b = simBlock(now);
        if (b) return report({ lines: [b] });
        if (!Number.isInteger(n) || n < 1 || n > SIM.max) return report({ lines: [`Type a number of matches from 1 to ${SIM.max}.`] });
        const decide = names.simDecisions === true && !GAME_OFF.inbox;
        ask(`Play ${season ? `the rest of the season (${matchesLeft(now)} matches in the calendar now, more if cup rounds are drawn)` : n === 1 ? 'your next match' : `your next ${n} matches`} as instant results?`
          + `\n${decide ? 'Decisions that hold up Continue are made for you (your squad and your job are kept); anything else stops the run.' : 'The run stops at every decision, with the reason.'}`
          + (!season && !decide && n > matchesLeft(now) ? "\nWithout \"Make the decisions for me\" it stops at the season's last match." : ''), () => {
          sim.busy = true; sim.stop = false; sim.progress = season ? 'Starting: the rest of the season...' : `Starting: ${n} match${n === 1 ? '' : 'es'}...`;
          const compName = id => (typeof globalThis.__wlfModCompName === 'function' ? globalThis.__wlfModCompName(id) : id);
          return simMatches(store(), { count: n, decide, seasonEnd: season || !decide, compName, shouldStop: () => sim.stop,
            progress: (text, out) => { sim.progress = text; ui.lines = simLines({ ...out, ms: 0 }, n, season).slice(1); render(); } })
            .then(out => { sim.busy = false; sim.stop = false; return { lines: simLines(out, n, season) }; }, e => { sim.busy = false; sim.stop = false; throw e; });
        });
      };
      root.append(h('div', { class: 'row' }, [1, 3, 5, 10].map(n => h('button', { id: `wlfm-sim-${n}`, type: 'button', onclick: () => start(n, false) }, String(n))),
        h('button', { id: 'wlfm-sim-season', type: 'button', onclick: () => (left ? start(SIM.max, true) : report({ lines: ['No matches are left this season.'] })) }, 'Rest of season')),
      h('div', { class: 'row' }, h('input', { id: 'wlfm-sim-count', type: 'number', min: 1, max: SIM.max, step: 1, value: sim.count, placeholder: 'Matches', oninput: e => { sim.count = e.target.value; } }),
        h('button', { id: 'wlfm-sim-go', type: 'button', onclick: () => start(Number(String(sim.count).trim()), false) }, 'Play')),
      GAME_OFF.inbox ? null : h('div', { class: 'row' }, h('span', { style: 'flex:1' }, 'Make the decisions for me'),
        [false, true].map(v => h('button', { id: `wlfm-sim-dec-${v}`, type: 'button', class: `lvl${names.simDecisions === v ? ' sel' : ''}`, 'aria-pressed': String(names.simDecisions === v), onclick: () => {
          const r = saveSetting(storage, 'simDecisions', v, config);
          if (r.ok) names = r.settings; else ui.settingsMsg = r.error;
          render();
        } }, v ? 'On' : 'Off'))),
      h('div', { class: 'muted' }, 'Plays your next matches as instant results, moving the calendar between them like Continue, and lists the scores in Result. With "Make the decisions for me" on, it picks your team, fills in registration, accepts your own new contract, finishes a signing you agreed and turns down offers for your players, and stops on anything else.'));
      const sb = s ? simBlock(s) : null;
      if (sb && !block) root.append(h('div', { class: 'muted' }, sb));
    }

    // Player search
    root.append(h('h3', {}, 'Find a player'));
    root.append(field('wlfm-pq', ui.playerQuery, v => { ui.playerQuery = v; }, 'Name (2+ letters)'));
    const hits = searchPlayers(state, ui.playerQuery);
    if (ui.playerQuery.trim().length >= 2) {
      root.append(hits.length ? h('ul', {}, hits.map(hit => h('li', { class: hit.player.id === ui.playerId ? 'on' : '', onclick: () => { ui.playerId = hit.player.id; render(); } },
        h('span', {}, hit.player.name), h('span', { class: 'muted' }, `${hit.player.rating ?? ''} · ${hit.player.age ?? ''} · ${hit.club}`)))) : h('div', { class: 'muted' }, 'No players found.'));
    }

    // Club search and list
    root.append(h('h3', {}, 'Find a club'));
    root.append(field('wlfm-cq', ui.clubQuery, v => { ui.clubQuery = v; }, 'Club name (2+ letters)'));
    if (ui.clubQuery.trim().length >= 2) {
      const clubs = searchClubs(state, ui.clubQuery);
      root.append(clubs.length ? h('ul', {}, clubs.map(c => h('li', { class: c.id === ui.clubId ? 'on' : '', onclick: () => { ui.clubId = c.id; ui.clubQuery = ''; render(); } },
        h('span', {}, c.name), h('span', { class: 'muted' }, `${(state.playersMap?.[c.id] ?? []).length} players`)))) : h('div', { class: 'muted' }, 'No clubs found.'));
    }

    // Selected player
    const sel = ui.playerId ? findPlayer(state, ui.playerId) : null;
    if (sel) {
      const p = sel.player;
      const club = sel.clubId ? (state.teams ?? []).find(t => t.id === sel.clubId)?.name : 'Free agent';
      root.append(h('h3', {}, 'Player'));
      root.append(h('div', { class: 'box' },
        h('div', {}, h('b', {}, p.name), h('span', { class: 'muted' }, `  ${club ?? ''} · rating ${p.rating ?? '?'}${canEditAbilities(p) ? '' : ' · abilities not editable (rating only)'}`)),
        h('div', { class: 'row' }, field('wlfm-pc', curseName, v => { curseName = v; }), h('button', { class: 'curse', onclick: () => {
          const b = buildName(p, curseName); if (!b.ok) return report({ lines: [b.error] });
          ask(`Curse ${p.name}? New name: ${b.name}. Rating, potential and every ability go to the minimum, aggression to ${names.curseAggression}.${firstEditWarning()}`, () => runPlayer(store(), p.id, 'curse', curseName, effectiveConfig(config, names)));
        } }, 'Curse')),
        h('div', { class: 'row' }, field('wlfm-pb', blessName, v => { blessName = v; }), h('button', { class: 'bless', onclick: () => {
          const b = buildName(p, blessName); if (!b.ok) return report({ lines: [b.error] });
          ask(`Bless ${p.name}? New name: ${b.name}. Rating, potential and every ability go to the maximum, aggression to ${names.blessAggression}.${firstEditWarning()}`, () => runPlayer(store(), p.id, 'bless', blessName, effectiveConfig(config, names)));
        } }, 'Bless'))));
    }

    // Selected club
    const club = ui.clubId ? (state?.teams ?? []).find(t => t.id === ui.clubId) : null;
    if (club) {
      const players = clubPlayers(state, club.id);
      root.append(h('h3', {}, `Club: ${club.name} (${players.length} players)`));
      root.append(h('div', { class: 'box' },
        h('div', { class: 'row' }, field('wlfm-tc', curseName, v => { curseName = v; }), h('button', { class: 'curse', onclick: () => {
          const c = checkLastName(curseName); if (!c.ok) return report({ lines: [c.error] });
          ask(`Team curse: curse all ${players.length} players of ${club.name} (last name "${c.lastName}", aggression ${names.curseAggression})?${firstEditWarning()}`, () => runTeam(store(), club.id, 'curse', curseName, effectiveConfig(config, names)));
        } }, 'Team curse')),
        h('div', { class: 'row' }, field('wlfm-tb', blessName, v => { blessName = v; }), h('button', { class: 'bless', onclick: () => {
          const c = checkLastName(blessName); if (!c.ok) return report({ lines: [c.error] });
          ask(`Team bless: bless all ${players.length} players of ${club.name} (last name "${c.lastName}", aggression ${names.blessAggression})?${firstEditWarning()}`, () => runTeam(store(), club.id, 'bless', blessName, effectiveConfig(config, names)));
        } }, 'Team bless')),
        GAME_OFF.injury ? null : injuryRow(club, players),
        (() => {
          const on = miserableClubs(storage, state).includes(club.id), own = club.id === state.userTeamId;
          return h('div', {},
            h('div', { class: 'row' }, h('span', { style: 'flex:1' }, 'Keep this club miserable'),
              [false, true].map(v => h('button', { id: `wlfm-mis-${v ? 'on' : 'off'}`, type: 'button', class: `lvl${on === v ? ' sel' : ''}`, 'aria-pressed': String(on === v), onclick: () => {
                if (on === v) return;
                if (v) ask(`Keep ${club.name} miserable: every first-team player at the lowest morale and unsettled, now and on every match day, until you switch it off?${own ? ' This is your own club: it wins over Keep everyone happy and the match-day morale boost.' : ''}${firstEditWarning()}`, () => {
                  setMiserable(storage, store()?.state, club.id, true);
                  const r = runMiserable(store(), club.id);
                  return { lines: [r.line ? `${r.line.replace(/^keep miserable: /, '')}. Put back on every match day.` : `${club.name} is kept miserable.`] };
                });
                else ask(`Stop keeping ${club.name} miserable? Its players are settled again with the game's own action.`, () => {
                  setMiserable(storage, store()?.state, club.id, false);
                  return { lines: [`${club.name}: no longer kept miserable; ${settleClub(store(), club.id)} players settled.`] };
                });
              } }, v ? 'On' : 'Off'))),
            h('div', { class: 'muted' }, own ? 'Your own club: every first-team player stays at the lowest morale and unsettled; this wins over Keep everyone happy and the match-day morale boost.'
              : 'Every first-team player there stays at the lowest morale and unsettled, put back on every match day, new signings included.'));
        })(),
        h('ul', {}, players.map(p => h('li', { class: p.id === ui.playerId ? 'on' : '', onclick: () => { ui.playerId = p.id; render(); } },
          h('span', {}, p.name), h('span', { class: 'muted' }, `${p.position ?? ''} · ${p.rating ?? ''}`))))));
    }

    // The clubs kept miserable in this career, each with a button to stop.
    const sad = miserableClubs(storage, state);
    if (sad.length) {
      root.append(h('h3', {}, 'Kept miserable'), h('div', { class: 'muted' }, 'These clubs\' players stay at the lowest morale and unsettled.'),
        h('ul', {}, sad.map(id => h('li', {}, h('span', {}, (state?.teams ?? []).find(t => t.id === id)?.name ?? id),
          h('button', { id: `wlfm-mis-stop-${id}`, type: 'button', onclick: () => ask(`Stop keeping ${(state?.teams ?? []).find(t => t.id === id)?.name ?? id} miserable? Its players are settled again with the game's own action.`, () => {
            setMiserable(storage, store()?.state, id, false);
            return { lines: [`${(state?.teams ?? []).find(t => t.id === id)?.name ?? id}: no longer kept miserable; ${settleClub(store(), id)} players settled.`] };
          }) }, 'Turn off')))));
    }

    if (ui.lines.length) root.append(h('h3', {}, 'Result'), h('div', { class: 'box log' }, ui.lines.join('\n')));

    // Scorebook: a club (his own unless he finds another), a season (buttons), and that club's matches in date order.
    root.append(h('h3', {}, 'Scorebook'));
    const bookApi = typeof globalThis.__wlfModBook === 'function' ? globalThis.__wlfModBook() : null;
    const career = careerKey(state);
    if (!names.scorebook) root.append(h('div', { class: 'muted' }, 'The scorebook is off (Settings, below).'));
    else if (!state || !career || !bookApi) root.append(h('div', { class: 'muted' }, 'No career loaded.'));
    else {
      if (bk.career !== career) Object.assign(bk, { career, clubId: null, season: null, seasons: null, asked: '', key: '', rows: null });
      const clubId = bk.clubId && (state.teams ?? []).some(t => t.id === bk.clubId) ? bk.clubId : state.userTeamId;
      const clubName = (state.teams ?? []).find(t => t.id === clubId)?.name ?? clubId;
      root.append(field('wlfm-bq', bk.query, v => { bk.query = v; }, 'Find a club (2+ letters)'));
      if (bk.query.trim().length >= 2) {
        const found = searchClubs(state, bk.query);
        root.append(found.length ? h('ul', {}, found.map(c => h('li', { onclick: () => { bk.clubId = c.id; bk.query = ''; bk.key = ''; render(); } }, h('span', {}, c.name)))) : h('div', { class: 'muted' }, 'No clubs found.'));
      }
      root.append(h('div', { class: 'row' }, h('span', { style: 'flex:1' }, 'Club: ', h('b', {}, clubName)),
        clubId !== state.userTeamId ? h('button', { id: 'wlfm-b-mine', onclick: () => { bk.clubId = null; bk.key = ''; render(); } }, 'My club') : null));
      if (bk.asked !== career) {
        bk.asked = career;
        bookApi.seasons(career).then(list => { bk.seasons = list; render(); }, () => { bk.seasons = []; render(); });
      }
      const seasons = bk.seasons ?? [];
      const season = seasons.includes(bk.season) ? bk.season : seasons[0];
      if (seasons.length) {
        root.append(h('div', { class: 'row', style: 'flex-wrap:wrap' }, seasons.map(y => h('button', { id: `wlfm-b-s-${y}`, type: 'button', class: `lvl${y === season ? ' sel' : ''}`, 'aria-pressed': String(y === season),
          onclick: () => { bk.season = y; bk.key = ''; render(); } }, String(y)))));
        const key = `${career}|${season}|${clubId}`;
        if (bk.key !== key) {
          bk.key = key; bk.rows = null;
          bookApi.matches(career, season, clubId).then(rows => { if (bk.key === key) { bk.rows = rows; render(); } }, () => { if (bk.key === key) { bk.rows = []; render(); } });
        }
        if (!bk.rows) root.append(h('div', { class: 'muted' }, 'Reading the book...'));
        else if (!bk.rows.length) root.append(h('div', { class: 'muted' }, `No results for ${clubName} in ${season}.`));
        else root.append(h('ul', { id: 'wlfm-b-list' }, bk.rows.map(m => h('li', {},
          h('span', {}, `${m.date.slice(5)}  `, m.home === clubId ? h('b', {}, m.homeName) : m.homeName, ` ${scoreText(m)} `, m.away === clubId ? h('b', {}, m.awayName) : m.awayName),
          h('span', { class: 'muted' }, m.compName)))));
      } else root.append(h('div', { class: 'muted' }, bk.seasons ? 'No results copied yet.' : 'Reading the book...'));
      if (s && typeof s.__wlfModOrigSeasonTurnParts !== 'function') root.append(h('div', { class: 'muted' }, "The copy at the season change isn't available in this game version; results are still copied after each day."));
      root.append(h('div', { class: 'muted' }, BOOK_NOTE));
    }

    // Bulk edit teams: a sheet of clubs out, the edited sheet (with logos, in a ZIP) back in, a summary, one yes; and undo.
    if (GAME_OFF.bulk) { /* left out: the line at the top says so */ } else {
    root.append(h('h3', {}, 'Bulk edit teams'));
    if (!state) root.append(h('div', { class: 'muted' }, 'No career loaded.'));
    else {
      const nameOf = id => (typeof globalThis.__wlfModCompName === 'function' ? globalThis.__wlfModCompName(id) : id);
      const scopeLabel = bulk.scope ? `${bulk.scope.label} (${bulkClubs(state, bulk.scope).length} clubs)` : `All clubs (${bulkClubs(state).length})`;
      root.append(h('div', { class: 'row' }, h('span', { style: 'flex:1' }, 'Sheet for: ', h('b', {}, scopeLabel)),
        bulk.scope ? h('button', { id: 'wlfm-bulk-all', onclick: () => { bulk.scope = null; render(); } }, 'All clubs') : null));
      root.append(field('wlfm-bulk-q', bulk.query, v => { bulk.query = v; }, 'A league or country (2+ letters)'));
      if (bulk.query.trim().length >= 2) {
        const found = bulkScopes(state, bulk.query, nameOf).slice(0, 30);
        root.append(found.length ? h('ul', {}, found.map(sc => h('li', { onclick: () => { bulk.scope = sc; bulk.query = ''; render(); } }, h('span', {}, sc.label), h('span', { class: 'muted' }, `${sc.count} clubs`))))
          : h('div', { class: 'muted' }, 'No league or country found.'));
      }
      const files = filesBridge(window);
      if (!files) root.append(h('div', { class: 'muted' }, "Saving and loading sheets needs the game's file dialogs, which this game version doesn't offer."));
      const saveSheet = async () => {
        if (!files) return;
        const st = store()?.state; if (!st) return;
        const name = `wlf-clubs-${bulk.scope ? bulk.scope.id : 'all'}.csv`.replace(/[^\w.-]+/g, '_');
        let saved = false;
        try { saved = await files.keep(name, new TextEncoder().encode(sheetText(st, bulk.scope))); } catch (e) { ui.lines = [`Not saved: ${e?.message ?? e}`]; render(); return; }
        ui.lines = [saved ? `Sheet saved (${name}): ${bulkClubs(st, bulk.scope).length} clubs. Change what you like, leave the rest as it is, then load it below.` : 'Not saved.'];
        render();
      };
      const loadSheet = async () => {
        if (bulk.busy || !files) return;
        const block = bulkBlock(store());
        if (block) { ui.lines = [block]; render(); return; }
        bulk.busy = true; ui.lines = ['Choose the edited sheet (.csv), or a ZIP with the sheet and its logo pictures.']; render();
        try {
          const file = await files.pick(['csv', 'zip']);
          if (!file) { ui.lines = ['Nothing loaded.']; return; }
          ui.lines = [`Reading ${file.name}...`]; render();
          const got = await readBulkFile(file);
          if (got.error) { ui.lines = [got.error]; return; }
          const st = store()?.state;
          const plan = bulkPlan(st, got.rows, got.pictures);
          ui.lines = [];
          if (!plan.changes.length) { ui.lines = [planSummary(plan)]; return; }
          ask(`Bulk edit from ${got.sheet}:\n${planSummary(plan)}\n\nChange these clubs now? Undo last bulk edit puts them back.${firstEditWarning()}`,
            () => applyBulk(store(), plan, undoDb()).then(r => { bulk.hasUndo = null; return r; }));
        } catch (e) { ui.lines = [`Not loaded: ${e?.message ?? e}`]; } finally { bulk.busy = false; render(); }
      };
      // redrawn only when there is an undo to show (a redraw for nothing would take the focus from whatever he is typing or picking)
      if (bulk.hasUndo === null) { bulk.hasUndo = false; undoDb().get().then(u => { if (u && u.career === careerKey(store()?.state)) { bulk.hasUndo = true; render(); } }, () => {}); }
      root.append(h('div', { class: 'row' },
        h('button', { id: 'wlfm-bulk-save', onclick: () => { saveSheet(); } }, 'Save sheet'),
        h('button', { id: 'wlfm-bulk-load', onclick: () => { loadSheet(); } }, 'Load edited sheet'),
        bulk.hasUndo ? h('button', { id: 'wlfm-bulk-undo', class: 'curse', onclick: () => ask('Undo last bulk edit: put those clubs\' names, details and logos back as they were?',
          () => undoBulk(store(), undoDb()).then(r => { bulk.hasUndo = null; return r; })) }, 'Undo last bulk edit') : null));
      root.append(h('div', { class: 'muted' }, 'One row per club, found by its id, so you can rename twice. For logos, put the sheet and the pictures (PNG, JPEG or WebP, any size) in one ZIP and write each picture\'s file name in the Logo file column.'));
    }
    }

    // Match day extras: buttons only (no native select), saved like the switches below.
    root.append(h('h3', {}, 'Match day extras'));
    if (s && !matchExtrasAvailable(s)) root.append(h('div', { class: 'muted' }, "Match day extras aren't available: the game's match setup has changed after an update. Everything else works."));
    const choice = (key, label, note, values, show) => h('div', {},
      h('div', { class: 'row' }, h('span', { style: 'flex:1' }, label),
        values.map(v => h('button', { id: `wlfm-x-${key}-${v}`, type: 'button', class: `lvl${names[key] === v ? ' sel' : ''}`, 'aria-pressed': String(names[key] === v), onclick: () => {
          const r = saveSetting(storage, key, v, config);
          if (r.ok) { names = r.settings; ui.settingsMsg = `${label}: ${show(v)}.`; } else ui.settingsMsg = r.error;
          render();
        } }, show(v)))),
      h('div', { class: 'muted' }, note));
    const cap = v => v[0].toUpperCase() + v.slice(1);
    root.append(
      choice('runUpTheScore', 'Run up the score', 'Your team plays your matches with extra team spirit, so it scores more goals.', LEVELS, cap),
      choice('weakenOpponent', "Weaken the team I'm playing", 'The club you play has lower team spirit, in that match only.', LEVELS, cap),
      choice('curseOpponent', "Curse the team I'm playing, for that match only", "Every player of the club you play plays that match with the curse's lowest stats; the real players are not changed or renamed.", [false, true], v => (v ? 'On' : 'Off')),
      choice('stickToTactic', 'Stick to my tactic all match', 'Your team keeps the tactic you picked for the whole match, whatever the score; only a change you make yourself replaces it.', [false, true], v => (v ? 'On' : 'Off')));

    // Settings
    root.append(h('h3', {}, 'Settings'));
    const saveRow = (label, key) => h('div', { class: 'row' }, h('span', { class: 'muted', style: 'width:110px' }, label),
      h('input', { id: `wlfm-s-${key}`, value: String(names[key]), ...(key.endsWith('Aggression') ? { type: 'number', min: 1, max: 99, step: 1 } : {}), onchange: e => {
        const r = saveSetting(storage, key, e.target.value, config);
        if (r.ok) { names = r.settings; curseName = names.curseLastName; blessName = names.blessLastName; ui.settingsMsg = 'Saved.'; }
        else ui.settingsMsg = r.error;
        render();
      } }));
    root.append(saveRow('Curse last name', 'curseLastName'), saveRow('Bless last name', 'blessLastName'),
      saveRow('Bless aggression', 'blessAggression'), saveRow('Curse aggression', 'curseAggression'),
      h('div', { class: 'muted' }, 'Aggression 1-99: high means harder tackling, and more fouls and cards.'));
    const switchRow = (key, label, note, onText, offText) => h('label', { class: 'row', for: `wlfm-s-${key}` },
      h('input', { id: `wlfm-s-${key}`, type: 'checkbox', style: 'width:auto;flex:none', checked: names[key], onchange: e => {
        const r = saveSetting(storage, key, !!e.target.checked, config);
        if (r.ok) { names = r.settings; ui.settingsMsg = names[key] ? onText : offText; }
        else ui.settingsMsg = r.error;
        render();
      } }),
      h('span', {}, label),
      note ? h('span', { class: 'muted' }, note) : null);
    root.append(
      switchRow('preMatchBless', 'Bless my squad before each match', '(stats only, no renaming)', 'Your squad will be blessed before each match.', 'Pre-match bless is off.'),
      GAME_OFF.logos ? null : switchRow('logoPreview', 'Show club logos full size on mouse over', '', 'Club logos show full size when you point at them.', 'Logo preview is off.'),
      GAME_OFF.inbox ? null : switchRow('inboxAfterMatch', 'Mark my inbox read after each match', '(decisions stay unread)', 'Your inbox will be marked read after each of your matches.', 'Inbox marking is off.'),
      switchRow('scorebook', 'Keep a scorebook of every result', "(in the mod's own storage; nothing in the game changes)", 'Every result is copied into the scorebook.', 'The scorebook is off: nothing more is copied.'));
    // Stay young: a switch and an age box. Switching it on (or changing the age while on) runs it once at once.
    const squadNow = () => {
      const st = store(); const block = squadStepBlock(st);
      if (block) { ui.lines = [`This will run on your next match day. ${block}`]; return; }
      const r = runSquadFirst(st, null, config, storage);
      ui.lines = [r?.text ? `Done now: ${r.text}.` : 'Nothing to change.'];
      // After settling, fill morale with the game's own squad action, as the match day's morale step does.
      if (names.keepHappy) { const m = safeEdit(st, { kind: 'club.squad', id: st.state.userTeamId, deed: 'morale' }); if (m?.success) ui.lines.push('Morale filled up.'); }
      try { st.notify?.(); } catch { /* the game redraws later */ }
    };
    root.append(
      h('div', { class: 'row' }, h('label', { class: 'row', for: 'wlfm-s-stayYoung', style: 'flex:1;margin:0' },
        h('input', { id: 'wlfm-s-stayYoung', type: 'checkbox', style: 'width:auto;flex:none', checked: names.stayYoung, onchange: e => {
          const r = saveSetting(storage, 'stayYoung', !!e.target.checked, config);
          if (r.ok) { names = r.settings; ui.settingsMsg = names.stayYoung ? `Players older than ${names.stayYoungAge} are kept at ${names.stayYoungAge}.` : 'Stay young is off.'; if (names.stayYoung) squadNow(); }
          else ui.settingsMsg = r.error;
          render();
        } }),
        h('span', {}, 'Stay young: keep my players at age')),
        h('input', { id: 'wlfm-s-stayYoungAge', type: 'number', min: 18, max: 40, step: 1, style: 'width:56px;flex:none', value: String(names.stayYoungAge), 'aria-label': 'Stay young age', onchange: e => {
          const r = saveSetting(storage, 'stayYoungAge', e.target.value, config);
          if (r.ok) { names = r.settings; ui.settingsMsg = 'Saved.'; if (names.stayYoung) squadNow(); }
          else ui.settingsMsg = r.error;
          render();
        } })),
      h('div', { class: 'muted' }, 'Any first-team player at your club older than this age (18-40) is set back to it on match days; younger players are left alone.'),
      h('label', { class: 'row', for: 'wlfm-s-keepHappy' },
        h('input', { id: 'wlfm-s-keepHappy', type: 'checkbox', style: 'width:auto;flex:none', checked: names.keepHappy, onchange: e => {
          const r = saveSetting(storage, 'keepHappy', !!e.target.checked, config);
          if (r.ok) { names = r.settings; ui.settingsMsg = names.keepHappy ? 'No player at your club will stay unhappy.' : 'Keep everyone happy is off.'; if (names.keepHappy) squadNow(); }
          else ui.settingsMsg = r.error;
          render();
        } }),
        h('span', {}, 'Keep everyone happy')),
      h('div', { class: 'muted' }, 'No player at your club stays unsettled, in a dispute or on a transfer request, so his morale can reach 100 and he will talk about a new contract.'));
    root.append(h('div', { class: 'row' }, h('button', { onclick: () => {
      names = resetSettings(storage, config); curseName = names.curseLastName; blessName = names.blessLastName; ui.settingsMsg = 'Back to the defaults from the settings file.'; render();
    } }, 'Reset to defaults'), h('span', { class: 'muted' }, ui.settingsMsg)));
    root.append(h('div', { class: 'muted' }, `Hotkey ${config.hotkey}. Changes go through the game's own editor and are saved with the career.`));

    if (pendingFocus) {
      const el = doc.getElementById(pendingFocus.id);
      if (el) { el.focus(); try { el.setSelectionRange(pendingFocus.pos, pendingFocus.pos); } catch { /* not a text field */ } }
      pendingFocus = null;
    }
  }

  // Keep the panel current while it is open (the game changes the career as it runs).
  // It waits while you work in the panel: the focus is in it, a mouse button is held down in it, or the injury list is open.
  setInterval(() => { if (ui.open && !ui.confirm && !pressing && !injuryPick.open && !doc.activeElement?.closest?.('#wlfm')) render(); }, 2000);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && !globalThis.__WLF_MOD_TEST__ && !globalThis.__wlfModPanel) {
  globalThis.__wlfModPanel = true;
  const storage = (() => { try { return window.localStorage; } catch { return null; } })();
  // The pre-match bless and the after-match inbox step are registered at once (not when the panel opens): the game calls them.
  installPreMatch(globalThis, BUILT_IN_CONFIG, storage);
  installSquadFirst(globalThis, BUILT_IN_CONFIG, storage);
  installBetweenMatches(globalThis, BUILT_IN_CONFIG, storage);
  if (!GAME_OFF.inbox) installAfterMatch(globalThis, BUILT_IN_CONFIG, storage);
  logOff();
  installMatchExtras(globalThis, BUILT_IN_CONFIG, storage);
  installScorebook(globalThis, BUILT_IN_CONFIG, storage);
  const start = () => {
    mountPanel(BUILT_IN_CONFIG);
    // Say once in the game's log when the match day extras could not be put into this game version.
    const note = () => { const st = globalThis.__wlfModStore; if (st && !matchExtrasAvailable(st)) console.warn("[wlf-mod] match day extras: not available (the game's match setup has changed after an update); everything else works"); };
    if (globalThis.__wlfModStore) note(); else setTimeout(note, 5000);
    if (!GAME_OFF.logos) try {
      installLogoPreview({ doc: document, win: window, enabled: () => loadSettings(storage, BUILT_IN_CONFIG).logoPreview,
        knownLogo: careerLogos(() => globalThis.__wlfModStore) });
    } catch (e) { console.warn('[wlf-mod] logo preview', e); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}
