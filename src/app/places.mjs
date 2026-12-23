// Where the program keeps its own files: one folder per user, outside the game folder.
//   Windows: %LOCALAPPDATA%\WLF Mod\        Linux: ~/.local/share/wlf-mod/ ($XDG_DATA_HOME/wlf-mod)
// Inside it: backups/ (the game's original files, one folder per game build), settings.json, wlf-mod.log, state.json (a game
// folder the player picked by hand), work/ (temporary, removed after each install), steam-launch-option.txt (the line to paste into
// Steam) and the copy of this program that Steam's launch option points at.
//
// Flatpak Steam runs launch options inside its sandbox, which sees only its own data folder, so for a Flatpak Steam the program
// copy goes to ~/.var/app/com.valvesoftware.Steam/data/wlf-mod/ (inside the sandbox that is $XDG_DATA_HOME/wlf-mod, so the
// launch wrapper finds its settings and backups there).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FLATPAK_ID } from './steam.mjs';

export const PROGRAM_NAME = { win32: 'wlf-mod.exe', linux: 'wlf-mod' };

export function insideFlatpak(env = process.env) {
  return !!env.FLATPAK_ID || (process.platform === 'linux' && fs.existsSync('/.flatpak-info'));
}

export function places({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  let data;
  if (env.WLF_MOD_HOME) data = env.WLF_MOD_HOME;
  else if (platform === 'win32') data = P.join(env.LOCALAPPDATA || P.join(env.USERPROFILE || home, 'AppData', 'Local'), 'WLF Mod');
  else data = P.join(env.XDG_DATA_HOME || P.join(home, '.local', 'share'), 'wlf-mod');
  const flatpakData = P.join(home, '.var', 'app', FLATPAK_ID, 'data', 'wlf-mod');
  const hostData = P.join(home, '.local', 'share', 'wlf-mod');
  return {
    data,
    backups: P.join(data, 'backups'),
    settings: P.join(data, 'settings.json'),
    log: P.join(data, 'wlf-mod.log'),
    state: P.join(data, 'state.json'),
    work: P.join(data, 'work'),
    lock: P.join(data, 'busy.lock'),
    launchFile: P.join(data, 'steam-launch-option.txt'),
    /** Other places a backup of ours may be (read, and copied into `backups` before use). */
    otherBackups: platform === 'win32' || env.WLF_MOD_HOME ? [] : [P.join(flatpakData, 'backups'), P.join(hostData, 'backups')].filter(d => d !== P.join(data, 'backups')),
    /** Where the copy of this program for Steam's launch option goes, for a Steam of this kind. */
    programCopy: kind => (platform === 'win32' ? P.join(data, PROGRAM_NAME.win32)
      : kind === 'flatpak' && !env.WLF_MOD_HOME ? P.join(flatpakData, PROGRAM_NAME.linux) : P.join(data, PROGRAM_NAME.linux)),
  };
}

/**
 * Backups made by earlier versions of this mod (a ./backup folder in a source checkout): next to this program, one or two folders
 * up, and in the current folder. Only those that exist.
 */
export function legacyBackupRoots({ exeDir, cwd = process.cwd() }) {
  const c = [path.join(cwd, 'backup'), path.join(exeDir, 'backup'), path.join(exeDir, '..', 'backup'), path.join(exeDir, '..', '..', 'backup')];
  const seen = new Set();
  return c.map(d => path.resolve(d)).filter(d => { if (seen.has(d)) return false; seen.add(d); try { return fs.statSync(d).isDirectory(); } catch { return false; } });
}

/** The list of backup folders: ours first (new backups go there), then the others that exist. */
export function backupRoots(pl, legacy) {
  const seen = new Set();
  return [pl.backups, ...pl.otherBackups.filter(d => fs.existsSync(d)), ...legacy].filter(d => { const k = path.resolve(d); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** Appends one line to the log (the folder is created; past 1 MB the old part moves to wlf-mod.log.old). Never throws. */
export function logLine(pl, text) {
  try {
    fs.mkdirSync(pl.data, { recursive: true });
    try { if (fs.statSync(pl.log).size > 1 << 20) fs.renameSync(pl.log, `${pl.log}.old`); } catch { /* no log yet */ }
    fs.appendFileSync(pl.log, `${new Date().toISOString()} [${process.pid}] ${text}\n`);
  } catch { /* logging must never break anything */ }
}

export function readState(pl) { try { return JSON.parse(fs.readFileSync(pl.state, 'utf8')); } catch { return {}; } }
export function writeState(pl, patch) {
  try { fs.mkdirSync(pl.data, { recursive: true }); fs.writeFileSync(pl.state, JSON.stringify({ ...readState(pl), ...patch }, null, 2) + '\n'); } catch { /* best effort */ }
}
