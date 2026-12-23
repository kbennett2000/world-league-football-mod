# WLF mod

A mod for World League Football (Steam app 5484940, Windows build under Proton). It does two things:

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

## Commands

Run these from this folder with the game closed (each command checks, and refuses if the game is running):

```
node tools/patch.mjs status   # original, modded, or inconsistent
node tools/patch.mjs apply    # back up the original files to ./backup, then install the mod
node tools/patch.mjs revert   # put the original files back from ./backup (byte-identical)
node tools/patch.mjs verify   # re-check the installed mod (hashes and every file's integrity)
npm test                      # the unit tests (no game needed)
node tests/e2e-copies.mjs     # the full apply/verify/revert proof on copies (originals from ./backup; needs ~3 GB free in ./.work)
node tools/patch.mjs repair   # only after an interrupted install: puts the originals back if the archive and exe don't match
node tests/e2e-launch.mjs     # the launch wrapper's proof on copies, with a fake game (needs ~3 GB free in ./.work)
```

- **After a game update:** the launch wrapper below does this by itself. Without it, Steam replaces the two files and the game runs
  without the mod until you run `apply` again: it backs up the new
  originals to their own folder in `./backup` (named by version and archive hash, so earlier backups are kept), then installs. If
  the update changed something the mod relies on, `apply` stops and names what's missing, without changing anything.
  `tests/e2e-copies.mjs` uses the backup of the installed build.
- **Undo:** `node tools/patch.mjs revert`, or in Steam: Properties → Installed Files → **Verify integrity of game files**.
- Changes already made to a career (renamed players, stats, money) are part of that career. Reverting the mod doesn't undo them.

## Automatic re-apply after game updates: `tools/wlf-launch.sh`

Set this once as the game's Steam launch option (World League Football → **Properties** → **General** → **Launch Options**):

```
/path/to/wlf-mod/tools/wlf-launch.sh %command%
```

On every launch, before the game starts, it checks the installed game:

- **already modded:** the game starts at once (the check takes about 0.3 s);
- **a new, unmodded build** (Steam updated the game): it backs up the new originals to their own folder in `./backup`, applies the
  mod and verifies it, then starts the game. This adds about 20–60 s to that one start, and the game window appears after it. Your
  current `wlf-mod.config.json` settings are used.
- **anything goes wrong** (a game update changed something the mod relies on, an error, or the 5-minute limit): the game files are
  left as they were (unmodded), the game **starts anyway**, the reason goes to the log, and a desktop notification says
  "World League Football: mod not applied" and why. Run `node tools/patch.mjs apply` by hand to see the full message.

It never stops the game from starting, and Steam's game command (`%command%`) is passed through unchanged. It doesn't touch saves,
game storage or Steam settings. It uses the node named by `NODE=` in `tools/wlf-launch.local` (an absolute path, because Steam often doesn't see nvm). If
you remove that node version, edit that file (until then you get a notification and the game starts
unmodded).

- **Log:** `wlf-launch.log` in this folder (one or two lines per launch; past 1 MB the older part moves to `wlf-launch.log.old`).
  `.wlf-launch.lock` beside it stops two launches from applying at once.
- **Turn it off:** clear the Launch Options box in Steam (or set it to just `%command%`). The game then starts directly, and the mod
  stays installed until the next game update.
- **With the test prefix** (TESTING.md), put both in one line:
  `STEAM_COMPAT_DATA_PATH="$HOME/wlf-test-prefix" /path/to/wlf-mod/tools/wlf-launch.sh %command%`

## Settings: `wlf-mod.config.json`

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

The settings are built into the game files when you run `apply`, so **after editing this file, run `apply` again** (`revert` first if
the mod is installed: `revert`, then `apply`).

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
wlf-mod.config.json   settings (above)
src/wlf-mod.js        the panel (copied into the game as dist/assets/wlf-mod.js with the settings filled in)
tools/patch.mjs       status | backup | apply | revert | verify | repair
tools/wlf-launch.sh   the Steam launch wrapper (above); tools/wlf-auto.mjs is its check-and-apply step
wlf-launch.log        what the launch wrapper did, per launch
tests/                unit tests and the end-to-end proof on copies
backup/<version>-<hash>/   the original app.asar and exe, with manifest.json (SHA-256 of each). Keep this folder.
```
