# Installing on Linux and Steam Deck

[Home](../README.md) · [← Previous: Installing on Windows](install-windows.md) · [Next: Using the in-game panel →](panel.md)

For Linux PCs and the Steam Deck, where World League Football runs through Proton (Steam's tool for running Windows games). It
works with normal Steam and with Steam installed as a Flatpak. You don't need to install anything else.

**Already have version 1.0.0?** You don't need to remove it. Do steps 1 to 4 with the new download, then choose **Install the
mod**. It asks "Update the mod in the game from version 1.0.0 (or earlier) to version 1.1.0?". Confirm and wait about a minute.
Your settings, careers and launch option line stay as they are, so you can skip step 6.

**On a Steam Deck, do all of this in Desktop Mode:** press the **Steam** button, choose **Power**, then
**Switch to Desktop**. To go back to Game Mode afterwards, double-click **Return to Gaming Mode** on the desktop.

## 1. Download

1. Open a web browser and go to the [Releases page](https://github.com/kbennett2000/world-league-football-mod/releases/latest).
2. Under **Assets**, click **wlf-mod-1.1.0-linux-x64.zip** (the version number may be higher). It saves to your **Downloads**
   folder.

## 2. Unzip

1. Open your **Downloads** folder in the file manager (on the Steam Deck it's called **Dolphin**).
2. Right-click the zip file and choose **Extract** › **Extract archive here** (the words may differ a little on other Linux
   desktops).
3. You get a folder called **wlf-mod**. Inside are **wlf-mod** (the program), **README.txt** and **LICENSE.txt**.

## 3. Close the game

Quit World League Football if it's running. The mod won't change anything while the game is open.

## 4. Run the program

Double-click **wlf-mod**. If the file manager asks whether to run it or open it, choose to **run** (or **execute**) it.

A small window opens with these choices: **Install the mod**, **Remove the mod**, **Check status**, **Open settings** and
**Quit**.

**If nothing happens:** right-click **wlf-mod**, choose **Properties**, open the **Permissions** tab, tick **Is executable**
(or "Allow executing file as program"), click **OK**, and double-click it again. If it still doesn't open, see the
[FAQ](faq.md#nothing-happens-when-i-double-click-the-program-linux).

## 5. Install

1. Choose **Install the mod**. The program finds the game in your Steam libraries by itself. (If it can't, it asks you to
   choose the game's folder. In Steam, right-click World League Football, then **Manage** › **Browse local files** shows you
   where that is.)
2. It asks you to confirm and shows where it will keep a backup of the game's original files. Confirm.
3. Wait about a minute while it works.
4. A message says **The mod is installed**. It also shows a line that ends with `%command%`. You need that line in the next
   step.

The mod is now in the game. Start the game from Steam as usual (in Game Mode too) and press **Ctrl+Shift+M** to open the mod
panel. On a Steam Deck without a keyboard, use the on-screen keyboard, or tap the small **WLF mod** button in the bottom-left
corner.

## 6. Set the launch option, so the mod comes back after game updates

When the game updates, Steam replaces the game files and the mod disappears. One setting in Steam makes the mod put itself
back each time you start the game. You only do this once.

**The line.** On a Steam Deck it is exactly this:

```
"/home/deck/.local/share/wlf-mod/wlf-mod" %command%
```

On other Linux PCs, `deck` is your own user name. If Steam is installed as a Flatpak, the line is different; use the one the
program showed you. The program also saves the line in a small text file called **steam-launch-option.txt**, in a hidden
folder: `.local/share/wlf-mod` inside your home folder. In Dolphin, press **Ctrl+H** to show hidden folders. (For Flatpak
Steam it's in `.var/app/com.valvesoftware.Steam/data/wlf-mod` instead.)

**Put it into Steam (Desktop Mode, or Steam on any Linux PC):**

1. Open **Steam** and go to your **Library**.
2. **Right-click World League Football** in the list of games.
3. Click **Properties…**. A window opens on the **General** page.
4. At the bottom is a box called **Launch Options**. Paste or type the line there. Check that the whole line is there,
   including the quote marks and `%command%` at the end.
5. Close the Properties window. Steam saves it straight away.

(In Game Mode on a Steam Deck you can do the same from the game's page: the **gear** icon › **Properties** › **General** ›
**Launch Options**. Typing it there is easier in Desktop Mode.)

That's it. From now on, each time you start the game from Steam, the mod checks the game first. Most of the time this takes
less than a second. After a game update it puts the mod back (about a minute), then starts the game. If anything ever goes
wrong, the game still starts, without the mod, and a notification tells you why. See [After game updates](game-updates.md).

[Home](../README.md) · [← Previous: Installing on Windows](install-windows.md) · [Next: Using the in-game panel →](panel.md)
