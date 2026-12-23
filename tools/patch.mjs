#!/usr/bin/env node
// Developer command line for the patcher (src/patcher.mjs), run from a source checkout with Node.js. Players use the standalone
// program instead (src/app/, built by tools/build.mjs).
//
//   node tools/patch.mjs status  [--game DIR] [--backup DIR]
//   node tools/patch.mjs backup  [--game DIR] [--backup DIR]
//   node tools/patch.mjs apply   [--game DIR] [--backup DIR] [--config FILE]
//   node tools/patch.mjs revert  [--game DIR] [--backup DIR]
//   node tools/patch.mjs verify  [--game DIR]
//   node tools/patch.mjs repair  [--game DIR] [--backup DIR]
//
// The game folder defaults to WLF_MOD_GAME_DIR, else "gameDir" in local.json (not in the repository); backups to ./backup.
import { cli, Refusal } from '../src/patcher.mjs';

export * from '../src/patcher.mjs';

if (process.argv[1] && import.meta.url.endsWith('/tools/patch.mjs') && process.argv[1].endsWith('patch.mjs')) {
  cli(process.argv.slice(2)).catch(e => {
    console.error(e instanceof Refusal ? `REFUSED: ${e.message}` : `ERROR: ${e.stack ?? e}`);
    process.exit(e instanceof Refusal ? 3 : 1);
  });
}
