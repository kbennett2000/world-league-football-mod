// Finding the game: fake Steam layouts for Linux (native, Flatpak, several libraries, spaces in paths) and Windows (registry,
// default folder, libraries on other drives). Linux layouts are real folders under a temporary home; Windows paths are mapped onto
// a temporary folder (C:\X -> <tmp>/C/X) and the registry is a stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseVdf, findGames, steamRoots, libraries, gameFolderFromCommand, realSystem, EXE_NAME, APP_ID } from '../src/app/steam.mjs';
import { libraryVdf, appManifest, makeLinuxSteam } from './fixtures/fake-game.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wlf-steam-'));
const fakeGame = dir => { fs.mkdirSync(path.join(dir, 'resources'), { recursive: true }); fs.writeFileSync(path.join(dir, EXE_NAME), 'x'); fs.writeFileSync(path.join(dir, 'resources', 'app.asar'), 'x'); return dir; };
// Linux layouts are real folders with Linux paths, so they run on Linux only (the Windows tests below run on every OS).
const onLinux = { skip: process.platform === 'win32' && 'Linux layouts (real folders) run on Linux' };
const linuxSys = home => ({ ...realSystem(), platform: 'linux', env: {}, home });

test('VDF: nested blocks, escapes, comments, unquoted tokens, case-insensitive keys', () => {
  const v = parseVdf('// comment\n"LibraryFolders"\n{\n "0" { "path" "D:\\\\Games\\\\Steam \\"Lib\\"" "apps" { "5484940" "1" } }\n  "1" { Path /mnt/a  }\n}\n');
  assert.equal(v.libraryfolders['0'].path, 'D:\\Games\\Steam "Lib"');
  assert.equal(v.libraryfolders['0'].apps['5484940'], '1');
  assert.equal(v.libraryfolders['1'].path, '/mnt/a');
});

test('Linux native Steam: game in a second library whose path has spaces; ~/.steam/steam link is not counted twice', onLinux, () => {
  const home = tmp();
  const lib2 = path.join(home, 'My Games', 'Steam Library 2');
  const dir = fakeGame(makeLinuxSteam(home, { extraLibs: [lib2], gameIn: 1 }));
  const found = findGames(linuxSys(home));
  assert.equal(found.length, 1);
  assert.equal(found[0].dir, dir);
  assert.equal(found[0].kind, 'native');
  assert.ok(found[0].dir.includes('Steam Library 2'));
});

test('Linux: game in the Steam folder itself, and a custom install folder name from the app manifest', onLinux, () => {
  const home = tmp();
  const dir = fakeGame(makeLinuxSteam(home, { gameIn: 0, installdir: 'WLF Custom Dir' }));
  assert.deepEqual(findGames(linuxSys(home)).map(g => g.dir), [dir]);
});

test('Linux: Flatpak Steam only', onLinux, () => {
  const home = tmp();
  const lib2 = path.join(home, 'Flatpak Library');
  const dir = fakeGame(makeLinuxSteam(home, { kind: 'flatpak', extraLibs: [lib2], gameIn: 1 }));
  const found = findGames(linuxSys(home));
  assert.equal(found.length, 1);
  assert.equal(found[0].dir, dir);
  assert.equal(found[0].kind, 'flatpak');
});

test('Linux: native and Flatpak Steam both installed, the game in the Flatpak one', onLinux, () => {
  const home = tmp();
  makeLinuxSteam(home, { kind: 'native', gameIn: 0, installdir: 'Not Here' });
  fs.rmSync(path.join(home, '.local', 'share', 'Steam', 'steamapps', `appmanifest_${APP_ID}.acf`));
  const dir = fakeGame(makeLinuxSteam(home, { kind: 'flatpak', gameIn: 0 }));
  assert.deepEqual(findGames(linuxSys(home)).map(g => [g.dir, g.kind]), [[dir, 'flatpak']]);
});

test('Linux: several libraries; a leftover copy without an app manifest comes after the real install', onLinux, () => {
  const home = tmp();
  const libA = path.join(home, 'lib A'), libB = path.join(home, 'lib B');
  const real = fakeGame(makeLinuxSteam(home, { extraLibs: [libA, libB], gameIn: 2 }));
  const stale = fakeGame(path.join(libA, 'steamapps', 'common', 'World League Football'));
  assert.deepEqual(findGames(linuxSys(home)).map(g => g.dir), [real, stale]);
});

test('Linux: a library listed but missing, a broken libraryfolders.vdf, and no game anywhere: nothing found, no error', onLinux, () => {
  const home = tmp();
  makeLinuxSteam(home, { extraLibs: [path.join(home, 'gone')], gameIn: 0 });
  fs.rmSync(path.join(home, 'gone'), { recursive: true });
  assert.deepEqual(findGames(linuxSys(home)), []);
  fs.writeFileSync(path.join(home, '.local', 'share', 'Steam', 'steamapps', 'libraryfolders.vdf'), '"libraryfolders" { "0" { "path" ');
  assert.deepEqual(findGames(linuxSys(home)), []);
  assert.deepEqual(findGames(linuxSys(tmp())), []);
});

test('Linux: the Steam folders looked in include ~/.steam/steam, ~/.local/share/Steam, Flatpak and Snap', () => {
  const roots = steamRoots({ platform: 'linux', env: {}, home: '/h' }).map(r => `${r.kind}:${r.dir}`);
  for (const want of ['native:/h/.steam/steam', 'native:/h/.local/share/Steam', 'flatpak:/h/.var/app/com.valvesoftware.Steam/.local/share/Steam', 'flatpak:/h/.var/app/com.valvesoftware.Steam/data/Steam', 'snap:/h/snap/steam/common/.local/share/Steam']) {
    assert.ok(roots.includes(want), want);
  }
});

// --- Windows ---------------------------------------------------------------------------------------------------------------
function windowsSys(root, reg = {}, env = {}) {
  const map = p => path.join(root, ...path.win32.normalize(p).replace(/^([A-Za-z]):/, (m, d) => d.toUpperCase()).split('\\').filter(Boolean));
  return {
    platform: 'win32', env, home: 'C:\\Users\\Player',
    exists: p => fs.existsSync(map(p)), read: p => fs.readFileSync(map(p), 'utf8'), realpath: p => p,
    regQuery: (key, value) => reg[`${key}|${value}`] ?? null,
    map,
  };
}
function winSteam(sys, steam, libs, gameIn, installdir = 'World League Football') {
  const all = [steam, ...libs];
  for (const l of all) fs.mkdirSync(sys.map(path.win32.join(l, 'steamapps', 'common')), { recursive: true });
  fs.writeFileSync(sys.map(path.win32.join(steam, 'steamapps', 'libraryfolders.vdf')), libraryVdf(all, gameIn));
  fs.writeFileSync(sys.map(path.win32.join(all[gameIn], 'steamapps', `appmanifest_${APP_ID}.acf`)), appManifest(installdir));
  const dir = path.win32.join(all[gameIn], 'steamapps', 'common', installdir);
  fakeGame(sys.map(dir));
  return dir;
}

test('Windows: Steam folder from the registry (as Steam writes it: lower case, forward slashes), game on another drive with spaces', () => {
  const root = tmp();
  const sys = windowsSys(root, { 'HKCU\\Software\\Valve\\Steam|SteamPath': 'c:/program files (x86)/steam' });
  const dir = winSteam(sys, 'C:\\Program Files (x86)\\Steam', ['D:\\Steam Games\\Library 2'], 1);
  const found = findGames(sys);
  assert.equal(found.length, 1);
  assert.equal(found[0].dir.toLowerCase(), dir.toLowerCase());
  assert.equal(found[0].kind, 'windows');
});

test('Windows: no registry entries: the default Steam folder is used', () => {
  const root = tmp();
  const sys = windowsSys(root, {}, { 'ProgramFiles(x86)': 'C:\\Program Files (x86)' });
  const dir = winSteam(sys, 'C:\\Program Files (x86)\\Steam', [], 0);
  assert.deepEqual(findGames(sys).map(g => g.dir), [dir]);
});

test('Windows: Steam installed elsewhere, found through HKLM InstallPath; three libraries', () => {
  const root = tmp();
  const sys = windowsSys(root, { 'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam|InstallPath': 'E:\\Apps\\Steam' });
  const dir = winSteam(sys, 'E:\\Apps\\Steam', ['F:\\SteamLibrary', 'G:\\More Games'], 2, 'World League Football');
  assert.deepEqual(findGames(sys).map(g => g.dir), [dir]);
  assert.deepEqual(libraries(sys, 'E:\\Apps\\Steam'), ['E:\\Apps\\Steam', 'E:\\Apps\\Steam', 'F:\\SteamLibrary', 'G:\\More Games']);
});

test('Windows: nothing installed: nothing found', () => {
  assert.deepEqual(findGames(windowsSys(tmp())), []);
});

test('the game folder in a Steam launch command (Proton on Linux, and Windows)', () => {
  assert.equal(gameFolderFromCommand(['/s/reaper', 'SteamLaunch', 'AppId=5484940', '--', '/p/proton', 'waitforexitandrun', '/mnt/My Lib/steamapps/common/World League Football/World League Football.exe'], 'linux'),
    '/mnt/My Lib/steamapps/common/World League Football');
  assert.equal(gameFolderFromCommand(['D:\\Steam Games\\steamapps\\common\\World League Football\\world league football.exe', '-novid'], 'win32'),
    'D:\\Steam Games\\steamapps\\common\\World League Football');
  assert.equal(gameFolderFromCommand(['/bin/true', 'x'], 'linux'), null);
});
