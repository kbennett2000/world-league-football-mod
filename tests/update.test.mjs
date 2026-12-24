// Which mod is in the game, and updating it: the version stamp, the decision (install / update / keep / none) and P.update on a
// synthetic game. The built programs are tested the same way end to end in tests/e2e-program.mjs (Linux and the Windows CI job).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as P from '../src/patcher.mjs';
import { makeGame, reinstallAs, AS_BUILD } from './fixtures/fake-game.mjs';

const CONFIG = path.join(P.PROJECT, 'wlf-mod.config.json');
const cfg = () => P.loadConfig(CONFIG);
const sha = f => P.sha256(fs.readFileSync(f));
const pair = d => `${sha(d.asar)}/${sha(d.exe)}`;
const consistent = d => P.exeIntegrity(fs.readFileSync(d.exe)).hash === P.readHeader(d.asar).hash;

async function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wlfmod-update-'));
  const d = await makeGame(path.join(root, 'game'));
  const backup = path.join(root, 'backup');
  const quiet = console.log; console.log = () => {};
  try { await P.apply({ game: d.dir ?? path.join(root, 'game'), backup, config: CONFIG, work: path.join(root, 'work') }); } finally { console.log = quiet; }
  return { root, game: path.join(root, 'game'), d, backup, work: path.join(root, 'work') };
}
const silently = async fn => { const l = console.log; console.log = () => {}; try { return await fn(); } finally { console.log = l; } };
const backupFiles = backup => fs.readdirSync(backup).flatMap(x => ['app.asar', P.EXE_NAME].map(f => sha(path.join(backup, x, f)))).join();

test('versions compare by number; the stamp names this program\'s version and code fingerprint', () => {
  assert.ok(P.compareVersions('1.10.0', '1.9.9') > 0);
  assert.ok(P.compareVersions('1.0.0', '1.1.0') < 0);
  assert.equal(P.compareVersions('1.1.0', '1.1.0'), 0);
  const mine = P.modBuild();
  assert.equal(mine.version, JSON.parse(fs.readFileSync(path.join(P.PROJECT, 'package.json'), 'utf8')).version);
  assert.match(mine.code, /^[0-9a-f]{16}$/);
  assert.equal(P.buildPanel(cfg()).split('\n')[0], `/* WLF_MOD_BUILD ${JSON.stringify(mine)} */`);
  assert.equal(P.compareBuild(null), 'older', 'no stamp: installed by 1.0.0');
  assert.equal(P.compareBuild({ version: '1.0.9', code: mine.code }), 'older');
  assert.equal(P.compareBuild({ version: mine.version, code: 'beef' }), 'different');
  assert.equal(P.compareBuild({ ...mine }), 'same');
  assert.equal(P.compareBuild({ version: '99.0.0', code: mine.code }), 'newer');
  assert.equal(P.describeBuild(null), 'version 1.0.0 (or earlier)');
});

test('the decision: install, update (code or settings), keep a newer mod, or nothing to do', () => {
  const mine = P.modBuild(), c = cfg();
  assert.equal(P.modPlan({ modded: false }, c).act, 'install');
  assert.deepEqual([P.modPlan({ modded: true, build: { ...mine }, config: c }, c).act], ['none']);
  const v100 = P.modPlan({ modded: true, build: null, config: c }, c);
  assert.deepEqual([v100.act, v100.reason], ['update', 'code'], 'a 1.0.0 install is updated even when the settings match');
  assert.match(v100.why, /older mod \(version 1\.0\.0 \(or earlier\)\)/);
  assert.deepEqual([P.modPlan({ modded: true, build: { version: mine.version, code: 'x' }, config: c }, c).reason], ['code']);
  assert.deepEqual([P.modPlan({ modded: true, build: { ...mine }, config: { ...c, curseAggression: 5 } }, c).reason], ['settings']);
  assert.equal(P.modPlan({ modded: true, build: { version: '9.9.9', code: 'x' }, config: { ...c, curseAggression: 5 } }, c).act, 'keep', 'a newer mod is kept, even with other settings');
  assert.equal(P.modPlan({ modded: true, build: { ...mine }, config: c }, null).act, 'none', 'a settings file with a mistake never forces a reinstall');
});

test('an install carries the stamp; an up-to-date game needs nothing', async () => {
  const t = await setup();
  try {
    const s = await P.inspect({ game: t.game, backup: t.backup, hash: false });
    assert.deepEqual(s.build, P.modBuild());
    assert.equal(P.modPlan(s, cfg()).act, 'none');
    await silently(() => P.verify({ game: t.game }));
  } finally { fs.rmSync(t.root, { recursive: true, force: true }); }
});

for (const [kind, label] of [['v100', 'a 1.0.0 install (no stamp, same settings)'], ['older', 'an older version'], ['different', 'a code-only change with the same settings']]) {
  test(`update: ${label} is replaced by this program's mod, built from the verified backup`, async () => {
    const t = await setup();
    try {
      const originals = backupFiles(t.backup);
      await reinstallAs(t.game, t.backup, AS_BUILD[kind]);
      const s = await P.inspect({ game: t.game, backup: t.backup });
      assert.ok(s.ours, 'the backup knows this install');
      const plan = P.modPlan(s, cfg());
      assert.deepEqual([plan.act, plan.reason], ['update', 'code']);
      const r = await silently(() => P.update({ game: t.game, backup: t.backup, config: CONFIG, work: t.work }));
      assert.ok(consistent(t.d));
      assert.deepEqual(P.installedBuild(t.d.asar), P.modBuild());
      assert.deepEqual(P.installedConfig(t.d.asar), cfg());
      await silently(() => P.verify({ game: t.game }));
      assert.equal(backupFiles(t.backup), originals, 'the backed-up originals are untouched');
      assert.ok(!fs.existsSync(t.work), 'no work folder left');
      // byte-identical to a fresh install of this program's mod
      await silently(() => P.revert({ game: t.game, backup: t.backup }));
      const fresh = await silently(() => P.apply({ game: t.game, backup: t.backup, config: CONFIG, work: t.work }));
      assert.equal(fresh.asarSha, r.asarSha);
      assert.equal(fresh.exeSha, r.exeSha);
    } finally { fs.rmSync(t.root, { recursive: true, force: true }); }
  });
}

test('a newer mod in the game is kept: the decision says so', async () => {
  const t = await setup();
  try {
    await reinstallAs(t.game, t.backup, AS_BUILD.newer);
    const s = await P.inspect({ game: t.game, backup: t.backup, hash: false });
    assert.equal(s.build.version, '9.9.9');
    const plan = P.modPlan(s, cfg());
    assert.equal(plan.act, 'keep');
    assert.match(plan.why, /newer mod \(version 9\.9\.9\) than this program/);
    await assert.rejects(silently(() => P.verify({ game: t.game })), /not this one/);
  } finally { fs.rmSync(t.root, { recursive: true, force: true }); }
});

test('a failed update leaves a consistent game (it starts): with the mod it had, or the originals', async () => {
  const t = await setup();
  try {
    await reinstallAs(t.game, t.backup, AS_BUILD.older);
    const before = pair(t.d);
    // stopped before the swap (the launch option's time limit uses this step)
    P.progress.beforeInstall = () => { throw new P.Refusal('time limit reached before the install step; the game files were not changed'); };
    await assert.rejects(silently(() => P.update({ game: t.game, backup: t.backup, config: CONFIG, work: t.work })), /time limit/);
    P.progress.beforeInstall = null;
    assert.equal(pair(t.d), before, 'unchanged: still the earlier mod');
    assert.ok(consistent(t.d) && !fs.existsSync(t.work));
    // a damaged backup: refused before anything is built
    const dir = path.join(t.backup, fs.readdirSync(t.backup)[0]);
    const bAsar = path.join(dir, 'app.asar'), good = fs.readFileSync(bAsar);
    fs.appendFileSync(bAsar, 'x');
    await assert.rejects(silently(() => P.update({ game: t.game, backup: t.backup, config: CONFIG, work: t.work })), /damaged/);
    assert.equal(pair(t.d), before);
    fs.writeFileSync(bAsar, good);
    // the swap itself failing: the originals are put back (install step error)
    const real = fs.renameSync;
    let n = 0;
    fs.renameSync = (a, b) => { if (String(b) === t.d.exe && ++n === 1) throw Object.assign(new Error('EIO: disk failed'), { code: 'EIO' }); return real(a, b); };
    try { await assert.rejects(silently(() => P.update({ game: t.game, backup: t.backup, config: CONFIG, work: t.work }))); } finally { fs.renameSync = real; }
    assert.ok(consistent(t.d), 'archive and exe match');
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    assert.ok(pair(t.d) === before || pair(t.d) === `${m.original.asar.sha256}/${m.original.exe.sha256}`, 'the earlier mod or the originals');
    // and the next try works
    const s = await P.inspect({ game: t.game, backup: t.backup });
    if (s.modded) await silently(() => P.update({ game: t.game, backup: t.backup, config: CONFIG, work: t.work }));
    else await silently(() => P.apply({ game: t.game, backup: t.backup, config: CONFIG, work: t.work }));
    assert.deepEqual(P.installedBuild(t.d.asar), P.modBuild());
  } finally { P.progress.beforeInstall = null; fs.rmSync(t.root, { recursive: true, force: true }); }
});

test('update refuses, changing nothing, when the game isn\'t modded or no backup knows the install', async () => {
  const t = await setup();
  try {
    await silently(() => P.revert({ game: t.game, backup: t.backup }));
    await assert.rejects(silently(() => P.update({ game: t.game, backup: t.backup, config: CONFIG, work: t.work })), /not in the game/);
    await silently(() => P.apply({ game: t.game, backup: t.backup, config: CONFIG, work: t.work }));
    const before = pair(t.d);
    await assert.rejects(silently(() => P.update({ game: t.game, backup: path.join(t.root, 'elsewhere'), config: CONFIG, work: t.work })), /match no backup/);
    assert.equal(pair(t.d), before);
  } finally { fs.rmSync(t.root, { recursive: true, force: true }); }
});

test('a damaged backup is mended from the game\'s originals (after Steam\'s "Verify integrity"), then the install works', async () => {
  const t = await setup();
  try {
    const dir = path.join(t.backup, fs.readdirSync(t.backup)[0]);
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    fs.appendFileSync(path.join(dir, 'app.asar'), 'x');
    // what Steam's "Verify integrity of game files" does: the original files back in the game
    fs.copyFileSync(path.join(dir, P.EXE_NAME), t.d.exe);
    fs.writeFileSync(t.d.asar, fs.readFileSync(path.join(dir, 'app.asar')).subarray(0, -1));
    assert.equal(pair(t.d), `${m.original.asar.sha256}/${m.original.exe.sha256}`);
    await silently(() => P.apply({ game: t.game, backup: t.backup, config: CONFIG, work: t.work }));
    assert.equal(sha(path.join(dir, 'app.asar')), m.original.asar.sha256, 'the backup holds the originals again');
    assert.equal(sha(path.join(dir, P.EXE_NAME)), m.original.exe.sha256);
    assert.ok(!fs.readdirSync(dir).some(f => f.endsWith('.wlf-tmp')));
    assert.deepEqual(P.installedBuild(t.d.asar), P.modBuild());
    assert.ok(consistent(t.d));
  } finally { fs.rmSync(t.root, { recursive: true, force: true }); }
});
