// Checks the built downloads (run after `npm run build`), without running the Windows program:
//   - each zip holds its program, README.txt and LICENSE.txt; the Linux program is stored as executable;
//   - the Windows program is a windowed (GUI) PE file, without Node's now-invalid signature, with the app injected (NODE_SEA_BLOB);
//   - the Linux program is an ELF file with the app injected, and it runs (version, help);
//   - SHA256SUMS.txt matches the zips.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { peInfo } from '../tools/build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
let failed = 0;
const check = (cond, name, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`); if (!cond) { failed++; process.exitCode = 1; } };
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wlf-build-'));
try {
  const winZip = path.join(DIST, `wlf-mod-${version}-windows-x64.zip`), linZip = path.join(DIST, `wlf-mod-${version}-linux-x64.zip`);
  check(fs.existsSync(winZip) && fs.existsSync(linZip), 'both zips exist', `${path.basename(winZip)}, ${path.basename(linZip)}`);
  const list = z => execFileSync('unzip', ['-Z', z], { encoding: 'utf8' });
  check(/-rwxr-xr-x.*wlf-mod\/wlf-mod$/m.test(list(linZip)) && /wlf-mod\/README\.txt$/m.test(list(linZip)), 'Linux zip: wlf-mod/wlf-mod (executable) and README.txt');
  check(/WLF Mod\/wlf-mod\.exe$/m.test(list(winZip)) && /WLF Mod\/README\.txt$/m.test(list(winZip)), 'Windows zip: WLF Mod/wlf-mod.exe and README.txt');
  execFileSync('unzip', ['-q', linZip, '-d', tmp]); execFileSync('unzip', ['-q', winZip, '-d', tmp]);
  const exe = fs.readFileSync(path.join(tmp, 'WLF Mod', 'wlf-mod.exe'));
  const pe = peInfo(exe);
  check(exe.subarray(0, 2).toString() === 'MZ' && pe.subsystem === 2, 'Windows program: a PE file marked as a windowed (GUI) program', `subsystem ${pe.subsystem}`);
  check(pe.signature === 0, 'Windows program: no stale code signature');
  check(exe.includes(Buffer.from('NODE_SEA_BLOB', 'utf16le')) && exe.includes(Buffer.from('fce680ab2cc467b6e072b8b5df1996b2:1')), 'Windows program: the app is injected and the single-executable fuse is on');
  check(exe.includes(Buffer.from('WLF_MOD_CONFIG_START')) || exe.includes(Buffer.from('WLF_MOD_CONFIG_START', 'utf16le')), 'Windows program: the in-game panel is built in');
  const lin = path.join(tmp, 'wlf-mod', 'wlf-mod');
  const elf = fs.readFileSync(lin);
  check(elf.subarray(1, 4).toString() === 'ELF' && elf.includes(Buffer.from('fce680ab2cc467b6e072b8b5df1996b2:1')), 'Linux program: an ELF file with the app injected');
  check(execFileSync(lin, ['version'], { encoding: 'utf8' }).trim() === version, 'Linux program from the zip runs', `version ${version}`);
  const readmeW = fs.readFileSync(path.join(tmp, 'WLF Mod', 'README.txt'), 'utf8'), readmeL = fs.readFileSync(path.join(tmp, 'wlf-mod', 'README.txt'), 'utf8');
  const licW = fs.readFileSync(path.join(tmp, 'WLF Mod', 'LICENSE.txt'), 'utf8'), licL = fs.readFileSync(path.join(tmp, 'wlf-mod', 'LICENSE.txt'), 'utf8');
  check(/public domain/.test(licL) && licL === fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8') && licW === licL.replace(/\n/g, '\r\n')
    && /Unlicense/.test(readmeW) && /belong to their owners/.test(readmeW) && /Unlicense/.test(readmeL) && /belong to their owners/.test(readmeL),
    'zips carry LICENSE.txt (the Unlicense) and the READMEs say the game belongs to its owners');
  // Every file URL built into the program must be valid on Windows as well (a drive letter), or the Windows program stops at start.
  const bundled = fs.readFileSync(path.join(ROOT, 'build', 'wlf-mod.cjs'), 'utf8');
  const urls = [...new Set(bundled.match(/file:\/\/\/[^"'`\s]+/g) || [])];
  const badUrls = urls.filter(u => { try { fileURLToPath(u, { windows: true }); fileURLToPath(u, { windows: false }); return false; } catch { return true; } });
  check(urls.length > 0 && badUrls.length === 0, 'every file URL built into the program is valid on Windows and Linux', badUrls.join(' ') || urls.join(' '));
  check(/%command%/.test(readmeW) && /\r\n/.test(readmeW) && /%command%/.test(readmeL) && !/\r\n/.test(readmeL), 'READMEs explain the launch option (Windows line endings for Windows)');
  const sums = fs.readFileSync(path.join(DIST, 'SHA256SUMS.txt'), 'utf8');
  check(sums.includes(`${sha(winZip)}  ${path.basename(winZip)}`) && sums.includes(`${sha(linZip)}  ${path.basename(linZip)}`), 'SHA256SUMS.txt matches the zips');
  for (const f of [winZip, linZip]) console.log(`      ${path.basename(f)}  ${(fs.statSync(f).size / 1048576).toFixed(1)} MB  sha256 ${sha(f)}`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `${failed} failed` : 'all passed');
