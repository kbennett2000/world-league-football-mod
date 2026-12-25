# FAQ and troubleshooting

[Home](../README.md) · [← Previous: Your saves and safety](saves-and-safety.md)

- [The game won't start](#the-game-wont-start)
- [The mod didn't come back after a game update](#the-mod-didnt-come-back-after-a-game-update)
- [I got a "mod not applied" notification](#i-got-a-mod-not-applied-notification)
- [What's new in 1.1.0?](#whats-new-in-110)
- [How do I update the mod when a new version comes out?](#how-do-i-update-the-mod-when-a-new-version-comes-out)
- [Why does my team suddenly win 30-0?](#why-does-my-team-suddenly-win-30-0)
- [Windows says "Windows protected your PC", or my antivirus complains](#windows-says-windows-protected-your-pc-or-my-antivirus-complains)
- [The panel won't open](#the-panel-wont-open)
- [Nothing happens when I double-click the program (Linux)](#nothing-happens-when-i-double-click-the-program-linux)
- [Does the mod work with Steam Cloud?](#does-the-mod-work-with-steam-cloud)
- [Can I use it in a multiplayer career?](#can-i-use-it-in-a-multiplayer-career)
- [Where is the log?](#where-is-the-log)
- [Is this an official mod?](#is-this-an-official-mod)

### The game won't start

The mod itself never stops the game from starting: if it can't do its job, it starts the game without the mod. When the game
won't start at all, it's usually the launch option:

1. In Steam, right-click World League Football › **Properties…** › **General** › **Launch Options**. Check that the line is
   exactly the one the program gave you, with the quote marks, and that it ends with `%command%`.
2. If you deleted or moved the mod's folder (`%LOCALAPPDATA%\WLF Mod` on Windows, `.local/share/wlf-mod` on Linux), Steam can't
   find the program the launch option points to. Run the mod program and choose **Install the mod** again: it puts the
   program back. Or clear the launch option.
3. To check whether the mod is involved at all, clear the launch option and start the game. If it starts, put the line back
   carefully.
4. If the game still won't start, in Steam choose **Properties…** › **Installed Files** › **Verify integrity of game files**.

### The mod didn't come back after a game update

- **Is the launch option set?** Without it, the mod has to be put back by hand after every update: run the program and choose
  **Install the mod**. See [After game updates](game-updates.md).
- **Did you start the game from Steam?** Steam only uses launch options when it starts the game itself (from the Library, or
  from a Steam shortcut). A shortcut that points straight at the game's .exe skips them.
- **Did a notification appear?** It says why the mod wasn't put back. See the next question.
- Run the program and choose **Check status** to see whether the mod is in the game right now.

### I got a "mod not applied" notification

The game started normally, just without the mod. The notification says why:

- **"This version of the game has changed in a way the mod doesn't recognise yet"**: the update changed the part of the game
  the mod relies on. The mod won't guess, so it changes nothing. Look for a newer version of the mod on the
  [Releases page](https://github.com/kbennett2000/world-league-football-mod/releases/latest).
- **"The game's files don't match each other"**: usually a Steam update that hasn't finished. Let Steam finish, or use
  **Verify integrity of game files** (see above), then start the game again.
- **"The settings file has a mistake"**: fix it as described in [Settings](settings.md), or delete it.
- **"World League Football is running"**: the game was already open. Close it and start it again from Steam.
- **"The mod ran out of time"**: the check took too long (for example a very slow disk), so the game started without
  waiting. Nothing was changed, and the next start tries again.

The details are in the [log](#where-is-the-log).

A notification titled **mod not updated** means the game had an older version of the mod and the new one couldn't be put in.
The game started with the mod it already had, and nothing was changed. The reasons are the same as above. If it says **"the
backup of the game's original files is damaged"**, use **Verify integrity of game files** (see above), then run the program
and choose **Install the mod** again.

### What's new in 1.1.0?

- **Full-size club logos**: point at any club's logo and it shows full size beside the mouse. On unless you turn it off.
- **Inbox marked read after each match**: so **Continue** works straight away. Messages that need your decision stay unread. On
  unless you turn it off.
- **Team injure**: in the panel, give every first-team player of a club the injury and time out you choose, as the game's editor
  does for one player. See [Using the in-game panel](panel.md#injure-a-whole-club).
- **Match day extras**: run up the score, weaken the team you're playing, or curse it for that one match. **They're off until you
  switch them on** in the panel. See [Using the in-game panel](panel.md#match-day-extras).
- **Updating over an older version**: the program now sees an older mod in the game (1.0.0 too) and updates it. You don't remove
  the old one first.

### How do I update the mod when a new version comes out?

1. Download the new zip from the [Releases page](https://github.com/kbennett2000/world-league-football-mod/releases/latest)
   and unzip it.
2. Close the game.
3. Run the new program and choose **Install the mod**. It replaces the older mod in the game (about a minute) and also the
   copy of the program that Steam's launch option uses. Your settings, your careers and the launch option line stay as they
   are.

**Check status** shows which version is in the game, and whether the program you're running has a newer one. An older program
never replaces a newer mod: it says so and changes nothing. More in [After game updates](game-updates.md#updating-the-mod-itself-when-a-new-version-comes-out).

Coming from 1.0.0 works the same way: the program asks "Update the mod in the game from version 1.0.0 (or earlier) to version
1.1.0?". Your settings file from 1.0.0 is kept. It has no lines for the new settings, which is fine: the full-size logos and the
inbox marking start on, and the match day extras start off.

### Why does my team suddenly win 30-0?

One or more **match day extras** are switched on. Open the panel (**Ctrl+Shift+M**), go to **Match day extras**, and click
**Off** on each row you don't want. They change only your own matches, from the next one, and they never change any player in
your career. See [Using the in-game panel](panel.md#match-day-extras).

### Windows says "Windows protected your PC", or my antivirus complains

The mod's program isn't signed with a paid code-signing certificate, so Windows SmartScreen doesn't know it yet. Click
**More info**, then **Run anyway**.

Some antivirus programs are wary of any program that changes another program's files, which is what installing a mod does. If
yours blocks the mod, you can allow **wlf-mod.exe** in your antivirus, or not use the mod.

To check that your download is the real one, compare it with the **SHA256SUMS.txt** file on the Releases page. On Windows, open
PowerShell in your Downloads folder and run `Get-FileHash wlf-mod-1.1.0-windows-x64.zip`. On Linux, run
`sha256sum wlf-mod-1.1.0-linux-x64.zip`. The long code it shows must be the same as the one in SHA256SUMS.txt (Windows shows it
in capital letters; that doesn't matter).

### The panel won't open

- **Is the mod installed?** Run the program and choose **Check status**. After a game update the mod is gone until it's put
  back (see [After game updates](game-updates.md)).
- **Try the button**: click the small **WLF mod** button in the bottom-left corner of the game's screen.
- **Did you change the hotkey?** The panel opens with the keys in the settings file (`Ctrl+Shift+M` unless you changed it).
- **Is a career open?** The panel opens anyway, but its buttons only work in a career. A yellow note at the top says why if
  they can't.

### Nothing happens when I double-click the program (Linux)

- Make sure the file is allowed to run: right-click **wlf-mod** › **Properties** › **Permissions** › tick **Is executable**.
- The menu needs a small dialog program, **kdialog** or **zenity**. Most Linux desktops have one, and the Steam Deck's desktop
  has kdialog. Without either, the program tries to open a terminal window with a text menu instead, and otherwise shows a
  notification.
- You can also run it from a terminal, in the folder where you unzipped it: `./wlf-mod` shows the menu as text, and
  `./wlf-mod help` lists the commands.

### Does the mod work with Steam Cloud?

Yes. The mod doesn't touch Steam Cloud. Its changes are part of your career, so Steam Cloud keeps them like any other progress.
See [Your saves and safety](saves-and-safety.md#steam-cloud).

### Can I use it in a multiplayer career?

No. The game doesn't allow editor changes in a shared (multiplayer) career, so the panel shows "Not available in a shared
(multiplayer) career", and the match-day boost doesn't run there.

### Where is the log?

The program writes what it did to **wlf-mod.log**:

- Windows: `%LOCALAPPDATA%\WLF Mod\wlf-mod.log` (press **Windows key + R**, type `%LOCALAPPDATA%\WLF Mod`, press **Enter**)
- Linux and Steam Deck: `.local/share/wlf-mod/wlf-mod.log` in your home folder (a hidden folder; in Dolphin press **Ctrl+H**)

The newest lines are at the bottom. If you ask for help, the last lines of this file are the most useful thing to share. Check
them first: they contain your folder names.

### Is this an official mod?

No. It's an unofficial fan-made mod, not made by or affiliated with the developers of World League Football.

[Home](../README.md) · [← Previous: Your saves and safety](saves-and-safety.md)
