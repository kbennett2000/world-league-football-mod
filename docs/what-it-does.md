# What the mod does

[Home](../README.md) · [Next: Installing on Windows →](install-windows.md)

The mod adds a few things to World League Football: a **match-day boost** and other small helpers that happen by themselves,
and a **mod panel** you open in the game.

## The match-day boost (automatic)

On every day your club has a match, the mod gets your squad ready:

- **Injuries healed.** Injured players are fit again.
- **Bans cleared.** Suspensions and the cards that lead to them are wiped.
- **Energy full.** Every player is fully rested.
- **Morale full.** Every player's morale goes to the highest it can be.

These are the same four jobs as the game's own editor buttons for a whole squad. The mod just presses them for you.

It happens as soon as the calendar reaches your match day, when you load a career on a match day, and again when the match is
set up. So your squad screen already looks fresh before you go into the match. Running it twice does no harm.

It never happens during a match, while the game is still working out results, or in a shared (multiplayer) career.

## Pre-match bless (automatic, on unless you turn it off)

Right after the boost, the mod **blesses** your first-team squad (bless is explained below). In short, every player's ratings
go to the top. Nobody is renamed by this.

- Only your first team is blessed, not your reserve or youth sides.
- Players you **cursed** yourself are left alone, so a curse isn't undone at the next match.
- Players who are already blessed are skipped.

You can turn it off in the panel or in the settings file (see [Settings](settings.md)).

## Inbox marked read after each match (automatic, on unless you turn it off)

After one of your matches, the game fills your inbox with new messages, and **Continue** won't move on until you have read
them. The mod now does that for you: as soon as the game has finished with the results, it marks your messages as read, the
same as clicking **Mark all read** in your inbox. So you can press **Continue** straight away.

- It only **marks messages read**. It never answers, accepts, turns down or deletes anything. Every message is still in your
  inbox to read whenever you like.
- **Messages that need your decision stay unread**, because the game won't let you continue without an answer anyway. These are:
  picking your starting eleven (and the tactics tour), confirming your squad registration (league or European) on the deadline
  day, confirming a player signing on signing day, deciding on a loan player's option to buy, and your final contract renewal
  offer. Answer those yourself as usual.
- It only happens right after **your own** matches, never at other times, and not in a shared (multiplayer) career.
- Messages that arrive a moment later from the same match are marked too.

You can turn it off in the panel or in the settings file (see [Settings](settings.md)).

## Full-size club logos (on unless you turn it off)

Club logos in the game are often shown very small, for example in tables and fixture lists. Point the mouse at any club's logo
and, after a moment, the mod shows it at its **full size** in a small window beside the mouse. Move the mouse away and it
disappears.

- It works on logos everywhere in the game, including ones that appear when you change screens.
- It never gets in the way: you can still click whatever is underneath, and it goes away when you click, press **Esc**, or the
  screen changes.
- If a logo is too big for the window, it is shrunk just enough to fit. Clubs without a picture get the game's own drawn badge,
  shown large and sharp.
- How big a logo can be depends on where it came from. A logo you add with the game's own editor is kept at up to 512 × 512
  pixels (the game shrinks bigger ones when you add them), so that is the most the mod can show. Logos that come with a data
  mod can be up to 2048 × 2048.

You can turn it off in the panel or in the settings file (see [Settings](settings.md)).

## Match day extras (off unless you turn them on)

Three extras for your own matches, switched on in the panel under **Match day extras**. They change only the match being played,
watched or instant, home or away, league or cup. Nothing is written into your career apart from the result, and other clubs'
matches are not touched.

- **Run up the score** (off, low, medium, high): your team plays with extra team spirit, so it scores more goals.
- **Weaken the team I'm playing** (off, low, medium, high): the club you play has lower team spirit in that match.
- **Curse the team I'm playing, for that match only** (on or off): every player of the club you play plays that match with the
  curse's lowest stats. The real players are not changed or renamed; after the match they are exactly as before, apart from what
  any match changes (tiredness, form, cards, injuries).

With all three on, expect scores like 30-0. The game's log gets one `[wlf-mod] match day extras` line per match saying what was
used. If a game update moves the code these need, they switch off on their own and the rest of the mod keeps working.

## Instant results with the extras (coming in the next version)

Not in the 1.1.0 download yet. The game's **Instant result** button, holiday and a touchline ban play your match with the game's
quick engine, which follows the two teams closely and hardly notices the match day extras. With any match day extra on, the
mod first measures your match with that quick engine and then sets the strengths so the score lands where the extras aim:
with all three on high, a win every time and 30 to 40 goals, against a weak club or one of the strongest, home or away, in
the league or the World League, with the other side close to nothing. Lower settings aim lower, each step adding goals, and
the curse alone adds some too. It takes about a quarter of a second. Sim the next matches plays its matches the same way.
With the extras off, instant results are exactly the game's own.

## Stick to my tactic all match (coming in the next version; off unless you turn it on)

Not in the 1.1.0 download yet. When you quick-sim, your assistant changes your tactic by himself as the match goes on: well ahead,
he turns all out attack into defending. With this switch on, your team keeps the tactic you picked from the first minute to the
last, extra time included, whatever the score, a red card or a substitution, in the quick sim, on the match screen and in instant
results. If you change it yourself during the match, your new choice is the one that sticks. Only your team; the other club still
changes its own.

## Sim the next matches (coming in the next version; only when you use it)

Not in the 1.1.0 download yet. Buttons in the panel play your next 1, 3, 5 or 10 matches, the rest of the season, or a number you
type, one after another as instant results. Between matches the calendar moves on the way **Continue** does, and everything the mod
does on a match day runs for each match, as when you play it yourself. The scores are listed in the panel's Result box. The run
stops with a plain reason whenever the game wants a decision from you, and **Stop** ends it after the match being played. With
**Make the decisions for me** on, it makes the decisions that hold up Continue for you, keeping your squad and your job, and stops on
anything else. It lists every decision it made. A batch of 10 takes about 3 minutes and a whole season about 20. Almost all of that is the game moving its calendar and working out the other matches, as when you press Continue yourself.

## Keep this club miserable (coming in the next version; only for the clubs you pick)

Not in the 1.1.0 download yet. Pick any club in the panel and switch **Keep this club miserable** on: every first-team player there
goes to the game's lowest morale and is unsettled, straight away, again each time the calendar stops moving (after Continue and
right after the season change) and on every match day of yours, new signings included,
until you switch it off. Nobody is put on a transfer request, so the club keeps its players. It is remembered per career, also after
restarting the game. Switching it off settles the players again with the game's own action. On your own club it wins over Keep
everyone happy and the match-day morale boost.

## Stay young (coming in the next version; off unless you turn it on)

Not in the 1.1.0 download yet. When it's on, any first-team player at your club who is older than the age you choose (25 to
start, 18 to 40) is set back to that age through the game's own editor. This happens once straight away when you switch it on, each
time the calendar stops moving (after Continue, on any day, and right after the season change), and on match days. Younger players are left alone. The game adds a year to every
player when a new season starts, so the mod sets them back right after the season change. Players kept young are
very unlikely to retire, and they don't lose ratings to old age. The game's log gets one `[wlf-mod] stay young` line naming who was
changed.

## Keep everyone happy (coming in the next version; off unless you turn it on)

Not in the 1.1.0 download yet. When it's on, no player at your club stays unsettled, in a dispute or on a transfer request. The
game holds such a player's morale at 49 or 59, and a player who wants to leave won't talk about a new contract. The mod ends it
with the game's own **Settle** editor action, followed by the morale step so morale reaches 100: each time the calendar stops
moving (after Continue, on any day, and right after the season change), on match days, and once straight away when you switch it on. After that he will talk about a new contract again. If you put a player on the transfer list
yourself, he stays listed. The game's log gets one `[wlf-mod] keep everyone happy` line naming who was settled.

## Scorebook (coming in the next version; on unless you turn it off)

Not in the 1.1.0 download yet. The game keeps every club's results for the current season only, and when the season changes it
keeps just your own club's. The mod keeps its own copy of every final score: date, competition, home and away club, the score,
and extra time or penalties if there were any. It copies them when you load a career, a moment after each day, and at the season
change. It only reads the career, so the career is never marked as edited, and the copy is kept in the mod's own storage, never in
your save. One season of a full world is about 1.3 MB. If you load an earlier save, the book follows that save and drops matches
that hadn't happened in it. It only goes back as far as what the career still held on the day you first used it.

## Bulk edit teams (coming in the next version; only when you use it)

Not in the 1.1.0 download yet. Save a spreadsheet of the clubs in a league, a country or the whole world, change their names,
badge letters, colours, stadiums, money, facilities, rivals and logos in LibreOffice or Excel, and load it back. You see a summary
first, confirm once, and the changes go through the game's own editor (so the career is marked as edited). **Undo last bulk
edit** puts them back. See [Bulk edit teams](bulk-edit.md).

## The mod panel (you choose)

Open it in the game with **Ctrl+Shift+M**, or click the small **WLF mod** button in the bottom-left corner of the screen. From
there you can:

- **Bless** a player: their rating, potential and every ability go to the maximum (99), along with their weak foot, form and
  reputation. Their last name changes to "bless" (you can type another name).
- **Curse** a player: the opposite. Everything goes to the minimum, and their last name changes to "curse".
- **Team bless** and **team curse**: the same for every first-team player of a club, any club.
- **Team injure**: give every first-team player of a club, any club (yours too), the same injury for the same time. You choose
  the injury and how many days, from the same list and within the same limits as the game's own editor (1 to 210 days). A player
  who is already injured gets the new injury instead of the old one, exactly as when you injure him again in the game's editor.
- **Ca-ching**: your club's money goes to €2,000,000,000, the most the game allows.

A few players can only have their rating changed, not their abilities. The game itself doesn't allow more for them, and the
panel tells you when this happens.

### What happens when a club's whole team is injured

The game always finds eleven players for a match. Before every match, if a club has fewer than eleven fit players (or no fit
goalkeeper), the game fills the gaps itself: first from the club's reserve team, then from its youth academy (players 16 or
older), and if that's still not enough, it creates new young players (17 or 18 years old). The match is always played. These
players **stay in the first team** afterwards, on the club's wages. For your own club, the game also sends you an inbox message
saying who was called up.

If you injure **your own** club, the mod's match-day boost heals everyone on your next match day, so the injury never makes anyone
miss a match. The panel reminds you of this before you confirm.

**To undo a team injury:** in the game's own **Editor**, open the **Club** tab, choose the club in the **Club** box at the top,
go to **Rivals & Squad**, and click **Heal everyone** under **Whole squad**. It works for any club.

**Aggression** is handled on its own. A blessed or cursed player gets the aggression from your settings (99 unless you change
it). High aggression means harder tackling, but also more fouls and cards.

## How it changes your career

Every change goes through the game's own editor, the same one the game gives you. So the game checks each change, works out
things like market value again, and saves it with your career.

The game marks a career as **edited** the first time anything changes it, and edited careers earn no achievements. This
includes the automatic match-day boost. Read [Your saves and safety](saves-and-safety.md) before you use the mod on a career you
care about.

[Home](../README.md) · [Next: Installing on Windows →](install-windows.md)
