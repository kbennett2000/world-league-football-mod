# Bulk edit teams

**Coming in the next version.** The 1.1.0 download doesn't have this yet.

Rename lots of clubs at once in your current career, and change their badge letters, colours, stadiums, money and other
details, and give them new logos. You do it in a spreadsheet instead of club by club in the game's editor.

## In short

1. In the mod's panel, open **Bulk edit teams**, pick a league or a country (or keep **All clubs**), and press
   **Save sheet**.
2. Open the sheet in LibreOffice Calc or Excel. Change what you want and leave everything else as it is.
3. For logos, put the sheet and your logo pictures in one ZIP file.
4. Press **Load edited sheet** and choose the sheet, or the ZIP.
5. Read the summary and confirm. The changes are made straight away.
6. Changed your mind? **Undo last bulk edit** puts those clubs back the way they were.

## 1. Save the sheet

In the **Bulk edit teams** section, type at least two letters of a league or country name and click one from the list.
The section then shows how many clubs it holds. Click **All clubs** to go back to every club in the world.

Press **Save sheet**. The game's own save window opens, with a name like `wlf-clubs-all.csv`. Save it wherever you like,
for example in a new folder called `club edits`.

## 2. Edit it

The sheet has one row per club:

| Column | What to put there |
| --- | --- |
| Club id | **Don't change this.** It's how the mod finds the club, even after you've renamed it. |
| Current name | For your reference only. Changing it does nothing. |
| Name | The new name, 2 to 50 letters. |
| Short name (badge letters) | 2 to 4 letters or numbers, no spaces, with at least one letter. |
| Primary colour, Secondary colour | A colour code like `#1E5AA8`. |
| City | Up to 60 letters. Leave it empty if the club has no city. |
| Stadium | 2 to 60 letters. |
| Stadium capacity | 1,000 to 105,000. Can't change while the stadium is being built or expanded. |
| Reputation | 1 to 100. |
| Fan passion | 15 to 99. |
| Ultras | 0 to 5. |
| Money | The club's money, 0 to 2,000,000,000. |
| Owner money a year | 0 to 2,000,000,000. |
| Training, Coaching, Medical, Scouting, Academy | Facility level, 1 to 5. |
| Rivals (club ids) | Up to 6 club ids, separated by spaces. |
| Logo file | The file name of the club's new logo picture, for example `northgate.png`. |

Only the cells you change are sent to the game. A row you haven't touched is left alone. Numbers such as `1,000,000`,
`1 000 000` or `1E+06` all work, so it doesn't matter how your spreadsheet shows them.

When you save, keep the **CSV** format. LibreOffice and Excel both ask, so choose "Keep current format" or "Yes".

### Example

| Club id | Current name | Name | Short name (badge letters) | … | Logo file |
| --- | --- | --- | --- | --- | --- |
| c_eng_041 | Millbrook Town | Northgate Rovers | NGR | … | northgate.png |
| c_eng_042 | Oak Vale | Oak Vale | OAK | … | oakvale.webp |
| c_eng_043 | Harbour City | Harbour City | HBC | … | |

The first club gets a new name, new badge letters and a logo. The second keeps its name and gets a logo. The third is
left alone.

## 3. Add logo pictures

Any PNG, JPEG or WebP picture of any size works. The mod shrinks it to what the game accepts (512 × 512, at most 200 KB)
the same way the game's own editor does, and keeps transparent edges.

The game's open window picks only one file, so put the sheet and the pictures together in **one ZIP file**:

- **Windows:** select the sheet and the pictures, right-click, then **Send to → Compressed (zipped) folder**.
- **Linux / Steam Deck:** select them, right-click, then **Compress…** and choose `.zip`.

The names in the **Logo file** column must match the picture file names (capital letters don't matter). Keep only one
`.csv` file in the ZIP.

If you aren't changing any logos, you don't need a ZIP. Just load the `.csv`.

## 4. Load and confirm

Press **Load edited sheet** and choose the `.csv` or the `.zip`. Nothing changes yet. The panel first shows a summary:

```
18 clubs will change:
  Northgate Rovers: name, short name, logo
  Oak Vale: logo
  ...
6 rows left as they are.
2 rows can't be used and will be skipped:
  Row 22 (c_eng_062), Kestrel Bay Wanderers: name too long (60 letters; 2-50).
  Row 26 (c_made_up): unknown club.
```

Rows that can't be used are skipped, and the summary says why. For example: an unknown club id, a name that's too long,
a picture missing from the ZIP, or the same club in two rows. Everything else still goes through. Press **Yes** to make
the changes. They go through the game's own editor, exactly as if you'd made them one by one.

## 5. Undo

**Undo last bulk edit** puts back the names, details and logos of every club the last bulk edit changed. It only
appears in the career that was edited. It undoes the most recent bulk edit only, and only once.

## Good to know

- **Not during a match.** Load and undo wait until the match is over.
- **Edited careers.** Like every change made with the game's editor, a bulk edit marks the career as "edited", and edited
  careers earn no achievements. See [Your saves and safety](saves-and-safety.md).
- **Old records keep old names.** Past seasons' tables, old inbox messages and players' career histories were written
  down with the name the club had at the time. Fixtures, rivals and trophies follow the club itself, so they show the new
  name.
- **Save the game afterwards** as you normally would. The changes are part of your career once it's saved.
