# Installing on Windows

[Home](../README.md) · [← Previous: What the mod does](what-it-does.md) · [Next: Installing on Linux and Steam Deck →](install-linux.md)

For Windows 10 and Windows 11. You don't need to install anything else.

**Already have version 1.0.0?** You don't need to remove it. Do steps 1 to 4 with the new download, then click **Install the
mod**. It asks "Update the mod in the game from version 1.0.0 (or earlier) to version 1.1.0?". Click **OK** and wait about a
minute. Your settings, careers and launch option line stay as they are, so you can skip step 6.

## 1. Download

1. Go to the [Releases page](https://github.com/kbennett2000/world-league-football-mod/releases/latest).
2. Under **Assets**, click **wlf-mod-1.1.0-windows-x64.zip** (the version number may be higher). It saves to your Downloads
   folder.

## 2. Unzip

1. Open your **Downloads** folder.
2. Right-click the zip file and choose **Extract All…**, then click **Extract**.
3. A folder opens with a folder called **WLF Mod** in it. Inside are **wlf-mod.exe** (the program), **README.txt** and
   **LICENSE.txt**.

You can keep the folder anywhere. The program copies what it needs to your user folder when you install, so you can delete this
folder later.

## 3. Close the game

Quit World League Football if it's running. The mod won't change anything while the game is open.

## 4. Run the program

Double-click **wlf-mod.exe**.

**If a blue "Windows protected your PC" box appears:** this is Windows SmartScreen. It shows for programs that aren't signed
with a paid certificate, and this mod isn't. Click **More info**, then **Run anyway**. (More about this in the
[FAQ](faq.md#windows-says-windows-protected-your-pc-or-my-antivirus-complains).)

A small window opens with these buttons: **Install the mod**, **Remove the mod**, **Check status**, **Open settings** and
**Quit**.

## 5. Install

1. Click **Install the mod**. The program finds the game in your Steam libraries by itself. (If it can't, it asks you to choose
   the game's folder. In Steam, right-click World League Football, then **Manage** › **Browse local files** shows you where
   that is.)
2. It asks you to confirm and shows where it will keep a backup of the game's original files. Click **OK**.
3. Wait about a minute while it works. A small window says "Installing the mod…".
4. A message says **The mod is installed**. It also shows a line that starts with `"C:\Users\` and ends with `%command%`.
   You need that line in the next step.

The mod is now in the game. Start the game from Steam as usual and press **Ctrl+Shift+M** to open the mod panel.

## 6. Set the launch option, so the mod comes back after game updates

When the game updates, Steam replaces the game files and the mod disappears. One setting in Steam makes the mod put itself
back each time you start the game. You only do this once.

**Get the line.** The message from step 5 shows it. It's also saved in a small text file, so you can copy it easily:

1. Press the **Windows key + R**. A small **Run** box opens.
2. Type `%LOCALAPPDATA%\WLF Mod` and press **Enter**. A folder opens.
3. Double-click **steam-launch-option.txt**. It opens in Notepad.
4. Press **Ctrl+A**, then **Ctrl+C** to copy the line.

It looks like this, with your Windows user name in it:

```
"C:\Users\YourName\AppData\Local\WLF Mod\wlf-mod.exe" %command%
```

**Put it into Steam:**

1. Open **Steam** and go to your **Library**.
2. In the list of games on the left, **right-click World League Football**.
3. Click **Properties…**. A window opens on the **General** page.
4. At the bottom is a box called **Launch Options**. Click in it and press **Ctrl+V** to paste the line. Check that the whole
   line is there, including the quote marks and `%command%` at the end.
5. Close the Properties window. Steam saves it straight away.

That's it. From now on, each time you start the game from Steam, the mod checks the game first. Most of the time this takes
less than a second. After a game update it puts the mod back (about a minute), then starts the game. If anything ever goes
wrong, the game still starts, without the mod, and a notification tells you why. See [After game updates](game-updates.md).

[Home](../README.md) · [← Previous: What the mod does](what-it-does.md) · [Next: Installing on Linux and Steam Deck →](install-linux.md)
