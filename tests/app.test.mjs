// The program's own logic: where files go on each OS, the settings file, plain-English messages, command-line parsing, and
// recognising and adopting backups made by earlier versions (./backup in a source checkout).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as P from '../src/patcher.mjs';
import { places, legacyBackupRoots, backupRoots } from '../src/app/places.mjs';
import { ensureSettings, readSettings, defaultSettings, settingsText } from '../src/app/settings.mjs';
import { plain, resolvePicked } from '../src/app/actions.mjs';
import { makeGame } from './fixtures/fake-game.mjs';

process.env.WLF_MOD_NO_MAIN = '1';
const { programArgs } = await import('../src/app/main.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wlf-app-'));

test('places: Linux (~/.local/share, or $XDG_DATA_HOME), Windows (%LOCALAPPDATA%), and the launch-option program for each Steam', () => {
  const l = places({ platform: 'linux', env: {}, home: '/home/p' });
  assert.equal(l.data, '/home/p/.local/share/wlf-mod');
  assert.equal(l.backups, '/home/p/.local/share/wlf-mod/backups');
  assert.equal(l.settings, '/home/p/.local/share/wlf-mod/settings.json');
  assert.equal(l.programCopy('native'), '/home/p/.local/share/wlf-mod/wlf-mod');
  assert.equal(l.programCopy('flatpak'), '/home/p/.var/app/com.valvesoftware.Steam/data/wlf-mod/wlf-mod');
  assert.deepEqual(l.otherBackups, ['/home/p/.var/app/com.valvesoftware.Steam/data/wlf-mod/backups']);
  assert.equal(places({ platform: 'linux', env: { XDG_DATA_HOME: '/x/data' }, home: '/home/p' }).data, '/x/data/wlf-mod');
  const w = places({ platform: 'win32', env: { LOCALAPPDATA: 'C:\\Users\\P\\AppData\\Local' }, home: 'C:\\Users\\P' });
  assert.equal(w.data, 'C:\\Users\\P\\AppData\\Local\\WLF Mod');
  assert.equal(w.backups, 'C:\\Users\\P\\AppData\\Local\\WLF Mod\\backups');
  assert.equal(w.programCopy('windows'), 'C:\\Users\\P\\AppData\\Local\\WLF Mod\\wlf-mod.exe');
  assert.equal(places({ platform: 'win32', env: { USERPROFILE: 'C:\\Users\\Q' }, home: 'C:\\Users\\Q' }).data, 'C:\\Users\\Q\\AppData\\Local\\WLF Mod');
});

test('settings file: created with the defaults and a note per value; notes ignored when read; mistakes explained plainly', () => {
  const dir = tmp(), f = path.join(dir, 'sub', 'settings.json');
  ensureSettings(f);
  const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.ok(raw._about && raw._blessAggression && raw._preMatchBless);
  assert.deepEqual(readSettings(f), defaultSettings());
  fs.writeFileSync(f, settingsText({ ...defaultSettings(), blessAggression: 0 }));
  assert.throws(() => readSettings(f), e => e instanceof P.Refusal && /blessAggression/.test(e.message) && /settings file has a mistake/.test(plain(e)));
  fs.writeFileSync(f, '{ "curseLastName": "x", }');
  assert.throws(() => readSettings(f), e => /settings file has a mistake/.test(plain(e)));
  fs.writeFileSync(f, JSON.stringify({ ...defaultSettings(), unknownThing: 1 }));
  assert.throws(() => readSettings(f), /unknown setting/);
});

test('plain-English messages for the usual refusals', () => {
  assert.match(plain(new P.Refusal('the game appears to be running (pid 1: x)')), /^World League Football is running\. Close the game/);
  assert.match(plain(new P.Refusal("the game's code is not what the mod expects (main.js):\n  - pre-match hook anchor: expected exactly 1")), /changed in a way the mod doesn't recognise/);
  assert.match(plain(new P.Refusal('the archive does not match the exe hash: not an original install.')), /Verify integrity of game files/);
  assert.match(plain(new P.Refusal('revert: the installed files match no backup here')), /no backup of this game version/);
  assert.match(plain(Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })), /enough free disk space/);
  assert.match(plain(new Error('boom')), /^Something went wrong: boom/);
});

test("arguments: a single executable repeats its own path; anything that isn't a command is Steam's game command", () => {
  assert.deepEqual(programArgs(['node', '/x/main.mjs', 'status'], false), ['status']);
  assert.deepEqual(programArgs([process.execPath, process.execPath, 'install', '--yes'], true), ['install', '--yes']);
  assert.deepEqual(programArgs([process.execPath, '/s/reaper', 'SteamLaunch'], true), ['/s/reaper', 'SteamLaunch']);
});

test('a picked folder may be the game folder, its parent, a library, or the exe itself', async () => {
  const lib = tmp(), game = path.join(lib, 'steamapps', 'common', 'World League Football');
  fs.mkdirSync(path.join(game, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(game, P.EXE_NAME), 'x'); fs.writeFileSync(path.join(game, 'resources', 'app.asar'), 'x');
  for (const pick of [game, path.dirname(game), lib, path.join(game, P.EXE_NAME)]) assert.equal(resolvePicked(pick), game, pick);
  assert.equal(resolvePicked(tmp()), null);
});

test('backups: earlier ./backup folders are recognised, and copied into the per-user folder before anything writes to them', async () => {
  const dir = tmp();
  const game = await makeGame(path.join(dir, 'World League Football'));
  const legacy = path.join(dir, 'checkout', 'backup'), mine = path.join(dir, 'home', 'backups');
  // an earlier version applied the mod with its backup in ./backup
  await P.apply({ game: game.game, backup: legacy, config: path.join(P.PROJECT, 'wlf-mod.config.json'), work: path.join(dir, 'w') });
  const legacyFiles = fs.readdirSync(legacy).map(d => path.join(legacy, d));
  const before = JSON.stringify(legacyFiles.map(d => fs.readFileSync(path.join(d, 'manifest.json'), 'utf8')));
  assert.deepEqual(legacyBackupRoots({ exeDir: path.join(dir, 'checkout', 'dist', 'linux'), cwd: dir }), [legacy]);
  const roots = backupRoots({ backups: mine, otherBackups: [] }, [legacy]);
  assert.deepEqual(roots, [mine, legacy]);
  const s = await P.inspect({ game: game.game, backup: roots });
  assert.ok(s.modded && s.consistent && s.ours && !s.ours.primary, 'recognised as modded, with the backup in the old place');
  await P.revert({ game: game.game, backup: roots });
  assert.ok(!P.archiveHasMod(game.asar));
  assert.equal(fs.readdirSync(mine).length, 1, 'the backup was copied into the per-user folder');
  assert.equal(JSON.stringify(legacyFiles.map(d => fs.readFileSync(path.join(d, 'manifest.json'), 'utf8'))), before, 'the old backup is untouched');
  const again = await P.inspect({ game: game.game, backup: roots });
  assert.ok(again.original && again.original.primary, 'from now on the per-user copy is used');
});
