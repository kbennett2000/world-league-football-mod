// End-to-end proof of the launch wrapper (tools/wlf-launch.sh) on COPIES of the game files (never the install folder), with a fake
// game command and a fake notifier that record exactly what they were given. Originals come from the ./backup folder of the
// installed build (checked against its manifest); app.asar.unpacked is copied from the install, read only.
//   node tests/e2e-launch.mjs
// Proves: an already-modded copy starts at once; an unmodded build is backed up, applied and verified, then started; a broken
// anchor, an error, a time limit or a missing node still start the game, unmodded, with the reason logged and notified; the game
// command's arguments arrive exactly; its exit code comes back; a stop request during the install step finishes the install; a
// half-finished install is repaired; an older or different mod in the game (also a 1.0.0 install, and a code-only change with the
// same settings) is updated; a newer one is left alone; a failed update still starts the game with the mod it had.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as asar from '@electron/asar';
import * as P from '../tools/patch.mjs';
import { reinstallAs, AS_BUILD } from './fixtures/fake-game.mjs';

const ROOT = path.join(P.PROJECT, '.work', 'launch');
const WRAPPER = path.join(P.PROJECT, 'tools', 'wlf-launch.sh');
const AUTO = path.join(P.PROJECT, 'tools', 'wlf-auto.mjs');
let passed = 0, failed = 0;
const check = (cond, name, detail = '') => {
  if (cond) { passed++; console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); } else { failed++; process.exitCode = 1; console.log(`FAIL  ${name}${detail ? `: ${detail}` : ''}`); }
};

// --- originals ---------------------------------------------------------------------------------------------------------------
async function originals() {
  const inst = P.paths(P.DEFAULT_GAME), have = { asar: await P.sha256File(inst.asar), exe: await P.sha256File(inst.exe) };
  const same = x => x && x.asar.sha256 === have.asar && x.exe.sha256 === have.exe;
  const base = path.join(P.PROJECT, 'backup');
  const dirs = fs.readdirSync(base).map(d => path.join(base, d)).filter(d => {
    try { const m = JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'), 'utf8')); return same(m.original) || same(m.patched); } catch { return false; }
  });
  if (dirs.length !== 1) throw new Error(`expected one backup for the installed build, found ${dirs.length}`);
  const m = JSON.parse(fs.readFileSync(path.join(dirs[0], 'manifest.json'), 'utf8'));
  const src = { asar: path.join(dirs[0], 'app.asar'), exe: path.join(dirs[0], 'World League Football.exe'), unpacked: inst.unpacked, m };
  if (await P.sha256File(src.asar) !== m.original.asar.sha256 || await P.sha256File(src.exe) !== m.original.exe.sha256) throw new Error('backup does not match its manifest');
  return src;
}
let SRC;
// The game folder name has spaces, like the real one.
function copyGame(name) {
  const d = P.paths(path.join(ROOT, name, 'World League Football'));
  fs.mkdirSync(path.dirname(d.asar), { recursive: true });
  fs.copyFileSync(SRC.exe, d.exe);
  fs.copyFileSync(SRC.asar, d.asar);
  fs.cpSync(SRC.unpacked, d.unpacked, { recursive: true });
  return d;
}
const shaPair = async d => ({ asar: await P.sha256File(d.asar), exe: await P.sha256File(d.exe) });
const consistent = d => P.exeIntegrity(fs.readFileSync(d.exe)).hash === P.readHeader(d.asar).hash;

// --- fake game and notifier --------------------------------------------------------------------------------------------------
const FAKE_GAME = path.join(ROOT, 'fake bin', 'fake-game.sh');
const FAKE_NOTIFY = path.join(ROOT, 'fake bin', 'fake-notify.sh');
function writeFakes() {
  fs.mkdirSync(path.dirname(FAKE_GAME), { recursive: true });
  // Records its arguments (NUL-separated), the time it started, and whether LD_PRELOAD reached it; exits with FAKE_EXIT.
  fs.writeFileSync(FAKE_GAME, '#!/usr/bin/env bash\nprintf \'%s\\0\' "$@" > "$FAKE_OUT.args"\ndate +%s%N > "$FAKE_OUT.time"\nprintf \'%s\' "${LD_PRELOAD-unset}" > "$FAKE_OUT.preload"\nexit "${FAKE_EXIT:-0}"\n', { mode: 0o755 });
  fs.writeFileSync(FAKE_NOTIFY, '#!/usr/bin/env bash\n{ printf \'%s\\0\' "$@"; printf \'\\n--\\n\'; } >> "$FAKE_OUT.notify"\n', { mode: 0o755 });
}
// What Steam's %command% looks like for a Proton game, plus every kind of awkward argument.
const tricky = ['with spaces', '', '$HOME', '*', 'quote\'s "double"', 'line\nbreak', 'ünïcødé ✓', '--flag=a b', '-novid', '%command%', '\\back\\slash', ';echo pwned'];
const steamCommand = d => [FAKE_GAME, 'SteamLaunch', 'AppId=5484940', '--', '/fake/proton', 'waitforexitandrun', d.exe, ...tricky];

function launch(d, name, extraEnv = {}, cmd = steamCommand(d)) {
  const out = path.join(ROOT, name, 'out');
  for (const ext of ['.args', '.time', '.notify', '.preload']) fs.rmSync(out + ext, { force: true });
  const log = path.join(ROOT, name, 'wlf-launch.log');
  const env = { ...process.env, FAKE_OUT: out, WLF_MOD_GAME_DIR: d.game, WLF_MOD_BACKUP_DIR: path.join(ROOT, name, 'backup'),
    WLF_MOD_WORK: path.join(ROOT, name, 'work'), WLF_MOD_LAUNCH_LOG: log, WLF_MOD_NOTIFY: FAKE_NOTIFY, LD_PRELOAD: '', ...extraEnv };
  const t = Date.now();
  const r = spawnSync(WRAPPER, cmd, { env, encoding: 'utf8', timeout: 900000 });
  const ms = Date.now() - t;
  // The wrapper sends notifications in the background (so they can never delay the game): give one up to 5 s to arrive.
  if (/FAILED|no game command/.test(fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('[launch ').slice(-3).join('') : '')) {
    for (let i = 0; i < 50 && !fs.existsSync(out + '.notify'); i++) spawnSync('sleep', ['0.1']);
    spawnSync('sleep', ['0.2']);
  }
  const read = f => (fs.existsSync(out + f) ? fs.readFileSync(out + f, 'utf8') : null);
  const args = read('.args');
  return { code: r.status, ms, args: args === null ? null : args.split('\0').slice(0, -1), started: args !== null, notify: read('.notify'),
    preload: read('.preload'), log: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', stderr: r.stderr };
}
const argsExact = (r, d, cmd = steamCommand(d)) => JSON.stringify(r.args) === JSON.stringify(cmd.slice(1));

// A copy whose main script has one anchor renamed, repacked, with the exe hash updated so it is self-consistent.
async function brokenCopy(name, from, to) {
  const d = copyGame(name), ex = path.join(ROOT, name, 'src');
  asar.extractAll(d.asar, ex);
  const assets = path.join(ex, 'dist', 'assets');
  const main = fs.readdirSync(assets).filter(f => f.endsWith('.js')).find(f => fs.readFileSync(path.join(assets, f), 'utf8').includes(P.HOOK_ANCHOR));
  fs.writeFileSync(path.join(assets, main), fs.readFileSync(path.join(assets, main), 'utf8').split(from).join(to));
  fs.rmSync(d.asar); fs.rmSync(d.unpacked, { recursive: true });
  await asar.createPackageWithOptions(ex, d.asar, { unpackDir: 'electron/stadiumConvert' });
  fs.rmSync(ex, { recursive: true, force: true });
  const exe = fs.readFileSync(SRC.exe);
  exe.write(P.readHeader(d.asar).hash, P.exeIntegrity(exe).offset, 'latin1');
  fs.writeFileSync(d.exe, exe);
  return d;
}
const done = name => fs.rmSync(path.join(ROOT, name), { recursive: true, force: true });

// --- the scenarios -----------------------------------------------------------------------------------------------------------
async function main() {
  if (!P.DEFAULT_GAME || !fs.existsSync(P.paths(P.DEFAULT_GAME).asar)) { console.log(`SKIPPED: needs the real game (WLF_MOD_GAME_DIR, or gameDir in local.json); not found: ${P.DEFAULT_GAME || '(not set)'}`); return; }
  fs.rmSync(ROOT, { recursive: true, force: true });
  SRC = await originals();
  writeFakes();
  console.log(`originals: ${path.dirname(SRC.asar)}`);

  // 1. New unmodded build: backed up, applied, verified, then the game starts with the exact arguments.
  const A = copyGame('a');
  const origA = await shaPair(A);
  let r = launch(A, 'a', { LD_PRELOAD: '/steam/fake-overlay.so' });
  check(r.code === 0 && r.started, '(1) unmodded build: the game starts', `exit ${r.code}`);
  check(argsExact(r, A), '(1) arguments reach the game exactly (spaces, empty, quotes, newline, $, *, unicode, ;)');
  check(r.preload === '/steam/fake-overlay.so', "(1) Steam's LD_PRELOAD still reaches the game (only node and notify-send run without it)");
  check(P.archiveHasMod(A.asar) && consistent(A), '(1) the copy is modded and the exe matches the archive', P.archiveHasMod(A.asar) ? '' : `log: ${r.log.slice(-600)} stderr: ${String(r.stderr).slice(-400)}`);
  let v; try { v = await P.verify({ game: A.game, quiet: true }); } catch (e) { v = null; console.log(e.message); }
  check(!!v, '(1) patch.mjs verify passes on the result');
  const bdirs = fs.readdirSync(path.join(ROOT, 'a', 'backup'));
  const bm = bdirs.length === 1 && JSON.parse(fs.readFileSync(path.join(ROOT, 'a', 'backup', bdirs[0], 'manifest.json'), 'utf8'));
  check(bm && bm.original.asar.sha256 === origA.asar && bm.original.exe.sha256 === origA.exe && bm.patched && !bm.pending,
    '(1) the originals were backed up (SHA-256) and the manifest records the patched files', bdirs.join(','));
  check(r.notify === null && /ok: starting the game/.test(r.log) && /mod applied and verified/.test(r.log), '(1) no notification; the log says applied');
  const startedNs = BigInt(fs.readFileSync(path.join(ROOT, 'a', 'out.time'), 'utf8').trim());
  const installedNs = fs.statSync(A.exe, { bigint: true }).mtimeNs;
  check(startedNs > installedNs, '(1) the game started only after the modded files were in place', `${(Number(startedNs - installedNs) / 1e6).toFixed(0)} ms later`);
  const applyMs = r.ms;
  console.log(`      apply via the wrapper took ${(applyMs / 1000).toFixed(1)} s`);
  check(!fs.existsSync(path.join(ROOT, 'a', 'work')), '(1) the work folder was removed');

  // 2. Already modded: starts at once, nothing changed, exit code passed back.
  const modA = await shaPair(A);
  const times = [];
  for (let i = 0; i < 3; i++) { r = launch(A, 'a', { FAKE_EXIT: '7' }); times.push(r.ms); }
  check(r.code === 7 && r.started && argsExact(r, A), "(2) already modded: the game starts with the exact arguments, and its exit code (7) comes back");
  check(JSON.stringify(await shaPair(A)) === JSON.stringify(modA), '(2) nothing in the copy changed');
  check(r.notify === null && /already modded/.test(r.log), '(2) no notification; the log says already modded');
  check(Math.max(...times) < 3000, '(2) the check adds little to startup', `${times.join(', ')} ms`);

  // 8. Which mod is in the game (same rule as the program): update an older or different one, keep a newer one.
  const mine = P.modBuild(), aBackup = path.join(ROOT, 'a', 'backup');
  check(JSON.stringify(P.installedBuild(A.asar)) === JSON.stringify(mine), '(8) the install carries this checkout\'s version stamp', `${mine.version} ${mine.code}`);
  for (const [kind, label] of [['different', 'a code-only change with the same settings'], ['v100', 'a 1.0.0 install (no version stamp), same settings'], ['older', 'an older version']]) {
    await reinstallAs(A.game, aBackup, AS_BUILD[kind]);
    r = launch(A, 'a');
    check(r.code === 0 && r.started && argsExact(r, A) && /mod updated and verified/.test(r.log) && JSON.stringify(await shaPair(A)) === JSON.stringify(modA) && r.notify === null,
      `(8) ${label}: updated before the game starts, byte-identical to a fresh install`, r.log.trim().split('\n').slice(-3).join(' | ').slice(0, 400));
  }
  await reinstallAs(A.game, aBackup, AS_BUILD.newer);
  const newerA = await shaPair(A);
  r = launch(A, 'a');
  check(r.code === 0 && r.started && argsExact(r, A) && JSON.stringify(await shaPair(A)) === JSON.stringify(newerA) && /newer mod \(version 9\.9\.9\)/.test(r.log) && r.notify === null,
    '(8) a newer mod in the game: left alone, the game starts');
  await reinstallAs(A.game, aBackup, AS_BUILD.older);
  const olderA = await shaPair(A);
  const bDir = path.join(aBackup, fs.readdirSync(aBackup)[0]), bAsar = path.join(bDir, 'app.asar');
  fs.appendFileSync(bAsar, 'damage');
  r = launch(A, 'a');
  check(r.code === 0 && r.started && argsExact(r, A) && JSON.stringify(await shaPair(A)) === JSON.stringify(olderA) && consistent(A) && /FAILED: .*damaged.*with the mod it already had/.test(r.log) && /mod not updated/.test(r.notify || '') && /started with the mod it already had/.test(r.notify || ''),
    '(8) a failed update (damaged backup): the game starts with the mod it had, files unchanged, logged and notified');
  fs.truncateSync(bAsar, fs.statSync(bAsar).size - 'damage'.length);
  r = launch(A, 'a');
  const upd = [];
  for (let i = 0; i < 3; i++) { r = launch(A, 'a'); upd.push(r.ms); }
  check(r.code === 0 && JSON.stringify(await shaPair(A)) === JSON.stringify(modA) && /already modded, up to date/.test(r.log), '(8) repaired backup: updated again; then up to date and left alone', `${upd.join(', ')} ms per start`);

  // 3. A half-finished install (archive swapped, exe not): repaired, then applied, then the game starts.
  fs.copyFileSync(SRC.exe, A.exe);
  check(!consistent(A), '(3) set up: archive patched, exe original (the game would refuse to start)');
  r = launch(A, 'a');
  check(r.code === 0 && r.started && argsExact(r, A), '(3) the game starts');
  check(consistent(A) && P.archiveHasMod(A.asar) && /REPAIRED/.test(r.log), '(3) repaired from the backup, then applied again', '');
  check(JSON.stringify(await shaPair(A)) === JSON.stringify(modA), '(3) the result is byte-identical to the first apply');
  done('a');

  // 4. Broken anchor: the game still starts, unmodded and unchanged, and the reason is logged and notified.
  const B = await brokenCopy('b', P.HOOK_ANCHOR, 'static*prepareNextMatchPartz(){');
  const origB = await shaPair(B);
  r = launch(B, 'b');
  check(r.code === 0 && r.started && argsExact(r, B), '(4) broken anchor: the game still starts with the exact arguments');
  check(JSON.stringify(await shaPair(B)) === JSON.stringify(origB) && !P.archiveHasMod(B.asar), '(4) the copy is left unmodded and unchanged (SHA-256)');
  check(/FAILED: .*pre-match hook anchor/.test(r.log) || /FAILED: .*prepareNextMatchParts/.test(r.log), '(4) the log names the missing anchor',
    (r.log.match(/FAILED: .*/) || [''])[0].slice(0, 160));
  check(r.notify && /mod not applied/.test(r.notify) && /(pre-match hook|prepareNextMatchParts)/.test(r.notify) && /started without the mod/.test(r.notify),
    '(4) a notification says the mod could not be applied and why', (r.notify || '').replace(/\0/g, ' | ').slice(0, 200));
  done('b');

  // 5. Time limit: stopped before installing; the game starts, the copy is unchanged; the next launch recovers and applies.
  const C = copyGame('c');
  const origC = await shaPair(C);
  r = launch(C, 'c', { WLF_MOD_LAUNCH_LIMIT: '2' });
  check(r.code === 0 && r.started && argsExact(r, C), '(5) time limit (2 s): the game still starts', `${(r.ms / 1000).toFixed(1)} s`);
  check(JSON.stringify(await shaPair(C)) === JSON.stringify(origC), '(5) the copy is unchanged (SHA-256)');
  check(r.notify && /longer than 2 s/.test(r.notify) && /FAILED: .*longer than 2 s/.test(r.log), '(5) notified and logged');
  r = launch(C, 'c');
  check(r.code === 0 && r.started && consistent(C) && P.archiveHasMod(C.asar), '(5) the next launch applies normally (a half-made backup is redone)');

  // 6. A stop request during the install step: the install finishes, the files match, the mod is in place.
  fs.copyFileSync(SRC.asar, C.asar); fs.copyFileSync(SRC.exe, C.exe);
  const backupC = path.join(ROOT, 'c', 'backup');
  const manifestC = path.join(backupC, fs.readdirSync(backupC)[0], 'manifest.json');
  const child = spawn(process.execPath, [AUTO], { env: { ...process.env, WLF_MOD_GAME_DIR: C.game, WLF_MOD_BACKUP_DIR: backupC, WLF_MOD_WORK: path.join(ROOT, 'c', 'work') }, stdio: ['ignore', 'pipe', 'pipe'] });
  let outC = ''; child.stdout.on('data', b => { outC += b; }); child.stderr.on('data', b => { outC += b; });
  const exitC = new Promise(res => child.on('exit', code => res(code)));
  let sent = false;
  for (let i = 0; i < 6000 && child.exitCode === null; i++) {
    await new Promise(res => setTimeout(res, 50));
    try { if (JSON.parse(fs.readFileSync(manifestC, 'utf8')).pending) { child.kill('SIGTERM'); sent = true; break; } } catch { /* being written */ }
  }
  const codeC = await exitC;
  check(sent, '(6) SIGTERM sent during the install step (manifest shows the pending install)');
  check(codeC === 0 && consistent(C) && P.archiveHasMod(C.asar) && /finishing it first/.test(outC), '(6) the install step finished; the archive and exe match; exit 0', `exit ${codeC}`);
  check(!JSON.parse(fs.readFileSync(manifestC, 'utf8')).pending, '(6) the manifest no longer shows a pending install');
  done('c');

  // 7. Other failures still start the game: node missing, a different install in the command, no command at all.
  const D = copyGame('d');
  const origD = await shaPair(D);
  r = launch(D, 'd', { WLF_MOD_NODE: '/nonexistent/node' });
  check(r.code === 0 && r.started && argsExact(r, D) && /node was not found/.test(r.notify || ''), '(7) node missing: the game starts, notified');
  const other = [...steamCommand(D)]; other[6] = '/somewhere/else/World League Football.exe';
  r = launch(D, 'd', {}, other);
  check(r.code === 0 && r.started && argsExact(r, D, other) && /not the install this mod manages/.test(r.notify || ''), '(7) a different install in the command: not touched, the game starts, notified');
  check(JSON.stringify(await shaPair(D)) === JSON.stringify(origD), '(7) the copy is unchanged (SHA-256)');
  r = launch(D, 'd', {}, []);
  check(r.code === 1 && /missing %command%/.test(r.notify || '') && /no game command given/.test(r.log), '(7) no game command: exit 1, logged, notified');
  check(fs.readdirSync(path.join(ROOT, 'd')).every(f => !f.startsWith('.wlf-launch-reason')) && fs.readdirSync(P.PROJECT).every(f => !f.startsWith('.wlf-launch-reason')),
    '(7) no reason files left behind');
  done('d');

  console.log(`\nApply adds ${(applyMs / 1000).toFixed(1)} s to startup on these copies; an already-modded start adds ${Math.max(...times)} ms at most.`);
  console.log(`${passed} passed, ${failed} failed`);
}

main().catch(e => { console.log(`FAIL  ${e.stack}`); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* best effort */ }
});
