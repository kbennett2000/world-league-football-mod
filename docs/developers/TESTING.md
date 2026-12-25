# Testing the WLF mod in a separate save area

The mod is **installed** (see "What's installed now" at the end). Nothing below has been done for you: Claude didn't launch the game,
didn't change any Steam setting, and didn't touch any save. These steps are for you to do.

**The idea:** run the game once with its own empty Proton prefix (a separate `AppData`), so the test career can't see or touch your
real career. All careers live in one shared save store inside the prefix (FINDINGS.md section 5), so a separate prefix is the only
clean separation.

> **Until you've finished testing, don't play a match in your real career.** The mod is already installed, so the pre-match refresh
> and the pre-match bless (every player in your squad to 99) would run there. Opening the game to save and export (step 1) is fine.

## Steps

### Before you start: protect your real career

1. Launch the game normally from Steam. In your real career:
   - save to a **manual save slot**;
   - **export a backup file** with the game's own export.

   Quit the game. *(Optional: also copy the folder `steamapps/compatdata/5484940` somewhere safe yourself.)*

### Switch to a separate save area

2. Create an empty folder for the test prefix. In a terminal: `mkdir -p ~/wlf-test-prefix`
3. In Steam, right-click **World League Football** → **Properties** → **General**:
   - turn **off** "Keep game saves in the Steam Cloud" (so the test career never reaches the cloud or comes back down onto your
     real install);
   - in **Launch Options**, enter exactly (this keeps the launch wrapper from README.md in place):

     ```
     STEAM_COMPAT_DATA_PATH="$HOME/wlf-test-prefix" /path/to/wlf-mod/tools/wlf-launch.sh %command%
     ```
4. Launch the game from Steam. The first start in a new prefix takes longer while Proton sets it up.
   **Check that the game opens with no career** (no "Continue" with your club). **If you see your real career, stop:** quit, clear
   Launch Options, and tell Claude. The separate prefix didn't take effect. *(Not proven: this launch-option trick couldn't be tried
   without launching the game.)*

### Test

5. Start a **new career**, then go through the checklist below.

### Get back to your real career

6. Quit the game.
7. Steam → World League Football → Properties → General:
   - set **Launch Options** back to just the wrapper: `/path/to/wlf-mod/tools/wlf-launch.sh %command%`
     (or leave the box empty if you don't use the wrapper);
   - turn Steam Cloud **back on**.
8. Launch the game. Your real career should be there exactly as you left it. If the game asks *"Which career will you play?"*, choose
   **"Play this computer's career"**.
9. Optional: delete `~/wlf-test-prefix` (it holds only the test career).

## Checklist: only what a person has to look at

1. **The game starts with the mod.** There's no integrity error, and the **WLF mod** button is in the bottom-left corner.
   **Ctrl+Shift+M** opens and closes the panel. Typing in the panel's boxes doesn't trigger game shortcuts.
2. **Match-day refresh and bless:** use the game's editor to injure, ban, tire and upset two players, then press **Continue** until
   the calendar stops on your next match day. **Before entering the match**, your squad screen should already show:
   - no injuries or bans, and full energy and morale;
   - every player at **99** (rating; in the editor's **Abilities** tab, every ability 99, **aggression 99** too);
   - **no names changed**: no "bless" anywhere.

   Pre-match bless can be turned off in the panel's Settings (**Bless my squad before each match**). In the game's log,
   `wlf-log.txt` (in `AppData\Roaming\World League Football` inside the prefix), landing on match day adds a line like
   `[wlf-mod] pre-match [advance] <fixture>: heal ok, bans ok, energy ok, morale ok, bless 11 changed`. Entering the match adds a
   `[setup]` line, and reloading on match day adds a `[load]` line, both with "nothing to change". Anything other than `ok` or
   `nothing to change` names the step and the reason.
3. **Curse and Bless one player** (find them by name in the panel). Check:
   - the name ends in "curse" / "bless" and the first name is kept;
   - in the game editor's **Abilities** tab, rating and abilities are 1 / 99, and aggression is 99 for both (the panel's
     **Bless aggression** / **Curse aggression** settings, 1–99);
   - market value has changed.
4. **Team bless** on an AI club and **Ca-ching**. Check:
   - the result line counts the club's players;
   - your club's money shows **€2,000,000,000** and the change appears in the finances.
5. **Settings:** change the curse last name in the panel's Settings, quit and relaunch, and check it's still there and used by Curse.
   Then **Reset to defaults** and check it's back to "curse".
6. **Full-size logos (1.1.0)** — *confirmed by a person in the real game, 2026-12-24*: point at club logos on several screens (league table, fixtures, club page, transfer lists, the
   live-match board). After a moment a larger copy appears beside the mouse; it disappears when you move away, click, press
   **Esc** or change screen, and clicks still reach what's underneath. A club with no picture shows its drawn badge, large and
   sharp, in the right colours. Untick **Show club logos full size on mouse over**: nothing appears.
7. **Inbox after a match (1.1.0)** — *confirmed by a person in the real game, 2026-12-24*: play one of your matches. When you're back in the office, the inbox has no unread messages
   except any that need a decision (pick your eleven, a registration on deadline day, a signing to confirm, a loan option, the
   final contract offer), and **Continue** works straight away. Nothing was answered or deleted. The game's log has one line like
   `[wlf-mod] inbox after match <fixture>: 6 marked read`. Untick **Mark my inbox read after each match** and play another: the
   messages stay unread.
8. **Team injury (1.1.0)** — *confirmed by a person in the real game, 2026-12-24*: in the panel, find an AI club, click the injury button and pick an injury **other than hamstring**
   from the list that opens under it (the button then shows its name), type a time out, click **Team injure** and confirm. In
   the game, that club's players show **that** injury and return date; one who was injured before shows the new one. Play on until
   that club has a match: the game fills its team from reserves, the academy or new young players, the match is played, and those
   players are still in its squad afterwards. Then undo with the Editor: **Club** → pick the club → **Rivals & Squad** → **Heal
   everyone**. Optionally injure your own club: the panel warns, and your next match day heals everyone (`[advance]` line with
   "heal ok").
9. **Match day extras (1.1.0)** — *confirmed by a person in the real game, 2026-12-24*: in the panel under **Match day extras**,
   all three start **Off**. Set **Run up the score** and **Weaken the team I'm playing** to **High** and the curse **On**, then
   play one of your matches (watched or instant): the score is very one-sided, and the game's log has one
   `[wlf-mod] match day extras [live|instant] <fixture> (home|away): …` line. Afterwards the other club's players have their
   names and ratings as before. Set everything back to **Off**: the next match is normal.

Kris tried every 1.1.0 feature in the real game on 2026-12-24 (checklist 6 to 9) and reported that all of it works.

## The standalone program (wlf-mod / wlf-mod.exe)

- `npm test`: unit tests, including Steam detection against fake Linux and Windows Steam layouts (several libraries,
  Flatpak, spaces in paths) and the per-user folders, settings file and legacy-backup adoption.
- `npm run build` then `node tests/check-build.mjs`: static checks on both zips and programs (Windows exe is a GUI
  program, unsigned, carries the app and the panel; the Linux program runs).
- `WLF_MOD_PROGRAM=$PWD/build/linux-x64/wlf-mod node tests/e2e-program.mjs`: install, status, remove, settings sync,
  the Steam launch-option wrapper (re-apply after an update, repair after a failed apply, time limit, game never blocked),
  Flatpak paths and the steam-runtime `run.sh` form, all on a synthetic game. Add `WLF_MOD_E2E_ORIGINALS=<backup folder>`
  and `WLF_MOD_E2E_UNPACKED=<app.asar.unpacked>` to run the same checks on copies of the real game files.
- Windows: GitHub Actions (`.github/workflows/ci.yml`, windows-latest) builds `wlf-mod.exe` and runs the unit tests, including
  `tests/windows.test.mjs` (the PowerShell menu, message boxes, "please wait" window, folder picker and notification, each checked
  visible with no console window, and clicked), and `tests/e2e-program.mjs` (Steam found through a fake registry entry and a fake
  "Program Files (x86)", library paths with spaces; install, status, remove, settings, the game-running refusal, legacy backups;
  the launch option starting the game's own exe with every argument passed through exactly). A last job checks the Windows exe
  built on Linux (the released one) is byte-identical to the one tested on Windows. See [README.md](README.md#continuous-integration).
- Still not proven on Windows: a real Steam client starting the game through the launch option, and a person looking at the
  dialogs on a real desktop (CI checks they are visible, nobody saw them).

## What's proven, and what isn't

### 1.1.0: full-size logos, inbox after a match, team injury

Proven on this computer without the game running (2026-12-23):

- **Unit tests 109, 103 pass, 0 fail** (6 Windows-only skipped). New: `tests/inbox.test.mjs`, `tests/logo.test.mjs` and
  `tests/injury.test.mjs`.
  - **Inbox:** the patched `adoptLiveResult` on a stub store with the game's mark-read action: marks everything up to the match
    day with one save and one log line, changing only `read`; messages arriving later in the same processing; waiting while the
    round is still processed; decision letters left unread and named in the log (and marked once answered); future-dated letters
    left alone; switch off in the config or in the panel; nothing outside his own matches; stopping on a date change, a pending
    match, a different career, the time limit; shared careers skipped; errors logged without touching the match result; a new
    match ending the previous watch.
  - **Logos:** in a fake page: full size at the cursor, shrunk only to fit (2048 → 558 in an 800 × 600 window) and flipped at the
    edges; the badge at 512 with its colours copied; crests added after start; never stuck (crest removed or moved, click, Escape,
    window blur, page hidden, switch off, leaving before the pause, moving to the next crest, uninstall); a 5,000-row table adds no
    listeners per row and 20,000 events take under 1 s; pictures still loading and broken ones.
  - **Team injury** (2026-12-24): against a stand-in store whose `player.injure` behaves as the game's: exactly one
    `{kind:"player.injure", id, injury, days}` per first-team player; the list, limit and names taken from the patcher's own
    exposure line (a changed list is followed); time outs 1 and 210 accepted, 0, 211, 1.5, text and blanks refused with nothing
    sent; an unknown injury refused; already injured players get the new injury (replaced, counted in the result); one player
    refused and one throwing never stop the rest; the own-club note with the next match date; a missing, empty, duplicated or
    malformed list, a bad limit, or a throwing source reported as "Team injury isn't available" without breaking team bless; the
    patcher finds the list, limit and translator by shape and refuses when they change or appear twice.
- **Real browser** (`node tests/browser-logo.mjs`, headless Chrome, also in CI). Team injury in the real panel: the injury list
  (the panel's own, since the fix below) lists the 10 injuries in the game's order with its names, starts at hamstring / 14 days, the box is limited to 1–210; 211 is
  refused; the confirm names the club, the players, the injury, the time out and the one already injured; Yes sends one
  `player.injure` each; the last pick is remembered; his own club's confirm mentions the match-day boost; without the game's list
  the row becomes a note and Team bless still works. Logo preview: a 512 logo shown at 512 × 512 beside the
  cursor; focus kept; the element under the preview still gets the click; a 2048 logo shrunk to fit inside the window; the badge
  drawn as vector at 512 with matching fills; a crest added later works and removing it hides the preview; one preview element;
  no listeners on table images; about 0.01 ms of script per mouse move; the switch works both ways.
- **End-to-end on copies of the current game build, 83/83** (`node tests/e2e-copies.mjs`): the patched main script differs only by
  the store exposure, the injury line and the four wrappers; the injury line names the same list (10 injuries) and limit (210) the
  game editor's dropdown and days box use, and every injury has an English name; the shipped panel builds its injuries and actions
  from them; apply is **refused** when the injure check changes; the **shipped** after-match wrapper and **shipped** `wlf-mod.js` together mark the inbox
  through the game's action, keep tomorrow's letter and the pick-eleven decision unread, leave the game's answer unchanged and
  write one line; the shipped `wlf-mod.js` passes the real-browser test; apply is **refused** with nothing changed when the
  after-match anchor or the crest box is renamed.
- **The built 1.1.0 program**, end to end on a synthetic game: 45/45, and 44/44 in the Windows-shaped log-only mode. An install made
  by 1.0 is updated to 1.1.0 by the next start (its settings lack the two new switches, so they count as changed).

Confirmed by a person in the real game (2026-12-24): the full-size logos and the inbox marked read after a match (checklist 6
and 7).

Confirmed by a person in the real game (2026-12-24): the team injury (checklist 8), after the fix below.

### 1.1.0: which mod is in the game (version stamp, update, never downgrade)

Proven on this computer (2026-12-24, with the game closed) and in CI:

- **Unit tests 119, 113 pass, 0 fail** (6 Windows-only skipped), on Linux and on Windows. New: `tests/update.test.mjs`. The stamp
  is read back from the archive; older, newer, same and different builds are told apart; a 1.0.0 install (no stamp) counts as
  older even with the same settings; `update` rebuilds from the verified backup and touches the game only at the swap; a newer
  mod is never replaced; a damaged backup is mended from the game's originals when they match its record (after Steam's
  "Verify integrity"), then the install works.
- **Launch option end to end, 40/40** (`node tests/e2e-launch.mjs`). Scenario 8: a code-only change with the same settings, a
  1.0.0 install and an older version are each updated before the game starts, byte-identical to a fresh install; a newer mod is
  left alone and the game starts; a failed update (damaged backup) starts the game with the mod it already had, files unchanged,
  logged and notified as "mod not updated"; after the backup is repaired the next start updates, then later starts are left
  alone. An up-to-date start adds 354–367 ms on these copies.
- **On copies of the current game build, 83/83** (`node tests/e2e-copies.mjs`).
- **The built program**, every scenario G0–G7: Linux 63/63, Linux in the Windows-shaped mode 62/62, and the built `.exe` on
  Windows in CI. Up-to-date start: Linux about 74 ms (the version check 2 ms), Windows-shaped 226 ms (check 118 ms), Windows
  about 455 ms (check 58 ms).
- **On the real game, read only:** before the reinstall the check reported the 1.0-era install as "older, run update"; after it,
  "up to date". The launch option's whole check (archive header, the exe's embedded hash, version and settings) takes about
  250 ms on the external drive (5 runs, 244–270 ms). Reading the version and settings is about 10 ms of that. The rest is the
  exe hash check, which ran before this change too.

Not proven: an update started from Steam's launch option on the real game (the copies and the synthetic game cover it; the game
on this computer was updated with `revert` and `apply` instead).

### 1.1.0: the team injury list (fix after a test in the real game)

In the real game the injury could not be changed (always hamstring); the panel's native `<select>` is gone, replaced by the
panel's own button and list (why: FINDINGS.md section 11). Proven on this computer (2026-12-24) and in CI:

- **Real browser, 40/40** (`node tests/browser-logo.mjs`), with real mouse clicks and keys through Chrome's input pipeline: the
  button shows the current injury; a click opens the 10 injuries right under it inside the panel, with the current one focused;
  a click picks, closes the list and shows the name. **Each of the 10 injuries** was picked this way with the list left open for
  4.3 s (two of the panel's 2-second refreshes) and the mouse button held for 2.3 s between down and up; a time out typed with
  real keys (1, 24, 47 … 208 days) was kept through a refresh; then Team injure: every player of the club has exactly that
  injury and that many days, and the calls sent are exactly those. The keyboard: arrow down opens on the current injury, the
  arrows move, Enter picks, Escape closes without changing it. A click held across a refresh still selects a player (checked to
  fail with the refresh's new wait removed). No select, datalist, date, time, colour or file box anywhere in the panel.
- **Unit tests** (`tests/panel-controls.test.mjs`): fail if any of those controls is added to the panel's script (checked by adding
  a select and a date box: both caught); the injury choice is a button and list items with keyboard handling; the refresh waits
  while a mouse button is down in the panel, the list is open, or the focus is in the panel.

Confirmed by a person in the real game (2026-12-24): the new list works in the game under Proton (checklist 8).

### 1.1.0: match day extras (run up the score, weaken or curse the team he plays)

Two optional wrappers in the main script: `liveMatchSetup` (watched matches, and resuming a saved part-way match) and
`runEngine` (instant results, only when a manager's club plays). Each hands the panel's `__wlfModMatchExtras` a copy of the match
input; the game's own objects are never changed. If either anchor is missing or appears twice, both are left out and the rest of
the mod installs. Strengths: run up ×1.5 / ×2.5 / ×4 and weaken ×0.8 / ×0.6 / ×0.4 on the side's team spirit, chosen from the
earlier engine measurements (the planned 40-match measuring run was stopped at Kris's request). Proven on this computer
(2026-12-24, game closed) and in CI:

- **Unit tests 128 pass, 0 fail** (`tests/match-extras.test.mjs` new; `tests/patch.test.mjs` checks the hooks, the hand-over, an
  error inside the extras leaving the match untouched, the optional anchors, and the settings file limits).
- **On copies of the current game build, 84/84** (`node tests/e2e-copies.mjs`): both hooks go in, the main script differs only by
  the six wrapped functions plus the store exposure and the injury line, and the shipped panel registers the extras.
- **The built program**, 64/64; `node tests/check-build.mjs` passes.
- **Five full-engine matches with everything at its strongest** (headless careers, the patched code, in parallel): all finished
  with no errors; 33-0, 28-0, 35-0, 29-0, 35-0. His club was at home in all five; away is covered by the unit tests.
- **The curse leaves the real players alone**: a match with the curse on, once played through and once saved part way (with a
  substitution), reloaded and resumed. In both, every opposing player's name, rating, potential, abilities, weak foot and
  personality were identical to before the match; only what any match changes differed (energy, morale, form, ratings,
  appearances, cards, an injury). The saved part-way match holds only the fixture, seed, mode and commands, never the copies.

Confirmed by a person in the real game (2026-12-24): all three extras (checklist 9). Not tried: cup and friendly matches (the
same two code paths as league matches).

**Proven on this computer, without the game running** (logs from `npm test` and `node tests/e2e-copies.mjs`):

- **Unit tests, 54/54 pass** (`npm test`). Panel logic against a stub game store:
  - player search (by name, accents ignored, 2+ letters, top 30 by rating, free agents), club search, the club player list;
  - name building with the **1–40** (last name) and **2–48** (full name) limits, including refusals at 41 and 49 characters;
  - the exact `liveEdit` actions for curse, bless, team curse, team bless and ca-ching, including the **rating-only fallback** for
    players without an editable ability profile, aggression from `blessAggression` / `curseAggression` (both 99; other values
    and invalid ones tested), reputation 100/0, and ca-ching never lowering money;
  - nothing is sent when the editor is blocked (no career, match on);
  - settings saved, reloaded, bad names refused, **Reset to defaults**, and the config defaults built into the panel;
  - **pre-match bless:**
    - one `player.set` per first-team player of your club, identical to the panel's Bless stats, with **no name fields**;
    - the rating-only fallback is kept;
    - players already at the blessed values are **skipped**, and nothing is sent when nothing would change;
    - nothing is sent when **resuming a match**, when the setting is **off** (in the panel or in the config), or when the editor
      is blocked;
    - refusals are logged, not thrown;
    - **(bug fix)** one player whose edit throws doesn't stop the others, and the failure is logged with the player's id;
    - **(bug fix)** players you cursed (last name = the curse name from the panel or the config, any case) are not blessed back;
    - **aggression:** players blessed by the earlier build with aggression 1 are re-sent with 99 on the next match day, and
      left alone after that. The panel's saved aggression settings (text from the box, 1–99, bad values refused) are used by Bless,
      Team curse and the pre-match bless, and **Reset to defaults** restores 99;
    - building and checking payloads for a 40-player squad takes well under 5 ms.
  - **(bug fix)** the ability check now matches the game's profile reader. A version-2 profile that isn't from source "wlf" or has
    no valid rating gets the rating-only payload. The stub reproduces the half-finished edit the game's editor makes otherwise
    (it throws after writing rating and potential).
  - **(bug fix)** Curse, Bless, team actions and ca-ching report an edit that throws as an error line instead of letting it escape;
    the panel's confirm always closes.

  The pre-match hook was run on a stub of the game's store class:
  - four squad actions for your club, then the pre-match bless, and the game's own preparation steps still run;
  - screen refreshes are muted during the step and done **once** at the end;
  - it's skipped when resuming a match or when there's no career, club or match;
  - an error in the mod never breaks the match;
  - **(bug reproduction)** the previous build's hook, with heal throwing, sends nothing after heal (no bans, energy, morale or
    bless) on that match and on every later one;
  - **(bug fix)** with the new hook, any one of heal, bans, energy, morale or bless throwing leaves the others running, on every
    match. Each run writes one `[wlf-mod] pre-match` line with every step's result (`ok`, `nothing to change`,
    `refused (<reason>)` or `error <message>`). A line with an error or refusal is a warning. A stale pending match is named.
  - **(second bug reproduction)** the 10:47 build, with an injured, banned, tired and unhappy player, and a day-by-day Continue
    walk that lands on match day: nothing is sent and no `[wlf-mod]` line is written. That is exactly
    what the game's log showed after a `[wlf] days: 4 from …` line. Only entering the match reset the squad.
  - **(second bug fix) the three triggers:**
    - **advance:** that same walk resets the squad on landing, with one `[advance]` line and no lines on the other days. Also
      tested: one jump to match day, an overdue match, an advance nested in an advance (fires once), no date change (doesn't fire),
      and the advance inside match setup (only the `[setup]` line);
    - **load:** a career settled on match day is reset after the game's own settle step. On other days it says "not a match day".
      A pending match is never touched;
    - **setup:** still runs. Advance, load and setup twice on the same day give "nothing to change" after the first and refresh
      the screens only once;
    - never while a match is pending (this one or another), live, or still being processed by the game. Each skip is logged with
      the reason.
- **End-to-end on copies of the game files, 57/57 pass** (`node tests/e2e-copies.mjs`; originals from the `./backup` folder of the
  installed build, the install only read from). Re-run on the 2026-12-21 20:42 UTC game update (still 1.4.0-6, new archive):
  1. After apply, the new archive header SHA-256 equals the hash written into the exe copy (independent Python check). Only bytes
     inside the exe's 64-byte hash differ (60 on this build; hex characters that happen to match the old hash stay the same).
  2. The patched main script and `wlf-mod.js` pass `node --check`. The main script differs from the original only by the two
     insertions, `index.html` only by the one script tag, and the other 5,452 files are byte-identical. All 5,455 files pass the same
     integrity check Electron makes.
  3. Revert restores `app.asar` and the exe **byte-identical** to the originals by SHA-256. A second revert changes nothing, and no
     temporary files are left.
  4. A second apply is **refused** with nothing changed. Apply on a copy with a renamed anchor (the pre-match hook, or the money
     action) is **refused** with the game files unchanged.
  5. Re-apply after revert works and produces byte-identical files (the build is reproducible).
  6. The **shipped** hook (cut from the patched main script) and the **shipped** `wlf-mod.js` together, on a stand-in for the
     game's store with a 30-player squad:
     - heal, bans, energy and morale, then 30 bless edits;
     - no names sent and nobody renamed;
     - rating only for the 6 players without editable abilities;
     - one screen refresh;
     - the next match sends only the 4 squad actions (already blessed);
     - resuming sends nothing;
     - the mod's own part takes 0.8 ms;
     - **(bug fix)** heal throwing on two matches in a row never stops bans, energy, morale or the bless, and each match logs one
       `[wlf-mod]` warning that names the failed step and the error;
     - **(bug fix)** one player's edit throwing doesn't stop the other 28. A cursed player is left alone, and both are logged;
     - **(second bug fix)** a 4-day walk landing on match day heals, unbans and refreshes the squad on landing, with one
       `[advance]` line. Loading on match day runs it again with "nothing to change", and a pending match is never touched;
     - the main script differs from the original only by the store exposure and the three wrapped functions (prepare, advance,
       load). Apply is **refused**, with nothing changed, when the calendar-advance anchor is renamed.
- **Launch wrapper end-to-end on copies, 33/33 pass** (`node tests/e2e-launch.mjs`). The real `tools/wlf-launch.sh` runs against
  copies (a game folder with spaces in its name), with a fake game command shaped like Steam's (`SteamLaunch AppId=5484940 -- …
  proton waitforexitandrun …exe`) plus awkward arguments (empty, spaces, quotes, a newline, `$HOME`, `*`, unicode, `;echo`), and a
  fake notifier:
  1. **New unmodded build:** backed up (SHA-256), applied, verified, then the game starts with **exactly** the same arguments.
     Steam's `LD_PRELOAD` still reaches the game. The apply adds **about 19 s** on these copies; the real apply on the game drive
     on 2026-12-23 finished within the same minute it started.
  2. **Already modded:** the game starts at once (**about 0.33 s** added), nothing changes, and the game's exit code comes back.
  3. **Half-finished install** (archive swapped, exe not): repaired from the backup, applied again, byte-identical result.
  4. **Broken anchor:** the game still starts, unmodded and byte-unchanged. The log and the notification name the missing anchor.
  5. **Time limit:** the game starts and the copy is unchanged, with a log line and a notification; the next launch applies normally.
  6. **Stop request during the install step:** the install finishes first; the archive and the exe match.
  7. **node missing, a different install in the command:** the game starts, notified, nothing touched. **No `%command%`:** exit 1,
     logged, notified. No temporary files are left.
  Also: a real `notify-send` with no session-bus variable and a broken `LD_PRELOAD` (as under Steam) shows the notification. And on
  the real (modded) install with an empty environment (no nvm in PATH), the wrapper said "already modded" in 301 ms and changed
  nothing.
- **Real install after the 2026-12-23 game update** (01:37 UTC; Steam replaced both files at 01:30 UTC). No mod code changed:
  1. The game was checked not to be running.
  2. `status`: ORIGINAL, unmodded, header `bf29bae5a4c9…` equals the exe's hash, fuses unchanged (`010011001`).
  3. `backup` copied the new originals to `backup/1.4.0-6-bf29bae5a4c9/`. They are byte-identical to the install (`cmp`, SHA-256),
     and an independent Python check shows the backed-up exe expects that archive's header. The older backups are unchanged.
  4. Every anchor matched exactly once. The main script is now `main-B7GHkShY.js`. Compared with the previous build, everything the
     mod calls differs only by renamed identifiers. Two hooked functions changed inside, with the same signature and return values:
     `prepareNextMatchParts` now also clears `tactics.captainUndo` before returning true. The calendar advance now schedules Club
     World friendlies (`settleFriendliesNow`, which doesn't advance the calendar) and refreshes its due lists. No Electron files
     changed.
  5. Unit tests 54/54 and end-to-end on copies of the new build 57/57.
  6. `apply`, then `verify` OK. An independent Python check shows the header hash equals the exe's hash.
  7. All three backups still hash to their recorded values.

**Not proven (needs the game running, so it's the checklist above):**
- that Electron accepts the patched archive at startup under Proton (checklist 1);
- that the panel loads, draws and responds in the game;
- that the pre-match refresh and bless run before a real match (checklist 2);
- **how long the pre-match step takes in the real game.** The mod's part is under 1 ms. Each edit also runs the game's own editor
  checks. Saving is already batched by the game, and the mod mutes screen refreshes until the end, but this can't be timed without
  the game;
- that the game's real editor accepts the curse/bless/ca-ching actions as the stub predicts (checklist 3–4), and how many real
  players fall back to "rating only";
- that the separate-prefix launch option isolates the test career (step 4).

## What's installed now

- **Mod 1.1.0 installed, build `4eb489ac13639f24`** (pre-match bless, the match-day triggers, bless aggression 99, full-size
  logos, inbox marked read after each match, team injury with the panel's own injury list, the version stamp, and the match day
  extras), in `World League Football` (game version 1.4.0-6, the build Steam installed 2026-12-23 01:30 UTC). Reverted and
  applied again 2026-12-24 with the game closed (checked right before each write); `verify` OK:
  - `resources/app.asar` SHA-256 `dce029a6d15413011777861f2d00737b85ba110d3d888785b335c274b2ae7e32` (header hash `a57afb7e4447…`);
  - `World League Football.exe` SHA-256 `52535d2655c6350e3fe7fe235b18d5f44f6466e7ff620e6b16ab177fb4e8ddfc` (only the embedded hash changed).
  - The original files in all three backups hashed the same before and after (only this build's `manifest.json` gained the new
    `patched` record, as every apply writes).
  - `node tools/patch.mjs status` says `MODDED (applied by this tool)` and `mod in game : version 1.1.0 (4eb489ac13639f24) …
    up to date`. This is the code released as 1.1.0: the release only changed documents, so it still counts as up to date.
- **Originals** of this build in `backup/1.4.0-6-bf29bae5a4c9/`: app.asar `6626ef9a…1dd3c`, exe `54763047…fb5731` (see its
  `manifest.json`). Keep this folder.
- **Originals of earlier builds**, kept for the record: `backup/1.4.0-6-625600308f56/` (app.asar `2f54b541…`, exe `0fd0941b…`) and
  `backup/1.4.0-6-f4c1063dc495/` (app.asar `8baaa869…`, exe `03e991bf…`). Their manifests' `patched` entries describe installs
  that Steam has since replaced.
- **Launch wrapper** `tools/wlf-launch.sh`: written and tested. Steam's launch option may run it from this folder, so this folder
  stays on finished code (work happens in separate worktrees).
- **Settings built in:**
  - last names "curse" / "bless";
  - aggression 99 for bless and for curse (`blessAggression`, `curseAggression`);
  - reputation included (bless 100, curse 0);
  - ca-ching to €2,000,000,000;
  - hotkey Ctrl+Shift+M;
  - **pre-match bless on**, **full-size logos on**, **inbox after a match on**;
  - **match day extras off** (run up ×1.5 / ×2.5 / ×4, weaken ×0.8 / ×0.6 / ×0.4).

**To undo:** close the game, then run `node tools/patch.mjs revert` in this folder. Or in Steam: Properties → Installed Files →
**Verify integrity of game files**.
