// Lantern Loop Grand Prix — entry builder.
//
// Running `node main.ts` assembles the deliverable into MAKEFUN_OUTPUT_DIR
// (default /output): the playable game under game/, the screenshots under
// screenshots/, and dossier.json describing both, produced by the vendored
// make.fun game dossier builder. The copy is byte-for-byte from this
// repository, so repeated runs produce identical output.

import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

mkdirSync(outDir, { recursive: true });
cpSync(join(here, 'game'), join(outDir, 'game'), { recursive: true });
cpSync(join(here, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });

const dossier = buildDossier(here, {
  text_max_bytes: 1024 * 1024,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
});
writeFileSync(join(outDir, 'dossier.json'), dossier);

console.log(`Lantern Loop Grand Prix assembled in ${outDir} (dossier ${dossier.length} bytes)`);
