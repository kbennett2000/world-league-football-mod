#!/usr/bin/env node
// World League Football mod: the program players run. One program per OS (built by tools/build.mjs), three ways to use it:
//
//   double-click (no arguments)      a menu: Install the mod, Remove the mod, Check status, Open settings
//   wlf-mod <command> [--game DIR] [--yes]
//                                    install | remove | status | settings | menu | help | version (prints plain text)
//   "<path to wlf-mod>" %command%    as World League Football's Steam launch option: puts the mod back after game updates, then
//                                    starts the game (see launch.mjs)
//
// It never touches saves or game storage, never starts the game by itself, and never changes Steam's settings.
import { createRequire } from 'node:module';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import * as P from '../patcher.mjs';
import { context, statusAction, installAction, removeAction, settingsAction, plain, TITLE } from './actions.mjs';
import { launch, worker, repairWorker } from './launch.mjs';
import { openUI, chooseBackend } from './ui.mjs';
import { notify, helperEnv } from './notify.mjs';

const require = createRequire(import.meta.url);
// eslint-disable-next-line no-undef
export const VERSION = typeof WLF_MOD_VERSION === 'string' ? WLF_MOD_VERSION : (() => { try { return require('../../package.json').version; } catch { return 'dev'; } })();
const COMMANDS = ['install', 'remove', 'status', 'settings', 'menu', 'help', '--help', '-h', 'version', '--version', '__worker', '__repair'];

/**
 * The arguments after the program itself. A Node.js single executable always repeats its own path as argv[1] (as it was typed: maybe
 * relative, or without ".exe"), so the player's arguments start at argv[2] either way.
 */
export function programArgs(argv = process.argv) {
  return argv.slice(2);
}

const HELP = `World League Football mod ${VERSION}

Double-click the program for a menu. Or run:
  wlf-mod install [--yes]    install the mod (the game's original files are backed up first)
  wlf-mod remove [--yes]     remove the mod (the original files are put back)
  wlf-mod status             show whether the mod is installed
  wlf-mod settings           open the settings file
  --game DIR                 use this game folder instead of looking in Steam's libraries

As World League Football's Steam launch option, it puts the mod back by itself after game updates:
  "<path to this program>" %command%
`;

/** For commands typed in a terminal: messages are printed; questions are answered by --yes (or "no"). */
function plainUI(yes) {
  return {
    kind: 'plain',
    async menu() { return null; },
    async info(t, text) { console.log(text); },
    async error(t, text) { console.log(text); },
    async confirm(t, text) { console.log(`${text}\n${yes ? '(yes: --yes)' : '(not confirmed: add --yes)'}`); return yes; },
    async pickFolder() { return null; },
    busy(text) { console.log(text); return () => {}; },
    close() {},
  };
}

async function runAction(ctx, ui, which, opts) {
  try {
    const r = which === 'install' ? await installAction(ctx, ui, opts)
      : which === 'remove' ? await removeAction(ctx, ui, opts)
        : which === 'status' ? await statusAction(ctx, ui)
          : await settingsAction(ctx);
    if (!r.ok && ui.kind === 'plain' && /wasn't found/.test(r.text)) r.text += ' If it is installed, give its folder: --game "<game folder>"';
    // The outcome, word for word, also goes to the log: the Windows program has no console to show it in when run from a script.
    ctx.log(`${which}: ${r.ok ? 'done' : 'not done'}: ${r.text.replace(/\s*\n+\s*/g, ' | ')}`);
    if (r.ok) await ui.info(TITLE, r.text); else await ui.error(TITLE, r.text);
    return r.ok ? 0 : 1;
  } catch (e) {
    ctx.log(`${which}: ${e.stack || e.message}`);
    ctx.log(`${which}: refused: ${plain(e).replace(/\s*\n+\s*/g, ' | ')}`);
    await ui.error(TITLE, `${plain(e)}\n\nDetails are in the log: ${ctx.pl.log}`);
    return e instanceof P.Refusal ? 3 : 1;
  }
}

async function menu(ctx) {
  const ui = openUI();
  if (!ui) return noDialogs(ctx);
  const options = ['Install the mod', 'Remove the mod', 'Check status', 'Open settings', 'Quit'];
  for (;;) {
    const i = await ui.menu(`${TITLE} ${VERSION}`, 'What would you like to do?\n(Close World League Football first: the mod won\'t change anything while the game is running.)', options);
    if (i === null || i === 4) break;
    await runAction(ctx, ui, ['install', 'remove', 'status', 'settings'][i], {});
  }
  ui.close();
  return 0;
}

/** Linux without kdialog/zenity and without a terminal: open a terminal window with the text menu, or explain by notification. */
function noDialogs(ctx) {
  const self = ctx.self.map(a => `'${a.replace(/'/g, "'\\''")}'`).join(' ');
  const script = `WLF_MOD_UI=tty ${self} menu; echo; read -r -p 'Press Enter to close.' _`;
  const has = t => { try { execFileSync('sh', ['-c', `command -v ${t}`], { stdio: 'ignore' }); return true; } catch { return false; } };
  for (const [t, ...a] of [['x-terminal-emulator', '-e'], ['konsole', '-e'], ['gnome-terminal', '--'], ['xfce4-terminal', '-x'], ['kitty'], ['alacritty', '-e'], ['xterm', '-e']]) {
    if (!has(t)) continue;
    try { const c = spawn(t, [...a, 'bash', '-c', script], { detached: true, stdio: 'ignore', env: helperEnv() }); c.on('error', () => {}); c.unref(); return 0; } catch { /* next */ }
  }
  ctx.log('no dialog program (kdialog, zenity) and no terminal found');
  notify(TITLE, 'The menu needs kdialog or zenity, or a terminal. Run this program from a terminal: wlf-mod help');
  return 1;
}

export async function main(argv = process.argv) {
  const args = programArgs(argv);
  const first = args[0];
  if (first === '__worker' || first === '__repair') {
    const cmd = args.slice(args.indexOf('--') + 1);
    return first === '__worker' ? worker(cmd) : repairWorker(cmd);
  }
  if (args.length && !COMMANDS.includes(first)) return launch(args); // Steam's %command%
  const ctx = context();
  if (!first) { process.exitCode = await menu(ctx); return; }
  if (first === 'menu') { process.exitCode = await menu(ctx); return; }
  if (['help', '--help', '-h'].includes(first)) { console.log(HELP); return; }
  if (['version', '--version'].includes(first)) { console.log(VERSION); return; }
  const gi = args.indexOf('--game');
  if (gi >= 0 && args[gi + 1]) ctx.env = { ...ctx.env, WLF_MOD_GAME_DIR: path.resolve(args[gi + 1]) };
  const yes = args.includes('--yes') || args.includes('-y');
  const ui = chooseBackend() === 'tty' && process.env.WLF_MOD_UI === 'tty' ? openUI('tty') : plainUI(yes);
  process.exitCode = await runAction(ctx, ui, first, { yes });
  ui.close();
}

if (!process.env.WLF_MOD_NO_MAIN) main().catch(e => { console.error(e && e.stack ? e.stack : e); process.exitCode = 1; });
