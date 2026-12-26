// A synthetic World League Football for tests: no game files at all. It has what the mod relies on and nothing else:
//   resources/app.asar            package.json, dist/index.html (one module script tag), a main script that contains every anchor
//                                 and check the patcher looks for (as valid JavaScript), a WorldEditor script, and one unpacked file;
//   resources/app.asar.unpacked/  the unpacked file (electron/stadiumConvert/), as in the real game;
//   World League Football.exe     not a real program: Electron's fuse wire and the asar integrity record (the header hash), padded.
// And fake Steam installs (Linux native, Flatpak, or a Steam folder anywhere, as on Windows) whose library lists point at it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as asar from '@electron/asar';
import * as P from '../../src/patcher.mjs';

const ONCE_IN_CLASS = ['static liveOn=!1;', 'static liveScreenHeld=!1;', 'static saveBlocked=!1;', 'static placeholder=!1;', 'static notifyMuted=!1;'];

// Checks written as patterns (the game's minified names sit next to them): a text of the game's shape for each.
const SAMPLES = {
  'stadium capacity cap': 'VW=105e3,',
  'facility top level': '"ACADEMY"],Zz=5,Px={TRAINING:',
  'at most 6 rivals': '=6,Xu=e=>Qq("ledit.error.value",{field:`@ledit.club.field.${e}`})',
};

/** The main script: a class with the anchored methods and flags, and the other checked texts in a comment. */
export function mainScript({ renameAnchor = null, drop = [] } = {}) {
  const inClass = new Set([...ONCE_IN_CLASS, P.HOOK_ANCHOR, P.ADVANCE_ANCHOR, P.SETTLE_ANCHOR, P.AFTER_MATCH_ANCHOR, P.STORE_ANCHOR, 'static liveEditStatus(){', 'static nextUserMatch(', 'static notify(){', 'static currentDate(']);
  const rest = P.MAIN_CHECKS.map(([what, text]) => typeof text === 'string' ? text : SAMPLES[what]).filter(t => !inClass.has(t));
  let src = `class Store{${ONCE_IN_CLASS.join('')}static state=null;static date="2030-01-01";
static currentDate(){return this.date}
static nextUserMatch(){return null}
static liveEditStatus(){return{block:null}}
static notify(){}
${P.STORE_ANCHOR}return{success:!1,key:"ledit.error.unknown"}}
${P.HOOK_ANCHOR}return!0}
${P.ADVANCE_ANCHOR}return a}
${P.SETTLE_ANCHOR}return!0}
${P.AFTER_MATCH_ANCHOR}return!1}
static runEngine(a,t,o){return null}
static liveMatchSetup(a="watch"){return null}
static playMatchWithoutScreen(){return!1}
static holidayStep(c,u){this.completeLiveMatch(c.fixture.id,qe(u,c.resume),!1)}
static bannedMatchPlayed(a){const t=this.nextUserMatch();const r={},s=null;const i=qe(r,s);if(!i)return null;return i}
}
function qe(e,a){const i={...e.home},l={...e.away},c=[{input:i},{input:l}],ca=x=>({pass:0});let _a=[ca(c[0]),ca(c[1])];const je=(ze,va,ga)=>{const Nt=_a[ze],rt=_a[1-ze],kt=va[ze].attack-va[1-ze].defence;return 1};return{score:[je(0,[{attack:1,defence:1},{attack:1,defence:1}]),0]}}
class Eng{setTactics(a,t,o=!0,n="manager"){return!0}}
/* ${rest.join('\n   ')} */
const moneyCap=2e9,unused=0;
const injuryKinds=["hamstring","knee"],injuryMaxDays=210,lang="en";function dictFor(t){return null}function tr(e,a,t=lang){const o=dictFor(t),n=t==="tr"?1:0;return{"health.kind.hamstring":"Hamstring injury","health.kind.knee":"Knee injury"}[e]??e}function injure(e,a,t){return injuryKinds.includes(a.injury)?inRange(a.days,[1,injuryMaxDays])?1:0:0}function inRange(v,[a,b]){return v>=a&&v<=b}
export{Store,qe as ru};
`;
  if (renameAnchor) src = src.split(renameAnchor).join(renameAnchor.replace(/\(/, 'Renamed('));
  // drop: the named checks of P.MAIN_CHECKS are missing from this game (as after an update that changed them)
  for (const what of drop) { const c = P.MAIN_CHECKS.find(x => x[0] === what); src = src.split(typeof c[1] === 'string' ? c[1] : SAMPLES[what]).join(''); }
  return src;
}

function exeBytes(headerHash, prefix = null) {
  const sentinel = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';
  const fuses = Buffer.concat([Buffer.from(sentinel, 'latin1'), Buffer.from([1, 9]), Buffer.from('010011001', 'latin1')]);
  const integrity = Buffer.from(`[{"file":"resources\\\\app.asar","alg":"SHA256","value":"${headerHash}"}]`, 'latin1');
  const pad = n => Buffer.from(crypto.createHash('sha256').update(String(n)).digest('hex').repeat(64), 'latin1').subarray(0, 4096).map(b => (b === 0x30 ? 0x2e : b));
  // With a prefix (a real program), the fake's bytes follow it as data the program ignores, so the "game" can be started.
  return Buffer.concat([prefix || Buffer.from('MZ fake World League Football executable for tests\n', 'latin1'), pad(1), fuses, pad(2), integrity, pad(3)]);
}

/** Builds a synthetic game in `dir`. Returns P.paths(dir). */
export async function makeGame(dir, { version = '9.9.9-test', renameAnchor = null, drop = [], build = 'a', exePrefix = null } = {}) {
  const src = `${dir}.src`;
  fs.rmSync(src, { recursive: true, force: true });
  const w = (rel, text) => { const f = path.join(src, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  w('package.json', JSON.stringify({ name: 'world-league-football', version, main: 'electron/main.cjs' }, null, 2));
  w('electron/main.cjs', `// synthetic main process (${build})\n`);
  w('electron/stadiumConvert/convert.cjs', `// synthetic unpacked file (${build})\nmodule.exports = 1;\n`);
  w('dist/index.html', `<!doctype html>\n<html>\n  <head>\n    <script type="module" crossorigin src="/assets/index-T3stInd${build}.js"></script>\n  </head>\n  <body></body>\n</html>\n`);
  w(`dist/assets/index-T3stInd${build}.js`, `import'./main-T3stMain.js';\n// ${build}\n`);
  w('dist/assets/main-T3stMain.js', mainScript({ renameAnchor, drop }) + `// build ${build}\n`);
  w(`dist/assets/WorldEditor-T3stEd${build}.js`, 'export const kinds=[{kind:"player.set"},{kind:"player.injure"}];\n');
  const d = P.paths(dir);
  fs.mkdirSync(path.dirname(d.asar), { recursive: true });
  fs.rmSync(d.unpacked, { recursive: true, force: true });
  await asar.createPackageWithOptions(src, d.asar, { unpackDir: 'electron/stadiumConvert' });
  fs.rmSync(src, { recursive: true, force: true });
  fs.writeFileSync(d.exe, exeBytes(P.readHeader(d.asar).hash, exePrefix), { mode: exePrefix ? 0o755 : 0o644 });
  return d;
}

/** Copies a game folder (both files and the unpacked folder). */
export function copyGame(from, to) {
  const a = P.paths(from), b = P.paths(to);
  fs.mkdirSync(path.dirname(b.asar), { recursive: true });
  fs.copyFileSync(a.exe, b.exe); fs.copyFileSync(a.asar, b.asar);
  fs.cpSync(a.unpacked, b.unpacked, { recursive: true });
  return b;
}

const vdfPath = p => p.replace(/\\/g, '\\\\');
/** libraryfolders.vdf text for these library paths; the game's app id goes in the library at index `gameIn`. */
export function libraryVdf(libs, gameIn) {
  return `"libraryfolders"\n{\n${libs.map((l, i) => `\t"${i}"\n\t{\n\t\t"path"\t\t"${vdfPath(l)}"\n\t\t"label"\t\t""\n\t\t"apps"\n\t\t{\n${i === gameIn ? `\t\t\t"${P.APP_ID}"\t\t"554567543"\n` : ''}\t\t\t"228980"\t\t"1"\n\t\t}\n\t}\n`).join('')}}\n`;
}
export function appManifest(installdir = 'World League Football') {
  return `"AppState"\n{\n\t"appid"\t\t"${P.APP_ID}"\n\t"name"\t\t"World League Football"\n\t"installdir"\t\t"${installdir}"\n}\n`;
}

/**
 * A fake Linux Steam under `home`: kind 'native' (~/.local/share/Steam, with ~/.steam/steam linking to it) or 'flatpak'.
 * Libraries: the Steam folder itself plus `extraLibs`; the game goes into library `gameIn` (0 = the Steam folder), as `installdir`.
 * Returns the game folder (not yet filled: copy or make a game there).
 */
export function makeLinuxSteam(home, { kind = 'native', extraLibs = [], gameIn = 1, installdir = 'World League Football' } = {}) {
  const steam = kind === 'flatpak' ? path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam') : path.join(home, '.local', 'share', 'Steam');
  const dir = makeSteamAt(steam, { extraLibs, gameIn, installdir });
  if (kind === 'native') { fs.mkdirSync(path.join(home, '.steam'), { recursive: true }); try { fs.symlinkSync(steam, path.join(home, '.steam', 'steam')); } catch { /* exists */ } }
  return dir;
}

/**
 * A Steam folder at `steam` (any OS: on Windows, the folder the registry or "Program Files (x86)" points at), with its library list.
 * Returns the game folder (not yet filled).
 */
export function makeSteamAt(steam, { extraLibs = [], gameIn = 0, installdir = 'World League Football' } = {}) {
  const libs = [steam, ...extraLibs];
  for (const l of libs) fs.mkdirSync(path.join(l, 'steamapps', 'common'), { recursive: true });
  fs.writeFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), libraryVdf(libs, gameIn));
  fs.writeFileSync(path.join(libs[gameIn], 'steamapps', `appmanifest_${P.APP_ID}.acf`), appManifest(installdir));
  return path.join(libs[gameIn], 'steamapps', 'common', installdir);
}

/** Ways to make an installed game look as if another build of the mod put it there (its panel's first line is its version stamp). */
export const AS_BUILD = {
  v100: s => s.replace(/^\/\* WLF_MOD_BUILD [^\n]*\*\/\n/, ''), // 1.0.0 had no stamp
  older: s => s.replace(/^\/\* WLF_MOD_BUILD \{"version":"[^"]*"/, '/* WLF_MOD_BUILD {"version":"1.0.5"'),
  different: s => s.replace(/("code":")[0-9a-f]+(")/, '$1000000000000beef$2'),
  newer: s => s.replace(/^\/\* WLF_MOD_BUILD \{"version":"[^"]*"/, '/* WLF_MOD_BUILD {"version":"9.9.9"'),
};

/**
 * Rewrites a modded game's panel with `change` (one of AS_BUILD), repacks the archive, writes its new hash into the exe, and
 * records the result in the backup's manifest as the mod's install, as the build that made it would have. The game stays
 * self-consistent (it would start).
 */
export async function reinstallAs(gameDir, backupRoots, change) {
  const d = P.paths(gameDir);
  const tmp = fs.mkdtempSync(path.join(path.dirname(d.asar), '.rewrite-'));
  try {
    const ex = path.join(tmp, 'x'), out = path.join(tmp, 'app.asar');
    asar.uncacheAll();
    asar.extractAll(d.asar, ex);
    const f = path.join(ex, 'dist', 'assets', 'wlf-mod.js');
    const before = fs.readFileSync(f, 'utf8'), after = change(before);
    if (after === before) throw new Error('reinstallAs: the change did nothing');
    fs.writeFileSync(f, after);
    await asar.createPackageWithOptions(ex, out, { unpackDir: 'electron/stadiumConvert' });
    const oldAsar = P.sha256(fs.readFileSync(d.asar)), oldExe = P.sha256(fs.readFileSync(d.exe));
    fs.copyFileSync(out, d.asar);
    const exe = fs.readFileSync(d.exe), integ = P.exeIntegrity(exe);
    exe.write(P.readHeader(d.asar).hash, integ.offset, 'latin1');
    fs.writeFileSync(d.exe, exe);
    const newAsar = P.sha256(fs.readFileSync(d.asar)), newExe = P.sha256(exe);
    let recorded = 0;
    for (const root of [].concat(backupRoots)) {
      if (!fs.existsSync(root)) continue;
      for (const dir of fs.readdirSync(root)) {
        const mf = path.join(root, dir, 'manifest.json');
        if (!fs.existsSync(mf)) continue;
        const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
        if (m.patched && m.patched.asar.sha256 === oldAsar && m.patched.exe.sha256 === oldExe) {
          m.patched.asar.sha256 = newAsar; m.patched.exe.sha256 = newExe;
          fs.writeFileSync(mf, JSON.stringify(m, null, 2) + '\n'); recorded++;
        }
      }
    }
    if (!recorded) throw new Error('reinstallAs: no backup recorded the install');
    return { asar: newAsar, exe: newExe };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
