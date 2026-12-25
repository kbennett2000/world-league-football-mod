#!/usr/bin/env node
// Builds the downloadable program for each OS, from the same code:
//   dist/wlf-mod-<version>-windows-x64.zip   (WLF Mod/wlf-mod.exe + README.txt + LICENSE.txt)
//   dist/wlf-mod-<version>-linux-x64.zip     (wlf-mod/wlf-mod + README.txt + LICENSE.txt; Linux desktops and Steam Deck)
//
//   npm run build            (needs internet the first time: the official Node.js binaries are downloaded once into build/cache)
//
// How: the app (src/app/main.mjs and everything it imports, with the in-game panel's source built in) is bundled into one script
// with esbuild, then turned into a Node.js "single executable application": the script is injected into the official Node.js
// binary of each OS (postject). The players need nothing else installed. Every Node.js download is checked against the SHA-256
// list published by nodejs.org. The Windows program is marked as a windowed (GUI) program, so no console window stays open
// beside the game, and Node's own code signature is removed (injecting the app would invalidate it anyway).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUILD = path.join(ROOT, 'build'), CACHE = path.join(BUILD, 'cache'), DIST = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const NODE_VERSION = process.versions.node; // the blob must come from the same Node.js version as the binaries it goes into
const SEA_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const log = (...a) => console.log(...a);
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

export const TARGETS = {
  'linux-x64': { archive: `node-v${NODE_VERSION}-linux-x64.tar.xz`, member: `node-v${NODE_VERSION}-linux-x64/bin/node`, exe: 'wlf-mod', folder: 'wlf-mod', zip: 'linux-x64' },
  'win-x64': { archive: `node-v${NODE_VERSION}-win-x64.zip`, member: `node-v${NODE_VERSION}-win-x64/node.exe`, exe: 'wlf-mod.exe', folder: 'WLF Mod', zip: 'windows-x64' },
};

async function download(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download failed: ${url} (${r.status})`);
  return Buffer.from(await r.arrayBuffer());
}

/** The official Node.js binary for a target, downloaded once and checked against nodejs.org's SHASUMS256.txt. */
export async function nodeBinary(t) {
  fs.mkdirSync(CACHE, { recursive: true });
  const base = `https://nodejs.org/dist/v${NODE_VERSION}/`;
  const sumsFile = path.join(CACHE, `SHASUMS256-v${NODE_VERSION}.txt`);
  if (!fs.existsSync(sumsFile)) fs.writeFileSync(sumsFile, await download(`${base}SHASUMS256.txt`));
  const want = fs.readFileSync(sumsFile, 'utf8').split('\n').map(l => l.trim().split(/\s+/)).find(([, f]) => f === t.archive)?.[0];
  if (!want) throw new Error(`${t.archive} is not in SHASUMS256.txt`);
  const file = path.join(CACHE, t.archive);
  if (!fs.existsSync(file) || sha256(fs.readFileSync(file)) !== want) {
    log(`downloading ${t.archive}`);
    const buf = await download(base + t.archive);
    if (sha256(buf) !== want) throw new Error(`${t.archive}: SHA-256 does not match nodejs.org's list`);
    fs.writeFileSync(file, buf);
  }
  const out = path.join(CACHE, `${t.archive}.bin`);
  if (!fs.existsSync(out)) {
    const dir = path.join(CACHE, `x-${t.archive}`);
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
    // Windows: its own tar.exe (bsdtar) reads zip files; Linux: unzip and GNU tar.
    if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', file, '-C', dir, t.member]);
    else if (t.archive.endsWith('.zip')) execFileSync('unzip', ['-q', file, t.member, '-d', dir]);
    else execFileSync('tar', ['-xJf', file, '-C', dir, t.member]);
    fs.renameSync(path.join(dir, t.member), out);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  log(`node ${NODE_VERSION} for ${t.zip}: ${t.archive} (SHA-256 checked)`);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Windows executable tweaks (PE format)

function peOffsets(buf) {
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('not a PE file');
  const opt = pe + 24;
  const magic = buf.readUInt16LE(opt);
  const dataDir = opt + (magic === 0x20b ? 112 : 96);
  return { subsystem: opt + 68, security: dataDir + 4 * 8 };
}
/** Removes the Authenticode signature (the certificate table at the end of the file). */
export function stripSignature(buf) {
  const { security } = peOffsets(buf);
  const at = buf.readUInt32LE(security), size = buf.readUInt32LE(security + 4);
  if (!at || !size) return buf;
  if (at + size !== buf.length && at + size + 8 < buf.length) throw new Error('certificate table is not at the end of the file');
  const out = Buffer.from(buf.subarray(0, at));
  out.writeUInt32LE(0, security); out.writeUInt32LE(0, security + 4);
  return out;
}
/** 2 = Windows GUI (no console window), 3 = console. */
export function setSubsystem(buf, value) { const { subsystem } = peOffsets(buf); buf.writeUInt16LE(value, subsystem); return buf; }
export function peInfo(buf) { const o = peOffsets(buf); return { subsystem: buf.readUInt16LE(o.subsystem), signature: buf.readUInt32LE(o.security + 4) }; }

/**
 * A single executable from one CommonJS script, for the native target of this machine (tests use it for a fake game). `gui` marks a
 * Windows exe as windowed.
 */
export async function makeSea({ script, out, gui = false }) {
  const { inject } = require('postject');
  const name = process.platform === 'win32' ? 'win-x64' : 'linux-x64';
  const work = `${out}.sea`;
  fs.mkdirSync(work, { recursive: true });
  const main = path.join(work, 'main.cjs'), blob = path.join(work, 'prep.blob'), config = path.join(work, 'sea-config.json');
  fs.writeFileSync(main, script);
  fs.writeFileSync(config, JSON.stringify({ main, output: blob, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false }));
  execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'ignore' });
  let bin = fs.readFileSync(await nodeBinary(TARGETS[name]));
  if (name.startsWith('win')) bin = stripSignature(bin);
  fs.writeFileSync(out, bin);
  await inject(out, 'NODE_SEA_BLOB', fs.readFileSync(blob), { sentinelFuse: SEA_FUSE });
  if (name.startsWith('win') && gui) fs.writeFileSync(out, setSubsystem(fs.readFileSync(out), 2));
  fs.chmodSync(out, 0o755);
  fs.rmSync(work, { recursive: true, force: true });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Zip (deflate), with Unix permissions so the Linux program stays executable

function zipFiles(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  const time = new Date(2026, 0, 1), dosTime = (time.getHours() << 11) | (time.getMinutes() << 5), dosDate = ((time.getFullYear() - 1980) << 9) | ((time.getMonth() + 1) << 5) | time.getDate();
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = zlib.deflateRawSync(e.data, { level: 9 });
    const crc = zlib.crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc >>> 0, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(e.data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE((3 << 8) | 20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10); central.writeUInt16LE(dosTime, 12); central.writeUInt16LE(dosDate, 14); central.writeUInt32LE(crc >>> 0, 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(e.data.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((0o100000 | e.mode) << 16) >>> 0, 38); central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

// ---------------------------------------------------------------------------------------------------------------------------

function readme(os) {
  const win = os === 'windows-x64';
  const exe = win ? 'wlf-mod.exe' : 'wlf-mod';
  const folder = win ? '%LOCALAPPDATA%\\WLF Mod' : '.local/share/wlf-mod in your home folder (a hidden folder; in Dolphin press Ctrl+H)';
  const guide = 'https://github.com/kbennett2000/world-league-football-mod#guide';
  return [
    `WORLD LEAGUE FOOTBALL MOD ${pkg.version}  (${win ? 'Windows 10 and 11' : 'Linux and Steam Deck'})`,
    '',
    'An unofficial fan-made mod. Not made by or affiliated with the developers of World League Football.',
    'The full guide, with every step: ' + guide,
    '',
    'INSTALL',
    '1. Close World League Football.',
    ...(win ? [] : ['   On a Steam Deck, switch to Desktop Mode first (Steam button > Power > Switch to Desktop).']),
    `2. Double-click ${exe}. A small window opens.`,
    ...(win ? [
      '   If a blue "Windows protected your PC" box appears, click "More info", then "Run anyway".',
      '   (The program isn\'t signed with a paid certificate, so Windows doesn\'t know it yet.)',
    ] : [
      '   If nothing happens: right-click it > Properties > Permissions > tick "Is executable", then try again.',
    ]),
    '3. Click "Install the mod". It finds the game in Steam by itself and backs up the two game files it changes.',
    '   It takes about a minute.',
    '4. Start the game from Steam as usual. Press Ctrl+Shift+M in the game to open the mod panel.',
    '',
    'MAKE THE MOD COME BACK AFTER GAME UPDATES (do this once)',
    'A game update removes the mod. To have it put back by itself each time you start the game:',
    `1. Copy the line the program showed you. It is also saved in the file steam-launch-option.txt, in ${folder}.`,
    ...(win ? ['   (Press Windows key + R, type %LOCALAPPDATA%\\WLF Mod and press Enter to open that folder.)'] : []),
    `   It looks like: ${win ? '"C:\\Users\\YourName\\AppData\\Local\\WLF Mod\\wlf-mod.exe" %command%' : '"/home/deck/.local/share/wlf-mod/wlf-mod" %command%'}`,
    '2. In Steam, go to your Library and right-click World League Football > Properties...',
    '3. On the General page, paste the line into the Launch Options box. Close the window.',
    'If anything ever goes wrong, the game still starts, without the mod, and a notification tells you why.',
    '',
    'UPDATING THE MOD WHEN A NEW VERSION COMES OUT',
    'Download the new zip, close the game, run the new program and click "Install the mod". It replaces the older mod in the game',
    'and the program copy the launch option uses; your settings, your careers and the launch option line stay as they are.',
    '"Check status" shows which version is in the game. An older program never replaces a newer mod.',
    '',
    'SETTINGS',
    'Change the names and aggression bless and curse use, or turn off the pre-match bless, the full-size club logos or the inbox',
    'marking after each match, in the panel\'s Settings section in the game. More settings are in the settings file: run the',
    'program and choose "Open settings".',
    'The panel\'s "Match day extras" (run up the score, weaken or curse the team you play, for that match only) are off until you',
    'switch them on there. They change only your own matches, never the players in your career.',
    '',
    'REMOVE',
    'Run the program and choose "Remove the mod". Then clear the Launch Options box in Steam, or the mod comes back.',
    '',
    'YOUR SAVES',
    'The mod never opens or changes your save files. But the game marks a career as "edited" the first time the mod changes it',
    '(the automatic match-day boost counts), and edited careers earn no achievements. To keep a career unmarked, remove the mod',
    'before playing it. Keep a separate save of any career you care about.',
    '',
    'LICENSE: public domain, under the Unlicense (see LICENSE.txt): anyone may use, copy, change or share this mod for any purpose.',
    "It covers only this mod's own code and files; World League Football and its game files belong to their owners.",
    '',
  ].join(win ? '\r\n' : '\n');
}

// The repository's LICENSE (the Unlicense), with Windows line endings for Windows.
function licenseText(os) {
  const text = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n');
  return os === 'windows-x64' ? text.replace(/\n/g, '\r\n') : text;
}

async function main() {
  const { build } = require('esbuild');
  const { inject } = require('postject');
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true }); fs.mkdirSync(BUILD, { recursive: true });
  // 1. One script with everything in it.
  const bundle = path.join(BUILD, 'wlf-mod.cjs');
  await build({
    entryPoints: [path.join(ROOT, 'src', 'app', 'main.mjs')], bundle: true, platform: 'node', format: 'cjs', target: `node${NODE_VERSION.split('.')[0]}`,
    outfile: bundle, external: ['original-fs'], legalComments: 'none', logLevel: 'warning',
    define: {
      WLF_PANEL_SOURCE: JSON.stringify(fs.readFileSync(path.join(ROOT, 'src', 'wlf-mod.js'), 'utf8')),
      WLF_MOD_VERSION: JSON.stringify(pkg.version),
      // A placeholder for the modules' own address. It must be a valid file URL on Windows too (with a drive letter): Node refuses
      // to turn "file:///wlf-mod/..." into a path on Windows, and the program would stop before doing anything.
      'import.meta.url': JSON.stringify('file:///C:/wlf-mod-program/src/app/main.mjs'),
    },
  });
  log(`bundle: ${path.relative(ROOT, bundle)} (${fs.statSync(bundle).size} bytes, sha256 ${sha256(fs.readFileSync(bundle))})`);
  // 2. The single-executable blob (portable: no snapshot, no code cache). The blob records the script's path as given, so it is
  // made from inside build/ with a relative path: the same program comes out on any machine and OS.
  const blob = path.join(BUILD, 'sea-prep.blob');
  fs.writeFileSync(path.join(BUILD, 'sea-config.json'), JSON.stringify({ main: path.basename(bundle), output: path.basename(blob), disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false }));
  execFileSync(process.execPath, ['--experimental-sea-config', 'sea-config.json'], { stdio: 'inherit', cwd: BUILD });
  const blobBuf = fs.readFileSync(blob);
  // 3. Each OS.
  const only = process.argv.slice(2).filter(a => TARGETS[a]);
  const out = {};
  for (const [name, t] of Object.entries(TARGETS)) {
    if (only.length && !only.includes(name)) continue;
    const dir = path.join(BUILD, name);
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const exe = path.join(dir, t.exe);
    let bin = fs.readFileSync(await nodeBinary(t));
    if (name.startsWith('win')) bin = stripSignature(bin);
    fs.writeFileSync(exe, bin);
    await inject(exe, 'NODE_SEA_BLOB', blobBuf, { sentinelFuse: SEA_FUSE, ...(name.startsWith('mac') ? { machoSegmentName: 'NODE_SEA' } : {}) });
    if (name.startsWith('win')) fs.writeFileSync(exe, setSubsystem(fs.readFileSync(exe), 2));
    fs.chmodSync(exe, 0o755);
    const exeBuf = fs.readFileSync(exe);
    const zip = path.join(DIST, `wlf-mod-${pkg.version}-${t.zip}.zip`);
    fs.writeFileSync(zip, zipFiles([
      { name: `${t.folder}/${t.exe}`, data: exeBuf, mode: 0o755 },
      { name: `${t.folder}/README.txt`, data: Buffer.from(readme(t.zip)), mode: 0o644 },
      { name: `${t.folder}/LICENSE.txt`, data: Buffer.from(licenseText(t.zip)), mode: 0o644 },
    ]));
    out[name] = { exe, zip, exeSha: sha256(exeBuf), zipSha: sha256(fs.readFileSync(zip)) };
    log(`${t.zip}: ${path.relative(ROOT, exe)} (${(exeBuf.length / 1048576).toFixed(1)} MB), ${path.relative(ROOT, zip)} (${(fs.statSync(zip).size / 1048576).toFixed(1)} MB)`);
    log(`${t.zip}: sha256 ${out[name].exeSha}  ${t.exe}`);
    log(`${t.zip}: sha256 ${out[name].zipSha}  ${path.basename(zip)}`);
  }
  fs.writeFileSync(path.join(DIST, 'SHA256SUMS.txt'), Object.values(out).map(o => `${o.zipSha}  ${path.basename(o.zip)}`).join('\n') + '\n');
  log('done: dist/');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.stack || e); process.exit(1); });
