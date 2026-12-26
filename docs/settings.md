# Settings

[Home](../README.md) · [← Previous: Using the in-game panel](panel.md) · [Next: After game updates →](game-updates.md)

The mod works fine without changing anything. If you want it to behave differently, there are two places to change settings:
the **panel in the game**, and the **settings file**.

## The settings

| Setting | Starts as | What it does | Change it in |
|---|---|---|---|
| Curse last name | `curse` | The last name a cursed player gets. 1 to 40 characters, with at least one letter. | Panel or file |
| Bless last name | `bless` | The last name a blessed player gets. Same rules. | Panel or file |
| Bless aggression | `99` | The aggression a blessed player gets, from 1 to 99. Also used by the pre-match bless. | Panel or file |
| Curse aggression | `99` | The aggression a cursed player gets, from 1 to 99. | Panel or file |
| Bless my squad before each match | on | The pre-match bless: your first team is blessed before each of your matches (no renaming). | Panel or file |
| Show club logos full size on mouse over | on | Point at a club's logo and it is shown full size beside the mouse. | Panel or file |
| Mark my inbox read after each match | on | After each of your matches, your messages are marked read so **Continue** works straight away. Messages that need your decision stay unread. | Panel or file |
| Run up the score | off | Off, low, medium or high: extra team spirit for your team in your matches, so it scores more goals. | Panel or file |
| Weaken the team I'm playing | off | Off, low, medium or high: lower team spirit for the club you play, in that match only. | Panel or file |
| Curse the team I'm playing, for that match only | off | The club you play plays that match with the curse's lowest stats. Its real players are not changed. | Panel or file |
| How strong each step is | low 1.5, medium 2.5, high 4 (run up); low 0.8, medium 0.6, high 0.4 (weaken) | What each step multiplies team spirit by: `"runUpStrength"` (1 to 20) and `"weakenStrength"` (0.05 to 1). | File only |
| Stay young (next version) | off, age 25 | Players at your club older than the age (18 to 40) are set back to it each time the calendar stops moving and on match days. `"stayYoung"` and `"stayYoungAge"` in the file. | Panel or file |
| Scorebook (next version) | on | Keeps the mod's own copy of every result so past seasons can be looked up in the panel. It only reads the career. `"scorebook"` in the file. | Panel or file |
| Keep everyone happy (next version) | off | No player at your club stays unsettled, in a dispute or on a transfer request. `"keepHappy"` in the file. | Panel or file |
| Stick to my tactic all match (next version) | off | Your team keeps the tactic you picked for the whole match, whatever the score; only a change you make yourself replaces it. `"stickToTactic"` in the file. | Panel or file |
| Make the decisions for me (next version) | off | When the panel's **Sim the next matches** runs, the decisions that hold up Continue are made for you (team, registration, your own contract, a signing you agreed, offers for your players turned down); off, it stops at every decision. `"simDecisions"` in the file. | Panel or file |
| Keep this club miserable (next version) | none | Chosen club by club in the panel's club box and remembered per career, not in the settings file. | Panel only |
| Include reputation | on | On: bless sets reputation to 100 and curse sets it to 0. Off: reputation is left as it is. | File only |
| Ca-ching amount | €2,000,000,000 | What Ca-ching sets your club's money to. 2,000,000,000 is the most the game allows. | File only |
| Panel hotkey | `Ctrl+Shift+M` | The keys that open and close the panel. | File only |

**About aggression:** high aggression means a player tackles harder, but also commits more fouls and gets more cards. Low
aggression means fewer cards but softer tackling. 99 is the top, 1 the bottom.

## Changing settings in the game

Open the panel (**Ctrl+Shift+M**) and scroll to **Settings** at the bottom.

- To change a last name or an aggression: click in its box, type the new value, then press **Enter** or click somewhere else.
  "Saved." appears when it worked. If the value isn't allowed, a short note says why, and nothing changes.
- To turn the pre-match bless on or off: tick or untick **Bless my squad before each match**.
- To turn the full-size logos on or off: tick or untick **Show club logos full size on mouse over**. This works straight away,
  even while you're pointing at a logo.
- To turn the inbox marking on or off: tick or untick **Mark my inbox read after each match**.
- To switch the match day extras on or off: under **Match day extras**, click **Off**, **Low**, **Medium** or **High** for
  **Run up the score** and **Weaken the team I'm playing**, and **Off** or **On** for the curse. They start off, and work from your
  next match.
- **Reset to defaults** throws away what you changed in the panel and goes back to the values in the settings file.

Changes in the panel work straight away and are remembered when you restart the game. **Once you change any setting in the
panel, the panel's ten settings win over the settings file**, even ones you didn't touch. To make the settings file count again,
click **Reset to defaults**.

## Changing settings in the settings file

The settings file holds all fifteen settings, each with a short note above it explaining what it does.

1. Close the game.
2. Run the mod program and choose **Open settings**. The file opens in your text editor (Notepad on Windows).
3. Change the value after the colon, and keep the quote marks around text. For example, to make cursed players be called
   "Bench":

   ```
   "curseLastName": "Bench",
   ```

   To turn the pre-match bless off, change `true` to `false`:

   ```
   "preMatchBless": false,
   ```

   The full-size logos are `"logoPreview"` and the inbox marking is `"inboxAfterMatch"`, turned off the same way.

   The match day extras are `"runUpTheScore"` and `"weakenOpponent"` (`"off"`, `"low"`, `"medium"` or `"high"`, with the quote
   marks) and `"curseOpponent"` (`true` or `false`). To make the steps stronger or gentler, change the numbers in
   `"runUpStrength"` and `"weakenStrength"`, for example:

   ```
   "runUpStrength": { "low": 1.5, "medium": 2.5, "high": 4 },
   ```

   If your settings file was made by an older version of the mod (1.0.0 for example), some of these lines aren't in it yet.
   That's fine: the logos and the inbox marking start on, the match day extras start off, and the strengths are the ones in the
   table above. Add a line yourself only if you want something different.

4. Save the file and close the editor.
5. Put the new settings into the game:
   - If you set up the Steam launch option, just start the game from Steam. The mod notices the change and puts the new
     settings in first (about a minute, once).
   - Otherwise, run the mod program again and choose **Install the mod**.

If the file has a mistake (a missing comma or quote mark, or a value that isn't allowed), the program tells you what's wrong and
changes nothing. To start over, delete the file: the program makes a new one with the starting values next time.

**Where the file is:**
- Windows: `%LOCALAPPDATA%\WLF Mod\settings.json` (press **Windows key + R**, type `%LOCALAPPDATA%\WLF Mod`, press **Enter**)
- Linux and Steam Deck: `.local/share/wlf-mod/settings.json` in your home folder (a hidden folder; in Dolphin press **Ctrl+H**)

[Home](../README.md) · [← Previous: Using the in-game panel](panel.md) · [Next: After game updates →](game-updates.md)
