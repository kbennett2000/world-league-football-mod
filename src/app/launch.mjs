// Steam launch-option mode: "<program>" %command%
//
// Before the game starts, a worker (this program again, "__worker") checks the installed game:
//   - modded with this program's mod and the current settings -> nothing to do (a fraction of a second);
//   - a new, unmodded build (Steam updated the game) -> back up, apply, verify;
//   - modded with an older or different mod (an earlier version, including 1.0.0, which carries no version), or with other
//     settings -> update: build this program's mod from the verified backup of the originals, swap it in, verify;
//   - modded with a newer mod than this program's -> left alone (an older program never replaces a newer mod).
// Then the game starts, with Steam's command passed through unchanged, and this program waits for it and returns its exit code (so
// Steam sees the game running for as long as it runs).
//
// It never stops the game from starting: on any failure (a missing anchor, an error, the time limit) the game files are left as
// they were, the reason goes to the log, a desktop notification says why, and the game starts anyway. The time limit stops the
// worker before its install step; an install step already under way is allowed to finish, so the archive and exe always match
// (and if anything ever leaves them half-swapped, the next start repairs it).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as P from '../patcher.mjs';
import { gameFolderFromCommand, isGameFolder, realSystem } from './steam.mjs';
import { context, findGame, plain, withLock, TITLE } from './actions.mjs';
import { readSettings } from './settings.mjs';
import { notify, helperEnv } from './notify.mjs';

const LIMIT = () => Number(process.env.WLF_MOD_LAUNCH_LIMIT) > 0 ? Number(process.env.WLF_MOD_LAUNCH_LIMIT) * 1000 : 300000;
const GRACE = () => Number(process.env.WLF_MOD_LAUNCH_GRACE) > 0 ? Number(process.env.WLF_MOD_LAUNCH_GRACE) * 1000 : 120000;

let helpers = 0;
/**
 * Runs this program as a helper and collects its result: a JSON line it writes to a result file (and to its output, as a fallback;
 * the Windows program is a windowed program, so the file is the dependable way back).
 */
function runSelf(ctx, args, { limit, grace }) {
  return new Promise(resolve => {
    let out = '', timedOut = false, killed = false;
    let child;
    const resultFile = path.join(ctx.pl.data, `result-${process.pid}-${++helpers}.json`);
    try {
      fs.mkdirSync(ctx.pl.data, { recursive: true });
      fs.rmSync(resultFile, { force: true });
      child = spawn(ctx.self[0], [...ctx.self.slice(1), ...args], {
        stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
        env: { ...helperEnv(), WLF_MOD_DEADLINE: String(Date.now() + limit), WLF_MOD_RESULT: resultFile },
      });
    } catch (e) { resolve({ ok: false, message: `could not start the check (${e.message})` }); return; }
    child.stdout.on('data', b => { out += b; });
    child.stderr.on('data', b => { out += b; });
    const t1 = setTimeout(() => { timedOut = true; if (process.platform !== 'win32') child.kill('SIGTERM'); }, limit);
    const t2 = setTimeout(() => { killed = true; child.kill('SIGKILL'); }, limit + grace);
    child.on('error', e => { out += `\n${JSON.stringify({ ok: false, message: `could not start the check (${e.message})` })}`; });
    child.on('close', code => {
      clearTimeout(t1); clearTimeout(t2);
      let last = null;
      try { last = fs.readFileSync(resultFile, 'utf8').trim(); } catch { /* none: use the output */ }
      try { fs.rmSync(resultFile, { force: true }); } catch { /* best effort */ }
      if (!last || !last.startsWith('{"ok"')) last = out.trim().split(/\r?\n/).reverse().find(l => l.startsWith('{"ok"'));
      let r = null;
      try { r = last ? JSON.parse(last) : null; } catch { /* below */ }
      if (killed) r = { ok: false, message: `the check had to be stopped after ${Math.round((limit + grace) / 1000)} s` };
      else if (!r) r = { ok: false, message: timedOut ? `the check took longer than ${Math.round(limit / 1000)} s` : `the check failed (exit ${code})` };
      else if (timedOut && !r.ok && !/time limit/.test(r.message)) r.message += ` (after the ${Math.round(limit / 1000)} s time limit)`;
      resolve(r);
    });
  });
}

/** Starts the game exactly as Steam asked, waits for it, and exits with its exit code. */
function startGame(ctx, cmd) {
  ctx.log(`starting the game: ${JSON.stringify(cmd).slice(0, 600)}`);
  let child;
  try {
    child = spawn(cmd[0], cmd.slice(1), { stdio: process.platform === 'win32' ? 'ignore' : 'inherit', env: process.env, windowsHide: false });
  } catch (e) { return gameFailed(ctx, e); }
  child.on('error', e => gameFailed(ctx, e));
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) { try { process.on(sig, () => { try { child.kill(sig); } catch { /* gone */ } }); } catch { /* not on this OS */ } }
  child.on('exit', (code, signal) => {
    ctx.log(`the game exited (${signal ? `signal ${signal}` : `code ${code}`})`);
    process.exit(code ?? (signal ? 128 + (({ SIGINT: 2, SIGTERM: 15, SIGKILL: 9, SIGHUP: 1 })[signal] || 1) : 1));
  });
}
function gameFailed(ctx, e) {
  ctx.log(`could not start the game: ${e.message}`);
  notify(`${TITLE}: the game didn't start`, `The game command couldn't be started (${e.message}). Check the launch option: it must end with %command%.`);
  process.exit(1);
}

/** The supervisor: check (never blocking), notify on failure, then start the game. */
export async function launch(cmd) {
  const ctx = context();
  const t0 = Date.now();
  ctx.log(`launch: ${cmd.length} argument(s): ${JSON.stringify(cmd).slice(0, 600)}`);
  if (!cmd.length) {
    ctx.log('no game command given: the launch option must end with %command%');
    notify(`${TITLE}: mod not applied`, 'The Steam launch option is missing %command% at the end, so there is no game to start.');
    process.exitCode = 1;
    return;
  }
  let r;
  try { r = await runSelf(ctx, ['__worker', '--', ...cmd], { limit: LIMIT(), grace: GRACE() }); }
  catch (e) { r = { ok: false, message: e.message }; }
  if (!r.ok) {
    // Make sure the archive and the exe still match (this only acts on a half-finished install by this program).
    const fix = await runSelf(ctx, ['__repair', '--', ...cmd], { limit: 240000, grace: 60000 }).catch(() => null);
    if (fix && fix.message) ctx.log(`repair check: ${fix.message}`);
    ctx.log(`FAILED after ${Date.now() - t0} ms: ${r.message}`);
    notify(`${TITLE}: mod not ${r.modded ? 'updated' : 'applied'}`, `${r.player || plain({ message: r.message })} The game started ${r.modded ? 'with the mod it already had' : 'without the mod'}. Details: ${ctx.pl.log}`);
  } else ctx.log(`ok after ${Date.now() - t0} ms: ${r.message}`);
  startGame(ctx, cmd);
}

/** The game folder for a Steam command: the folder of the exe in it, else the usual search (never asks). */
async function gameFor(ctx, cmd) {
  const fromCmd = gameFolderFromCommand(cmd);
  if (fromCmd && isGameFolder(realSystem(), fromCmd)) return fromCmd;
  const g = await findGame(ctx, null, { ask: false });
  return g ? g.dir : null;
}

/** Hands the result to the supervisor (result file and output), then exits once the output is written. */
let exiting = false;
function result(ok, message, player, extra = {}) {
  if (exiting) return;
  exiting = true;
  const line = JSON.stringify({ ok, message, ...(player ? { player } : {}), ...extra });
  if (process.env.WLF_MOD_RESULT) { try { fs.writeFileSync(process.env.WLF_MOD_RESULT, `${line}\n`); } catch { /* the output still has it */ } }
  const code = ok ? 0 : 2;
  setTimeout(() => process.exit(code), 2000).unref();
  try { process.stdout.write(`\n${line}\n`, () => process.exit(code)); } catch { process.exit(code); }
}

/** The worker: makes sure the mod is in the game being started. */
export async function worker(cmd) {
  const ctx = context();
  const deadline = Number(process.env.WLF_MOD_DEADLINE) || Date.now() + LIMIT();
  const late = () => Date.now() > deadline - 2000;
  P.progress.beforeInstall = () => { if (exiting || late()) throw new P.Refusal('time limit reached before the install step; the game files were not changed'); };
  const stop = () => {
    if (P.progress.installing) { ctx.log('time limit reached during the install step; finishing it first'); return; }
    try { fs.rmSync(ctx.pl.work, { recursive: true, force: true }); } catch { /* best effort */ }
    result(false, 'time limit reached before the mod was installed; the game files were not changed');
  };
  process.on('SIGTERM', stop);
  const timer = setTimeout(() => { if (!P.progress.installing) stop(); }, Math.max(0, deadline - Date.now()));
  timer.unref();
  let game = null;
  try {
    game = await gameFor(ctx, cmd);
    if (!game) return result(false, 'the game folder was not found', 'The mod couldn\'t find the game\'s folder.');
    const msg = await withLock(ctx, async () => {
      const t1 = Date.now();
      let s = await P.inspect({ game, backup: ctx.roots(), hash: false });
      ctx.log(`check: ${Date.now() - t1} ms to read the game's mod version and settings`);
      if (!s.consistent) {
        ctx.log('the archive and the exe do not match; checking for a half-finished install');
        const r = await P.repair({ game, backup: ctx.roots() });
        if (!r.changed) throw new P.Refusal('the archive and the exe do not match');
        ctx.log(`repaired: put back the original files from ${r.dir}`);
        s = await P.inspect({ game, backup: ctx.roots(), hash: false });
      }
      let config = null;
      try { config = readSettings(ctx.pl.settings); } catch (e) { ctx.log(`settings file: ${e.message}`); }
      const plan = P.modPlan(s, config);
      if (plan.act === 'none') return `already modded, up to date (mod version ${s.build.version}, build ${s.header.hash.slice(0, 12)})${config ? '' : '; the settings file has a mistake, so the installed settings were kept'}`;
      if (plan.act === 'keep') return `${plan.why}; starting the game`;
      if (plan.act === 'update') {
        if (!config) throw new P.Refusal(`config ${ctx.pl.settings}: the settings file has a mistake, so the mod in the game could not be updated (${plan.why})`);
        ctx.log(`${plan.why}: updating`);
        let r;
        try { r = await P.update({ game, backup: ctx.roots(), config: ctx.pl.settings, work: ctx.pl.work }); } catch (e) {
          if (plan.reason === 'settings' && /match no backup/.test(e.message)) return 'already modded; the settings file changed but there is no backup here to reinstall from, so the installed settings were kept';
          throw e;
        }
        return `mod updated and verified (${plan.why}; build ${r.headerHash.slice(0, 12)}, backup ${r.backupDir})`;
      }
      if (!config) throw new P.Refusal(`config ${ctx.pl.settings}: the settings file has a mistake`);
      const r = await P.apply({ game, backup: ctx.roots(), config: ctx.pl.settings, work: ctx.pl.work });
      return `mod applied and verified (build ${r.headerHash.slice(0, 12)}, backup ${r.backupDir})`;
    }, Math.max(1000, deadline - Date.now() - 5000));
    result(true, msg);
  } catch (e) {
    ctx.log(`worker: ${e.stack || e.message}`);
    let modded = false;
    try { modded = !!game && P.archiveHasMod(P.paths(game).asar); } catch { /* unknown: say without */ }
    result(false, String(e.message || e).split('\n').slice(0, 3).join(' '), plain(e), { modded });
  }
}

/** After a failure: if the archive and exe don't match because of this program, put the originals back. */
export async function repairWorker(cmd) {
  const ctx = context();
  try {
    const game = await gameFor(ctx, cmd);
    if (!game) return result(true, 'no game folder; nothing to repair');
    const r = await P.repair({ game, backup: ctx.roots() });
    result(true, r.changed ? `repaired: the original files are back (${r.dir})` : 'the archive and the exe match; nothing to repair');
  } catch (e) { result(false, e.message); }
}
