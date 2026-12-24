// End-to-end proof of the standalone program (the built executable for this OS by default), on copies of a game in fake Steam setups.
//
//   npm run build && node tests/e2e-program.mjs
//   WLF_MOD_PROGRAM="node src/app/main.mjs" node tests/e2e-program.mjs           (from source instead)
//   WLF_MOD_E2E_ORIGINALS=<folder with app.asar and the exe> WLF_MOD_E2E_UNPACKED=<app.asar.unpacked folder> node tests/e2e-program.mjs
//                                                                              (copies of the real game instead of the synthetic one)
//
// Linux: each fake home has a Steam folder whose library list points at a library (with spaces in its path) holding the game; the
// program must find it there by itself. The "game" in Steam's command is a script that records its arguments.
//
// Windows: Steam is found through a fake registry entry (HKCU\Software\Valve\Steam SteamPath, only on a CI machine or with
// WLF_MOD_E2E_REGISTRY=1, and never when a real Steam has that entry) and through a fake "Program Files (x86)" folder; library
// folders have spaces in their paths. The game's exe is a real program (a tiny recorder, with the fake game's bytes after it), so
// Steam's command is exactly what Steam runs on Windows: the game's exe, then its arguments. The Windows program is a windowed
// program, so every result is checked by its exit code and its log file, never by console output.
//
//   WLF_MOD_E2E_RUNNABLE=1   on Linux too: the game's exe is the recorder and Steam's command has the Windows shape
//   WLF_MOD_E2E_LOGONLY=1    on Linux too: check results by exit code and log only
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as P from '../src/patcher.mjs';
import { makeGame, copyGame, makeLinuxSteam, makeSteamAt, reinstallAs, AS_BUILD } from './fixtures/fake-game.mjs';

const IS_WIN = process.platform === 'win32';
const RUNNABLE = IS_WIN || !!process.env.WLF_MOD_E2E_RUNNABLE;
const LOG_ONLY = IS_WIN || !!process.env.WLF_MOD_E2E_LOGONLY;
const ROOT = process.env.WLF_MOD_E2E_ROOT || path.join(P.PROJECT, '.work', 'e2e-program');
const BIN = IS_WIN ? path.join(P.PROJECT, 'build', 'win-x64', 'wlf-mod.exe') : path.join(P.PROJECT, 'build', 'linux-x64', 'wlf-mod');
const PROGRAM_NAME = IS_WIN ? 'wlf-mod.exe' : 'wlf-mod';
const PROGRAM = process.env.WLF_MOD_PROGRAM ? process.env.WLF_MOD_PROGRAM.split(' ') : fs.existsSync(BIN) ? [BIN] : [process.execPath, path.join(P.PROJECT, 'src', 'app', 'main.mjs')];
const STANDALONE = PROGRAM.length === 1;
let passed = 0, failed = 0, skipped = 0;
const check = (cond, name, detail = '') => {
  if (cond) { passed++; console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); } else { failed++; process.exitCode = 1; console.log(`FAIL  ${name}${detail ? `: ${String(detail).slice(0, 600)}` : ''}`); }
};
const skip = (name, why) => { skipped++; console.log(`SKIP  ${name}: ${why}`); };
const sha = async d => `${await P.sha256File(d.asar)}/${await P.sha256File(d.exe)}`;
const consistent = d => P.exeIntegrity(fs.readFileSync(d.exe)).hash === P.readHeader(d.asar).hash;
const G_TIMES = [], G_CHECKS = [];
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// Overwrites a game file the test's fake game has just run from: Linux can report it busy (ETXTBSY) for a moment after the program
// exits, and Windows Defender may be scanning it.
function copyOver(from, to) {
  for (let i = 0; ; i++) {
    try { return fs.copyFileSync(from, to); } catch (e) { if (i >= 100 || !['ETXTBSY', 'EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e; sleep(100); }
  }
}
const same = (a, b) => (IS_WIN ? String(a).toLowerCase() === String(b).toLowerCase() : a === b);
const has = (text, part) => (IS_WIN ? String(text).toLowerCase().includes(String(part).toLowerCase()) : String(text).includes(part));

// --- fakes -------------------------------------------------------------------------------------------------------------------
const FAKE = path.join(ROOT, 'fake bin');
let FAKE_GAME, FAKE_NOTIFY, RECORDER = null;
// The recorder (a single executable): as "fake-notify" it records a notification; otherwise it is the game and records its
// arguments, its folder and LD_PRELOAD, then exits with FAKE_EXIT (or stays running for FAKE_SLEEP seconds).
const RECORDER_JS = `
const fs = require('node:fs'), path = require('node:path');
const out = process.env.FAKE_OUT, args = process.argv.slice(2);
if (path.basename(process.execPath).toLowerCase().startsWith('fake-notify')) {
  if (out) fs.appendFileSync(out + '.notify', args[0] + '\\n' + args[1] + '\\n--\\n');
} else if (process.env.FAKE_SLEEP) {
  setTimeout(() => {}, Number(process.env.FAKE_SLEEP) * 1000);
} else {
  if (out) {
    fs.writeFileSync(out + '.args', args.map(a => a + '\\0').join(''));
    fs.writeFileSync(out + '.preload', process.env.LD_PRELOAD === undefined ? 'unset' : process.env.LD_PRELOAD);
    fs.writeFileSync(out + '.cwd', process.cwd());
  }
  process.exitCode = Number(process.env.FAKE_EXIT || 0);
}
`;
async function writeFakes() {
  fs.mkdirSync(FAKE, { recursive: true });
  if (RUNNABLE) {
    const { makeSea } = await import('../tools/build.mjs');
    const ext = IS_WIN ? '.exe' : '';
    RECORDER = await makeSea({ script: RECORDER_JS, out: path.join(FAKE, `recorder${ext}`) });
    FAKE_NOTIFY = path.join(FAKE, `fake-notify${ext}`);
    fs.copyFileSync(RECORDER, FAKE_NOTIFY);
    FAKE_GAME = null; // the game's own exe
  } else {
    FAKE_GAME = path.join(FAKE, 'fake-game.sh'); FAKE_NOTIFY = path.join(FAKE, 'fake-notify.sh');
    fs.writeFileSync(FAKE_GAME, '#!/usr/bin/env bash\nprintf \'%s\\0\' "$@" > "$FAKE_OUT.args"\nprintf \'%s\' "${LD_PRELOAD-unset}" > "$FAKE_OUT.preload"\npwd > "$FAKE_OUT.cwd"\nexit "${FAKE_EXIT:-0}"\n', { mode: 0o755 });
    fs.writeFileSync(FAKE_NOTIFY, '#!/usr/bin/env bash\n{ printf \'%s\\n\' "$1" "$2"; printf -- \'--\\n\'; } >> "$FAKE_OUT.notify"\n', { mode: 0o755 });
  }
}
const tricky = ['with spaces', '', '$HOME', '*', 'quote\'s "double"', 'line\nbreak', 'ünïcødé ✓', '--flag=a b', ';echo pwned', '%command%', '%PATH%', '&& echo pwned', 'C:\\Path With Space\\', 'back\\"slash', '^caret|pipe<>'];
/** Steam's command (%command%). Windows: the game's exe and its arguments. Linux: Steam's launcher chain, the game's exe inside. */
const steamCommand = game => (RUNNABLE ? [path.join(game, P.EXE_NAME), ...tricky]
  : [FAKE_GAME, 'SteamLaunch', 'AppId=5484940', '--', '/fake/proton', 'waitforexitandrun', path.join(game, P.EXE_NAME), ...tricky]);

// --- Windows: Steam's registry entry ------------------------------------------------------------------------------------------
const STEAM_KEY = 'HKCU\\Software\\Valve\\Steam';
const regHas = () => { try { execFileSync('reg', ['query', STEAM_KEY], { stdio: 'ignore', windowsHide: true }); return true; } catch { return false; } };
let REGISTRY = false;
if (IS_WIN) {
  const allowed = process.env.GITHUB_ACTIONS === 'true' || process.env.WLF_MOD_E2E_REGISTRY === '1';
  if (allowed && !regHas()) REGISTRY = true; // a CI machine without Steam: the entry is ours to make and remove
}
function setSteamPath(dir) {
  if (!REGISTRY) return;
  if (dir === null) { try { execFileSync('reg', ['delete', STEAM_KEY, '/f'], { stdio: 'ignore', windowsHide: true }); } catch { /* not there */ } return; }
  // as Steam writes it: lower case, forward slashes
  execFileSync('reg', ['add', STEAM_KEY, '/v', 'SteamPath', '/t', 'REG_SZ', '/d', dir.toLowerCase().replace(/\\/g, '/'), '/f'], { stdio: 'ignore', windowsHide: true });
}

function home(name) {
  const h = path.join(ROOT, name, 'home');
  fs.mkdirSync(h, { recursive: true });
  const local = path.join(h, 'AppData', 'Local');
  return {
    name, home: h, out: path.join(ROOT, name, 'out'), local,
    pf86: path.join(h, 'Program Files (x86)'),
    data: IS_WIN ? path.join(local, 'WLF Mod') : path.join(h, '.local', 'share', 'wlf-mod'),
  };
}
function env(H, extra = {}) {
  const common = { WLF_MOD_NOTIFY: FAKE_NOTIFY, WLF_MOD_NO_OPEN: '1', FAKE_OUT: H.out };
  if (!IS_WIN) return { PATH: process.env.PATH, HOME: H.home, LANG: 'C.UTF-8', ...common, ...extra };
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(WLF_MOD_|FAKE_|LOCALAPPDATA$|APPDATA$|USERPROFILE$|HOME$|PROGRAMFILES)/i.test(k)));
  return { ...base, USERPROFILE: H.home, LOCALAPPDATA: H.local, APPDATA: path.join(H.home, 'AppData', 'Roaming'), 'ProgramFiles(x86)': H.pf86, ProgramFiles: path.join(H.home, 'Program Files'), ...common, ...extra };
}
const logText = H => { try { return fs.readFileSync(path.join(H.data, 'wlf-mod.log'), 'utf8'); } catch { return ''; } };
function run(H, args, { extra = {}, input = '', cwd = H.home, program = PROGRAM } = {}) {
  for (const ext of ['.args', '.notify', '.preload', '.cwd']) fs.rmSync(H.out + ext, { force: true });
  const before = logText(H).length;
  const t = Date.now();
  const r = spawnSync(program[0], [...program.slice(1), ...args], { env: env(H, extra), cwd, encoding: 'utf8', input, timeout: 900000, windowsHide: true });
  const ms = Date.now() - t;
  // a failure notification is sent in the background: give it a moment to arrive
  if (/FAILED/.test(logText(H).slice(before))) for (let i = 0; i < 100 && !fs.existsSync(`${H.out}.notify`); i++) sleep(100);
  const read = ext => (fs.existsSync(H.out + ext) ? fs.readFileSync(H.out + ext, 'utf8') : null);
  const a = read('.args');
  const log = logText(H), newLog = log.slice(before);
  // What the program said: its console output, or (Windows, LOG_ONLY) the lines it added to its log during this run.
  // Windows: when the log says nothing, show what else there is (exit code, start error, any output), so a failure explains itself.
  const out = LOG_ONLY ? (newLog || `(nothing new in the log; exit ${r.status}${r.error ? `, ${r.error.code || r.error.message}` : ''}; output: ${`${r.stdout}${r.stderr}`.trim().slice(0, 400)})`) : `${r.stdout}${r.stderr}`;
  return { code: r.status, out, ms, args: a === null ? null : a.split('\0').slice(0, -1), notify: read('.notify'), preload: read('.preload'), cwd: read('.cwd')?.trim() ?? null, log, newLog, error: r.error };
}

async function pristine() {
  const dir = path.join(ROOT, 'pristine', 'World League Football');
  if (process.env.WLF_MOD_E2E_ORIGINALS) {
    const o = process.env.WLF_MOD_E2E_ORIGINALS, d = P.paths(dir);
    fs.mkdirSync(path.dirname(d.asar), { recursive: true });
    fs.copyFileSync(path.join(o, 'app.asar'), d.asar); fs.copyFileSync(path.join(o, P.EXE_NAME), d.exe);
    fs.cpSync(process.env.WLF_MOD_E2E_UNPACKED, d.unpacked, { recursive: true });
    if (!consistent(d) || P.archiveHasMod(d.asar)) throw new Error('the real originals given are not an unmodded, consistent game');
    return d;
  }
  return makeGame(dir, RUNNABLE ? { exePrefix: fs.readFileSync(RECORDER) } : {});
}
const gameOpts = RUNNABLE ? () => ({ exePrefix: fs.readFileSync(RECORDER) }) : () => ({});

/** Where a scenario's Steam lives: Linux, ~/.local/share/Steam; Windows, the fake "Program Files (x86)\Steam" (found by default). */
function steamFor(H, opts) {
  return IS_WIN ? makeSteamAt(path.join(H.pf86, 'Steam'), opts) : makeLinuxSteam(H.home, opts);
}

// --- the scenarios -----------------------------------------------------------------------------------------------------------
async function main() {
  fs.rmSync(ROOT, { recursive: true, force: true });
  await writeFakes();
  const SRC = await pristine();
  const orig = await sha(SRC);
  console.log(`program: ${PROGRAM.join(' ')}\ngame: ${process.env.WLF_MOD_E2E_ORIGINALS ? `copies of the real game (${process.env.WLF_MOD_E2E_ORIGINALS})` : 'synthetic'}`
    + `${RUNNABLE ? ' (its exe is a runnable recorder; Steam\'s command is the game\'s exe and its arguments)' : ''}\nresults read from: ${LOG_ONLY ? 'exit codes and the log file' : 'exit codes and the console output'}`);

  // A: the game in Steam's second library, with spaces in its path. Windows: Steam found through the registry (as Steam writes it).
  const A = home('a');
  let gameDir;
  if (IS_WIN && REGISTRY) {
    const steam = path.join(A.home, 'Apps', 'Valve Steam');
    gameDir = makeSteamAt(steam, { extraLibs: [path.join(A.home, 'Games', 'Steam Library 2')], gameIn: 1 });
    setSteamPath(steam);
  } else {
    if (IS_WIN) skip('(A) Steam found through the registry', 'the registry is only changed on a CI machine (or with WLF_MOD_E2E_REGISTRY=1); using the default Steam folder');
    gameDir = steamFor(A, { extraLibs: [path.join(A.home, 'Games', 'Steam Library 2')], gameIn: 1 });
  }
  const G = copyGame(SRC.game, gameDir);
  let r = run(A, ['status']);
  check(r.code === 0 && /The mod is not installed\./.test(r.out) && has(r.out, gameDir), `(A1) status finds the game in Steam's second library (spaces in the path)${IS_WIN && REGISTRY ? ', through the registry' : ''}, and says it is not installed`, r.out);
  r = run(A, ['install']);
  check(r.code === 1 && /not confirmed|Nothing was changed/.test(r.out) && !P.archiveHasMod(G.asar), '(A2) install without --yes asks and changes nothing', r.out);
  r = run(A, ['install', '--yes']);
  const copy = path.join(A.data, PROGRAM_NAME);
  check(r.code === 0 && /The mod is installed\./.test(r.out) && P.archiveHasMod(G.asar) && consistent(G), '(A3) install: modded, the archive and exe match', r.out.split('\n').slice(-6).join(' | '));
  check(fs.readdirSync(path.join(A.data, 'backups')).length === 1, `(A3) the original files are backed up in ${IS_WIN ? '%LOCALAPPDATA%\\WLF Mod\\backups' : '~/.local/share/wlf-mod/backups'}`);
  check(fs.existsSync(path.join(A.data, 'settings.json')) && JSON.parse(fs.readFileSync(path.join(A.data, 'settings.json'), 'utf8'))._about, '(A3) a settings file with notes was created');
  if (STANDALONE) check(fs.existsSync(copy) && r.out.includes(`"${copy}" %command%`), `(A3) the program copied itself to ${IS_WIN ? '%LOCALAPPDATA%\\WLF Mod' : '~/.local/share/wlf-mod'} and shows the launch option`, r.out.match(/"[^"\n]*" %command%/)?.[0]);
  if (STANDALONE) {
    const lf = path.join(A.data, 'steam-launch-option.txt');
    check(fs.existsSync(lf) && fs.readFileSync(lf, 'utf8').trim() === `"${copy}" %command%` && r.out.includes(lf), '(A3) the same line is saved in steam-launch-option.txt, and the message says where', lf);
  }
  let v; try { v = await P.verify({ game: G.game, quiet: true }); } catch (e) { v = null; console.log(e.message); }
  check(!!v, '(A3) patch verify passes on the result');
  r = run(A, ['status']);
  check(r.code === 0 && /The mod is installed\./.test(r.out) && /match your settings file/.test(r.out) && /Backup of the original game files/.test(r.out), '(A4) status: installed, settings match, backup shown', r.out);
  r = run(A, ['install', '--yes']);
  check(r.code === 0 && /already installed/.test(r.out), '(A5) install again: already installed, nothing changed');
  const modded = await sha(G);

  if (!LOG_ONLY) {
    // Menu (text version, as in a terminal): Check status, then Quit.
    r = run(A, ['menu'], { extra: { WLF_MOD_UI: 'tty' }, input: '3\n5\n' });
    check(r.code === 0 && /1\. Install the mod/.test(r.out) && /4\. Open settings/.test(r.out) && /The mod is installed\./.test(r.out), '(A6) the menu lists Install, Remove, Check status, Open settings; Check status works');
    r = run(A, ['menu'], { extra: { WLF_MOD_UI: 'tty' }, input: '4\n5\n' });
    check(/settings file is here/.test(r.out) && r.out.includes(path.join(A.data, 'settings.json')), '(A6) Open settings gives the settings file');
  } else {
    r = run(A, ['settings']);
    check(r.code === 0 && /settings file is here/.test(r.out) && r.out.includes(path.join(A.data, 'settings.json')), '(A6) Open settings gives the settings file', r.out);
  }

  // The game is running: nothing is touched.
  let fakeRunning;
  if (RUNNABLE) {
    const running = path.join(ROOT, 'running', P.EXE_NAME);
    fs.mkdirSync(path.dirname(running), { recursive: true }); fs.copyFileSync(RECORDER, running);
    fakeRunning = spawn(running, [], { stdio: 'ignore', env: { ...process.env, FAKE_SLEEP: '120' }, windowsHide: true });
  } else fakeRunning = spawn('bash', ['-c', 'exec -a "World League Football.exe" sleep 60'], { stdio: 'ignore' });
  sleep(IS_WIN ? 1500 : 300);
  r = run(A, ['remove', '--yes']);
  fakeRunning.kill();
  await new Promise(res => { if (fakeRunning.exitCode !== null || fakeRunning.signalCode !== null) res(); else fakeRunning.on('exit', res); });
  check(r.code === 3 && /World League Football is running\. Close the game/.test(r.out) && await sha(G) === modded, '(A7) while the game runs: refused in plain English, nothing changed', r.out.split('\n').filter(Boolean).pop());

  // Settings changed in the file: install puts them in.
  const sf = path.join(A.data, 'settings.json');
  const st = JSON.parse(fs.readFileSync(sf, 'utf8')); st.blessLastName = 'Blessed One'; fs.writeFileSync(sf, JSON.stringify(st, null, 2));
  r = run(A, ['status']);
  check(/settings file has changed/.test(r.out), '(A8) status notices the changed settings file');
  r = run(A, ['install', '--yes']);
  check(r.code === 0 && P.installedConfig(G.asar)?.blessLastName === 'Blessed One', '(A8) install puts the new settings into the game');
  st.blessLastName = 'bless'; fs.writeFileSync(sf, JSON.stringify(st, null, 2));
  r = run(A, ['install', '--yes']);
  check(await sha(G) === modded, '(A8) and back: byte-identical to the first install (reproducible)');

  // Remove.
  r = run(A, ['remove', '--yes']);
  check(r.code === 0 && /The mod is removed/.test(r.out) && /clear it/.test(r.out) && await sha(G) === orig, '(A9) remove: the original files are back, byte-identical; tells the player to clear the launch option', r.out);
  r = run(A, ['remove', '--yes']);
  check(r.code === 0 && /not installed/.test(r.out), '(A9) remove again: nothing to remove');

  // B: the Steam launch option ("<program>" %command%), using the copy Steam would point at, started in the game's folder as Steam does.
  const wrapper = STANDALONE ? [copy] : PROGRAM;
  const cmdA = steamCommand(G.game);
  r = run(A, cmdA, { program: wrapper, cwd: G.game, extra: { FAKE_EXIT: '7', ...(IS_WIN ? {} : { LD_PRELOAD: '/steam/fake-overlay.so' }) } });
  check(r.code === 7 && JSON.stringify(r.args) === JSON.stringify(cmdA.slice(1)), `(B1) unmodded build at game start: the game starts with exactly the same ${cmdA.length - 1} arguments (spaces, quotes, empty, newline, %, &, ^, trailing backslash), and its exit code (7) comes back`, r.args ? JSON.stringify(r.args) : r.newLog);
  check(P.archiveHasMod(G.asar) && consistent(G) && await sha(G) === modded && r.notify === null, '(B1) the mod was applied before the game started (byte-identical to the menu install), no notification', r.notify || '');
  check(r.cwd !== null && same(r.cwd, G.game), "(B1) the game runs in its own folder, as Steam started it", r.cwd);
  check(/ok after \d+ ms: mod applied and verified/.test(r.newLog) && /the game exited \(code 7\)/.test(r.newLog), '(B1) the log says the mod was applied, and the game\'s exit code');
  if (!IS_WIN) check(r.preload === '/steam/fake-overlay.so', "(B1) Steam's LD_PRELOAD still reaches the game");
  const applyMs = r.ms;
  const times = [];
  for (let i = 0; i < 3; i++) { r = run(A, cmdA, { program: wrapper, cwd: G.game }); times.push(r.ms); }
  check(r.code === 0 && JSON.stringify(r.args) === JSON.stringify(cmdA.slice(1)) && await sha(G) === modded && /ok after \d+ ms: already modded/.test(r.newLog), '(B2) already modded: the game starts at once, nothing changed', `${times.join(', ')} ms`);
  // settings changed: reinstalled at game start
  st.curseAggression = 50; fs.writeFileSync(sf, JSON.stringify(st, null, 2));
  r = run(A, cmdA, { program: wrapper, cwd: G.game });
  check(r.code === 0 && r.args && P.installedConfig(G.asar)?.curseAggression === 50, '(B3) settings file changed: reinstalled at game start with the new settings');
  st.curseAggression = 99; fs.writeFileSync(sf, JSON.stringify(st, null, 2));
  r = run(A, cmdA, { program: wrapper, cwd: G.game });
  // half-finished install: archive swapped, exe not
  copyOver(SRC.exe, G.exe);
  check(!consistent(G), '(B4) set up: archive patched, exe original (the game would refuse to start)');
  r = run(A, cmdA, { program: wrapper, cwd: G.game });
  check(r.code === 0 && r.args && consistent(G) && P.archiveHasMod(G.asar) && /repair|REPAIRED/i.test(r.newLog + r.out), '(B4) repaired from the backup, applied again, the game starts');
  // time limit
  copyOver(SRC.asar, G.asar); copyOver(SRC.exe, G.exe);
  r = run(A, cmdA, { program: wrapper, cwd: G.game, extra: { WLF_MOD_LAUNCH_LIMIT: '1' } });
  const limited = await sha(G);
  check(r.code === 0 && r.args && (limited === orig || limited === modded) && consistent(G), '(B5) 1 s time limit: the game starts, and the game files are consistent (unchanged, or the install finished)', limited === orig ? 'unchanged' : 'install finished');
  check(limited === modded || (r.notify && /mod not applied/.test(r.notify) && /started without the mod/.test(r.notify)), '(B5) a notification says the mod was not applied and why', (r.notify || '').replace(/\n/g, ' | ').slice(0, 200));
  r = run(A, cmdA, { program: wrapper, cwd: G.game });
  check(r.code === 0 && P.archiveHasMod(G.asar) && consistent(G), '(B5) the next start applies the mod normally');
  setSteamPath(null);

  // C: a game build the mod doesn't recognise (an anchor renamed): the game still starts, unmodded, with a notification.
  const C = home('c');
  const cDir = steamFor(C, { gameIn: 0 });
  const CG = await makeGame(cDir, { renameAnchor: P.HOOK_ANCHOR, build: 'broken', ...gameOpts() });
  const cOrig = await sha(CG);
  const cmdC = steamCommand(CG.game);
  r = run(C, cmdC, { cwd: CG.game });
  check(r.code === 0 && JSON.stringify(r.args) === JSON.stringify(cmdC.slice(1)), `(C1) broken anchor: the game still starts with exactly the same arguments${IS_WIN ? ' (Steam found in the default "Program Files (x86)" folder)' : ''}`, r.args ? '' : r.newLog);
  check(await sha(CG) === cOrig && !P.archiveHasMod(CG.asar), '(C1) the game files are unchanged');
  check(r.notify && /mod not applied/.test(r.notify) && /doesn't recognise/.test(r.notify) && /FAILED/.test(r.log) && /prepareNextMatchParts/.test(r.log), '(C1) the notification says why in plain English; the log names the anchor', (r.notify || '').split('\n')[1]);
  r = run(C, ['install', '--yes']);
  check(r.code === 3 && /doesn't recognise/.test(r.out) && await sha(CG) === cOrig, '(C2) the menu install refuses the same way, nothing changed', r.out);

  // D: backups made by an earlier version (./backup in a source checkout) are recognised and used.
  const D = home('d');
  const dDir = steamFor(D, { gameIn: 0 });
  const DG = copyGame(SRC.game, dDir);
  const checkout = path.join(ROOT, 'd', 'checkout');
  await P.apply({ game: DG.game, backup: path.join(checkout, 'backup'), config: path.join(P.PROJECT, 'wlf-mod.config.json'), work: path.join(ROOT, 'd', 'w') });
  const legacyManifest = () => fs.readdirSync(path.join(checkout, 'backup')).map(x => fs.readFileSync(path.join(checkout, 'backup', x, 'manifest.json'), 'utf8')).join();
  const lm = legacyManifest();
  r = run(D, ['status'], { cwd: checkout });
  check(/The mod is installed\./.test(r.out) && r.out.includes(path.join(checkout, 'backup')), '(D1) a game modded by the earlier version is recognised, with its backup in ./backup', r.out);
  if (STANDALONE) check(/choose "Install the mod": it sets up the program/.test(r.out) && !/%command%/.test(r.out), '(D1) status shows no launch option before the program copy exists (it points to Install instead)');
  r = run(D, ['install', '--yes'], { cwd: checkout });
  check(r.code === 0 && /already installed/.test(r.out) && fs.readdirSync(path.join(D.data, 'backups')).length === 1 && legacyManifest() === lm,
    '(D1) Install on it: already installed; the old backup is copied into the per-user folder (and left untouched)', r.out);
  if (STANDALONE) {
    const steamWrapper = path.join(D.data, PROGRAM_NAME);
    const cmdD = steamCommand(DG.game);
    r = run(D, cmdD, { program: [steamWrapper], cwd: DG.game });
    check(r.code === 0 && JSON.stringify(r.args) === JSON.stringify(cmdD.slice(1)) && P.archiveHasMod(DG.asar), '(D1) the launch option works from the per-user copy (started in the game folder, as Steam does)');
  }
  r = run(D, ['remove', '--yes'], { cwd: checkout });
  check(r.code === 0 && await sha(DG) === orig, '(D2) remove works from that backup: original files back, byte-identical');
  check(legacyManifest() === lm && fs.readdirSync(path.join(D.data, 'backups')).length === 1, '(D2) the old backup is untouched; it was copied into the per-user folder');

  // G: which mod is in the game. The program updates an older or different mod (also one from 1.0.0, which has no version stamp,
  // and a code-only change with the same settings), by Install and by the launch option; it never replaces a newer one; an
  // up-to-date game is left alone; a failed update leaves a game that starts. Install also replaces an older launch-option copy.
  {
    const H = home('g');
    const gDir = steamFor(H, { gameIn: 0 });
    const GG = copyGame(SRC.game, gDir);
    r = run(H, ['install', '--yes']);
    const mine = P.modBuild();
    check(r.code === 0 && JSON.stringify(P.installedBuild(GG.asar)) === JSON.stringify(mine), `(G0) an install carries the mod's version stamp (version ${mine.version}, ${mine.code})`);
    const current = await sha(GG);
    const roots = [path.join(H.data, 'backups')];
    const backupsNow = () => fs.readdirSync(roots[0]).flatMap(x => ['app.asar', P.EXE_NAME].map(f => P.sha256(fs.readFileSync(path.join(roots[0], x, f))))).join();
    const originals = backupsNow();
    const wrapperG = STANDALONE ? [path.join(H.data, PROGRAM_NAME)] : PROGRAM;
    const cmdG = steamCommand(GG.game);
    const upToDate = async () => JSON.stringify(P.installedBuild(GG.asar)) === JSON.stringify(mine) && consistent(GG) && await sha(GG) === current;

    await reinstallAs(GG.game, roots, AS_BUILD.different);
    r = run(H, ['status']);
    check(/Mod in the game: version /.test(r.out) && /different build of version/.test(r.out), '(G1) Check status: a different build of the same version is in the game, and says how to update', r.out.split('\n').filter(l => /Mod in the game|build of|newer|up to date/.test(l)).join(' | '));
    r = run(H, ['install', '--yes']);
    check(r.code === 0 && /updated to version/.test(r.out) && await upToDate(), '(G1) code-only change, same settings: Install updates the game, byte-identical to a fresh install', r.out.split('\n')[0]);
    await reinstallAs(GG.game, roots, AS_BUILD.different);
    r = run(H, cmdG, { program: wrapperG, cwd: GG.game });
    check(r.code === 0 && JSON.stringify(r.args) === JSON.stringify(cmdG.slice(1)) && /mod updated and verified \(the game has a different build/.test(r.newLog) && await upToDate() && r.notify === null,
      '(G2) code-only change, same settings: the launch option updates it, then starts the game', (r.newLog.match(/ok after [^\n]*/) || [r.newLog.slice(-300)])[0]);

    await reinstallAs(GG.game, roots, AS_BUILD.v100);
    r = run(H, ['status']);
    check(/Mod in the game: version 1\.0\.0 \(or earlier\)/.test(r.out) && /A newer version of the mod \(/.test(r.out), '(G3) Check status names a 1.0.0 install and says a newer version is in the program');
    r = run(H, cmdG, { program: wrapperG, cwd: GG.game });
    check(r.code === 0 && r.args && /older mod \(version 1\.0\.0 \(or earlier\)\)/.test(r.newLog) && await upToDate(), '(G3) a 1.0.0 install with the same settings is updated by the launch option');
    await reinstallAs(GG.game, roots, AS_BUILD.older);
    r = run(H, ['install', '--yes']);
    check(r.code === 0 && await upToDate(), '(G3) an older version is updated by Install');

    const times = [], checks = [];
    for (let i = 0; i < 3; i++) {
      r = run(H, cmdG, { program: wrapperG, cwd: GG.game }); times.push(r.ms);
      checks.push(Number(r.newLog.match(/check: (\d+) ms/)?.[1]));
    }
    check(r.code === 0 && r.args && /already modded, up to date/.test(r.newLog) && await upToDate(), '(G4) up to date: left untouched, the game starts', `whole start ${times.join(', ')} ms; the version check itself ${checks.join(', ')} ms`);
    G_TIMES.push(...times); G_CHECKS.push(...checks);

    await reinstallAs(GG.game, roots, AS_BUILD.newer);
    const newer = await sha(GG);
    r = run(H, cmdG, { program: wrapperG, cwd: GG.game });
    check(r.code === 0 && JSON.stringify(r.args) === JSON.stringify(cmdG.slice(1)) && await sha(GG) === newer && /newer mod \(version 9\.9\.9\)/.test(r.newLog) && r.notify === null,
      '(G5) a newer mod in the game: the launch option leaves it alone and starts the game');
    r = run(H, ['install', '--yes']);
    check(r.code !== 0 && /already has a newer version of the mod \(9\.9\.9\)/.test(r.out) && await sha(GG) === newer, '(G5) Install refuses to downgrade it, nothing changed', r.out.split('\n')[0]);
    r = run(H, ['status']);
    check(/The game has a newer version of the mod than this program/.test(r.out), '(G5) Check status says the game has the newer mod');

    // a failed update: the backup of the originals damaged -> the game keeps its earlier mod, starts, and a notification says so
    await reinstallAs(GG.game, roots, AS_BUILD.older);
    const olderSha = await sha(GG);
    const bAsar = path.join(roots[0], fs.readdirSync(roots[0])[0], 'app.asar'), good = fs.readFileSync(bAsar);
    fs.appendFileSync(bAsar, 'damage');
    r = run(H, cmdG, { program: wrapperG, cwd: GG.game });
    check(r.code === 0 && JSON.stringify(r.args) === JSON.stringify(cmdG.slice(1)) && await sha(GG) === olderSha && consistent(GG), '(G6) a failed update (damaged backup): the game starts, with the mod it had, files unchanged');
    check(!!r.notify && /mod not updated/.test(r.notify) && /with the mod it already had/.test(r.notify), '(G6) a notification says the mod was not updated and why', (r.notify || '').replace(/\n/g, ' | ').slice(0, 240));
    fs.writeFileSync(bAsar, good);
    r = run(H, cmdG, { program: wrapperG, cwd: GG.game });
    check(r.code === 0 && await upToDate(), '(G6) with the backup whole again, the next start updates it');
    check(backupsNow() === originals, '(G) the backed-up originals were never changed');

    if (STANDALONE) {
      // the launch-option copy: a newly downloaded program replaces an older copy; an older program never replaces a newer copy
      const copyG = path.join(H.data, PROGRAM_NAME), note = `${copyG}.version.json`;
      check(fs.existsSync(note) && JSON.parse(fs.readFileSync(note, 'utf8')).code === mine.code, '(G7) the launch-option copy has a version note beside it');
      fs.writeFileSync(copyG, 'an older program'); fs.writeFileSync(note, JSON.stringify({ version: '1.0.0', code: 'old' }));
      r = run(H, ['install', '--yes']);
      check(fs.readFileSync(copyG).equals(fs.readFileSync(BIN)) && JSON.parse(fs.readFileSync(note, 'utf8')).version === mine.version, '(G7) Install in a newly downloaded program replaces an older launch-option copy');
      fs.writeFileSync(copyG, 'an older program'); fs.rmSync(note);
      r = run(H, ['install', '--yes']);
      check(fs.readFileSync(copyG).equals(fs.readFileSync(BIN)), '(G7) ... also a copy made by 1.0.0 (no version note)');
      fs.writeFileSync(copyG, 'a newer program'); fs.writeFileSync(note, JSON.stringify({ version: '9.9.9', code: 'new' }));
      r = run(H, ['install', '--yes']);
      check(fs.readFileSync(copyG, 'utf8') === 'a newer program', '(G7) an older program never replaces a newer launch-option copy');
    }
  }

  // E: no Steam at all: not found (and --game works).
  const E = home('e');
  r = run(E, ['status']);
  check(r.code === 1 && /wasn't found/.test(r.out) && /--game/.test(r.out), '(E1) no Steam: "not found", with the --game hint', r.out);
  const eGame = copyGame(SRC.game, path.join(ROOT, 'e', 'Somewhere Else', 'World League Football'));
  r = run(E, ['status', '--game', eGame.game]);
  check(r.code === 0 && /The mod is not installed\./.test(r.out), '(E2) --game gives the folder by hand');

  if (!IS_WIN) {
    // F: Flatpak Steam.
    const F = home('f');
    const fDir = makeLinuxSteam(F.home, { kind: 'flatpak', extraLibs: [path.join(F.home, 'Flatpak Games')], gameIn: 1 });
    const FG = copyGame(SRC.game, fDir);
    r = run(F, ['install', '--yes']);
    const fCopy = path.join(F.home, '.var', 'app', 'com.valvesoftware.Steam', 'data', 'wlf-mod', 'wlf-mod');
    check(r.code === 0 && P.archiveHasMod(FG.asar), '(F1) Flatpak Steam: the game is found and the mod installed');
    if (STANDALONE) check(fs.existsSync(fCopy) && r.out.includes(`"${fCopy}" %command%`), "(F1) the launch-option program goes where Flatpak Steam's sandbox can see it", fCopy);

    // Steam's own runtime libraries (LD_LIBRARY_PATH as Steam sets it) don't stop the program.
    const runtime = path.join(os.homedir(), '.steam', 'steam', 'ubuntu12_32', 'steam-runtime', 'run.sh');
    if (STANDALONE && fs.existsSync(runtime)) {
      const rr = spawnSync(runtime, [BIN, 'version'], { encoding: 'utf8', timeout: 60000 });
      check(rr.status === 0 && rr.stdout.trim().split('\n').pop() === JSON.parse(fs.readFileSync(path.join(P.PROJECT, 'package.json'), 'utf8')).version, "(R) the program runs inside Steam's runtime environment (steam-runtime/run.sh)", (rr.stdout + rr.stderr).trim().split('\n').pop());
    }
  }

  console.log(`\nAt game start, an install adds ${(applyMs / 1000).toFixed(1)} s; an already-modded start adds ${Math.max(...times)} ms at most.`);
  if (G_TIMES.length) console.log(`Up-to-date starts with the version check: ${Math.max(...G_TIMES)} ms at most for the whole start; the check itself ${Math.max(...G_CHECKS)} ms at most.`);
  console.log(`${passed} passed, ${failed} failed${skipped ? `, ${skipped} skipped` : ''}`);
}

main().catch(e => { console.log(`FAIL  ${e.stack} syscall=${e.syscall}`); process.exitCode = 1; }).finally(() => {
  setSteamPath(null);
  if (!process.env.WLF_MOD_KEEP) { try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch (e) { console.log(`(could not remove ${ROOT}: ${e.message})`); } }
});
