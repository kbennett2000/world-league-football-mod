# World League Football mod

A mod for World League Football (Steam app 5484940), for Windows 10/11 and Linux including Steam Deck (Proton). It does two things:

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
  - **Ca-ching**: your club's money set to €2,000,000,000 (the game editor's maximum).

Every change goes through the game's own editor (`liveEdit`), so the game validates it, recalculates market value and star status,
and saves it with the career. The career gets the game's usual "edited career" mark, and edited careers earn no achievements.
For how it works and why, see [FINDINGS.md](FINDINGS.md). For testing, see [TESTING.md](TESTING.md).

## For players: download, install, remove

Download the zip for your system (Windows 10/11, or Linux and Steam Deck), unzip it anywhere, and double-click the program
(`wlf-mod.exe` on Windows, `wlf-mod` on Linux; on Steam Deck, in Desktop Mode). Nothing else needs installing: no Node.js, no
terminal. A small menu opens:

- **Install the mod**: finds World League Football in your Steam libraries by itself (Windows: Steam's registry entries and the
  default Steam folder; Linux: `~/.steam/steam`, `~/.local/share/Steam`, Flatpak and Snap Steam), or asks for the game's folder if it
  can't. The two game files the mod changes are backed up first. Takes about a minute.
- **Remove the mod**: puts the original game files back, byte for byte.
- **Check status**: whether the mod is installed, the game version, where the backup is, and whether your settings are in the game.
- **Open settings**: opens the settings file (below) in your text editor.

It refuses to change anything while the game is running. Messages are plain English; the details go to the log.

**After game updates.** A game update removes the mod. After installing, the menu shows a launch option to paste into Steam
(right-click World League Football > Properties > General > Launch Options):

```
"/home/<you>/.local/share/wlf-mod/wlf-mod" %command%            (Linux and Steam Deck)
"C:\Users\<you>\AppData\Local\WLF Mod\wlf-mod.exe" %command%   (Windows)
```

(For Flatpak Steam the program goes to `~/.var/app/com.valvesoftware.Steam/data/wlf-mod/`, where Flatpak Steam can see it.) With it,
every game start checks the game first (well under a second when the mod is in place). After an update it backs up the new files,
installs the mod and checks it (about a minute), then starts the game. If the settings file changed, it puts the new settings in.
**It never stops the game from starting:** on any failure the game files are left as they were, the game starts without the mod, the
reason goes to the log, and a desktop notification says why. To turn it off, clear the launch option.

**Where its files are** (one folder per user, outside the game folder): Windows `%LOCALAPPDATA%\WLF Mod\`, Linux
`~/.local/share/wlf-mod/`. Inside: `backups/` (the game's original files, one folder per game build), `settings.json`, `wlf-mod.log`,
and the copy of the program the launch option uses. Backups made by earlier versions (`./backup` in a source checkout) are
recognised when the program runs from or beside that checkout, and copied into `backups/` before they are used.

From a terminal the program also takes commands: `wlf-mod install|remove|status|settings [--game DIR] [--yes]`, `wlf-mod help`.
(The Windows program is a windowed program, so in a Windows terminal these print nothing; use the menu there.)

It never touches saves or game storage, never starts the game by itself, and never changes Steam settings.

## For developers

```
npm install                    # the patcher's one dependency, plus esbuild and postject for building
npm test                       # unit tests (no game needed)
npm run build                  # dist/wlf-mod-<version>-windows-x64.zip and -linux-x64.zip (downloads Node.js once into build/cache)
node tests/check-build.mjs     # checks the built zips and programs
node tests/e2e-program.mjs     # the built Linux program, end to end, on a synthetic game in fake Steam homes
npm start                      # the program from source (same as the menu)
```

How the build works: `src/app/main.mjs` and everything it imports (with the in-game panel's source built in) is bundled into one
script with esbuild, and injected into the official Node.js binary of each OS as a Node.js single executable application. Every
Node.js download is checked against nodejs.org's SHA-256 list. Why this way: the program runs on exactly the runtime the tests use,
nothing third-party is needed at run time, and both programs are built from one machine. The Windows program is marked as a
windowed program (no console window beside the game) and Node's code signature is removed (it would no longer be valid); it is not
code-signed, so Windows SmartScreen may warn on first run.

With the real game: `WLF_MOD_E2E_ORIGINALS=<folder with app.asar and the exe> WLF_MOD_E2E_UNPACKED=<app.asar.unpacked>
node tests/e2e-program.mjs` runs the same end-to-end test on copies of the real game files. `tests/e2e-copies.mjs` (the patcher on
real copies) and `tests/e2e-launch.mjs` (the source-checkout launch wrapper) need the game folder in `WLF_MOD_GAME_DIR` or in
`local.json` (`{"gameDir": "..."}`, not in the repository), and skip otherwise.

The developer command line, from a source checkout:

```
node tools/patch.mjs status|backup|apply|revert|verify|repair [--game DIR] [--backup DIR] [--config FILE]
```

It uses `./backup` and `wlf-mod.config.json` in the checkout. `tools/wlf-launch.sh` is the older source-checkout launch wrapper
(`/path/to/wlf-mod/tools/wlf-launch.sh %command%`, with `NODE=` in `tools/wlf-launch.local`); the program's launch option replaces it.

## Settings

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

The settings are built into the game files when the mod is installed, so **after editing the file, choose Install the mod again** (or
just start the game, if the launch option is set). From a source checkout: `revert`, then `apply`.

**The default last names, bless and curse aggression, and pre-match bless can also be changed in the game:** open the panel →
**Settings**:
- type a new last name or an aggression from 1 to 99, then press Enter or click outside the box;
- tick or untick **Bless my squad before each match**.

Each change is saved at once and kept across restarts (in the game's local storage, under the key `wlf-mod.settings`). It wins over
`wlf-mod.config.json`. **Reset to defaults** goes back to the values in `wlf-mod.config.json` and removes the saved key.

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

**For one player only:** the last-name box next to each Curse/Bless button starts with the default. Type something else before
pressing the button.

## Files

```
src/wlf-mod.js          the in-game panel (copied into the game as dist/assets/wlf-mod.js with the settings filled in)
src/patcher.mjs         the patcher: checks, backup, apply, verify, revert, repair
src/app/                the program players run: menu, Steam detection, settings, notifications, launch-option mode
tools/build.mjs         builds the downloadable zips
tools/patch.mjs         developer command line
tools/wlf-launch.sh     older source-checkout launch wrapper (tools/wlf-auto.mjs is its check-and-apply step)
tests/                  unit tests, the synthetic game (tests/fixtures), end-to-end tests
wlf-mod.config.json     settings for tools/patch.mjs
```

Never in the repository: game files, backups, anything extracted from the game, logs, `local.json`.

## License

Public domain, under the [Unlicense](LICENSE): anyone may use, copy, change or share this mod for any purpose.
It covers only this mod's own code and files; World League Football and its game files belong to their owners.
