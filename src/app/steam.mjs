// Finding World League Football (Steam app 5484940) without asking the player.
//
// Windows: Steam's folder from the registry (HKCU SteamPath, HKLM InstallPath), plus the default "Program Files (x86)\Steam".
// Linux:   ~/.steam/steam, ~/.steam/root, ~/.local/share/Steam, Flatpak Steam (~/.var/app/com.valvesoftware.Steam/...) and Snap.
// In each Steam folder, steamapps/libraryfolders.vdf lists every library; the game is in the library that has
// steamapps/appmanifest_5484940.acf, in steamapps/common/<installdir>. Every candidate must contain the game's exe and
// resources/app.asar before it is used.
//
// Everything that touches the system (files, registry) is passed in, so tests can run fake Steam layouts for either OS.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const APP_ID = '5484940';
export const EXE_NAME = 'World League Football.exe';
export const FLATPAK_ID = 'com.valvesoftware.Steam';

/** Valve's KeyValues text format: "key" "value" and "key" { ... }; // comments; \\ \" \n \t escapes. Keys are lower-cased. */
export function parseVdf(text) {
  let i = 0;
  const n = text.length;
  const skip = () => {
    for (;;) {
      while (i < n && /\s/.test(text[i])) i++;
      if (text[i] === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
      return;
    }
  };
  const token = () => {
    skip();
    if (i >= n) return null;
    const c = text[i];
    if (c === '{' || c === '}') { i++; return { brace: c }; }
    if (c === '"') {
      let s = '';
      i++;
      while (i < n && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < n) { const e = text[i + 1]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e; i += 2; } else s += text[i++];
      }
      i++;
      return { str: s };
    }
    let s = '';
    while (i < n && !/[\s{}"]/.test(text[i])) s += text[i++];
    return { str: s };
  };
  const block = () => {
    const obj = {};
    for (;;) {
      const k = token();
      if (!k || k.brace === '}') return obj;
      if (k.brace) continue;
      const v = token();
      if (!v) return obj;
      if (v.brace === '{') obj[k.str.toLowerCase()] = block();
      else if (!v.brace) obj[k.str.toLowerCase()] = v.str;
    }
  };
  return block();
}

/** The real system, as detection needs it. */
export function realSystem() {
  return {
    platform: process.platform,
    env: process.env,
    home: os.homedir(),
    exists: p => { try { fs.accessSync(p); return true; } catch { return false; } },
    read: p => fs.readFileSync(p, 'utf8'),
    realpath: p => { try { return fs.realpathSync(p); } catch { return p; } },
    regQuery: (key, value) => {
      try {
        const out = execFileSync('reg', ['query', key, '/v', value], { encoding: 'utf8', windowsHide: true, timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] });
        const m = out.match(new RegExp(`${value}\\s+REG_\\w+\\s+(.+)`, 'i'));
        return m ? m[1].trim() : null;
      } catch { return null; }
    },
  };
}

/** Steam folders to look in, most likely first: [{ dir, kind: 'windows' | 'native' | 'flatpak' | 'snap' }]. */
export function steamRoots(sys) {
  const P = sys.platform === 'win32' ? path.win32 : path.posix;
  const out = [];
  const add = (dir, kind) => { if (dir) out.push({ dir: P.normalize(dir.replace(/\//g, P.sep)), kind }); };
  if (sys.platform === 'win32') {
    add(sys.regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath'), 'windows');
    add(sys.regQuery('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'), 'windows');
    add(sys.regQuery('HKLM\\SOFTWARE\\Valve\\Steam', 'InstallPath'), 'windows');
    for (const pf of [sys.env['ProgramFiles(x86)'], sys.env.ProgramFiles, 'C:\\Program Files (x86)', 'C:\\Program Files']) if (pf) add(P.join(pf, 'Steam'), 'windows');
  } else {
    const h = sys.home;
    add(P.join(h, '.steam', 'steam'), 'native');
    add(P.join(h, '.steam', 'root'), 'native');
    add(P.join(sys.env.XDG_DATA_HOME || P.join(h, '.local', 'share'), 'Steam'), 'native');
    add(P.join(h, '.local', 'share', 'Steam'), 'native');
    add(P.join(h, '.var', 'app', FLATPAK_ID, '.local', 'share', 'Steam'), 'flatpak');
    add(P.join(h, '.var', 'app', FLATPAK_ID, 'data', 'Steam'), 'flatpak');
    add(P.join(h, 'snap', 'steam', 'common', '.local', 'share', 'Steam'), 'snap');
  }
  return out;
}

/** Library folders of one Steam folder (itself first), from libraryfolders.vdf (both the steamapps and config copies). */
export function libraries(sys, root) {
  const P = sys.platform === 'win32' ? path.win32 : path.posix;
  const libs = [root];
  for (const f of [P.join(root, 'steamapps', 'libraryfolders.vdf'), P.join(root, 'config', 'libraryfolders.vdf')]) {
    if (!sys.exists(f)) continue;
    let data;
    try { data = parseVdf(sys.read(f)); } catch { continue; }
    const top = data.libraryfolders ?? data;
    for (const [k, v] of Object.entries(top)) {
      if (!/^\d+$/.test(k)) continue;
      const p = typeof v === 'string' ? v : v && typeof v.path === 'string' ? v.path : null;
      if (p) libs.push(P.normalize(sys.platform === 'win32' ? p.replace(/\//g, '\\') : p));
    }
  }
  return libs;
}

/** Whether a folder holds the game (the exe and its archive). */
export function isGameFolder(sys, dir) {
  const P = sys.platform === 'win32' ? path.win32 : path.posix;
  return !!dir && sys.exists(P.join(dir, EXE_NAME)) && sys.exists(P.join(dir, 'resources', 'app.asar'));
}

/**
 * Every install of the game found, most likely first: [{ dir, steamRoot, kind, library }]. A library reached from several Steam
 * folders (for example ~/.steam/steam is a link to ~/.local/share/Steam) is listed once.
 */
export function findGames(sys = realSystem()) {
  const P = sys.platform === 'win32' ? path.win32 : path.posix;
  const found = [];
  const seenLib = new Set(), seenGame = new Set();
  const key = p => (sys.platform === 'win32' ? sys.realpath(p).toLowerCase() : sys.realpath(p));
  for (const r of steamRoots(sys)) {
    if (!sys.exists(r.dir)) continue;
    for (const lib of libraries(sys, r.dir)) {
      const lk = key(lib);
      if (seenLib.has(lk)) continue;
      seenLib.add(lk);
      const steamapps = P.join(lib, 'steamapps');
      const manifest = P.join(steamapps, `appmanifest_${APP_ID}.acf`);
      let installdir = 'World League Football';
      if (sys.exists(manifest)) {
        try { const m = parseVdf(sys.read(manifest)); installdir = (m.appstate && m.appstate.installdir) || installdir; } catch { /* keep the default */ }
      }
      const dir = P.join(steamapps, 'common', installdir);
      if (!isGameFolder(sys, dir)) continue;
      const gk = key(dir);
      if (seenGame.has(gk)) continue;
      seenGame.add(gk);
      found.push({ dir: sys.platform === 'win32' ? dir : sys.realpath(dir), steamRoot: r.dir, kind: r.kind, library: lib, hasManifest: sys.exists(manifest) });
    }
  }
  // Prefer installs Steam has a manifest for (a stale copy left in a library has none).
  return found.sort((a, b) => Number(b.hasManifest) - Number(a.hasManifest));
}

/** The game folder in a Steam game command (%command%): the folder of the argument that names the game's exe. */
export function gameFolderFromCommand(args, platform = process.platform) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const exe = [...args].reverse().find(a => typeof a === 'string' && P.basename(a).toLowerCase() === EXE_NAME.toLowerCase());
  return exe ? P.dirname(exe) : null;
}
