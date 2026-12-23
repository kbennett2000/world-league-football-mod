// WLF mod panel: curse, bless, team curse, team bless and ca-ching for World League Football, plus the pre-match squad bless.
// Loaded by the game as /assets/wlf-mod.js (a <script type="module"> added to dist/index.html by tools/patch.mjs).
// It talks to the game only through the store the patch exposes as globalThis.__wlfModStore, and changes the career only through
// the game's own editor entry point, store.liveEdit(action), so the game's checks, recalculation and saving all apply.
// The logic is plain functions (exported for tests/panel.test.mjs). The panel itself mounts only in a browser.

/** Defaults from wlf-mod.config.json, written in here by tools/patch.mjs at apply time. */
export const BUILT_IN_CONFIG = /*WLF_MOD_CONFIG_START*/{"curseLastName":"curse","blessLastName":"bless","blessAggression":99,"curseAggression":99,"includeReputation":true,"cachingTarget":2000000000,"hotkey":"Ctrl+Shift+M","preMatchBless":true}/*WLF_MOD_CONFIG_END*/;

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

/** Registers the pre-match bless where the patched game looks for it (globalThis.__wlfModPreMatch). */
export function installPreMatch(target, config = BUILT_IN_CONFIG, storage = null) {
  target.__wlfModPreMatch = (store, match) => runPreMatchBless(store, match, config, storage);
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
// Settings (the two default last names, bless and curse aggression, the pre-match bless switch), kept under one key in the game's
// localStorage

/** The defaults in effect: saved panel settings over the built-in config. Invalid saved values are ignored. */
export function loadSettings(storage, config = BUILT_IN_CONFIG) {
  const settings = {
    curseLastName: config.curseLastName, blessLastName: config.blessLastName,
    blessAggression: aggressionFor(config, true), curseAggression: aggressionFor(config, false),
    preMatchBless: config.preMatchBless !== false,
  };
  try {
    const raw = storage?.getItem(SETTINGS_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      for (const key of ['curseLastName', 'blessLastName']) {
        if (typeof saved?.[key] === 'string' && checkLastName(saved[key]).ok) settings[key] = cleanName(saved[key]);
      }
      for (const key of ['blessAggression', 'curseAggression']) if (validAggression(saved?.[key])) settings[key] = saved[key];
      if (typeof saved?.preMatchBless === 'boolean') settings.preMatchBless = saved.preMatchBless;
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
  } else if (key === 'preMatchBless') {
    if (typeof value !== 'boolean') return { ok: false, error: 'preMatchBless must be on or off' };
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
// The panel (browser only)

function mountPanel(config) {
  const doc = document;
  const storage = (() => { try { return window.localStorage; } catch { return null; } })();
  const store = () => globalThis.__wlfModStore;
  const ui = { open: false, playerQuery: '', clubQuery: '', playerId: null, clubId: null, confirm: null, lines: [], settingsMsg: '' };
  let names = loadSettings(storage, config);
  let curseName = names.curseLastName, blessName = names.blessLastName;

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
#wlfm button.cash{border-color:#9a7b2a;background:#3a2f12}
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

  const setOpen = open => { ui.open = open; root.style.display = open ? 'block' : 'none'; if (open) render(); };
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
    report(result);
  };

  let pendingFocus = null;
  const field = (id, value, oninput, placeholder = '') => {
    const el = h('input', { id, value, placeholder, oninput: e => { oninput(e.target.value); pendingFocus = { id, pos: e.target.selectionStart }; render(); } });
    return el;
  };

  function render() {
    if (!ui.open) return;
    const s = store();
    const state = s?.state;
    const block = blockReason(s);
    root.replaceChildren();
    root.append(h('h2', {}, 'WLF mod', h('button', { onclick: () => setOpen(false) }, 'Close')));
    if (block) root.append(h('div', { class: 'warn' }, block));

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
        h('ul', {}, players.map(p => h('li', { class: p.id === ui.playerId ? 'on' : '', onclick: () => { ui.playerId = p.id; render(); } },
          h('span', {}, p.name), h('span', { class: 'muted' }, `${p.position ?? ''} · ${p.rating ?? ''}`))))));
    }

    if (ui.lines.length) root.append(h('h3', {}, 'Result'), h('div', { class: 'box log' }, ui.lines.join('\n')));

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
    root.append(h('label', { class: 'row', for: 'wlfm-s-preMatchBless' },
      h('input', { id: 'wlfm-s-preMatchBless', type: 'checkbox', style: 'width:auto;flex:none', checked: names.preMatchBless, onchange: e => {
        const r = saveSetting(storage, 'preMatchBless', !!e.target.checked, config);
        if (r.ok) { names = r.settings; ui.settingsMsg = names.preMatchBless ? 'Your squad will be blessed before each match.' : 'Pre-match bless is off.'; }
        else ui.settingsMsg = r.error;
        render();
      } }),
      h('span', {}, 'Bless my squad before each match'),
      h('span', { class: 'muted' }, '(stats only, no renaming)')));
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
  setInterval(() => { if (ui.open && !ui.confirm && !doc.activeElement?.closest?.('#wlfm')) render(); }, 2000);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && !globalThis.__WLF_MOD_TEST__ && !globalThis.__wlfModPanel) {
  globalThis.__wlfModPanel = true;
  // The pre-match bless is registered at once (not when the panel opens): the game calls it before each match.
  installPreMatch(globalThis, BUILT_IN_CONFIG, (() => { try { return window.localStorage; } catch { return null; } })());
  const start = () => mountPanel(BUILT_IN_CONFIG);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}
