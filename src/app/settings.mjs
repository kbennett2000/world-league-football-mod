// The settings file (settings.json in the program's folder). Its values become the in-game panel's defaults when the mod is
// installed; the panel itself (Ctrl+Shift+M in the game) can change them at any time, and those changes win.
import fs from 'node:fs';
import { loadConfig, panelSource } from '../patcher.mjs';

const NOTES = {
  _about: 'Settings for the World League Football mod. Edit a value, save this file, then choose "Install the mod" in the mod\'s menu '
    + '(or just start the game, if you set up the Steam launch option) to put them into the game. Settings you change in the game\'s '
    + 'mod panel (Ctrl+Shift+M) apply at once and take priority over this file. Lines starting with "_" are notes.',
  _curseLastName: 'Last name that Curse and Team curse give players (1-40 characters, at least one letter).',
  _blessLastName: 'Last name that Bless and Team bless give players.',
  _blessAggression: 'Aggression set by Bless, Team bless and the pre-match bless: a whole number 1-99. High means harder tackling, more fouls and cards.',
  _curseAggression: 'Aggression set by Curse and Team curse: a whole number 1-99.',
  _includeReputation: 'true: Bless sets reputation to 100 and Curse to 0. false: reputation is left alone.',
  _cachingTarget: 'What Ca-ching sets your club\'s money to (1 to 2000000000).',
  _hotkey: 'Keys that open and close the mod panel in the game, like Ctrl+Shift+M.',
  _preMatchBless: 'true: before each of your matches, bless every player in your first-team squad (no renaming). false: off.',
  _logoPreview: 'true: when you point at a club\'s logo in the game, it is shown full size beside the mouse. false: off.',
  _inboxAfterMatch: 'true: after each of your matches, your inbox is marked read so Continue works straight away (letters that need your decision stay unread). false: off.',
  _runUpTheScore: 'Run up the score: "off", "low", "medium" or "high". In your matches your team plays with extra team spirit (see runUpStrength), so it scores more goals. Only that match; nothing is saved.',
  _weakenOpponent: 'Weaken the team I\'m playing: "off", "low", "medium" or "high". The club you play has lower team spirit in that match (see weakenStrength).',
  _curseOpponent: 'true: every player of the club you play plays that match with the curse\'s lowest stats (copies for the match; the real players are not changed or renamed). false: off.',
  _runUpStrength: 'How much Run up the score multiplies your team spirit at each strength (each from 1 to 20).',
  _weakenStrength: 'How much Weaken the team I\'m playing multiplies their team spirit at each strength (each from 0.05 to 1).',
  _stayYoung: 'true: every first-team player at your club older than stayYoungAge is set back to that age, on match days and when you switch it on. false: off.',
  _stayYoungAge: 'The age Stay young keeps your players at: a whole number 18-40.',
  _keepHappy: 'true: no player at your club stays unsettled, in a dispute or on a transfer request (the game\'s own Settle, on match days and when you switch it on), so his morale can reach 100 and he will talk about a new contract. false: off.',
  _scorebook: 'true (default): the mod keeps its own copy of every final score the career holds, in its own storage (never in the save), so past seasons can be looked up in the panel. It only reads the career. false: nothing more is copied.',
};

/** The defaults: the settings built into the panel's source. */
export function defaultSettings() {
  const m = panelSource().match(/\/\*WLF_MOD_CONFIG_START\*\/([\s\S]*?)\/\*WLF_MOD_CONFIG_END\*\//);
  return JSON.parse(m[1]);
}

/** Settings with a note before each value, as written to the file. */
export function settingsText(values) {
  const out = { _about: NOTES._about };
  for (const [k, v] of Object.entries(values)) { if (NOTES[`_${k}`]) out[`_${k}`] = NOTES[`_${k}`]; out[k] = v; }
  return JSON.stringify(out, null, 2) + '\n';
}

/** Creates the settings file with the defaults if there is none. Returns its path. */
export function ensureSettings(file) {
  if (!fs.existsSync(file)) { fs.mkdirSync(file.replace(/[\\/][^\\/]*$/, ''), { recursive: true }); fs.writeFileSync(file, settingsText(defaultSettings())); }
  return file;
}

/** The settings from the file, checked (throws a Refusal with a plain message when a value is wrong). */
export function readSettings(file) {
  ensureSettings(file);
  return loadConfig(file);
}
