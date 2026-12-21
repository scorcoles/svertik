// Builds a package for npm, run from its folder (`prepack`): its TypeScript sources become JavaScript in dist/,
// one file per module (so effects stay chunks of their own), with their declarations, and the files that sit
// next to the code (the kernels' .wasm) copied beside it. Inside the repository the packages keep pointing at
// src/; publishConfig points the published package at dist/.
//   node ../../scripts/build-package.mjs
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const here = process.cwd();
// rolldown is a devDependency of each package, so it is found from the package's folder.
const { rolldown } = await import(pathToFileURL(createRequire(join(here, 'package.json')).resolve('rolldown')).href);
const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
const src = join(here, 'src'), dist = join(here, 'dist');
rmSync(dist, { recursive: true, force: true });

// Every entry the package exports, as the repository writes them (./src/….ts).
const entries = Object.values(pkg.exports).map((target) => join(here, typeof target === 'string' ? target : target.default));
// Its dependencies stay imports: the consumer installs them.
const deps = Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies });
const external = (id) => deps.some((d) => id === d || id.startsWith(`${d}/`)) || id.startsWith('node:');

const bundle = await rolldown({ input: entries, external, platform: 'neutral', logLevel: 'warn' });
await bundle.write({ dir: dist, format: 'esm', preserveModules: true, preserveModulesRoot: src, entryFileNames: '[name].js', sourcemap: false });
await bundle.close();

// Files that are not code, loaded beside it (new URL('./…', import.meta.url)).
const walk = (dir) => readdirSync(dir).flatMap((name) => { const p = join(dir, name); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const file of walk(src)) if (/\.(wasm|json)$/.test(file) && !file.endsWith('.test.json')) cpSync(file, join(dist, relative(src, file)));

execFileSync(join(here, 'node_modules/.bin/tsc'), ['-p', 'tsconfig.build.json'], { stdio: 'inherit' });
if (!existsSync(join(dist, 'index.js'))) throw new Error('build-package: no dist/index.js');
console.log(`${pkg.name}: built dist/ (${walk(dist).length} files)`);
