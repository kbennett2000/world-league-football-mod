// Only the core keeps the mod out of a game. A feature whose check fails after a game update (inbox marking, logo preview, team
// injure, bulk edit, the scorebook's season change copy) is left out by itself: the install goes on, the panel carries the list
// (GAME_OFF) and says each one is off because the game changed, and the game's log gets one [wlf-mod] line for each.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as P from '../src/patcher.mjs';
import { makeGame, mainScript } from './fixtures/fake-game.mjs';

globalThis.__WLF_MOD_TEST__ = true;
const mod = await import('../src/wlf-mod.js');
const CONFIG = path.join(P.PROJECT, 'wlf-mod.config.json');
const silently = async fn => { const l = console.log; console.log = () => {}; try { return await fn(); } finally { console.log = l; } };
const sha = f => P.sha256(fs.readFileSync(f));
// The synthetic game has no season change, so its scorebook copy is always left out; the tests below look at the rest.
const off = (src, ed) => { const { scorebook, ...rest } = P.gameOff(src, ed); return rest; };

test('every check belongs to the core or to one feature; the features are the ones that may be left out', () => {
  const features = new Set(P.MAIN_CHECKS.map(([what]) => P.featureOf(what)).filter(Boolean));
  assert.deepEqual([...features].sort(), ['bulk', 'inbox', 'injury', 'logos']);
  assert.equal(P.featureOf('at most 6 rivals'), 'bulk', 'the rivals limit is bulk edit\'s');
  for (const core of ['pre-match hook anchor', 'editor entry point', 'squad deeds', 'club money action', 'after-match anchor']) assert.equal(P.featureOf(core), null, core);
  for (const k of [...features, 'scorebook']) assert.ok(P.FEATURES[k] && mod.OFF_TEXT[k], k);
});

test('a failed feature check is no reason to refuse; a failed core check is', () => {
  assert.deepEqual([P.mainProblems(mainScript()), off(mainScript())], [[], {}]);
  assert.match(P.gameOff(mainScript()).scorebook, /^scorebook season change copy left out/);
  const noRivals = mainScript({ drop: ['at most 6 rivals'] });
  assert.deepEqual(P.mainProblems(noRivals), []);
  assert.deepEqual(Object.keys(off(noRivals)), ['bulk']);
  assert.match(P.gameOff(noRivals).bulk, /^at most 6 rivals: expected at least 1 of/);
  const several = mainScript({ drop: ['club crest box', 'player injure action', 'accept renewal'] });
  assert.deepEqual([P.mainProblems(several), Object.keys(off(several)).sort()], [[], ['inbox', 'injury', 'logos']]);
  assert.equal(off(mainScript(), 'export const kinds=[{kind:"player.set"}];').injury, 'the editor screen has no player.injure');
  assert.ok(P.mainProblems(mainScript({ drop: ['live match flag'] })).some(p => p.startsWith('live match flag:')));
});

test('the panel carries the list: one plain line each in the panel, one [wlf-mod] line each in the log; the build code is the same', () => {
  const c = P.loadConfig(CONFIG), gone = { bulk: 'at most 6 rivals: expected at least 1 of "x", found 0', logos: 'club crest box: found 0' };
  const panel = P.buildPanel(c, gone);
  assert.deepEqual(P.panelOff(panel), gone);
  assert.deepEqual(P.panelOff(P.buildPanel(c)), {});
  assert.deepEqual(P.panelOff('/* a panel from before this rule */'), {});
  assert.equal(panel.split('\n')[0], P.buildPanel(c).split('\n')[0], 'the same mod build, whatever this game leaves out');
  assert.deepEqual(mod.offLines(gone), ['Bulk edit teams is off because the game changed.', 'Logo preview is off because the game changed.']);
  assert.deepEqual(mod.offLines({}), []);
  const lines = []; mod.logOff(gone, { warn: l => lines.push(l) });
  assert.deepEqual(lines, ['[wlf-mod] bulk: off, the game changed (at most 6 rivals: expected at least 1 of "x", found 0)', '[wlf-mod] logos: off, the game changed (club crest box: found 0)']);
  assert.deepEqual(mod.GAME_OFF, {}, 'the source panel leaves nothing out');
});

test('install on a game whose bulk edit, logo and injury checks fail: the rest installs and verifies; a failed core check changes nothing', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wlfmod-core-'));
  try {
    const game = path.join(root, 'game'), d = await makeGame(game, { drop: ['at most 6 rivals', 'club crest box', 'player injure action'] });
    await silently(() => P.apply({ game, backup: path.join(root, 'backup'), config: CONFIG, work: path.join(root, 'work') }));
    await silently(() => P.verify({ game }));
    const hdr = P.readHeader(d.asar), panel = P.readArchiveFile(d.asar, 'dist/assets/wlf-mod.js', hdr).toString('utf8');
    assert.deepEqual(Object.keys(P.panelOff(panel)).sort(), ['bulk', 'injury', 'logos', 'scorebook']);
    const main = P.readArchiveFile(d.asar, 'dist/assets/main-T3stMain.js', hdr).toString('utf8');
    assert.ok(main.includes(P.HOOK_CODE) && main.includes('__wlfModOrigLiveMatchSetup') && main.includes('__wlfModQuickRun') && !main.includes('__wlfModInjury='));
    const bad = path.join(root, 'bad'), b = await makeGame(bad, { drop: ['live match flag'], build: 'b' });
    const before = [sha(b.asar), sha(b.exe)];
    await assert.rejects(silently(() => P.apply({ game: bad, backup: path.join(root, 'backup2'), config: CONFIG, work: path.join(root, 'work2') })), /live match flag/);
    assert.deepEqual([sha(b.asar), sha(b.exe)], before);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
