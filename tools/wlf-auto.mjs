#!/usr/bin/env node
// Run by tools/wlf-launch.sh before every game start: puts the mod back after a game update.
//
//   node tools/wlf-auto.mjs [the game command...]     (the game command is only read, to check which install is being started)
//
// Decision:
//   - the installed archive carries this checkout's mod (same version and code fingerprint) with the settings in
//     wlf-mod.config.json -> nothing to do (fast: reads the archive header, the exe's embedded hash and the panel's first line and
//     settings; no full-file hashing);
//   - it carries an older or different mod (an earlier version, including 1.0.0, which has no version), or other settings
//                                                                           -> `update`: builds this checkout's mod from the verified
//     backup of the originals, swaps it in and verifies (if anything fails first, the game keeps the mod it had);
//   - it carries a newer mod than this checkout                             -> left alone (an older checkout never replaces it);
//   - the archive and the exe don't match                                   -> `repair` if it is a half-finished install by this
//     tool (puts the originals back, then applies), otherwise give up;
//   - an original, unmodded build                                           -> `apply` (backs up the originals to ./backup, applies,
//     verifies; see tools/patch.mjs).
// Exit 0 when the mod is in place, otherwise non-zero with the reason in the file named by WLF_LAUNCH_REASON_FILE. It never starts
// the game itself; the wrapper always does. It never touches saves, game storage or the Proton prefix, and never changes Steam.
//
// When asked to stop (SIGTERM, from the wrapper's time limit): before the install step it stops at once, with the game files
// unchanged; during the install step it finishes that step first, so the archive and the exe always match.
//
// Test overrides (not used by Steam): WLF_MOD_GAME_DIR, WLF_MOD_BACKUP_DIR, WLF_MOD_CONFIG, WLF_MOD_WORK.
import fs from 'node:fs';
import path from 'node:path';
import * as P from '../src/patcher.mjs';

const t0 = Date.now();
const game = process.env.WLF_MOD_GAME_DIR || P.DEFAULT_GAME;
const backup = process.env.WLF_MOD_BACKUP_DIR || path.join(P.PROJECT, 'backup');
const config = process.env.WLF_MOD_CONFIG || path.join(P.PROJECT, 'wlf-mod.config.json');
const work = process.env.WLF_MOD_WORK || path.join(P.PROJECT, '.work', 'auto');
const reasonFile = process.env.WLF_LAUNCH_REASON_FILE;
const EXE_NAME = 'World League Football.exe';

const secs = () => `${((Date.now() - t0) / 1000).toFixed(1)} s`;
const say = msg => console.log(`${new Date().toISOString()} [auto] ${msg}`);
let finished = false;
function done(ok, reason) {
  if (finished) return;
  finished = true;
  try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* best effort */ }
  if (ok) { say(`${reason} (${secs()})`); process.exit(0); }
  say(`FAILED after ${secs()}: ${reason}`);
  // "[kept] " tells the wrapper the game still has a mod (an update failed), so its notice doesn't say "without the mod".
  let kept = false;
  try { kept = P.archiveHasMod(P.paths(game).asar); } catch { /* unknown */ }
  if (reasonFile) { try { fs.writeFileSync(reasonFile, (kept ? '[kept] ' : '') + reason.split('\n')[0].slice(0, 300)); } catch { /* best effort */ } }
  process.exit(2);
}

let stopAsked = false;
process.on('SIGTERM', () => {
  stopAsked = true;
  if (P.progress.installing) { say('time limit reached during the install step; finishing it first so the game files stay consistent'); return; }
  done(false, 'time limit reached before the mod was installed; the game files were not changed');
});

/** The install the game command starts must be the one this tool manages. */
function checkCommand(args) {
  const exeArg = args.find(a => a.endsWith(EXE_NAME) || a.endsWith(EXE_NAME.replace(/ /g, '\\ ')));
  if (!exeArg) { say('no game exe in the command; using the configured game folder'); return; }
  let launched, ours;
  try { launched = fs.realpathSync(path.dirname(exeArg)); } catch { launched = path.resolve(path.dirname(exeArg)); }
  try { ours = fs.realpathSync(game); } catch { ours = path.resolve(game); }
  if (launched !== ours) done(false, `the game being started (${launched}) is not the install this mod manages (${ours}); not touching it`);
}

async function main() {
  checkCommand(process.argv.slice(2));
  const p = P.paths(game);
  for (const f of [p.asar, p.exe]) if (!fs.existsSync(f)) return done(false, `game file not found: ${f}`);
  let header = P.readHeader(p.asar);
  let embedded = P.exeIntegrity(fs.readFileSync(p.exe)).hash;
  if (embedded !== header.hash) {
    say('the archive and the exe do not match; checking for a half-finished install by this tool');
    const r = await P.repair({ game, backup });
    if (!r.changed) return done(false, 'the archive and the exe do not match');
    header = P.readHeader(p.asar);
    embedded = P.exeIntegrity(fs.readFileSync(p.exe)).hash;
    if (embedded !== header.hash) return done(false, 'the archive and the exe still do not match after repair');
  }
  if (P.archiveHasMod(p.asar)) {
    const s = { modded: true, build: P.installedBuild(p.asar, header), config: P.installedConfig(p.asar) };
    let cfg = null;
    try { cfg = P.loadConfig(config); } catch (e) { say(`settings: ${e.message}`); }
    const plan = P.modPlan(s, cfg);
    say(`check: ${Date.now() - t0} ms to read the game's mod version and settings`);
    if (plan.act === 'none') return done(true, `already modded, up to date (mod version ${s.build.version}, header ${header.hash.slice(0, 12)})${cfg ? '' : '; the settings file has a mistake, so the installed settings were kept'}; starting the game`);
    if (plan.act === 'keep') return done(true, `${plan.why}; starting the game`);
    if (!cfg) return done(false, `config ${config}: the settings file has a mistake, so the mod in the game could not be updated (${plan.why})`);
    say(`${plan.why}: updating`);
    const r = await P.update({ game, backup, config, work });
    if (stopAsked) say('the update finished after the time limit; the mod is in place');
    return done(true, `mod updated and verified (${plan.why}; header ${r.headerHash.slice(0, 12)}, backup ${path.relative(P.PROJECT, r.backupDir) || r.backupDir})`);
  }
  say(`new unmodded build (header ${header.hash.slice(0, 12)}): backing up, applying and verifying`);
  const r = await P.apply({ game, backup, config, work });
  if (stopAsked) say('the install step finished after the time limit; the mod is in place');
  return done(true, `mod applied and verified (header ${r.headerHash.slice(0, 12)}, backup ${path.relative(P.PROJECT, r.backupDir) || r.backupDir})`);
}

main().catch(e => {
  const why = e instanceof P.Refusal ? e.message : `error: ${e && e.message ? e.message : e}`;
  if (!(e instanceof P.Refusal)) say(String(e && e.stack ? e.stack : e));
  done(false, why);
});
