// What the menu does: find the game, install, remove, check status, open settings. Messages are for players, in plain English;
// the technical detail goes to the log.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import * as P from '../patcher.mjs';
import { findGames, isGameFolder, realSystem, EXE_NAME, FLATPAK_ID } from './steam.mjs';
import { places, legacyBackupRoots, backupRoots, logLine, readState, writeState } from './places.mjs';
import { ensureSettings, readSettings } from './settings.mjs';
import { helperEnv } from './notify.mjs';

const require = createRequire(import.meta.url);
/** Running as the standalone program (a Node single executable), not from source. */
export function isStandalone() { try { return require('node:sea').isSea(); } catch { return false; } }

/** Everything the actions need: where our files are, which backups we can use, how to start this program again. */
export function context(env = process.env) {
  const pl = places({ env });
  const standalone = isStandalone();
  const exeDir = path.dirname(standalone ? process.execPath : path.resolve(process.argv[1] || '.'));
  const legacy = standalone ? legacyBackupRoots({ exeDir }) : legacyBackupRoots({ exeDir: path.join(P.PROJECT, 'tools') });
  const ctx = { pl, standalone, legacy, env };
  ctx.roots = () => backupRoots(pl, legacy);
  /** How to run this program again: [command, ...args before ours]. */
  ctx.self = standalone ? [process.execPath] : [process.execPath, path.join(P.PROJECT, 'src', 'app', 'main.mjs')];
  ctx.log = text => logLine(pl, text);
  return ctx;
}

export const TITLE = 'World League Football mod';

/** A plain-English sentence for a refusal or error (the full text goes to the log). */
export function plain(e) {
  const m = String(e && e.message ? e.message : e);
  if (/appears to be running/.test(m)) return 'World League Football is running. Close the game, then try again. Nothing was changed.';
  if (/cannot list running programs|cannot read \/proc/.test(m)) return 'The mod couldn\'t check whether the game is running, so it changed nothing to be safe.';
  if (/not what the mod expects|must occur exactly once|exactly one script|expected exactly|editor screen|fuses changed/.test(m)) {
    return 'This version of the game has changed in a way the mod doesn\'t recognise yet, so nothing was changed. The game still works without the mod. '
      + 'Look for an updated version of the mod.';
  }
  if (/does not match the exe|do not match|INCONSISTENT|not an original install|exe hash/.test(m)) {
    return 'The game\'s files don\'t match each other (a Steam update may be unfinished). In Steam: right-click World League Football > Properties > '
      + 'Installed Files > Verify integrity of game files. Then try again.';
  }
  if (/^config/.test(m)) return `The settings file has a mistake: ${m.replace(/^config[^:]*:\s*/, '')}. Choose "Open settings" to fix it, or delete the file to go back to the defaults.`;
  if (/match no backup|no original to back up|already contains the mod/.test(m)) {
    return 'The mod is in the game, but there is no backup of this game version\'s original files here, so it can\'t be removed by this program. '
      + 'To get the original files back: in Steam, right-click World League Football > Properties > Installed Files > Verify integrity of game files.';
  }
  if (/backup .* is damaged/.test(m)) return 'The backup of the game\'s original files is damaged, so the mod couldn\'t be installed or updated. Nothing was changed, and the game starts as before. To start fresh: in Steam, right-click World League Football > Properties > Installed Files > Verify integrity of game files, then install the mod again.';
  if (/ENOSPC/.test(m)) return 'There isn\'t enough free disk space. The mod needs about three times the size of the game\'s app.asar file free. Nothing was changed.';
  if (/EACCES|EPERM|EBUSY/.test(m)) return 'The program wasn\'t allowed to change the game\'s files. Close the game and Steam\'s file checks, then try again.';
  if (/time limit|took longer than|had to be stopped after/.test(m)) return 'The mod ran out of time while checking the game (a slow disk, or a very big update), so the game didn\'t wait for it. Nothing was changed. It tries again the next time you start the game.';
  if (/another copy of the mod program/.test(m)) return m;
  if (/game file not found/.test(m)) return 'The game\'s files weren\'t found in that folder. Check that World League Football is installed.';
  return `Something went wrong: ${m.split('\n')[0]}`;
}

// ---------------------------------------------------------------------------------------------------------------------------
// One job at a time (the menu and a game start never change the game files together)

export async function withLock(ctx, fn, waitMs = 120000) {
  fs.mkdirSync(ctx.pl.data, { recursive: true });
  const start = Date.now();
  for (;;) {
    try {
      const fd = fs.openSync(ctx.pl.lock, 'wx');
      fs.writeSync(fd, String(process.pid)); fs.closeSync(fd);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let pid = 0;
      try { pid = Number(fs.readFileSync(ctx.pl.lock, 'utf8')); } catch { /* being written */ }
      let alive = false;
      if (pid > 0) { try { process.kill(pid, 0); alive = true; } catch (err) { alive = err.code === 'EPERM'; } }
      if (!alive) { try { fs.rmSync(ctx.pl.lock); } catch { /* someone else took it */ } continue; }
      if (Date.now() - start > waitMs) throw new P.Refusal('another copy of the mod program is busy changing the game files. Try again in a minute.');
      await new Promise(r => setTimeout(r, 500));
    }
  }
  try { return await fn(); } finally { try { if (Number(fs.readFileSync(ctx.pl.lock, 'utf8')) === process.pid) fs.rmSync(ctx.pl.lock); } catch { /* gone */ } }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Finding the game

/** A folder the player picked: the game folder itself, or one that has it inside (steamapps/common, a library, ...). */
export function resolvePicked(dir) {
  const sys = realSystem();
  for (const d of [dir, path.join(dir, 'World League Football'), path.join(dir, 'common', 'World League Football'), path.join(dir, 'steamapps', 'common', 'World League Football')]) {
    if (isGameFolder(sys, d)) return d;
  }
  if (path.basename(dir).toLowerCase() === EXE_NAME.toLowerCase() && isGameFolder(sys, path.dirname(dir))) return path.dirname(dir);
  return null;
}

/** The kind of Steam a game folder belongs to, for where the launch-option program goes. */
const kindOf = dir => (dir.includes(`${path.sep}.var${path.sep}app${path.sep}${FLATPAK_ID}${path.sep}`) ? 'flatpak' : process.platform === 'win32' ? 'windows' : 'native');

/** The game: WLF_MOD_GAME_DIR, a folder picked before, Steam's libraries, else ask (when `ui` can). Returns { dir, kind } or null. */
export async function findGame(ctx, ui, { ask = true } = {}) {
  const sys = realSystem();
  if (ctx.env.WLF_MOD_GAME_DIR) return isGameFolder(sys, ctx.env.WLF_MOD_GAME_DIR) ? { dir: ctx.env.WLF_MOD_GAME_DIR, kind: kindOf(ctx.env.WLF_MOD_GAME_DIR) } : null;
  const found = findGames(sys);
  if (found.length) { ctx.log(`game found by Steam's library list: ${found[0].dir} (${found[0].kind}${found.length > 1 ? `; ${found.length} installs found` : ''})`); return { dir: found[0].dir, kind: found[0].kind }; }
  const picked = readState(ctx.pl).gameDir;
  if (picked && isGameFolder(sys, picked)) return { dir: picked, kind: kindOf(picked) };
  if (!ask || !ui || ui.kind === 'plain') return null;
  await ui.info(TITLE, 'World League Football wasn\'t found in your Steam libraries. Please choose the game\'s folder: the one that contains "World League Football.exe" '
    + '(in Steam: right-click the game > Manage > Browse local files shows it).');
  for (;;) {
    const dir = await ui.pickFolder('Choose the World League Football folder');
    if (!dir) return null;
    const ok = resolvePicked(dir);
    if (ok) { writeState(ctx.pl, { gameDir: ok }); return { dir: ok, kind: kindOf(ok) }; }
    if (!await ui.confirm(TITLE, `That folder doesn't contain World League Football (no "${EXE_NAME}" with a "resources" folder beside it). Choose another folder?`)) return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// The program copy that Steam's launch option points at

/**
 * Puts this program where the launch option expects it and returns the line to paste into Steam. The line is also saved in
 * steam-launch-option.txt beside the settings, so players can copy it from a text file instead of a message box.
 */
export function launchOption(ctx, kind) {
  const line = programLine(ctx, kind);
  try {
    fs.mkdirSync(ctx.pl.data, { recursive: true });
    fs.writeFileSync(ctx.pl.launchFile, `${line}${process.platform === 'win32' ? '\r\n' : '\n'}`);
  } catch (e) { ctx.log(`could not save ${ctx.pl.launchFile}: ${e.message}`); }
  return line;
}
/** The version note kept beside the launch-option program copy: {version, code}, or null (none: a copy made by 1.0.0, or no copy). */
export function copyBuild(dest) {
  try { const b = JSON.parse(fs.readFileSync(`${dest}.version.json`, 'utf8')); return typeof b.version === 'string' && typeof b.code === 'string' ? b : null; } catch { return null; }
}
function programLine(ctx, kind) {
  if (!ctx.standalone) return `"${ctx.self[0]}" "${ctx.self[1]}" %command%`;
  const dest = ctx.pl.programCopy(kind);
  let here = process.execPath;
  try { here = fs.realpathSync(here); } catch { /* keep */ }
  if (path.resolve(here) !== path.resolve(dest)) {
    // A newly downloaded program replaces an older (or different) copy; an older program never replaces a newer copy.
    const there = fs.existsSync(dest) ? copyBuild(dest) : null;
    if (there && P.compareBuild(there) === 'newer') {
      ctx.log(`kept the program at ${dest}: it is newer (version ${there.version}) than this one (version ${P.modBuild().version})`);
      return `"${dest}" %command%`;
    }
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const tmp = `${dest}.new`;
      fs.copyFileSync(here, tmp);
      fs.chmodSync(tmp, 0o755);
      P.retryBusy(() => fs.renameSync(tmp, dest));
      fs.writeFileSync(`${dest}.version.json`, `${JSON.stringify(P.modBuild())}\n`);
      ctx.log(`copied the program (version ${P.modBuild().version}) to ${dest} for Steam's launch option${fs.existsSync(dest) && there ? `, replacing version ${there.version}` : ''}`);
    } catch (e) { ctx.log(`could not copy the program to ${dest}: ${e.message}`); if (!fs.existsSync(dest)) return `"${here}" %command%`; }
  } else if (!copyBuild(dest) || P.compareBuild(copyBuild(dest)) !== 'same') {
    try { fs.writeFileSync(`${dest}.version.json`, `${JSON.stringify(P.modBuild())}\n`); } catch { /* only a note */ }
  }
  return `"${dest}" %command%`;
}

const launchHelp = (ctx, line) => 'To put the mod back by itself after game updates, set this as the game\'s launch option in Steam '
  + '(right-click World League Football > Properties > General > Launch Options):\n\n' + line
  + (fs.existsSync(ctx.pl.launchFile) ? `\n\nThe same line is saved in this file, to copy from:\n${ctx.pl.launchFile}` : '');

// ---------------------------------------------------------------------------------------------------------------------------
// The actions. Each returns { ok, title, text } for the caller to show.

export async function statusAction(ctx, ui) {
  const g = await findGame(ctx, ui);
  if (!g) return { ok: false, text: 'World League Football wasn\'t found, so there is nothing to check.' };
  const s = await P.inspect({ game: g.dir, backup: ctx.roots() });
  const lines = [];
  if (!s.consistent) lines.push('The game\'s files don\'t match each other, so the game won\'t start. In Steam: Properties > Installed Files > Verify integrity of game files.');
  else if (s.modded) lines.push('The mod is installed.');
  else lines.push('The mod is not installed.');
  lines.push(`Game folder: ${g.dir}`, `Game version: ${s.version ?? 'unknown'} (build ${s.header.hash.slice(0, 12)})`);
  const b = s.ours ?? s.original;
  if (b) lines.push(`Backup of the original game files: ${b.dir}`);
  else if (s.modded) lines.push('No backup of this game version\'s original files was found here.');
  const mine = P.modBuild();
  if (s.modded && s.consistent) {
    const cmp = P.compareBuild(s.build, mine);
    lines.push(`Mod in the game: ${P.describeBuild(s.build)}. This program: version ${mine.version}.`);
    lines.push({
      same: 'The mod in the game is up to date.',
      older: `A newer version of the mod (${mine.version}) is in this program: choose "Install the mod" to update the game.`,
      different: `This program has a different build of version ${mine.version}: choose "Install the mod" to put it into the game.`,
      newer: 'The game has a newer version of the mod than this program. Nothing needs doing; to change settings, use the newer program.',
    }[cmp]);
    let cfg = null;
    try { cfg = readSettings(ctx.pl.settings); } catch (e) { lines.push(plain(e)); }
    if (cfg && cmp !== 'newer') lines.push(P.sameConfig(s.config, cfg) ? 'The settings in the game match your settings file.' : 'Your settings file has changed since the mod was installed: choose "Install the mod" to put the new settings into the game.');
  } else lines.push(`This program: mod version ${mine.version}.`);
  lines.push(`Settings file: ${ctx.pl.settings}`, `Log: ${ctx.pl.log}`);
  if (s.modded && s.consistent && ctx.standalone) {
    const copy = ctx.pl.programCopy(g.kind), cb = fs.existsSync(copy) ? copyBuild(copy) : null;
    if (fs.existsSync(copy) && P.compareBuild(cb, mine) === 'older') lines.push(`The program Steam's launch option uses is older (${P.describeBuild(cb)}): choose "Install the mod" in this program to replace it.`);
    lines.push('', fs.existsSync(copy) ? launchHelp(ctx, `"${copy}" %command%`)
      : 'To have the mod put back by itself after game updates, choose "Install the mod": it sets up the program for Steam\'s launch option and shows the line to paste.');
  }
  ctx.log(`status: ${g.dir}: consistent=${s.consistent} modded=${s.modded} mod=${s.build ? `${s.build.version}/${s.build.code}` : 'none or 1.0.0'} program=${mine.version}/${mine.code} header=${s.header.hash} backup=${b ? b.dir : 'none'}`);
  return { ok: true, state: s.consistent ? (s.modded ? 'modded' : 'original') : 'inconsistent', text: lines.join('\n') };
}

export async function installAction(ctx, ui, { yes = false } = {}) {
  const g = await findGame(ctx, ui);
  if (!g) return { ok: false, text: 'World League Football wasn\'t found, so nothing was installed.' };
  return withLock(ctx, async () => {
    const config = readSettings(ctx.pl.settings);
    let s = await P.inspect({ game: g.dir, backup: ctx.roots() });
    if (!s.consistent) {
      const r = await P.repair({ game: g.dir, backup: ctx.roots() }).catch(e => { throw e; });
      if (r.changed) s = await P.inspect({ game: g.dir, backup: ctx.roots() });
    }
    const plan = P.modPlan(s, config);
    if (plan.act === 'keep') {
      ctx.log(`install: ${plan.why}`);
      return { ok: false, text: `The game already has a newer version of the mod (${s.build.version}) than this program (${P.modBuild().version}). Nothing was changed.\n\nTo change anything, download the newest program from the mod's Releases page and use that one.` };
    }
    if (plan.act === 'none') {
      if (s.ours && !s.ours.primary) await P.adoptBackup(s.ours, ctx.roots()); // a backup from an earlier version: keep a copy with ours
      const line = launchOption(ctx, g.kind);
      return { ok: true, text: `The mod is already installed and up to date (version ${s.build.version}), with your current settings.\n\n${launchHelp(ctx, line)}` };
    }
    if (plan.act === 'update') {
      if (!s.ours) return { ok: false, text: plan.reason === 'code' ? `The game has an older version of the mod (${P.describeBuild(s.build)}), but there is no backup of the game's original files here to update from. Nothing was changed.`
        : 'The mod is installed, but with other settings, and there is no backup here to reinstall from. Your settings file wasn\'t applied.' };
      const ask = plan.reason === 'code' ? `Update the mod in the game from ${P.describeBuild(s.build)} to version ${P.modBuild().version}? (About a minute.)` : 'Your settings file has changed. Put the new settings into the game? (About a minute.)';
      if (!yes && ui && !await ui.confirm(TITLE, ask)) return { ok: false, text: 'Nothing was changed.' };
      const done = ui && ui.busy ? ui.busy('Updating the mod... this takes about a minute.') : () => {};
      let r;
      try { r = await P.update({ game: g.dir, backup: ctx.roots(), config: ctx.pl.settings, work: ctx.pl.work }); } finally { done(); }
      ctx.log(`install: ${plan.why}: updated ${g.dir}, header ${r.headerHash}, backup ${r.backupDir}`);
      const line = launchOption(ctx, g.kind);
      return { ok: true, text: `${plan.reason === 'code' ? `The mod is updated to version ${P.modBuild().version}.` : 'The new settings are in the game.'} Start the game from Steam as usual; open the mod panel in the game with ${config.hotkey}.\n\n${launchHelp(ctx, line)}` };
    }
    if (!yes && ui && !await ui.confirm(TITLE, `Install the mod into World League Football?\n\nGame folder: ${g.dir}\n\nTwo game files are changed. The originals are backed up first to:\n${ctx.pl.backups}\n\nThis takes about a minute.`)) {
      return { ok: false, text: 'Nothing was changed.' };
    }
    const done = ui && ui.busy ? ui.busy('Installing the mod... this takes about a minute.') : () => {};
    let r;
    try { r = await P.apply({ game: g.dir, backup: ctx.roots(), config: ctx.pl.settings, work: ctx.pl.work }); } finally { done(); }
    ctx.log(`install: applied to ${g.dir}, header ${r.headerHash}, backup ${r.backupDir}`);
    const line = launchOption(ctx, g.kind);
    return { ok: true, text: `The mod is installed. Start the game from Steam as usual; open the mod panel in the game with ${config.hotkey}.\n\n${launchHelp(ctx, line)}` };
  });
}

export async function removeAction(ctx, ui, { yes = false } = {}) {
  const g = await findGame(ctx, ui);
  if (!g) return { ok: false, text: 'World League Football wasn\'t found, so there is nothing to remove.' };
  return withLock(ctx, async () => {
    const s = await P.inspect({ game: g.dir, backup: ctx.roots() });
    if (s.consistent && !s.modded) return { ok: true, text: 'The mod is not installed. Nothing to remove.' };
    if (!yes && ui && !await ui.confirm(TITLE, `Remove the mod and put the original game files back?\n\nGame folder: ${g.dir}`)) return { ok: false, text: 'Nothing was changed.' };
    const done = ui && ui.busy ? ui.busy('Removing the mod...') : () => {};
    try {
      if (!s.consistent) await P.repair({ game: g.dir, backup: ctx.roots() });
      else await P.revert({ game: g.dir, backup: ctx.roots() });
    } finally { done(); }
    ctx.log(`remove: original files restored in ${g.dir}`);
    return { ok: true, text: 'The mod is removed: the game\'s original files are back.\n\nIf you set the mod\'s launch option in Steam, clear it (Properties > General > Launch Options), or the mod is installed again the next time you start the game.\n\nChanges the mod made inside a career (names, stats, money) stay in that career.' };
  });
}

export async function settingsAction(ctx) {
  const file = ensureSettings(ctx.pl.settings);
  let opened = false;
  try {
    const [cmd, args] = process.platform === 'win32' ? ['notepad.exe', [file]] : ['xdg-open', [file]];
    if (!ctx.env.WLF_MOD_NO_OPEN) { const c = spawn(cmd, args, { detached: true, stdio: 'ignore', env: helperEnv(), windowsHide: false }); c.on('error', () => {}); c.unref(); opened = true; }
  } catch { /* show the path instead */ }
  return { ok: true, text: `${opened ? 'The settings file is open in your editor.' : 'The settings file is here:'}\n${file}\n\nAfter saving it, choose "Install the mod" to put the new settings into the game (or just start the game, if you set up the launch option). Settings you change in the game's mod panel (Ctrl+Shift+M) apply at once.` };
}
