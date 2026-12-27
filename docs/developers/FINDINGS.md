# World League Football: mod feasibility findings (pre-match full squad, curse/bless, ca-ching)

Investigation date: 2026-12-21. Game build examined: `package.json` version **1.4.0-6**, Electron **44.5.1** (Chrome 152),
Windows build under Proton, Steam app 5484940. Everything below comes from a read-only look at the install folder and from an extracted
copy of `resources/app.asar`. No save file, game storage or Proton prefix was opened. The game was not launched.

## Verdict

**Yes, this can be done.** The game already has the exact code for all four jobs (its in-game editor's "whole squad" actions). A mod
only has to call that code automatically at the right moment. The one real obstacle is Electron's asar integrity check. It can be
satisfied, but only by changing **two** files in the install folder: `resources/app.asar` (the patched code) and
`World League Football.exe` (the embedded hash of the archive header). There is no way to inject code without changing files: every
injection route is closed (details in section 1).

**The added features can be done too** (section 7). Player search, rename, stat changes and club money all go through the same
editor entry point, `liveEdit`, using actions the game already has: `player.set` (name, rating, potential, abilities) and `club.cash`
(money). The game's real limits are 1–99 for rating, potential and abilities, 2,000,000,000 for club money, and 1–40 characters for a
last name. The best way to add the controls is a small separate mod panel, which needs one extra line in the main script and one in
`index.html`. Section 8 is the combined build plan, including where the curse and bless default last names live.

---

## 1. Will a modified app.asar load?

**Not on its own. It needs a matching edit to the exe.**

### Electron fuses (read with `npx @electron/fuses read`, fuse wire `010011001`)

| Fuse | State | Effect on modding |
|---|---|---|
| RunAsNode | Disabled | `ELECTRON_RUN_AS_NODE` tricks don't work |
| EnableCookieEncryption | Enabled | not relevant |
| EnableNodeOptionsEnvironmentVariable | Disabled | `NODE_OPTIONS=--require …` injection doesn't work |
| EnableNodeCliInspectArguments | Disabled | `--inspect` doesn't work |
| **EnableEmbeddedAsarIntegrityValidation** | **Enabled** | **A changed app.asar is rejected unless the exe's stored hash is updated** |
| **OnlyLoadAppFromAsar** | **Enabled** | Can't drop in an unpacked `resources/app/` folder instead |
| LoadBrowserProcessSpecificV8Snapshot | Disabled | not relevant |
| GrantFileProtocolExtraPrivileges | Disabled | not relevant |
| WasmTrapHandlers | Enabled | not relevant |

### How Electron's integrity check works here

- The exe holds a Windows resource (in `.rsrc`) with this JSON:
  `[{"file":"resources\\app.asar","alg":"SHA256","value":"f4c1063dc495c6be9902a1fa4bb5c4df8dc95303f3a6c8a3b1e7ee397ef1b73b"}]`
  (file offset 244403567 in this build; the 64-character hash appears exactly once in the exe).
- That value is the SHA-256 of the asar **header JSON string**. I recomputed it from the shipped archive and it matches exactly, so the check is live.
- Every one of the 5,431 files in the header also carries per-file `integrity` block hashes (SHA-256, 4 MiB blocks). Electron checks these
  each time it reads a file (`validateBufferIntegrity`, exits with "ASAR Integrity Violation").
- So a modified archive must be **repacked**, which regenerates the per-file hashes (`@electron/asar pack` does this automatically).
  The new header hash must then be written into the exe in place of the old one. Both are 64 hex characters, so it's a same-length
  byte replacement and the PE layout doesn't change.
- The exe has **no Authenticode signature** (empty PE security directory) and **no SteamStub DRM section** (`.bind`), so changing that
  string breaks nothing else. Alternative: flip fuse #4 from `1` to `0` (one byte after the `dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX`
  sentinel). That turns asar integrity off entirely. Updating the hash is preferred because the protection stays on.

### The game's own anti-tamper code (`electron/integrity.cjs`, called from `electron/main.cjs` ~line 1497)

- It **does not hash app.asar or the game's JS.** It only checks the Steamworks files in `resources/steamworks/` (`index.js`,
  `package.json`, `steam_api64.dll`, `steamworksjs.win32-x64-msvc.node`) against `dist/integrity.json`, which is inside the asar.
  The mod doesn't touch any of those, so the check still passes.
- It **refuses to start** when given any of these: `--remote-debugging-port`, `--remote-debugging-pipe`, `--remote-allow-origins`,
  `--auto-open-devtools-for-tabs`, `--load-extension`, `--disable-web-security`, `--allow-file-access-from-files`, `--inspect*`,
  `--js-flags`. Together with the fuses, this rules out injecting at runtime through DevTools/CDP.
- DevTools are disabled in packaged builds (`devTools: !app.isPackaged`, F12 blocked, `devtools-opened` closes them straight away).
- Renderer window: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`.
- Page CSP is `script-src 'self'` plus hashes of inline scripts, **computed at runtime from `dist/index.html`**. Editing code inside an
  existing `dist/assets/*.js` file therefore needs no CSP change.
- The startup Steam check (`verifySteamLaunch`) enforces launching through Steam and ownership. It has nothing to do with the asar.

### The built-in mod system can't do this

`electron/mods.cjs` states "A mod is data only: JSON and pictures … No script". Data mods can override values in "rule files"
(`PM` registry: `discipline`, `fans`, `coaching`, `youth`, …). None of these covers injuries, energy or morale. `discipline` covers
the disciplinary process (hearing and appeal days, fines), not clearing bans. So a code patch is required.

---

## 2. Where the data lives

All of it sits on the player objects in the career state: `state.playersMap[<teamId>]` is the array of that club's players, and the
user's club is `state.userTeamId`. These are save-format field names (part of the career JSON), not minified names.

| Concept | Field(s) on player | Notes |
|---|---|---|
| Energy / fitness ("Fitness" column in the squad UI, `sq.col.energy`) | `energy` (0–100; missing means 100) | Editor range `energy:[0,100]` |
| Morale | `morale` (editor range 10–100) | Highest allowed value per player is a game rule (function `Eae`): **49** if in a dispute story or a transfer request (non-bench reason), **59** if `unsettled`, else **100**. The editor raises morale to that cap, never above it. |
| Injury | `injury` = `{type, until (date), weeksRemaining, days, source, reinjury}` and `injuredWeeks` (number) | Heal = `delete injury; injuredWeeks = 0`. History fields (`previousInjuryType`, `lastInjuryUntil`, `lastRecoveryDate`, …) are left alone. |
| Suspension / ban | `suspendedMatches` (number) and `discipline[<competition>]` = `{matchesLeft, yellows, suspensionOrigin}` | Clear = `suspendedMatches = 0`; for every competition: `matchesLeft = 0`, `yellows = 0`, `delete suspensionOrigin`. **Note: this also resets accumulated yellow cards.** |

Code location: everything is in `dist/assets/main-<hash>.js` (20.9 MB, `main-CTpCmwyV.js` in this build). In this build the editor's
helpers are `MDa` (heal one player), `LDa` (clear one player's bans), `Eae` (morale cap) and `OHn` (whole-squad deed). These are
minified names. **Don't reference them** (see section 6).

---

## 3. What the in-game editor calls

UI: `LiveEditorMenu-<hash>.js` (quick menu) → `editorKit-<hash>.js` export `h` (internally `R`): confirms once ("career will be
marked as edited"), then calls

```js
GameStore.liveEdit(action)          // `static liveEdit(a){…}` on the game store class (class is `ic` in this build)
```

The club quick menu has four buttons that are exactly the four jobs:

```js
{kind: "club.squad", id: <clubId>, deed: "heal"}    // every player: delete injury, injuredWeeks = 0
{kind: "club.squad", id: <clubId>, deed: "bans"}    // every player: clear suspendedMatches and discipline bans/yellows
{kind: "club.squad", id: <clubId>, deed: "energy"}  // every player: energy = 100
{kind: "club.squad", id: <clubId>, deed: "morale"}  // every player: morale = that player's cap (usually 100)
```

(Per-player versions: `{kind:"player.heal",id}`, `{kind:"player.clearBans",id}`,
`{kind:"player.set",id,energy:100,morale:<cap>}`.)

What `liveEdit` does (`static liveEdit(a)`):
1. Refuses when there's no career, or when `b0a(state)` returns a block:
   - `"ledit.block.shared"` for a shared (multiplayer) career,
   - **`"ledit.block.match"` when `state.pendingMatch` is set or `state.currentView === "LIVE_MATCH"`**. So editing must happen
     *before* the match is started, not during it.
2. Runs the action (`XHn` → `IHn` → `case"club.squad": OHn(state, club, deed)`).
3. On success: `state.liveEdits = {since, count, log[]}` is created or incremented (the "This career has been edited … It earns no
   achievements" mark, which turns off achievements via `Apn(() => !state.liveEdits)`), then `tableCache.clear()`, `saveGame()`, `notify()`.
4. When there is nothing to change (e.g. no injured players) it returns a failure result (`ledit.club.error.squad.<deed>`), and
   **doesn't** mark the career. Calling it every match is therefore harmless.

**Recommendation:** have the mod call `this.liveEdit({kind:"club.squad", id: state.userTeamId, deed})` for the four deeds. That gives
exactly what pressing the four buttons does now, including the game's own validation, blocks and save. The user already uses the
editor, so the edited-career mark is no change in behaviour. (The alternative is writing the fields directly without `liveEdit`.
That skips the game's edited-career mark and means copying game rules such as the morale cap into the mod. It's not recommended.)

---

## 4. The hook point: right before the user's match

Methods of the game store class (static methods keep their real names in the minified build):

```
openMatch (UI, "Preparing world…")  ──► prepareNextMatchInSlices() ─┐
liveMatchSetup()  ◄── LiveMatchModal, playMatchWithoutScreen(),     ├─► *prepareNextMatchParts()   ◄── HOOK (after it finishes)
                      auto-play loop, resumePendingMatch()          │
bannedMatchPlayed() (manager touchline ban) ────────────────────────┘
       │
       └─► then liveMatchSetup(): matchDay() → matchSides() (builds lineups/squads into the engine input)
           then beginLiveMatch(): sets state.pendingMatch = {fixtureId, seed, …} and saves
```

- `static*prepareNextMatchParts(){…}` advances the calendar to the user's next match date (`advanceCalendarToParts`), catches up
  world rounds and cup draws, prepares knockout fixtures, then `return !0`. When it returns `true`, the next user match is "today" and
  nothing about the user's squad has been put into the match engine yet.
- It runs before **every** way a user match starts: clicking through to the match (`openMatch` → `prepareNextMatchInSlices`), the live
  match screen (`liveMatchSetup`), instant result (`playMatchWithoutScreen`), the auto-play loop, and matches while the manager is
  banned from the touchline.
- It runs *before* `pendingMatch` is set, so `liveEdit` isn't blocked yet. On the `openMatch` path it also runs before the pre-match
  screen shows the squad, so healed players appear as available for selection.
- The hook must **skip** when `state.pendingMatch?.fixtureId === nextUserMatch().id` (resuming an interrupted match: the game replays
  the recorded match from its seed and must get the same inputs). `liveEdit` blocks this case anyway; the explicit check is a safety
  belt.

Anchors in this build, each found **exactly once** across all bundles: `static*prepareNextMatchParts(){`, `static liveEdit(a){`,
`static nextUserMatch(`, `static currentDate(`, `case"club.squad":`.

### The smallest patch

One text replacement in `dist/assets/main-<hash>.js`: rename the original generator and put a thin wrapper in its place.
Only stable names are used (static method names, save-field names, action kinds), with no minified identifiers:

```js
// find (must occur exactly once):
static*prepareNextMatchParts(){
// replace with:
static*prepareNextMatchParts(){const r=yield*this.__wlfOrigPrepareNextMatchParts();if(r)this.__wlfBeforeMatch();return r}static __wlfBeforeMatch(){try{const s=this.state,m=this.nextUserMatch();if(!s||!s.userTeamId||!m||m.played||(s.pendingMatch&&s.pendingMatch.fixtureId===m.id))return;for(const deed of["heal","bans","energy","morale"])this.liveEdit({kind:"club.squad",id:s.userTeamId,deed})}catch(e){console.warn("[wlf-mod] beforeMatch",e)}}static*__wlfOrigPrepareNextMatchParts(){
```

(`this` inside these static methods is the store class, the same object `liveEdit` uses. `liveEdit` already handles saving.)

---

## 5. How saves are stored (from code only)

- **Where:** the renderer's **IndexedDB**, database **`world-league-football-saves`**, one object store **`careers`** (out-of-line
  string keys). Writes go through `saveWorker-<hash>.js` (`src/engine/saveStorage.ts writeCareer` per the main-process comments). On
  disk this is Chromium's LevelDB under the Electron userData folder, which is `%APPDATA%\World League Football` inside the Proton
  prefix (`app.setPath('userData', …appData/'World League Football')`; the `WLF_DATA_DIR` override only works in unpackaged dev builds).
- **Keys in the one `careers` store:**
  - `active`: the career currently in play; rotating copies `backup`, `backup-2`, `backup-3`; plus `previous`, `before-update`,
    `final-whistle`, `corrupt` (recovery copies).
  - `slot_<n>`: manual save slots (`<n>` is a number), each with metadata in **localStorage**: `WLF_SLOT_V5_<n>_META` and the list
    `WLF_SLOT_V5_INDEX`. Other localStorage keys: `WLF_CAREER_IN_PLAY`, `WLF_PREVIOUS_META_V1`, legacy `WLF_ACTIVE_GAME_STATE_V5`
    (purged), and settings such as `wlf.settings.theme`.
  - `book:<careerSeed>:<time36>-<n>` and `part:<key>#<i>`: de-duplicated "career book" baselines and their chunks, which saves refer
    to. A new book is started per career (`careerSeed`) and season. Also `archive:*` and `multiplayer:*` keys.
- **Format:** career state is **JSON text**, stored as one of `{wlfJson: "<json>"}`, `{wlfJsonUtf8: 1, data: <bytes>}`, or
  `{wlfRawDeflateUtf8: …}` (raw deflate via fflate). A save may be a delta (`careerDelta`) against a `careerBook`/`playerBook`
  baseline. A version migration worker exists (`careerUpgrade.worker`).
- **One store or separate?** **All careers share one database and one object store.** Careers are separated by **key** (`active`
  vs `slot_<n>`), and their baselines by `careerSeed` in the book key. Book pruning is store-wide (it deletes books that no save refers
  to). Important for testing: **only one career is "in play" (`active`)**. Starting a new career moves the old `active` career to
  `previous`, which is only **one level deep**: a second new career would push the first out of `previous`.
- **Steam Cloud** (`electron/cloud.cjs`): the career in play is also mirrored to `%APPDATA%\World League Football\cloud\career.wlf`
  (gzip envelope `{"format":"wlf-career",…}`). Steam Auto-Cloud uploads it when the game closes and downloads it before launch. If the
  cloud copy differs, the game asks "Which career will you play?" and keeps the other as `previous`.
- Separately, the player can export a backup file via the main process (`electron/atomicFile.cjs`).

---

## 6. Minification, obfuscation, and how stable the names are

- `dist/assets/*.js` is a **Vite/Rollup production build**: minified (local and function names mangled, e.g. `OHn`, `MDa`, `ic`),
  1,296 very long lines, comments stripped, **no source maps**, content-hashed chunk filenames (`main-CTpCmwyV.js`).
- **Not obfuscated:** no string-array or `_0x` obfuscator patterns, readable strings, and class member names are kept.
- The main-process files `electron/*.cjs` are **not minified at all** (full source with comments).
- **Will change on every game update (don't depend on these):** chunk filenames (`main-<hash>.js`), all mangled identifiers
  (`ic`, `OHn`, `MDa`, `LDa`, `Eae`, `b0a`, `XHn`), and the header hash stored in the exe.
- **Likely stable (what the patch uses):**
  - save-field names `energy`, `morale`, `injury`, `injuredWeeks`, `suspendedMatches`, `discipline`, `playersMap`, `userTeamId`,
    `pendingMatch`. These are part of the save format; renaming them would need a save migration. Very stable.
  - static method names `prepareNextMatchParts`, `liveEdit`, `nextUserMatch`. Fairly stable, but they're internal names and a
    refactor could rename them.
  - editor action kind `club.squad` with deeds `heal`/`bans`/`energy`/`morale`. Fairly stable (also used by `WorldEditor`).
- The game is updated often (exe and asar were rebuilt 2026-12-19/20), so expect to re-apply after most updates. The patcher must
  **fail closed**: if an anchor isn't found exactly once, it changes nothing and reports why.

---

## 7. Added features: search, rename, stats, team lists, money, a mod panel

The planned features are **player curse** (rename and set every stat and ability to the minimum), **player bless** (the same, to the
maximum), **team curse / team bless** (every player on a team), and **ca-ching** (raise club money to the maximum). Every one of them
can be done through the same editor entry point as the pre-match feature, `GameStore.liveEdit(action)`, so the game's own checks and
recalculations apply.

### 7.1 Player search: by name and by team

All players live in `state.playersMap` (`{ <teamId>: Player[] }`) plus `state.freeAgents` (`Player[]`). Clubs are in `state.teams`
(`{id, name, shortName, leagueId, country, budget, reputation, …}`).

- **The editor's player search** (`editorKit-<hash>.js`, component `le`, exported as `M`, used by `WorldEditor`):
  - builds an index of every player in every club in `playersMap`, plus every free agent;
  - search key = `normalize(player.name)`, where `normalize(s) = s.toLocaleLowerCase().normalize("NFD").replace(/\p{M}/gu,"")`
    (lowercase, accents removed);
  - starts matching at **2+ characters** with substring `includes`, sorts by `rating` descending, shows the **top 30**, each with
    name, position badge, age and club name. It matches the full `name` only; there's no team-name search.
- **The editor's club search** (component `ie`, exported as `C`): the same normalised substring match on `team.name`, 2+ characters,
  top 30 by `team.reputation`, showing the league.
- **Find a player by id:** `rHn(state, id)` scans every `playersMap` list, then `freeAgents`, and returns
  `{player, list, clubId|null}`. `liveEdit` does this lookup itself from `action.id`, so a mod only needs the player's `id`.
- The game also has a separate in-game "player search" on **F5** (`PlayerSearch-<hash>.js`, the transfer-market search). It's tied to
  scouting and transfer filters, so it isn't a good basis for the mod.
- **For the mod:** copy the editor's logic in the mod panel (a few lines over `playersMap`/`freeAgents`/`teams`). It uses only save-field
  names, so it doesn't break when minified names change. "Search by team" = pick a club with the club search, then list that club's players.

### 7.2 Renaming a player

- Fields on the player: **`name`** (the display name used everywhere: lists, match engine, inbox messages via `Mt(p)`, search),
  **`firstName`**, **`lastName`**. There's no separate "known as" or short-name field.
- The editor (`WorldEditor` → player → Overview) has **three independent text boxes** and sends only the fields that changed:
  `liveEdit({kind:"player.set", id, name?, firstName?, lastName?})`. It **doesn't** rebuild `name` from first and last name, so the
  mod must send both `lastName` and a rebuilt `name`.
- Validation (`kxe`, via `K9`): whitespace is collapsed and trimmed, the text must contain at least one letter (`/\p{L}/u`),
  `name` is **2–48** characters, `lastName` **1–40**, `firstName` **1–40** or empty. Invalid input → error `ledit.error.value`, and
  nothing changes.
- The mod's rename: `lastName = <chosen>`, `name = (firstName ? firstName + " " : "") + <chosen>`, checked against those limits before
  sending. "curse" and "bless" both pass.

### 7.3 Every player stat and ability, with the game's real limits

Limits come from the editor's validator (`kxe` table and `pHn`), the ability normaliser (`sb`), the attribute builder (`pu`) and the
clamps in the development code. **The game's limits are mostly 1–99, not 0–100.**

| Field (on the player) | Editor accepts | What the game actually works within | Notes |
|---|---|---|---|
| `rating` (overall) | 1–100 | **1–99** | Development, migrations and mod data clamp to 99 (`pan`, `Ezo`). In growth, players **without** a v2 profile have a floor of **35**. Careers have a `playerAbilityPolicy`; "numeric" careers (`source:"wlf", scale:100`) use a converted scale (`um`), but 99 is still the clamp. |
| `potential` | from `rating` to 100 | **rating–99** | Must be ≥ rating. Setting it deletes `potentialBand`. |
| `abilityProfile.values.<x>`, 24 abilities: `pace accel stamina strength aerial passing vision crossing dribbling technique finishing longShots tackling marking offBall composure aggression decisions reflexes handling gkPositioning kicking freeKick penalty` | stored 1–100 | **shown 1–99** | Only for a **version-2** profile (`{version:2, source:"wlf", rating, values, components?}`). In-match value = `clamp(value/100 + (player.rating − abilityProfile.rating)/100, 0.01, 0.99)`. So the abilities shown depend on **both ratings**. `aggression` is **not** shifted and acts as temperament: higher means more fouls and cards. |
| `abilityProfile.components.<x>`, 9: `heading jumping firstTouch goalkeeperAerial positioning workRate agility oneOnOnes commandOfArea` | 1–100 | shown 1–99 | `firstTouch` feeds the engine directly; the rest feed "parts" details. |
| `abilityProfile.rating` | not editable in the editor | 1–100 | The profile's reference rating (see the formula). |
| `finishing`, `freeKick`, `penalty` (player-level) | not in the editor | 1–99 | Used only when the profile doesn't hold that ability (legacy players). |
| `weakFoot` | 1–5 | 1–5 | `foot` `"B"` (both) counts as 5. |
| `form` → `formScore`, `recentRatings[]` | 1–10 | 1–10 | The editor fills `recentRatings` with the value. |
| `energy` | 0–100 | 0–100 | |
| `morale` | 10–100, **and ≤ that player's cap** | 10–cap | Cap = 100, or 59 if unsettled, or 49 if in a dispute or a transfer request (`Eae`). Above the cap → `ledit.player.error.moraleCap`. |
| `reputation` | 0–100 | 0–100 | |
| `tags` | ≤ 3 from `free_kick penalty finisher aerial dribbler playmaker pace long_shots crossing ball_winner stamina strength shot_stopper sweeper_keeper leader` | | Tags raise the generated abilities of legacy players. |
| `trained` | not in the editor | | Training gains, added on top of abilities. |
| Others (not stats): `age` 15–45, `heightCm` 150–215, `wage` 100–2,000,000, `number` 1–99, `caps` 0–999, `value` 0–2e9, `releaseClause` 0–2e9 | | | Curse and bless leave these alone. |

**Players the editor can't change abilities for:** players with no `abilityProfile`, a version-1 (`open-football`, 1–20 scale)
profile, or a catalogue reference (`{ref:1, version:2}`, `sHe`) get `ledit.player.error.noAbilities` when `abilities`/`components` are
sent. **`player.set` is all-or-nothing:** one invalid field rejects the whole action. The mod must therefore leave out
`abilities`/`components` for these players and send `rating`/`potential` only. For them, every ability is generated from `rating`,
tags, `trained`, position and age, so the rating carries the effect. How many players fall into this group depends on the career's
data; count them during testing.

**Derived values and what recalculates them:**
- `player.set` with `rating`, `potential`, `age`, role or tags **automatically** runs `lHn` (raises `potential` to ≥ `rating`,
  recomputes `star` via `R6`) and recomputes the market **`value`** via `fS`. `liveEdit` then clears the table cache, saves and
  refreshes the UI. **No extra recalculation is needed when changes go through `player.set`.**
- Changing **only** abilities doesn't touch `rating`, `star` or `value` (rating isn't computed from abilities). That's why curse and
  bless always send `rating` and `potential` along with them.
- The in-match ability cache (`Kla`) is keyed on rating, profile, values, `trained`, etc., so it refreshes by itself.
- Not recalculated: `wage` (a contract term; a cursed star keeps his wage), `abilityProfile.rating`, and AI clubs' line-ups (AI clubs
  pick line-ups at match time, so that's fine).
- **Curse and bless are one-off changes.** Later development and ageing keep running. A blessed player with potential 99 stays at the top.
  A cursed player has potential 1, so no growth. A cursed **legacy** player is raised to rating 35 by the growth floor at the next
  development step.

**What curse and bless will send** (one `liveEdit` per player):

```js
// BLESS (MAX = 99)              // CURSE (MIN = 1)
{ kind: "player.set", id,
  lastName, name,                // rename (7.2)
  rating: 99, potential: 99,     // rating: 1, potential: 1
  abilities:  { <all 24>: 99 },  // { <all 24>: 1 }       ← only for an editable v2 profile
  components: { <all 9>: 99 },   // { <all 9>: 1 }        ← only for an editable v2 profile
  weakFoot: 5, form: 10 }        // weakFoot: 1, form: 1
```

With `rating` and every stored value at 99, every shown ability is 99, whatever the profile's own rating (the clamp handles the rest).
The same goes for 1 when cursing. Two open choices, kept as settings, are listed in 8.3: whether `aggression` follows max/min
(literally "all abilities", but maximum aggression means more cards), and whether `reputation` is included.

### 7.4 Listing every player on a team

- `state.playersMap[team.id]` is the club's first-team squad array, the list the squad screen, the editor and the match all use.
  Loan players **at** the club are in this list (`isLoan: true`, `loanFromTeamId`). Players the club has loaned **out** are in the
  other club's list.
- Separate: `team.reserveSquad` / `team.academySquad` (entries with `.boy`) and `team.academy.boys` (academy youngsters). They aren't
  first-team players, so team curse and bless leave them out.
- Team curse and bless = for each player in `playersMap[teamId]`, the per-player action from 7.3. That's one `liveEdit` per player
  (each one saves and refreshes; the game debounces saving). The editor's existing `club.squad` deeds are the precedent for squad-wide
  changes. Before running, the panel shows the count ("Bless 27 players of <club>?").

### 7.5 Club money

- Field: **`team.budget`** (a plain JavaScript number in euros; the cash balance). Related: `team.transferBudget` (the user club's
  transfer/wage split for the current window), `team.bankLoan`, `team.payables`.
- Editor action: `liveEdit({kind:"club.cash", id: clubId, mode: "add" | "take" | "set", amount})` (`SHn`):
  - `amount` must be a whole number from 1 (or 0 for `set`) to **2,000,000,000**;
  - the result must be **≤ 2,000,000,000** (`jje = 2e9`), and `take` may not go below 0;
  - it sets `team.budget`, then records the change in the club's finance ledger (`wr(state, clubId, {bi|bo: delta}, day)`), so it shows
    in the finance history.
  - The quick menu's own "+€10M" and "+€50M" buttons use `mode:"add"`.
- **Largest safe value: 2,000,000,000** (the game's own editor limit; it sits just under the 32-bit integer maximum).
  I found **no** 32-bit maths on money (no `|0`, `>>` or `Int32Array` on budgets), the money formatter handles billions
  (`ui.money.b`), and saves are JSON doubles. So larger values probably wouldn't break the display or saves, but nothing checks that
  above 2e9. The editor and bank loans (`club.loan`) refuse to go past it, so **use 2,000,000,000 as the ceiling.**
- **Ca-ching:** `liveEdit({kind:"club.cash", id: userTeamId, mode:"set", amount: 2000000000})`. If the club already has that much, it
  returns "nothing to change". (`mode:"add"` with `2e9 − round(budget)` gives the same result.)
- To confirm in testing: whether the transfer budget shown in the transfer window follows the new cash straight away, or only at the
  next window or budget split (`transferBudget` is stored per window).

### 7.6 Adding the mod's own panel

**The existing editor — the option not chosen:**
- The editor's quick menu (`LiveEditorMenu-<hash>.js`, opened from the top bar's **Editor** button, and acting on the player or club
  last viewed) and the full editor page (`WorldEditor-<hash>.js`, `LiveEditorPage-<hash>.js`) are lazily loaded **React** chunks.
- Adding buttons there means editing minified JSX whose imports are mangled (`e.jsx`, `l(...)`, `c(...)`, all renamed every build) in
  a hashed chunk. It can be done but is the most fragile of the options, and it gives no settings or text field. Not recommended.

**A separate mod panel — recommended:**
1. **Expose the game store** with one insertion in `main-<hash>.js`, right before the anchor `static liveEdit(a){` (already used,
   found once):
   `static{globalThis.__wlfModStore=this}`, a class static block, which Chromium 152 supports. `this` is the store class.
2. **Add one new file** `dist/assets/wlf-mod.js`, and **one line** in `dist/index.html` after the game's module script:
   `<script type="module" src="/assets/wlf-mod.js"></script>`.
   - Loading works: the game's file server (`serve()` in `main.cjs`) serves any file under `dist/`, and the page CSP is
     `script-src 'self'`, so a same-origin file is allowed. Inline-script hashes are computed at runtime, and the new tag isn't inline anyway.
3. `wlf-mod.js` is a plain-JavaScript floating panel (no React, so none of the game's minified UI code is involved), styled with the
   game's own classes (`wlf-input`, `ledit-search`, `ledit-hit`, `ledit-qbtn`) to match:
   - **Open/close:** a small button in a screen corner, plus the hotkey **Ctrl+Shift+M**. Shortcuts already in use: F2–F9 and letters
     for screens; the shipped build blocks only Ctrl+R/U, Ctrl+Shift+I/J/C and Cmd+Alt+I/J/C; F11 is fullscreen.
   - **Search box** (players, 7.1) and **club picker** (7.1). Picking a club lists all its players (7.4); clicking a player selects them.
   - **Last name field**, filled in with the default for whichever action you press, and editable before you confirm. This is the "type
     a different name per player" requirement.
   - **Buttons:** Curse, Bless (selected player); Team curse, Team bless (selected club); **Ca-ching** (your club).
   - Every action runs through `__wlfModStore.liveEdit(...)`. The panel checks `__wlfModStore.liveEditStatus().block` first and shows the
     game's reason (no career, multiplayer career, match in progress), then shows each result's message. The game refreshes its own
     screens after every `liveEdit` (`notify()`).
   - The first action in a career that hasn't been edited yet shows the game's warning ("career will be marked as edited, no
     achievements"). The panel asks once itself, because it calls `liveEdit` directly rather than through the editor's dialog.

---

## 8. Plan for the build run

> **Built 2026-12-21.** What was actually built follows this plan, with these decisions: the store is exposed as
> `globalThis.__wlfModStore`; bless sets aggression to **1** and curse to **99** (`invertAggression: true`); reputation is included
> (bless 100, curse 0; `includeReputation: true`); the config keys are those in [README.md](README.md); "Reset to defaults" also
> removes the saved key, so there is no separate "Forget" button. Proof results and in-game test steps: [TESTING.md](TESTING.md).

### 8.1 Changes to the game's files

| # | File in the archive | Anchor (must occur exactly once) | Change | Purpose |
|---|---|---|---|---|
| 1 | `dist/assets/main-<hash>.js` | `static*prepareNextMatchParts(){` | wrapper from section 4 | pre-match full fitness, morale, heal, clear bans |
| 2 | same file | `static liveEdit(a){` | insert `static{globalThis.__wlfModStore=this}` before it | lets the panel reach the game store |
| 3 | `dist/index.html` | `<script type="module" crossorigin src="/assets/index-` (the line) | add `<script type="module" src="/assets/wlf-mod.js"></script>` after it | loads the panel |
| 4 | new `dist/assets/wlf-mod.js` | — | the panel (7.6) | curse, bless, team curse, team bless, ca-ching |
| 5 | `dist/assets/main-<hash>.js` | `static adoptLiveResult(a,t,o){` | wrapper (section 10, added in 1.1.0) | inbox marked read after a match |
| 6 | same file | the editor's injure check and the translator (found by shape) | one line exposing the injury list, limit and names (section 11, 1.1.0) | team injury |

The patcher also requires `static nextUserMatch(`, `case"club.squad":` and `case"club.cash":` to be present, and checks that
`kind:"player.set"` and `"lastName"` still appear in `WorldEditor-<hash>.js`. If any check fails, it stops and changes nothing.

### 8.2 The project folder (what gets built)

```
wlf-mod/
  FINDINGS.md
  wlf-mod.config.json      ← user settings (8.3)
  src/wlf-mod.js           ← the panel, readable source; the patcher copies it in and fills in the config defaults
  tools/patch.mjs          ← apply | revert | status
  backup/<version>-<headerhash>/   ← created by apply (original app.asar + exe + manifest.json)
```

### 8.3 Settings, including the curse and bless default last names

**Where:** `wlf-mod.config.json` in the project folder, which is the file you edit:

```json
{
  "curseLastName": "curse",
  "blessLastName": "bless",
  "invertAggression": true,
  "includeReputation": true,
  "cachingTarget": 2000000000,
  "hotkey": "Ctrl+Shift+M"
}
```

**How to change them:**
1. **In the game (simplest):** the panel has a **Settings** section with two text boxes, *Curse last name* and *Bless last name*.
   Changes save at once in the game's localStorage under one mod-owned key, `wlf-mod.settings`, and stay across restarts. The game
   only ever deletes its own `WLF_SLOT_V5_*` and `WLF_ACTIVE_GAME_STATE_V5` keys, so this key is safe. A **Reset to defaults** button
   goes back to the values from the config file.
2. **In the config file:** edit `wlf-mod.config.json`, then run `node tools/patch.mjs apply` again. The new values become the defaults
   built into `wlf-mod.js`. Use this to change defaults for good, or after a game update (the in-game values stay in localStorage
   either way).
3. **Per player:** the Last name box in the panel is pre-filled with the current default for the action. Type a different name before
   pressing Curse or Bless and that player gets it. The defaults stay as they are.

Names are checked against the game's rules (7.2) before anything is sent: 1–40 characters, at least one letter, full name ≤ 48.

### 8.4 apply, after updates, and undo

`apply`:
1. Read `resources/app.asar`'s header and compute its SHA-256. It must equal the hash embedded in the exe. If not (already patched, or
   a mismatch), stop.
2. Back up the original `app.asar` and exe to `./backup/<version>-<headerhash>/` with their SHA-256s in `manifest.json`.
3. Extract to a scratch folder. Locate the files by anchor, not by name. Check every anchor (8.1). Apply changes 1–4, with the config
   defaults filled into `wlf-mod.js`.
4. Repack with `@electron/asar`, keeping `--unpack-dir "electron/stadiumConvert"` (the 18 files in `app.asar.unpacked/`). The per-file
   integrity hashes are regenerated.
5. Compute the new header SHA-256. Write it into a **copy** of the exe in place of the old one (exactly one occurrence, same length).
   Check that only those 64 bytes changed.
6. Install both files into the game folder (write to a temporary name, then rename). Re-verify: the header hash matches the exe, and
   all four changes are present. Delete the scratch folder.

**After a game update:** Steam replaces both files and the game runs unmodded, which is safe. Run `apply` again. If the developer
renamed something the patch relies on, `apply` stops and names the missing anchor.

**Undo:** `node tools/patch.mjs revert` restores the backed-up originals. Steam → Properties → Installed Files → **Verify integrity of
game files** does the same. The panel's saved settings (the `wlf-mod.settings` key in game storage) are harmless if left behind. The
patcher doesn't touch game storage, so to remove them, press the panel's **Reset to defaults** button before reverting.

**Cannot be undone by reverting the mod:** what the actions do to a career (renamed players, changed stats, money, the edited-career
mark). Those are career changes, just like manual editor edits. To undo one, load a save from before it.

### 8.5 Testing in a brand-new career, without touching the existing one

Same isolation as before. All careers share one save store, so isolate at the Proton-prefix level:

1. **You (not Claude)** first save your current career to a manual slot and export a backup with the game's own export.
   Optionally also copy `steamapps/compatdata/5484940` somewhere safe yourself.
2. Turn **Steam Cloud off** for the game while testing.
3. Launch option `STEAM_COMPAT_DATA_PATH="$HOME/wlf-test-prefix" %command%` (create the folder first). Confirm the game opens with
   **no career** before going further. *(Not verified yet.)*
4. Apply the mod. Start a new career in the test prefix. Then test:
   - **Pre-match:** use the game's editor to injure, ban, tire and upset players, then click through to a match. Everything should be
     cleared. Also test an instant result, a match with nothing to fix, and resuming an interrupted match (no change).
   - **Panel:** opens with Ctrl+Shift+M and the corner button. Searching "ab" lists up to 30 players sorted by rating. The club picker
     lists every player on a club.
   - **Curse / Bless one player:** check the name (first name kept, last name "curse"/"bless", full name rebuilt), `rating`/`potential`
     at 1/99, every ability on the editor's Abilities tab at 1/99, market value and star status updated. Test a player whose
     abilities can't be edited (the panel should report "rating only").
   - **Per-player name:** type a custom last name and check that it's applied and the defaults stay the same.
   - **Settings:** change both defaults in the panel, restart the game, and check that they're kept. Reset to defaults. Edit
     `wlf-mod.config.json`, re-apply, and check the new defaults.
   - **Team curse / bless:** on an AI club and on your own club. Count = squad size; academy and reserves untouched.
   - **Ca-ching:** budget reads €2.0B, the finance history shows the entry, and a second press does nothing. Check the transfer budget
     in the transfer window.
   - **Persistence:** quit and relaunch; all changes are still there. Check `wlf-log.txt` in the test prefix for errors.
5. When finished: remove the launch option, turn Steam Cloud back on, and launch once to confirm your real career is still there and
   unchanged.

### 8.6 Risks to note before the build run

- The build run **writes two files in the install folder** (`app.asar`, exe). That needs your explicit OK.
- Clearing bans also resets accumulated yellow cards (same as the editor button).
- Every mod action marks the career as edited, exactly like the manual editor. Edited careers earn no achievements.
- Aggression is inverted (user decision): bless sets it to 1 (fewer fouls and cards), curse to 99. `invertAggression: false` makes it follow the other abilities.
- Wages aren't changed by curse/bless. Team curse on your own club leaves you paying full wages for rating-1 players.
- The game's names (`prepareNextMatchParts`, `liveEdit`, action kinds) may change in a future update. `apply` then stops rather than
  guessing.

---

## 9. Club crests: every way the game draws one, and the largest it keeps (added for 1.1.0)

Read from game version 1.4.0-6. Names are minified and change between builds; the strings the patcher checks are in
`src/patcher.mjs` (`MAIN_CHECKS`, "club crest box" and "club crest badge").

**The shared crest component** (exported from the main script, imported by about 30 screen chunks) draws
`div.wlf-crestbox.wlf-crest` with `title` = the club's name, `role="img"` and a CSS size `--crest` from 24 to 80 px. Inside it is
either:

- an `<img loading="lazy">` with the source below, at the on-screen size; or
- when there is no picture, a generated **badge**: `<svg viewBox="0 0 100 100">` with a shield path starting `M7 25 L94 17`, a
  coloured `path.wlf-crest__band` (its fill comes from the CSS variable `--crest-band`) and `text.wlf-crest__letters`.

**Where the picture comes from**, in order:

1. `team.logo` from the career: a `data:image/png` or `data:image/webp` URL (up to about 200 KB), or a `wlf://mods/…` / `blob:`
   URL.
2. A data mod's logo for the club id: `wlf://mods/<mod>/logos/<file>`.
3. The game's own shipped logos, `/logos/<id>.webp|png`. The list of them is **empty** in this build and there is no
   `dist/logos` folder, so this never applies today.
4. Otherwise the generated badge.

**Other places a crest appears:** a second helper turns the same source (or the badge, as an SVG data URL drawn at 256 with its
classes removed and fills inlined) into an image URL for the 3D/canvas scenes (kits, office, share images, the match entrance) and
for the live-match board's `<img>`s (classes `sb-crest`, `wlf-cb-crest`, `wlf-rcb__crest`, plus four unclassed images in the live
match view). No crest is drawn as a CSS background.

**The largest size the game keeps:**

| Kind of crest | Largest kept | Why |
|---|---|---|
| Logo imported with the game's World Editor (saved into `team.logo`) | **512 × 512** | The editor draws the file onto a 512 × 512 canvas (fit inside), saves WebP at quality 0.9 down to 0.48 to stay under 200 KB, and if it still doesn't fit, steps down to 384, 256, 192, then 128. The `club.logo` action itself accepts any PNG/WebP data URL of 200 KB or less, with no pixel check. |
| Logo in a data mod (`logos/` folder) | **2048 × 2048**, 200 KB | The mod loader's picture limits: sides 16–2048 px, PNG, WebP or JPEG, at most 200 KB. Mods exported from the game's editor contain the 512 versions. |
| Shipped game logos | none in this build | the list is empty |
| Generated badge | vector | drawn from the club's colours and letters at any size |

**What the mod does (`src/wlf-mod.js`, "Logo preview"):** one set of passive, capture-phase listeners on the document (pointer
over/out/move/down, Escape, page hidden, window blur). On hover over a `.wlf-crestbox` or a crest `<img>` (class containing
"crest", or a source that is a mod logo, a shipped logo, a badge data URL, or a career `team.logo`), after 120 ms it shows a copy:
a new `<img>` with the **same source** (the original file, not a resized copy) at its natural size, or the badge cloned at 512 px
with its computed colours copied inline. It's shrunk only to fit the window, positioned beside the cursor and flipped at the edges.
The preview has `pointer-events: none`, `aria-hidden`, no tab stop, and hides when the crest is removed or moves, the pointer
leaves, on any click, Escape, page change, or when the switch is turned off. No game screen code is patched.

## 10. Inbox: marking messages read after a match (added for 1.1.0)

**The button:** the Inbox page (office) shows **Mark all read** (`inbox.ui.markAll`) while any message is unread. It calls the
store's `markAllInboxMessagesRead()`, which sets `read = true` on every message (including ones dated in the future) and saves with
`saveLightAndNotify()`. The phone's "Mark all as read" uses `markInboxMessagesRead(ids)`, which sets `read = true` on the given
ids and saves only if something changed. **The mod uses `markInboxMessagesRead(ids)`**, so it can leave decision letters and
future-dated messages alone. Neither touches anything but the `read` flag.

**What stops Continue while messages are unread:** the pre-walk stop list builds an "Inbox (n)" stop (`stop.inboxFocus`,
`ui.stopgo.inboxUnread`) from messages that are **unread**, dated today or yesterday, and either still answerable, high priority,
or of certain kinds. Read messages never count. So marking them read clears this stop.

**What stops Continue even when read (left unread by the mod):** mandatory decisions, recognised by kind and only while
`resolvedActionId` is unset:

- `PICK_ELEVEN` and `TACTICS_TOUR`, while the game is waiting for the starting eleven;
- registration letters `REGISTRATION_DUE` / `REGISTRATION_READY` / `REGISTRATION_QUOTA_DUE` / `REGISTRATION_QUOTA_READY` (answer
  `REGISTRATION_CONFIRM`) and `EURO_REGISTRATION_DUE` / `EURO_REGISTRATION_READY` (answer `EURO_REGISTRATION_CONFIRM`), on the
  deadline day;
- `DEAL_PLAYER_REPLY` with `SIGN_CONFIRM`, on the signing day;
- `LOAN_OPTION_DECISION` (`EXERCISE_LOAN_OPTION` / `DECLINE_LOAN_OPTION`);
- `CONTRACT_RENEWAL` with id `contract_renewal_final_<season>` (`ACCEPT_RENEWAL`).

The mod also keeps unread any message the game's own `peekPreWalkStop()` names as a mandatory stop. Some mandatory stops are not
messages (deadline day, a contract offer being negotiated, an office visit); the mod doesn't touch those.

**The hook:** every way a match of yours finishes (watched live, played without the screen, banned, sliced or not, resumed) goes
through `static adoptLiveResult(a,t,o)`, which returns true only when it took the result of the user's own next unplayed match.
The patcher wraps it (anchor 5 below); when it returns true, the wrapper calls `globalThis.__wlfModAfterMatch(store, fixtureId)`.
The game's result is returned unchanged, and an error in the mod is caught and logged.

**After the hook:** the round is still being processed (`slicing`, `notifyMuted`), and more messages arrive. The mod checks every
400 ms. While processing is on it waits; otherwise it marks every unread message up to today except the decisions above, and stops
3 s after the last change. It also stops at once if the date changes, another match of yours is pending, a different career is
loaded, or after an hour. It never runs in a shared career (`sharedClock`). It writes one line:

```
[wlf-mod] inbox after match <fixture>: <n> marked read[; left for you to answer: KIND, KIND x2]
```

**Patch:**

| # | File | Anchor (exactly once) | Change |
|---|---|---|---|
| 5 | `dist/assets/main-<hash>.js` | `static adoptLiveResult(a,t,o){` | renamed to `__wlfModOrigAdoptLiveResult`; a wrapper calls it, then the mod's after-match step if it returned true |

The patcher also checks that `markInboxMessagesRead`, `markAllInboxMessagesRead`, `peekPreWalkStop`, `slicing`, `sharedClock` and
the decision kinds above are present. If any is missing, `apply` stops and changes nothing.

## 11. Team injury: the editor's injure action, and what a club with no fit players does (added for 1.1.0)

Read from game version 1.4.0-6.

**The editor (World Editor → Player → Condition → "Deeds"):** an **Injury** dropdown (`ledit.player.field.injury`), a **Time out
(days)** number box (`ledit.player.field.injuryDays`) and an **Injure** button (`ledit.player.injure`, note "The chosen injury, for
the chosen days"). The dropdown lists the main script's injury array in order, each named by the translator as
`health.kind.<id>`; the box is a plain number field from **1** to the main script's limit, **210**, with no presets and the same
limit for every injury. It starts at **hamstring, 14 days**. The button sends:

```
{ kind: "player.injure", id: <player id>, injury: <id>, days: <whole number> }
```

**How the game draws that dropdown, and why the panel no longer uses a native `<select>` (found for the 1.1.0 fix).** In the
real game under Proton the panel's injury choice could not be changed: Team injure worked, but always with hamstring. The panel had
used a native `<select>`, its only one. What the game's code shows:

- The editor's Injury dropdown is **not** a native select. It is the game's own menu component (in the editor kit, built on a
  shared main-script menu that draws `wlf-menu` lists): a button and an in-page list placed with `position: fixed` under it, closed
  by Escape or a click elsewhere. The only native `<select>` in the whole game is one picker in the live match's X-ray view.
- No game-wide rule touches `select` or `option` elements: the stylesheet only sets `text-transform` and a disabled cursor for them;
  the page's capture listeners on `pointerdown`, `mousedown`, `focusin`, `focusout` and `blur` only close the game's own menus and
  tooltips and never call `preventDefault` (the one that does is for the mouse's back and forward buttons); the right-click menu
  skips `select`.
- The window (`electron/main.cjs`) is an ordinary `BrowserWindow`: not transparent, not offscreen, with a frame. Under Proton the
  game counts as Windows (`process.platform === 'win32'`), and on Windows it opens full screen when it was left that way.

So nothing in the game's page code blocks a select. The likely cause, **not proven** (it needs the game running): Chromium draws a
native select's choices in a separate pop-up window, and under Wine/Proton, over a full-screen game window, that pop-up either does
not appear where it should or does not take the click. The panel now draws the list itself, as the game's editor does and as the
panel's player and club lists always have (those work in the game). `tests/panel-controls.test.mjs` and `tests/browser-logo.mjs`
fail if a native select, date, time, colour or file box, or a datalist is added to the panel.

| id | English name |
|---|---|
| `hamstring` | Hamstring injury |
| `adductor` | Groin injury |
| `quadriceps` | Quadriceps injury |
| `calf` | Calf injury |
| `ankle` | Ankle injury |
| `knee` | Knee injury |
| `foot` | Foot injury |
| `back` | Back injury |
| `shoulder` | Shoulder injury |
| `concussion` | Concussion |

**The action** (`liveEdit` → the player editor): it finds the player in any club's `playersMap`, or among free agents. It refuses an
injury not in the list (`ledit.error.value`, field injury) or days that aren't a whole number from 1 to 210 (field injuryDays).
Otherwise it **always succeeds**: `injuredWeeks = ceil(days / 7)`, `injury = { type, until: today + days, weeksRemaining, days }`,
and `lastRecoveryDate` moves to today if it was earlier. **An existing injury is simply replaced** (new type, new length counted
from today, even if shorter). No player is refused for who they are; `liveEdit`'s usual blocks apply (no career, shared career,
a match on). Each injure counts as an edit (the career's "edited" mark).

**What the mod adds:** the patcher finds the action's check by its shape
(`function X(e,a,t){return LIST.includes(a.injury)?R(a.days,[1,MAX])…`, exactly once) and the translator by the start of its body
(`function T(e,a,t=LANG){const o=…(t),n=t==="tr"?`, exactly once), and puts one line just before the action's function, at the top
level of the main script:

```
globalThis.__wlfModInjury={kinds:()=>LIST,maxDays:()=>MAX,label:k=>T("health.kind."+k)};
```

So the panel reads the game's live list, limit and names (in the game's language); nothing is copied. The panel's **Team injure**
sends the same action for every player in `playersMap[club]` (the first team). If the line is missing or returns something
unexpected, the panel shows "Team injury isn't available" and the rest works. If the shapes aren't found, `apply` refuses.

**Undo in the game:** World Editor → **Club** → choose the club in the **Club** box (any club) → **Rivals & Squad** → **Whole
squad** → **Heal everyone** (`club.squad`, deed `heal`: clears `injury` and `injuredWeeks` for every first-team player).

**A club with fewer than 11 fit players** (`ensureEleven`, run by `matchSides` for **both** clubs of **every** match: AI rounds,
his live match, instant results): if fewer than 11 players are available (not injured, suspended, away on national duty, without a
work permit or unregistered for that competition) or none is a goalkeeper, it fills the gaps until there are 11 with at least one
goalkeeper, choosing by position and rating, from:

1. the club's **reserve side** (moved into the first team's `playersMap`, flagged `emergencyCallup`);
2. its **academy and youth sides**, age 16 or more (signed to the first team with a contract and wage);
3. **new players** made for the purpose (age 17–18, signed the same way, logged as a youth transfer "MATCH_SHORT").

Source 3 has no limit, so a match can always be played. Nothing sends these players back: they **stay in the first team** (the
`emergencyCallup` flag only matters for registration and is cleared at the next registration window or transfer). For **his** club
the game writes "Emergency call-up from <side>" and "Emergency call-up from the academy" (high priority), and leaves injured
players out of his lineup by itself ("Suspended or injured players were left out for this match; the pitch shows who will play").

**His own club and the match-day boost:** the mod's match-day reset (section 4 and the README) sends `club.squad` heal for his
club when the calendar lands on his match day, when a career loads on a match day, and at match setup. It has no switch, so an
injury given to his own first team ends on his next match day and never makes anyone miss a match. The panel says so in the
confirm step. His reserve or youth sides are separate clubs and are not healed by it.

| # | File | Anchor | Change |
|---|---|---|---|
| 6 | `dist/assets/main-<hash>.js` | the injure check and the translator, found by shape (exactly once each) | one line before the injure check's function, as above |

## 12. Which mod is in the game: the version stamp (added for 1.1.0)

**The problem:** 1.0.0 decided "already modded" by finding the mod's marker and comparing only the settings built into
`wlf-mod.js`. A new program with new mod code but the same settings would leave an old mod in the game for good, and an old
program with other settings would quietly replace a newer mod.

**The stamp:** every install now writes `/* WLF_MOD_BUILD {"version":"…","code":"…"} */` as the first line of
`dist/assets/wlf-mod.js`, the one file in the archive that is entirely the mod's. `code` is the first 16 hex characters of a
SHA-256 over everything the mod adds except the settings: the panel source with its settings block replaced by a fixed word, the
store exposure, every wrapper's anchor and code, the injury line's patterns and template, and the `index.html` pattern and tag.
So two programs with the same version but different mod code are told apart, and settings never change the fingerprint. An
install without the stamp was made by 1.0.0 (or earlier).

**Reading it** needs the archive header (already read for the "is it modded" check) and the first line of one small file: about
2 ms on a synthetic game, a few milliseconds on the real one, and no hashing of the 100 MB archive.

**The rules** (`compareBuild` and `modPlan` in `src/patcher.mjs`, used by Install, Check status, the program's launch option and
`tools/wlf-auto.mjs`):

| In the game | Decision |
|---|---|
| no mod | install |
| no stamp (1.0.0), a lower version, or the same version with another code | update, even when the settings match |
| the same version and code, other settings | update (settings) |
| the same version and code, the same settings | nothing: the game starts at once |
| a higher version | keep: never replaced by an older program; the launch option starts the game, Install refuses and says so |

An update is built from the verified backup's original `app.asar`, never from the modded one, and the game is touched only at
the final swap (which restores the originals if it fails). A failed update therefore leaves the mod the game had, or the
originals; the launch option starts the game either way and its notification says which ("mod not updated … started with the
mod it already had").

## 13. Scorebook: what the career keeps of past seasons, and when it lets go (added for the next version)

**What the career keeps.** Every club's matches for the current season only, in `state.fixtures` (league), `state.friendlies`,
each cup's `fixtures` (and `seal.fixtures`, `heldFixtures`), `state.clubWorld.fixtures` and the division play-offs. A played
match has `played`, `homeScore`/`awayScore` (overridden by `awardedHomeScore`/`awardedAwayScore` when a result is awarded),
`duration` (120 after extra time, from the match engine's `duration:this.extraTime?120:90`), and `penaltyScore` ("4-3") after a
shoot-out. Every match id starts with its season ("2026_nat_eng_r1_m0", "2026_world_…", "2026_friendly_…"); leagues on a
calendar year also carry `localSeason`.

**When it lets go.** In `seasonTurnParts`, right after the game's own archive is made:
`const he=this.state.seasonYear,be=this.sharedClock?null:azn(this.state,he,g);this.state.fixtures=fe,…`. Cups, friendlies and the
club world are replaced in later steps of the same season change. The game's archive (`azn`, written to the game's own database)
holds only the manager's club's played matches, plus league tables and cup summaries, so other clubs' results are gone after the
season change. The season's end is recorded in `state.seasonHistory` (national and cup champions, by id), which every later save
keeps: the book fingerprints it to tell timelines apart.

**The season change is long.** On a made-up career with every result filled in and the match-playing steps skipped, the season
change took about 107,000 steps (`yield`s, most from nested generators). So the wrapper only adds the match lists it hasn't seen to a set at
each step (a few reference checks) and copies them once when it ends, outside the season change. In the real game the season
change also plays every remaining local match and the overdue cup rounds, one engine run each; the book adds nothing to that.

**Size.** One season of a full world (about 63,000 to 66,000 matches, 4,393 clubs) is about 1.3 MB (21 bytes a match) in the book (club and competition names
included), too much for the browser's small localStorage, so the book has its own IndexedDB database, `wlf-mod-scorebook`.

## 14. Bulk edit teams: the club editor's actions, its limits, and how the game opens files (added for the next version)

**The actions.** The world editor changes a club through `liveEdit` actions, all in the main script, and the mod sends the same
ones:

| Action | Fields | Limits (game's own checks) |
| --- | --- | --- |
| `club.identity` | `name`, `shortName`, `primaryColor`, `secondaryColor`, `city`, `stadiumName`, `stadiumCapacity` | name 2–50; short name 2–4, no spaces, needs a letter (the badge letters); colours `#RRGGBB`; city 0–60 (empty removes it); stadium 2–60 (when a naming deal runs it writes `stadiumNameDeal.before`); capacity 1,000–105,000 (`VW=105e3`; the editor's text limit says 150,000 but the action caps it), refused during building work |
| `club.standing` | `reputation`, `passion`, `ultras` (also `fanMood`, `boardTarget`, `boardConfidence`, not used) | reputation 1–100; passion 15–99 (writes `passion` and `fanPassion`); ultras 0–5 |
| `club.cash` | `mode` add/take/set, `amount` | up to 2e9 |
| `club.owner` | `yearly` | 0–2e9 |
| `club.facilities` | `levels` for TRAINING, COACHING, MEDICAL, SCOUTING, ACADEMY | 1–5, stored at `team.facilities.levels` |
| `club.rivals` | `rivals` (ids) | at most 6; always writes an array (the game reads `rivals??[]`) |
| `club.logo` | `logo`, a data URL, or `null` to remove it | `/^data:image\/(png|webp);base64,…$/`, at most 200 KB (`maxBytes:200*1024`); stored as `team.logo` |

Each successful action marks the career edited (`state.liveEdits`) and refreshes the screens. `liveEditStatus` blocks every action
while a match is pending; the mod also refuses during a live match. An action that changes nothing answers
`ledit.club.error.nothing`, which the mod counts as done. The patcher checks every action and limit above (`MAIN_CHECKS`), and the
copies test checks that the panel's `CLUB_LIMITS` equal the numbers in the game.

**Names after a rename.** The game stores some names as text, and those keep the old name: `seasonHistory` entries, inbox and feed
message parameters, players' `careerHistory[].teamName`, offers, and the save slot's summary. Fixtures, rivals, honours and
trophies are stored by id and follow the club.

**How the game opens and saves files.** The desktop build's preload script exposes `window.wlfFiles`: `keep(name, bytes)` opens
the native Save window (starting in Documents), and `pick(extensions)` opens the native Open window for **one** file and returns
`{ name, bytes }`. The game's own crest button uses `wlfMods.pickPicture` (one picture). Since only one file can be picked, the
mod loads either the `.csv` alone or a ZIP with the sheet and its pictures (read with `DecompressionStream('deflate-raw')`). The
panel can't use a file input instead: it has no pop-up controls (see `tests/panel-controls.test.mjs`).

**Logos.** The editor shrinks a crest on a canvas: 512 × 512, fitted, as WebP at quality 0.9, 0.82, 0.72, 0.6 and 0.48, then at
smaller sizes, until it fits in 200 KB, keeping transparency. The mod does the same. A PNG or WebP that's already small enough
goes in unchanged.

**Undo.** Before anything changes, the mod saves the previous values of the fields it is about to change to its own IndexedDB
database, `wlf-mod-bulk-edit` (one record, tied to the career). Undo sends them back through the same actions. A club that had no
rivals list gets an empty one, which the game treats the same.

## 15. Instant results and the assistant's tactic changes (added for the next version)

**Every way his match gets a result without the match screen.**

| Way | What it calls | Engine | Match setup (boost, bless, extras) |
| --- | --- | --- | --- |
| Quick sim (the 30–60 s match screen) | `LiveMatchModal`: `liveMatchSetup`, then the full engine stepped on screen, his side `aiCoach` with the chosen match plan | full | boost and bless (match prepare), extras (`liveMatchSetup`) |
| **Instant result** button (also offered when he is banned from the touchline) | `LiveMatchModal`: the same `liveMatchSetup`, then the main script's export of the **quick engine** (`gb`, imported by the screen as `ru`) with his side `aiCoach` | quick | boost, bless, extras |
| Holiday (assistant manages) | `holidayWalk`: `liveMatchSetup`, then `gb` with his side `aiCoach` (or the touchline-ban path below) | quick | boost, bless, extras |
| Touchline ban, no screen | `bannedMatchPlayed`: builds its own setup with `o8`, then `gb` | quick | boost and bless; **not** the extras |
| Match screen failed to load | `playMatchWithoutScreen`: `liveMatchSetup`, full engine, `handOver` | full | all |
| `runEngine` (shared careers' assisted matches; `simulateNextUserMatch` has no caller) | full engine when `userMatchMode` is `"full"` (always, in 1.4.0-6) | full | extras (`runEngine` wrapper) |

The mod's log tags every match set up through `liveMatchSetup` as `[live]`, the Instant result button's included, so the log
can't tell an instant result from a quick sim.

**The quick engine.** It plays a match from a few numbers per side in milliseconds. It squeezes the rating gap between the teams
(`YDe`, `$xo`) and slows a side's shots once it leads by three (`Ot=ct>=3?Math.pow(.84,ct-2):1` in its shot rate), so the extras
show much less: on a made-up career with all three on high it gave 14–0 on average (30 seeds); off, 1.9–0.4. The full engine
gave 24–35 goals with all three on high, but takes 50–70 s of computing per match (with or without replay recording) on this
machine, so it can't stand in for an instant result.

**What the mod does.** All three quick-engine paths go through one store method, `__wlfModQuickRun`. With a match day extra on,
each side carries `wlfShots`, which the quick engine uses in place of its slow-down for that side's shot rate: his side ×3/×6/×12
(Run up the score low/medium/high), the other side ×0.6/×0.3/×0.1 (Weaken), halved again by Curse. All three on high: 32–36 goals,
every match a win, 6–10 ms each. The touchline-ban path also gets the extras now. With every extra off the setup is the game's own
and the quick engine runs unchanged.

**The December 2026 update (1.4.0-6, header `fbf9770509a5`).** The game changed under the same version number. `liveMatchSetup`
now takes `a="watch"` (the holiday, `playMatchWithoutScreen` and resuming a match pass `"simulate"`; a new `protocolBanned()`
refuses `"watch"` only), so the wrapper's anchor stops at `static liveMatchSetup(` and the original keeps its parameter; the
panel's instant result asks for `"simulate"` too. `bannedMatchPlayed` calls the quick engine as `const i=h4(r,s)`, found now by
shape. The quick engine (`h4`) lost its slowing when three up and its squeeze of the gap between the teams: a side's shot rate is
`je=(ze,va,ga)=>{…return j*po.volume*Math.exp(…)…}` with the side's match setup at `c[ze].input`, and `wlfShots` now multiplies it
(`shotsEdit`, by shape). Without the squeeze the quick engine follows the teams much more: on a made-up career a squad raised by
the pre-match bless won about 27–0 with every extra off (1.5–0.9 without the bless); with the extras as the watched match gets
them (curse, spirit ×4 and ×0.4) it ran away to 150–250 goals whatever the shot rates, the curse's players alone doing most of it.
The full engine with all three on high still gave 39–0, so the watched match keeps the extras as they are. Fixed strengths for
the quick engine (the other side's own players, his shots ×1.5) then gave 7–0 against one of the strongest clubs and 56–0
against a weak one, so instant results now aim at a score per match. The patched `__wlfModQuickRun` hands the panel a probe
(`q=>quick(q,resume)`, 3–8 ms a run; the quick engine gives the same result for the same setup and seed). `instantPlan` takes the
game's own setup (both sides' players and spirit back from `wlfOwn`) and measures his expected goals as the mean of 6 seeded runs
at points of one dial (`dialSetup`): his shot rate ×0.1 up to ×1, both spirits (his up to ×4, theirs down to ×0.4), his shot rate
up to ×6, then the curse's stats blended into the other side's players (`blendedEntry`). It bisects the dial (7 steps) for the
target: 35 goals with all three on high; otherwise the game's own expectation plus √(points/9) of the way to 35 (Run up and
Weaken 1/2/3 points for low/medium/high, the curse 3), or the game's own play where that is already higher. Weaken cuts the
other side's shots ×0.6/×0.3/×0.1 and the curse halves them, at every point. One draw at the chosen point still spreads widely
(25 to 52 at the same point), so `settleSeed` tries up to 12 seeds there, the match's own first, and plays the first win inside
the target ±15% (30 to 40 with everything on high), or the closest. About 0.25 s in all. On a made-up career (1.4.0-6, header
`00cf9710a094`), everything on high, league and World League fixtures alternating home and away: 40, 36, 30, 32, 37–0 against
five of the weakest clubs (rated 25; the game's own expectation 91–109), 31, 34, 33, 32, 37–0 against five average ones (45;
39–64) and 34, 35, 30, 34, 39–0 against five of the strongest (82–87; 4–11), blessed; 30–40 every time without the bless too.
Against five clubs of his own league, blessed: the game's own 20.4 on average, low 31.8, medium 33.2, the curse alone 28.8;
without the bless 2.4, 16.4, 25.2 and 20.6. Blessed, the game's own score is already 20 to 25 there, so the steps up to 35 are
small; against a weak or average club the game's own blessed score is above 35, and then low and medium play it as it is
(their shots cut) while high brings it down to the band.

**The assistant's tactic changes.** With `aiCoach` set (quick sim, instant result, holiday), the engine's assistant adjusts his
side every few minutes from the match plan (`aIe`): with **Go with flow**, the default, a lead of three turns the mentality to
Balanced and a lead of four (or three after 58') to Defensive. The engine also answers a red card (`answerOne`), adapts mid-match
(`WWo`) and applies the manager's pre-set automatic tactics. All of them call `setTactics(side, tactics, announce, "assistant")`;
the manager's own changes on the match screen call it with `"manager"`. **Stick to my tactic** marks his side's match setup with
`wlfStick`, and the engine refuses every non-manager change for that side. In the quick engine (instant results with the extras
off) his side gets the game's own **Stick to plan** match plan instead. A full-engine match on a made-up career, 11–0 at half time:
switch off, the assistant turned all out attack to Defensive at 46'; switch on, 22 changes refused and all out attack to the end;
switch on with his own change at 30', his choice kept to the end.

## 16. Keep this club miserable: morale, unsettled, and what the game does with it (added for the next version)

**Morale.** The game's lowest is 10: its morale helpers (`Zn`, `eN`) clamp at 10, and the editor's `player.set` accepts morale
10–100 (`tOe.morale`). The ceiling depends on the player's mood (`loe`): 49 in a dispute or on a transfer request, 59 when unsettled,
100 otherwise. The mod sets morale with `player.set`, so the career is marked edited as by any editor change.

**Unsettled.** The editor has no action that unsettles a player (only `player.settle`, which ends it), and the game has no function
for it either: each cause sets `unsettled` and `unsettledReason` inline. The mod sets both on the player, with the game's own
reason `request.why.DISPUTE` ("Fallen out with the club"), and never `transferRequest`. The game takes `unsettled` away by itself
(a daily pass clears it for players with no open offer and no turned-down contract), and morale recovers between matches, so the
mod puts both back on each of his match days, last of the match-day steps (after the game's morale step and the pre-match bless),
and once when a club is switched on. Unsettled players are "reluctant" in contract talks and value and accept moves differently;
nothing in the game lists or sells a club's unsettled players as such. On a made-up career, an AI club kept miserable over four of
his match days kept its squad (31, then 32 players after a signing) with nobody on a transfer request.

**Where it is kept.** Per career (`careerSeed`) in the mod's own settings storage (`wlf-mod-miserable`), so it survives restarting
the game. Turning a club off settles its players with `player.settle`.

## 17. Sim the next matches: the game's Continue walk, its stops, and the decisions (added for the next version)

**Which loop.** The game has two loops that move the calendar by itself. The holiday loop (`holidayWalk`) plays matches with the
quick engine, but it is a mode of its own: the assistant answers letters and, by default, sells players (`transfers: SELL_ONLY`),
and it ends with a holiday report. Continue (`continueStepwise` → `advanceCareerStepwise` → `walkStepwise`) walks day by day to
the next match day of his club and stops by itself on anything that needs him, setting `progressStop`. The mod drives Continue:
one call per step, as the button does (after `clearWalkStop`, inside the game's own `guardedStep`, which restores the last save if a
step throws). On a match day it plays the match exactly as the Instant result button does: `liveMatchSetup`, `beginLiveMatch(…,
quick)`, the quick engine through `__wlfModQuickRun` with his side coached by the assistant (`aiCoach`, plan Go with the flow),
`holdForLiveScreen`, `completeLiveMatchInSlices` in `guardedStep`, then `releaseLiveScreen`. A touchline ban goes through the game's
`playBannedMatch`, as the holiday loop does. So the match-day reset (fired by the calendar advance), the match day extras, Stick to
my tactic, the inbox step and the scorebook all run per match with no new hook, and the game saves as after any match.

**The stops (the list of decisions).** `progressStop.kind` is `DAY` or `MATCH_DAY` on a normal stop. Anything else is a decision:
`MESSAGE` (a letter: `messageId`), `OFFER` (an offer for one of his players: `offer:<id>`), `CONTRACT_OFFER` (a signing whose fee is
agreed waits for him to offer the player a contract), `VISIT` (someone at his office door), `JOB_OFFERS`, and `WATCH_MATCH` /
`PUNDIT_MATCH` (studio careers). The walk picks them in a fixed order (`waitingStop`, `dayStop`, `matchModeStop`): deadline day,
registration, his own final contract renewal, a contract offer, a deal decision, a letter (`xle`), a deal reply, a visit, an offer.
Most stops are shown once (the game marks them `stopped`); some hold up Continue until dealt with: picking the starting eleven
(`TACTICS_TOUR` / `PICK_ELEVEN` while `elevenToPick`), registration due, offers for his players, his own final contract renewal and a
signing the player has agreed (`DEAL_PLAYER_REPLY` with `SIGN_CONFIRM`). The mod tells them apart by calling Continue again: a stop
that comes back on the same day is holding Continue up.

**What the mod does with each.** Letters with no buttons are marked read (as opening them does). With "Make the decisions for me"
off, any other stop ends the run with its reason. With it on, the mod uses the game's own actions:
- the eleven: `quickEleven` (the game's Quick XI: lineup and bench only, formation and tactic kept)
- registration: `autoRegister` / `autoRegisterEuro`, then the letter's confirm action
- his new contract: the letter's `ACCEPT_RENEWAL`
- a signing the player agreed: `SIGN_CONFIRM`
- offers for his players: `rejectTransferOffer`
- an option to buy a loan player: `declineLoanOption`
- deadline day: `markDeadlineDayPrompted` (not following it hour by hour)

A letter with buttons that does not hold up Continue (friendlies, the preseason camp, an agent, a press invite) is left unanswered
and listed. A contract offer still to make, a visit, a job offer or anything else stops the run. So does an action the game refuses,
or a stop that comes back after its action: the run never guesses and never loops.

**Before kick-off.** The game's Continue button won't start a match while a registration letter still waits for its confirm
(`WJ`), so the mod checks for one first and treats it like the registration stop.

**Season end.** "Rest of season" plays on until his last match up to 30 June of the season year (cup rounds drawn on the way
included) and stops there. Without
the decisions switch, the number box stops there as well. With it on, the number box goes on through the game's own season change
(Continue runs `advanceToNextSeasonInSlices` by itself).

**Time and the window.** Measured on a made-up career through the real game code (headless), with the switch on, from 1 July:
- **Season:** 53 matches in 19 minutes 40 seconds, the whole 2026-27 season (league, cup and World League) and into the next. That is
  22 s a match.
- **Batches of 10:** 2½ to 3½ minutes in the season. The first, which also walks through the summer, took 5.
- **The match itself:** 6–35 ms in the quick engine. The rest is the game's own work: the Continue walk, 20–26 s between match
  days, and its result processing (`completeLiveMatchInSlices`), 1.5–7.5 s.
- **The window:** the walk yields every day and never kept the window waiting longer than 1 s. The game's result processing holds it
  for up to about 10 s at a time, the same pause as an Instant result pressed by hand.

The run made these decisions in that season:
- the starting eleven, once
- league registration, twice
- turned down 17 offers for his players

It left these unanswered (they don't hold up Continue): friendlies, the preseason camp, agents, press invites, a personal sponsor,
the academy, a crowd decision, contract reminders and a job approach. It stopped at the board's final renewal on 1 July: the game's
`resolveInboxAction` returns nothing for `ACCEPT_RENEWAL` and only marks the letter answered, which the first version read as a
refusal. The mod now judges a letter's button by the letter being answered (and, for the renewal, by his contract being longer).
Checked on the real game code: the board's final renewal is accepted and his contract runs two more seasons.
