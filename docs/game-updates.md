# After game updates

[Home](../README.md) · [← Previous: Settings](settings.md) · [Next: Removing the mod →](remove.md)

## Why the mod disappears

The mod lives inside two of the game's files. When World League Football updates, Steam replaces those files with the new
version's, so the mod is gone until it's put back. Your careers aren't affected: changes you made with the mod stay in them.

## How it comes back by itself

If you set the **launch option** (step 6 of [Installing on Windows](install-windows.md#6-set-the-launch-option-so-the-mod-comes-back-after-game-updates)
or [on Linux and Steam Deck](install-linux.md#6-set-the-launch-option-so-the-mod-comes-back-after-game-updates)), you don't
have to do anything. Each time you start the game from Steam:

1. The mod checks the game's files first.
2. **If the mod is already there and up to date**, the game starts straight away. The check takes less than a second.
3. **If the game has been updated**, the mod makes a new backup of the new files, puts itself back, checks its work, and then
   starts the game. This takes about a minute, once per update. Nothing appears on screen while it works; the game just takes a
   little longer to open.
4. **If you changed the settings file**, the new settings are put in the same way.
5. **If the game has an older version of the mod** than the program, the mod updates it the same way.

**The game always starts.** If the mod can't put itself back for any reason, it leaves the game's files as they were, starts
the game without the mod, and shows a notification saying why (see below). If it can't *update* an older mod, the game starts
with the mod it already had, and the notification is titled **mod not updated**.

## When a game update changes only part of what the mod uses

Some features depend on smaller parts of the game: **Mark my inbox read after each match** (with **Make the decisions for me**),
the **logo preview**, **Team injure**, **Bulk edit teams**, and the scorebook's copy at the season change. If a game update
changes one of those parts, the mod leaves just that feature out and installs everything else. The panel then shows a plain line
at the top, for example "Bulk edit teams is off because the game changed.", and the game's log gets one line starting with
`[wlf-mod]`. Look for a newer version of the mod to get the feature back.

Only a change to the core keeps the whole mod out: the match day hooks and boost, the bless and curse, the panel, the match day
extras, instant results, Stick to my tactic, Sim the next matches, Stay young and Keep everyone happy. Then you get the
notification below, and the game starts without the mod.

## The notification

If something goes wrong, a notification titled **World League Football mod: mod not applied** appears. On Windows it shows in
the corner of the screen, by the clock. On Linux it's a normal desktop notification. It ends with "The game started without the
mod", plus where to find the details. The most common reasons:

- **"This version of the game has changed in a way the mod doesn't recognise yet"**. The update changed the part of the game
  the mod hooks into. The mod refuses to guess, so the game runs normally without it. Look for a newer version of the mod on
  the [Releases page](https://github.com/kbennett2000/world-league-football-mod/releases/latest).
- **"The game's files don't match each other"**. Usually a Steam update that hasn't finished. Let Steam finish, or in Steam
  right-click World League Football › **Properties…** › **Installed Files** › **Verify integrity of game files**. Then start the
  game again.
- **"The settings file has a mistake"**. Fix the file (see [Settings](settings.md)) or delete it to go back to the starting
  values.

More in the [FAQ](faq.md).

## Updating the mod itself when a new version comes out

New versions of the mod are on the [Releases page](https://github.com/kbennett2000/world-league-football-mod/releases/latest).
To update:

1. Download the new zip for your computer and unzip it, the same way as the first time.
2. Close the game.
3. Run the new program and choose **Install the mod**. It sees the older mod in the game and replaces it with the new one,
   starting from the backup of the game's original files. This takes about a minute. Your settings and your careers stay as
   they are.
4. That's it. The same click also updates the copy of the program that Steam's launch option uses, so the launch option
   line stays exactly as it is. You don't have to change anything in Steam.

To see which version is in the game, run the program and choose **Check status**. It says, for example, "Mod in the game:
version 1.1.0" and whether a newer version is in the program you're running.

An older program never replaces a newer mod. If you run an old download by mistake, it says the game already has a newer
version and changes nothing, and the launch option leaves the newer mod alone and starts the game.

## Without the launch option

If you didn't set the launch option, put the mod back by hand after each update:

1. Close the game.
2. Run the mod program and choose **Install the mod**.

To check whether the mod is in the game right now, run the program and choose **Check status**.

[Home](../README.md) · [← Previous: Settings](settings.md) · [Next: Removing the mod →](remove.md)
