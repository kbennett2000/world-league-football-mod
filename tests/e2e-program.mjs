// End-to-end proof of the standalone program (the built Linux executable by default), on copies of a game in fake Steam homes.
//
//   npm run build && node tests/e2e-program.mjs
//   WLF_MOD_PROGRAM="node src/app/main.mjs" node tests/e2e-program.mjs           (from source instead)
//   WLF_MOD_E2E_ORIGINALS=<folder with app.asar and the exe> WLF_MOD_E2E_UNPACKED=<app.asar.unpacked folder> node tests/e2e-program.mjs
//                                                                              (copies of the real game instead of the synthetic one)
//
// Each fake home has a Steam folder whose library list points at a library (with spaces in its path) holding the game. The program
// must find it there by itself. Notifications go to a fake notifier; the "game" is a script that records its arguments.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as P from '../src/patcher.mjs';
import { makeGame, copyGame, makeLinuxSteam } from './fixtures/fake-game.mjs';

const ROOT = path.join(P.PROJECT, '.work', 'e2e-program');
const BIN = path.join(P.PROJECT, 'build', 'linux-x64', 'wlf-mod');
const PROGRAM = process.env.WLF_MOD_PROGRAM ? process.env.WLF_MOD_PROGRAM.split(' ') : fs.existsSync(BIN) ? [BIN] : [process.execPath, path.join(P.PROJECT, 'src', 'app', 'main.mjs')];
const STANDALONE = PROGRAM.length === 1;
let passed = 0, failed = 0;
const check = (cond, name, detail = '') => {
  if (cond) { passed++; console.log(`PASS  ${name}${detail ? `: ${detail}` : ''}`); } else { failed++; process.exitCode = 1; console.log(`FAIL  ${name}${detail ? `: ${String(detail).slice(0, 600)}` : ''}`); }
};
const sha = async d => `${await P.sha256File(d.asar)}/${await P.sha256File(d.exe)}`;
const consistent = d => P.exeIntegrity(fs.readFileSync(d.exe)).hash === P.readHeader(d.asar).hash;

// --- fakes -------------------------------------------------------------------------------------------------------------------
const FAKE = path.join(ROOT, 'fake bin');
const FAKE_GAME = path.join(FAKE, 'fake-game.sh'), FAKE_NOTIFY = path.join(FAKE, 'fake-notify.sh');
function writeFakes() {
  fs.mkdirSync(FAKE, { recursive: true });
  fs.writeFileSync(FAKE_GAME, '#!/usr/bin/env bash\nprintf \'%s\\0\' "$@" > "$FAKE_OUT.args"\nprintf \'%s\' "${LD_PRELOAD-unset}" > "$FAKE_OUT.preload"\nexit "${FAKE_EXIT:-0}"\n', { mode: 0o755 });
  fs.writeFileSync(FAKE_NOTIFY, '#!/usr/bin/env bash\n{ printf \'%s\\n\' "$1" "$2"; printf -- \'--\\n\'; } >> "$FAKE_OUT.notify"\n', { mode: 0o755 });
}
const tricky = ['with spaces', '', '$HOME', '*', 'quote\'s "double"', 'line\nbreak', 'ünïcødé ✓', '--flag=a b', ';echo pwned', '%command%'];
const steamCommand = game => [FAKE_GAME, 'SteamLaunch', 'AppId=5484940', '--', '/fake/proton', 'waitforexitandrun', path.join(game, P.EXE_NAME), ...tricky];

function home(name) {
  const h = path.join(ROOT, name, 'home');
  fs.mkdirSync(h, { recursive: true });
  return { name, home: h, out: path.join(ROOT, name, 'out'), data: path.join(h, '.local', 'share', 'wlf-mod') };
}
function env(H, extra = {}) {
  return { PATH: process.env.PATH, HOME: H.home, LANG: 'C.UTF-8', WLF_MOD_NOTIFY: FAKE_NOTIFY, WLF_MOD_NO_OPEN: '1', FAKE_OUT: H.out, ...extra };
}
function run(H, args, { extra = {}, input = '', cwd = H.home, program = PROGRAM } = {}) {
  for (const ext of ['.args', '.notify', '.preload']) fs.rmSync(H.out + ext, { force: true });
  const t = Date.now();
  const r = spawnSync(program[0], [...program.slice(1), ...args], { env: env(H, extra), cwd, encoding: 'utf8', input, timeout: 900000 });
  const ms = Date.now() - t;
  // a failure notification is sent in the background: give it a moment to arrive
  const logText = () => { try { return fs.readFileSync(path.join(H.data, 'wlf-mod.log'), 'utf8'); } catch { return ''; } };
  if (/FAILED/.test(logText().split('\n').slice(-6).join('\n'))) for (let i = 0; i < 40 && !fs.existsSync(`${H.out}.notify`); i++) spawnSync('sleep', ['0.1']);
  const read = ext => (fs.existsSync(H.out + ext) ? fs.readFileSync(H.out + ext, 'utf8') : null);
  const a = read('.args');
  return { code: r.status, out: `${r.stdout}${r.stderr}`, ms, args: a === null ? null : a.split('\0').slice(0, -1), notify: read('.notify'), preload: read('.preload'), log: logText() };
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
  return makeGame(dir);
}

// --- the scenarios -----------------------------------------------------------------------------------------------------------
async function main() {
  fs.rmSync(ROOT, { recursive: true, force: true });
  writeFakes();
  const SRC = await pristine();
  const orig = await sha(SRC);
  console.log(`program: ${PROGRAM.join(' ')}\ngame: ${process.env.WLF_MOD_E2E_ORIGINALS ? `copies of the real game (${process.env.WLF_MOD_E2E_ORIGINALS})` : 'synthetic'}`);

  // A: native Steam, the game in a second library with spaces in its path.
  const A = home('a');
  const gameDir = makeLinuxSteam(A.home, { extraLibs: [path.join(A.home, 'Games', 'Steam Library 2')], gameIn: 1 });
  const G = copyGame(SRC.game, gameDir);
  let r = run(A, ['status']);
  check(r.code === 0 && /The mod is not installed\./.test(r.out) && r.out.includes(gameDir), '(A1) status finds the game in Steam\'s second library (spaces in the path) and says it is not installed', r.out);
  r = run(A, ['install']);
  check(r.code === 1 && /not confirmed/.test(r.out) && !P.archiveHasMod(G.asar), '(A2) install without --yes asks and changes nothing');
  r = run(A, ['install', '--yes']);
  const copy = path.join(A.data, 'wlf-mod');
  check(r.code === 0 && /The mod is installed\./.test(r.out) && P.archiveHasMod(G.asar) && consistent(G), '(A3) install: modded, the archive and exe match', r.out.split('\n').slice(-6).join(' | '));
  check(fs.readdirSync(path.join(A.data, 'backups')).length === 1, '(A3) the original files are backed up in ~/.local/share/wlf-mod/backups');
  check(fs.existsSync(path.join(A.data, 'settings.json')) && JSON.parse(fs.readFileSync(path.join(A.data, 'settings.json'), 'utf8'))._about, '(A3) a settings file with notes was created');
  if (STANDALONE) check(fs.existsSync(copy) && r.out.includes(`"${copy}" %command%`), '(A3) the program copied itself to ~/.local/share/wlf-mod and shows the launch option', r.out.match(/".*" %command%/)?.[0]);
  let v; try { v = await P.verify({ game: G.game, quiet: true }); } catch (e) { v = null; console.log(e.message); }
  check(!!v, '(A3) patch verify passes on the result');
  r = run(A, ['status']);
  check(/The mod is installed\./.test(r.out) && /match your settings file/.test(r.out) && /Backup of the original game files/.test(r.out), '(A4) status: installed, settings match, backup shown');
  r = run(A, ['install', '--yes']);
  check(r.code === 0 && /already installed/.test(r.out), '(A5) install again: already installed, nothing changed');
  const modded = await sha(G);

  // Menu (text version, as in a terminal): Check status, then Quit.
  r = run(A, ['menu'], { extra: { WLF_MOD_UI: 'tty' }, input: '3\n5\n' });
  check(r.code === 0 && /1\. Install the mod/.test(r.out) && /4\. Open settings/.test(r.out) && /The mod is installed\./.test(r.out), '(A6) the menu lists Install, Remove, Check status, Open settings; Check status works');
  r = run(A, ['menu'], { extra: { WLF_MOD_UI: 'tty' }, input: '4\n5\n' });
  check(/settings file is here/.test(r.out) && r.out.includes(path.join(A.data, 'settings.json')), '(A6) Open settings gives the settings file');

  // The game is running: nothing is touched.
  const fakeRunning = spawn('bash', ['-c', 'exec -a "World League Football.exe" sleep 60'], { stdio: 'ignore' });
  await new Promise(res => setTimeout(res, 300));
  r = run(A, ['remove', '--yes']);
  fakeRunning.kill();
  check(r.code === 3 && /World League Football is running\. Close the game/.test(r.out) && await sha(G) === modded, '(A7) while the game runs: refused in plain English, nothing changed', r.out.split('\n')[0]);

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
  check(r.code === 0 && /The mod is removed/.test(r.out) && /clear it/.test(r.out) && await sha(G) === orig, '(A9) remove: the original files are back, byte-identical; tells the player to clear the launch option');
  r = run(A, ['remove', '--yes']);
  check(r.code === 0 && /not installed/.test(r.out), '(A9) remove again: nothing to remove');

  // B: the Steam launch option ("<program>" %command%), using the copy Steam would point at.
  const wrapper = STANDALONE ? [copy] : PROGRAM;
  r = run(A, steamCommand(G.game), { program: wrapper, extra: { FAKE_EXIT: '7', LD_PRELOAD: '/steam/fake-overlay.so' } });
  check(r.code === 7 && JSON.stringify(r.args) === JSON.stringify(steamCommand(G.game).slice(1)), '(B1) unmodded build at game start: the game starts with exactly the same arguments, and its exit code (7) comes back');
  check(P.archiveHasMod(G.asar) && consistent(G) && await sha(G) === modded && r.notify === null, '(B1) the mod was applied before the game started (byte-identical to the menu install), no notification');
  check(r.preload === '/steam/fake-overlay.so', "(B1) Steam's LD_PRELOAD still reaches the game");
  const applyMs = r.ms;
  const times = [];
  for (let i = 0; i < 3; i++) { r = run(A, steamCommand(G.game), { program: wrapper }); times.push(r.ms); }
  check(r.code === 0 && JSON.stringify(r.args) === JSON.stringify(steamCommand(G.game).slice(1)) && await sha(G) === modded, '(B2) already modded: the game starts at once, nothing changed', `${times.join(', ')} ms`);
  // settings changed: reinstalled at game start
  st.curseAggression = 50; fs.writeFileSync(sf, JSON.stringify(st, null, 2));
  r = run(A, steamCommand(G.game), { program: wrapper });
  check(r.code === 0 && r.args && P.installedConfig(G.asar)?.curseAggression === 50, '(B3) settings file changed: reinstalled at game start with the new settings');
  st.curseAggression = 99; fs.writeFileSync(sf, JSON.stringify(st, null, 2));
  r = run(A, steamCommand(G.game), { program: wrapper });
  // half-finished install: archive swapped, exe not
  fs.copyFileSync(SRC.exe, G.exe);
  check(!consistent(G), '(B4) set up: archive patched, exe original (the game would refuse to start)');
  r = run(A, steamCommand(G.game), { program: wrapper });
  check(r.code === 0 && r.args && consistent(G) && P.archiveHasMod(G.asar) && /repair|REPAIRED/i.test(r.log + r.out), '(B4) repaired from the backup, applied again, the game starts');
  // time limit
  fs.copyFileSync(SRC.asar, G.asar); fs.copyFileSync(SRC.exe, G.exe);
  r = run(A, steamCommand(G.game), { program: wrapper, extra: { WLF_MOD_LAUNCH_LIMIT: '1' } });
  const limited = await sha(G);
  check(r.code === 0 && r.args && (limited === orig || limited === modded) && consistent(G), '(B5) 1 s time limit: the game starts, and the game files are consistent (unchanged, or the install finished)', limited === orig ? 'unchanged' : 'install finished');
  check(limited === modded || (r.notify && /mod not applied/.test(r.notify) && /started without the mod/.test(r.notify)), '(B5) a notification says the mod was not applied and why', (r.notify || '').replace(/\n/g, ' | ').slice(0, 200));
  r = run(A, steamCommand(G.game), { program: wrapper });
  check(r.code === 0 && P.archiveHasMod(G.asar) && consistent(G), '(B5) the next start applies the mod normally');

  // C: a game build the mod doesn't recognise (an anchor renamed): the game still starts, unmodded, with a notification.
  const C = home('c');
  const cDir = makeLinuxSteam(C.home, { gameIn: 0 });
  const CG = await makeGame(cDir, { renameAnchor: P.HOOK_ANCHOR, build: 'broken' });
  const cOrig = await sha(CG);
  r = run(C, steamCommand(CG.game));
  check(r.code === 0 && JSON.stringify(r.args) === JSON.stringify(steamCommand(CG.game).slice(1)), '(C1) broken anchor: the game still starts with exactly the same arguments');
  check(await sha(CG) === cOrig && !P.archiveHasMod(CG.asar), '(C1) the game files are unchanged');
  check(r.notify && /mod not applied/.test(r.notify) && /doesn't recognise/.test(r.notify) && /FAILED/.test(r.log) && /prepareNextMatchParts/.test(r.log), '(C1) the notification says why in plain English; the log names the anchor', (r.notify || '').split('\n')[1]);
  r = run(C, ['install', '--yes']);
  check(r.code === 3 && /doesn't recognise/.test(r.out) && await sha(CG) === cOrig, '(C2) the menu install refuses the same way, nothing changed');

  // D: backups made by an earlier version (./backup in a source checkout) are recognised and used.
  const D = home('d');
  const dDir = makeLinuxSteam(D.home, { gameIn: 0 });
  const DG = copyGame(SRC.game, dDir);
  const checkout = path.join(ROOT, 'd', 'checkout');
  await P.apply({ game: DG.game, backup: path.join(checkout, 'backup'), config: path.join(P.PROJECT, 'wlf-mod.config.json'), work: path.join(ROOT, 'd', 'w') });
  const legacyManifest = () => fs.readdirSync(path.join(checkout, 'backup')).map(x => fs.readFileSync(path.join(checkout, 'backup', x, 'manifest.json'), 'utf8')).join();
  const lm = legacyManifest();
  r = run(D, ['status'], { cwd: checkout });
  check(/The mod is installed\./.test(r.out) && r.out.includes(path.join(checkout, 'backup')), '(D1) a game modded by the earlier version is recognised, with its backup in ./backup');
  if (STANDALONE) check(/choose "Install the mod": it sets up the program/.test(r.out) && !/%command%/.test(r.out), '(D1) status shows no launch option before the program copy exists (it points to Install instead)');
  r = run(D, ['install', '--yes'], { cwd: checkout });
  check(r.code === 0 && /already installed/.test(r.out) && fs.readdirSync(path.join(D.data, 'backups')).length === 1 && legacyManifest() === lm,
    '(D1) Install on it: already installed; the old backup is copied into the per-user folder (and left untouched)');
  if (STANDALONE) {
    const steamWrapper = path.join(D.data, 'wlf-mod');
    r = run(D, steamCommand(DG.game), { program: [steamWrapper], cwd: DG.game });
    check(r.code === 0 && r.args && P.archiveHasMod(DG.asar), '(D1) the launch option works from the per-user copy (started in the game folder, as Steam does)');
  }
  r = run(D, ['remove', '--yes'], { cwd: checkout });
  check(r.code === 0 && await sha(DG) === orig, '(D2) remove works from that backup: original files back, byte-identical');
  check(legacyManifest() === lm && fs.readdirSync(path.join(D.data, 'backups')).length === 1, '(D2) the old backup is untouched; it was copied into the per-user folder');

  // E: no Steam at all: not found (and --game works); Flatpak Steam.
  const E = home('e');
  r = run(E, ['status']);
  check(r.code === 1 && /wasn't found/.test(r.out) && /--game/.test(r.out), '(E1) no Steam: "not found", with the --game hint');
  const eGame = copyGame(SRC.game, path.join(ROOT, 'e', 'Somewhere Else', 'World League Football'));
  r = run(E, ['status', '--game', eGame.game]);
  check(r.code === 0 && /The mod is not installed\./.test(r.out), '(E2) --game gives the folder by hand');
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

  console.log(`\nAt game start, an install adds ${(applyMs / 1000).toFixed(1)} s; an already-modded start adds ${Math.max(...times)} ms at most.`);
  console.log(`${passed} passed, ${failed} failed`);
}

main().catch(e => { console.log(`FAIL  ${e.stack}`); process.exitCode = 1; }).finally(() => { if (!process.env.WLF_MOD_KEEP) fs.rmSync(ROOT, { recursive: true, force: true }); });
