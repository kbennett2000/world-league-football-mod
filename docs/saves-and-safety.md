# Your saves and safety

[Home](../README.md) · [← Previous: Removing the mod](remove.md) · [Next: FAQ and troubleshooting →](faq.md)

## The mod never touches your save files

The mod program changes two of the game's own files (the ones Steam installs), after backing them up. It never opens, reads,
copies or changes your saves, your game settings or Steam's settings, and it never starts the game by itself.

Inside the game, the mod changes your career only through the game's own editor, the same one the game gives you. The game
checks every change and saves it with your career, just like your own edits.

## The "edited career" mark and achievements

World League Football marks a career as **edited** the first time anything changes it through the editor, and **edited careers
earn no achievements**. This is the game's rule, not the mod's, and the mod can't remove the mark.

The mod's changes count as edits:

- **The automatic match-day boost counts too.** With the mod installed, the first match day where it changes anything (an injury
  healed, energy topped up…) marks that career as edited. **It does this in every career you play while the mod is installed.**
- The panel's buttons (bless, curse, team bless, team curse, team injure, Ca-ching) count as well. The panel warns you before the first one
  in a career that isn't marked yet.
- Turning off the pre-match bless doesn't stop the match-day boost.
- Marking your inbox read after a match is **not** an edit: it is the same as clicking **Mark all read** yourself. The
  full-size logos only show pictures and change nothing.

**If you want a career to keep earning achievements, don't play it with the mod installed.** Remove the mod first (see
[Removing the mod](remove.md), and clear the launch option too), and put it back when you play your modded career.

## Changes stay in that career

Everything the mod does in the game happens inside the career you have open. Blessing a player in one career doesn't change
that player in any other career, and a new career starts with the game's normal data.

The changes are permanent in that career. Removing the mod doesn't undo them, and there is no "undo" button. To bring a
cursed player back, you could bless them, but their old ratings and name are gone.

## Keep a backup save

Before you try the mod on a career you care about, keep a separate save of it, using the game's own save options. Then you can
always go back to the version from before the mod.

## Steam Cloud

The mod doesn't touch Steam Cloud. The game keeps a copy of your career in play for Steam Cloud, and the mod's changes are
part of your career, so Steam Cloud saves them like any other progress. If you play on two computers and only one has the mod,
the career still carries the changes the mod made. The match-day boost and the panel only happen on the computer with the mod.

## What the program keeps on your computer

The program keeps its files in one folder for your user account:

- Windows: `%LOCALAPPDATA%\WLF Mod`
- Linux and Steam Deck: `.local/share/wlf-mod` in your home folder

In it: **backups** (the game's original files, one set per game version, used to remove the mod), **settings.json**,
**wlf-mod.log** (what the program did, for when something goes wrong), **steam-launch-option.txt**, and a copy of the program
that the Steam launch option uses. Nothing is sent anywhere: the program doesn't use the internet.

[Home](../README.md) · [← Previous: Removing the mod](remove.md) · [Next: FAQ and troubleshooting →](faq.md)
