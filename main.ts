// Apex Kart Grand Prix — make.fun hand-in (Node 22+, standard library only).
// The game is this directory's game/ folder: plain static files a desktop
// browser loads offline (game/index.html plus ES modules in game/src/, no
// libraries, no network, no image or audio assets — every kart, track and
// sound is drawn/synthesised in code). This program copies game/ and
// screenshots/ beside this file to /output and writes /output/dossier.json
// with the vendored make.fun library.
//
// Play it locally:  node serve.ts   then open http://localhost:8080
// Hand in locally:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const ENTRY_TITLE = 'Apex Kart Grand Prix';
const ENTRY_TAGLINE = '3 tracks, 8 racers, drift boosts, item mayhem, one cup';
console.log(`Handing in ${ENTRY_TITLE}: ${ENTRY_TAGLINE}.`);

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps: only text_max_bytes shapes the dossier bytes; the
// others refuse an entry the scorer would refuse (more than 4 screenshots or
// one over 256 KiB, more than 993 entries in game/, 48 MiB of game files,
// or a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log(`Wrote ${join(out, 'dossier.json')} with game/ and screenshots/.`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // The grader keeps a run's output from you, so read refusals here, locally.
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
