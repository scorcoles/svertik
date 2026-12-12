// npm packs a package's own folder only: the repository's LICENSE (GPL-3.0-only) and NOTICE are copied into it
// before packing (`prepack`) and taken away after (`postpack`), so every package carries them.
//   node ../../scripts/pack-notices.mjs copy | clean
import { copyFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const here = process.cwd();
if (here === root) throw new Error('pack-notices: run it from a package folder, not the repository root.');
for (const name of ['LICENSE', 'NOTICE']) {
  if (process.argv[2] === 'copy') copyFileSync(join(root, name), join(here, name));
  else if (process.argv[2] === 'clean') rmSync(join(here, name), { force: true });
  else throw new Error('pack-notices: copy or clean');
}
