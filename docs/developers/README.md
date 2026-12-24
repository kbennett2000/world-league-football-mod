# For developers

[Home](../../README.md)

Technical notes for people working on the mod. Players don't need any of this: the [player guide](../../README.md) covers
everything they do.

- [FINDINGS.md](FINDINGS.md): how the game works inside, what the mod changes and why (from reading the game's code).
- [TESTING.md](TESTING.md): what is proven, how, and the in-game test checklist.

## What it does, technically

A mod for World League Football (Steam app 5484940), for Windows 10/11 and Linux including Steam Deck (Proton). It does four things:

- **On every match day of yours** it heals injuries, clears bans, and sets energy and morale to full for your squad. These are the
  same four actions as the game editor's whole-squad buttons. Then it **blesses your first-team squad's stats** (pre-match bless,
  on by default): every player gets the same stat changes as the panel's Bless, but **nobody is renamed**. Players already at the
  blessed values are skipped, so nothing is sent when there's nothing to change. Players you cursed with the panel are left alone.
  It runs:
  - as soon as the calendar lands on a day with an unplayed match of yours (the **Continue** walk, or any other calendar advance);
  - when a career is loaded or continued and today is a match day;
  - again when the match itself is set up.

  So the squad screen is already fresh on match day, before you enter the match. Running again does no harm: it reports "nothing
  to change". It never runs during a live or pending match (or when you resume an interrupted one), while the game is still
  processing match results, or while the game's editor or saving is blocked. Each of the five steps runs on its own: one that
  fails or is refused never stops the others.
- **A mod panel** (the **WLF mod** button in the bottom-left corner, or **Ctrl+Shift+M**) with:
  - **Find a player** by name, or **find a club** and list its players.
  - **Curse / Bless** a player: new last name, and rating, potential, all 24 abilities and 9 components, weak foot and form set to
    the minimum or maximum. Reputation and aggression follow the settings below.
  - **Team curse / Team bless**: the same for every first-team player of a club.
  - **Team injure**: the game editor's `player.injure` (an injury from the game's own list, 1–210 days) for every first-team player
    of a club, any club. Details, what the game does when a club has no fit players, and how to undo it:
    [FINDINGS.md section 11](FINDINGS.md#11-team-injury-the-editors-injure-action-and-what-a-club-with-no-fit-players-does-added-for-110).
  - **Ca-ching**: your club's money set to €2,000,000,000 (the game editor's maximum).
- **After each match of yours** (on by default, `inboxAfterMatch`) it marks your inbox read with the game's own action, so
  **Continue** isn't held by unread messages. Letters that need a decision stay unread, and messages that arrive later in the same
  post-match processing are marked too. Details: [FINDINGS.md section 10](FINDINGS.md#10-inbox-marking-messages-read-after-a-match-added-for-110).
- **Full-size club logos on mouse over** (on by default, `logoPreview`): hovering any club crest shows the original picture at its
  natural size (or the drawn badge at 512 px) beside the cursor, shrunk only to fit the window. Details and the largest sizes the
  game keeps: [FINDINGS.md section 9](FINDINGS.md#9-club-crests-every-way-the-game-draws-one-and-the-largest-it-keeps-added-for-110).

Every change goes through the game's own editor (`liveEdit`), so the game validates it, recalculates market value and star status,
and saves it with the career. The career gets the game's usual "edited career" mark, and edited careers earn no achievements.

## The program players run

`src/app/main.mjs` is the program (`wlf-mod.exe` on Windows, `wlf-mod` on Linux). With no arguments it shows a menu (PowerShell
dialogs on Windows; kdialog or zenity on Linux, else a text menu in a terminal). From a terminal it takes commands:
`wlf-mod install|remove|status|settings [--game DIR] [--yes]`, `wlf-mod help`, `wlf-mod version`. The Windows program is a
windowed program, so in a Windows terminal it prints nothing; every action also writes its outcome to the log. Any other arguments
mean it was started by Steam's launch option (`"<program>" %command%`): it checks the game (and installs the mod if a game update
removed it, or updates an older one), then starts the game with Steam's command unchanged and returns the game's exit code.

- **Which mod is in the game**: the installed `dist/assets/wlf-mod.js` starts with `/* WLF_MOD_BUILD {"version":"1.1.0","code":"…"} */`.
  `code` is a 16-hex SHA-256 fingerprint of everything the mod puts into the game except the settings: the panel source (with its
  settings block blanked), the store exposure, every wrapper's anchor and code, the injury line's patterns and template, and the
  index.html tag (`modBuild()` in `src/patcher.mjs`). `compareBuild` gives `older` (no stamp, i.e. installed by 1.0.0, or a
  lower version), `newer`, `same` or `different` (same version, other code), and `modPlan` turns it into the decision used by
  Install, Check status, the launch option and `tools/wlf-auto.mjs` alike: **install** (not modded), **update** (older or
  different code, or the same code with other settings), **keep** (the game has a newer mod: never replaced by an older program)
  or **none**. Reading the stamp and the settings takes a few milliseconds; the up-to-date start is as fast as before.
- **Updating** (`update()` in the patcher): the new archive is built from the verified backup's original `app.asar` (hardlinked,
  or copied, into the work folder; SHA-256, fuses and integrity checked first), never from the modded one. The game is touched
  only at the final swap, which restores the originals if it fails, so a failed update leaves either the mod it had or the
  originals, and the game starts either way. `verify` requires the stamp to be this program's.
- **The launch option's program copy** gets a `<copy>.version.json` beside it. Install replaces a copy that is older or has no
  such file (made by 1.0.0) and never a newer one, so installing a new download also updates the launch option.

- **Finding the game**: Windows, Steam's registry entries (HKCU `SteamPath`, HKLM `InstallPath`) and the default Steam folder;
  Linux, `~/.steam/steam`, `~/.local/share/Steam`, Flatpak and Snap Steam. In each, every library in `libraryfolders.vdf`.
- **Its files**, one folder per user: Windows `%LOCALAPPDATA%\WLF Mod\`, Linux `~/.local/share/wlf-mod/` (`WLF_MOD_HOME`
  overrides). Inside: `backups/`, `settings.json`, `wlf-mod.log`, `state.json`, `steam-launch-option.txt`, and the copy of the
  program the launch option uses. For Flatpak Steam that copy goes to `~/.var/app/com.valvesoftware.Steam/data/wlf-mod/`, where
  the sandbox can see it. Backups made by earlier versions (`./backup` in a source checkout) are recognised when the program runs
  from or beside that checkout, and copied into `backups/` before use.
- **Launch-option mode** never blocks the game: a worker does the check with a time limit (`WLF_MOD_LAUNCH_LIMIT`, default 300 s);
  on any failure the files are left consistent, the reason is logged, a notification is shown (Windows: notification-area balloon
  via PowerShell; Linux: notify-send, kdialog or zenity), and the game starts anyway.

## Commands

```
npm install                    # the patcher's one dependency, plus esbuild and postject for building
npm test                       # unit tests (no game needed)
npm run build                  # dist/wlf-mod-<version>-windows-x64.zip and -linux-x64.zip (downloads Node.js once into build/cache)
node tools/build.mjs win-x64   # one program only (win-x64 or linux-x64)
node tests/check-build.mjs     # checks the built zips and programs
node tests/e2e-program.mjs     # the built program for this OS, end to end, on a synthetic game in fake Steam setups
node tests/browser-logo.mjs    # the logo preview and the team injury row in real headless Chrome (CHROME=… to choose; skips if none)
npm start                      # the program from source (same as the menu)
```

`tests/e2e-program.mjs` on Linux also takes `WLF_MOD_E2E_RUNNABLE=1` (the game's exe is a runnable recorder and Steam's command has
the Windows shape) and `WLF_MOD_E2E_LOGONLY=1` (results from exit codes and the log only, as on Windows).

How the build works: `src/app/main.mjs` and everything it imports (with the in-game panel's source built in) is bundled into one
script with esbuild, and injected into the official Node.js binary of each OS as a Node.js single executable application. Every
Node.js download is checked against nodejs.org's SHA-256 list. Why this way: the program runs on exactly the runtime the tests use,
nothing third-party is needed at run time, and both programs are built from one machine. The build is reproducible: the same
commit gives byte-identical programs on Linux and on Windows (CI checks this for the Windows program). The Windows program is marked as a
windowed program (no console window beside the game) and Node's code signature is removed (it would no longer be valid); it is not
code-signed, so Windows SmartScreen may warn on first run.

With the real game: `WLF_MOD_E2E_ORIGINALS=<folder with app.asar and the exe> WLF_MOD_E2E_UNPACKED=<app.asar.unpacked>
node tests/e2e-program.mjs` runs the same end-to-end test on copies of the real game files. `tests/e2e-copies.mjs` (the patcher on
real copies) and `tests/e2e-launch.mjs` (the source-checkout launch wrapper) need the game folder in `WLF_MOD_GAME_DIR` or in
`local.json` (`{"gameDir": "..."}`, not in the repository), and skip otherwise.

The developer command line, from a source checkout:

```
node tools/patch.mjs status|backup|apply|update|revert|verify|repair [--game DIR] [--backup DIR] [--config FILE]
```

`status` names the mod version in the game and how it compares with the checkout's; `update` replaces an installed mod with the
checkout's, built from the backup. It uses `./backup` and `wlf-mod.config.json` in the checkout. `tools/wlf-launch.sh` is the older source-checkout launch wrapper
(`/path/to/wlf-mod/tools/wlf-launch.sh %command%`, with `NODE=` in `tools/wlf-launch.local`); the program's launch option replaces it.
It follows the same rule as the program: it updates an older or different mod to the checkout's, leaves a newer one alone, and if
an update fails the game starts with the mod it already had (notification "mod not updated").

## Continuous integration

`.github/workflows/ci.yml` runs on pull requests (and by hand), not on pushes to main, and skips changes to docs alone, to keep
Actions minutes low (the repository is private; Windows minutes count double).

- **Linux job**: builds both programs, runs the unit tests, `tests/check-build.mjs` and `tests/browser-logo.mjs` (the logo
  preview in the runner's Chrome), then `tests/e2e-program.mjs` twice: as
  usual, and with `WLF_MOD_E2E_RUNNABLE=1 WLF_MOD_E2E_LOGONLY=1` (the game's exe is a runnable recorder, Steam's command has the
  Windows shape, results come from exit codes and the log only).
- **Windows job** (windows-latest): builds the Windows program, runs the unit tests (including `tests/windows.test.mjs`: the
  PowerShell menu, message boxes, "please wait" window and notification, each checked visible and clicked) and
  `tests/e2e-program.mjs`. Steam is found through a fake `HKCU\Software\Valve\Steam` `SteamPath` (only written on a CI machine,
  or with `WLF_MOD_E2E_REGISTRY=1`, and never when a real Steam has that entry) and through a fake `Program Files (x86)`; library
  paths have spaces. The game's exe is a runnable recorder, so the launch option starts it exactly as Steam does on Windows, and
  the test checks every argument arrives unchanged. Results come from exit codes and the log.
- **Same Windows program**: a last job checks that the Windows exe built on Linux (the one in the release zip) is byte-identical
  to the one built and tested on Windows.

No game files are ever used in CI: every test there uses a synthetic game (`tests/fixtures/fake-game.mjs`).

## Settings (technical details)

The program's `settings.json` (menu > Open settings) has these values, each with a note. In a source checkout,
`wlf-mod.config.json` has the same values for `tools/patch.mjs`.

| Setting | Default | Meaning |
|---|---|---|
| `curseLastName` | `"curse"` | Default last name given by Curse and Team curse (1–40 characters, at least one letter) |
| `blessLastName` | `"bless"` | Default last name given by Bless and Team bless |
| `blessAggression` | `99` | The aggression Bless, Team bless and the pre-match bless set (1–99). High means harder tackling, and more fouls and cards. |
| `curseAggression` | `99` | The aggression Curse and Team curse set (1–99) |
| `includeReputation` | `true` | `true`: Bless sets reputation to 100 and Curse sets it to 0. `false`: reputation is left alone. |
| `cachingTarget` | `2000000000` | What Ca-ching sets your club's money to (at most 2,000,000,000) |
| `hotkey` | `"Ctrl+Shift+M"` | Opens and closes the panel |
| `preMatchBless` | `true` | `true`: before each of your matches, bless the stats of every player in your first-team squad (no renaming). `false`: off. Also switchable in the panel. |
| `logoPreview` | `true` | `true`: hovering a club logo shows it full size beside the mouse. `false`: off. Also switchable in the panel. |
| `inboxAfterMatch` | `true` | `true`: after each of your matches, mark the inbox read (decisions stay unread). `false`: off. Also switchable in the panel. |

A settings file from an older version without `logoPreview` or `inboxAfterMatch` still works: missing switches count as `true`.

The settings are built into the game files when the mod is installed, so **after editing the file, choose Install the mod again** (or
just start the game, if the launch option is set). From a source checkout: `revert`, then `apply`.

**The default last names, bless and curse aggression, and the three switches can also be changed in the game:** open the panel →
**Settings**:
- type a new last name or an aggression from 1 to 99, then press Enter or click outside the box;
- tick or untick **Bless my squad before each match**, **Show club logos full size on mouse over** or **Mark my inbox read after
  each match**.

Each change is saved at once and kept across restarts (in the game's local storage, under the key `wlf-mod.settings`). Once any
panel setting is saved, the panel's seven settings win over the ones built into the game files (from `settings.json`, or from
`wlf-mod.config.json` when installed with `tools/patch.mjs`). **Reset to defaults** removes the saved key, so the built-in values
apply again.

**Pre-match bless details:**
- It uses the current bless settings: rating, potential, all abilities and components to 99, weak foot 5, form 10, aggression
  `blessAggression` (99) and reputation as set above. Aggression is part of the "already blessed" check, so players blessed by an
  earlier build with aggression 1 are raised to 99 on the next match day.
- Players whose abilities the game won't let the editor change get the rating-only version, as with Bless. This now follows both
  of the game's checks, including its profile reader (version 2, source "wlf", rating 1–100). Before, a profile that passed the
  first check but not the second made the game's editor stop halfway: rating and potential were written, abilities were not.
- It reaches only `playersMap[yourClub]`: your first-team squad, not reserve or youth sides.
- After each match the game recalculates form from recent match ratings (at most 9.8), so the players who played are blessed again
  before the next match. The rest are skipped.
- The screens are refreshed once at the end, not once per player, which is how the game handles its own bulk changes.
- Players whose last name is the curse last name (the panel's setting or the config's, any case) are not blessed, so a curse on one
  of your own players isn't undone at the next match.
- One player the game refuses or fails on doesn't stop the rest. Their id and the reason are logged (below).

**Pre-match log:** every time the reset runs, the mod writes one line to the game's console. The game also copies it into its own
log file, `wlf-log.txt`, in the game's `AppData\Roaming\World League Football` folder inside the Proton prefix. The word in brackets
is the trigger: `advance` (the calendar landed on match day), `load` (career loaded or continued) or `setup` (match setup):

```
[wlf-mod] pre-match [advance] <fixture>: heal ok, bans nothing to change, energy ok, morale ok, bless 11 changed
```

Skips are logged too, with the reason, for example `[load] not a match day (next <fixture> on <date>)` or
`[advance] <fixture>: skipped, a live match is on`. The advance trigger writes nothing on days without a match.

Each step shows `ok`, `nothing to change`, `refused (<game reason>)` or `error <message and where>`. A line with a refusal or an
error is written as a warning. `refused (ledit.block.match)` means the game thinks a match is still on, and `(another match
pending: …)` names it. Lines starting `[wlf-mod] pre-match bless` give per-player bless failures. If the pre-match step ever seems to
stop, these lines say which step and why.

**Inbox log:** after each of your matches the mod writes one line, the same way:

```
[wlf-mod] inbox after match <fixture>: 6 marked read; left for you to answer: PICK_ELEVEN
```

A reason in brackets at the end, such as `(another career was loaded)` or `(stopped waiting)`, says why it ended early. `skipped,
shared career` means a multiplayer career, where it does nothing. A warning with `error` names what went wrong; the match result is
never affected.

**For one player only:** the last-name box next to each Curse/Bless button starts with the default. Type something else before
pressing the button.

## Files

```
src/wlf-mod.js          the in-game panel (copied into the game as dist/assets/wlf-mod.js with the settings filled in)
src/patcher.mjs         the patcher: checks, backup, apply, verify, revert, repair
src/app/                the program players run: menu, Steam detection, settings, notifications, launch-option mode
tools/build.mjs         builds the downloadable zips (and the README.txt inside each)
tools/patch.mjs         developer command line
tools/wlf-launch.sh     older source-checkout launch wrapper (tools/wlf-auto.mjs is its check-and-apply step)
tests/                  unit tests, the synthetic game (tests/fixtures), end-to-end tests; windows.test.mjs runs on Windows only
.github/workflows/      CI (Linux and Windows)
docs/                   the player guide; docs/developers/ these notes; docs/images/ the banner and social preview
wlf-mod.config.json     settings for tools/patch.mjs
```

Never in the repository: game files, backups, anything extracted from the game, logs, `local.json`.

[Home](../../README.md)
