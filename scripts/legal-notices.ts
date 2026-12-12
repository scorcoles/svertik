// The licence and notices every svertik build carries (GPL-3.0-only): the LICENSE and NOTICE of the repository,
// THIRD-PARTY-NOTICES.txt (each npm package the build bundles, with its licence files, and the kernels' Rust
// crates when the kernels go in), SOURCE.txt (the exact commit it was built from and how to build it again), and
// a comment at the top of each script with that commit. Used by the Vite configs of the editor, Play and the player.
//
// SVERTIK_REQUIRE_CLEAN=1 stops a build whose source isn't public: uncommitted changes, or a commit on no remote
// branch (deploy and publishing set it).
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPOSITORY = 'https://github.com/scorcoles/svertik';

export interface BuildInfo {
  version: string;
  /** The full commit, or 'unknown' when built outside a git checkout. */
  commit: string;
  /** Built with uncommitted changes: no published source matches it exactly. */
  dirty: boolean;
  /** Where its source is: the repository at that commit. */
  source: string;
}

function git(...args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

export function buildInfo(version: string): BuildInfo {
  const commit = git('rev-parse', 'HEAD') ?? 'unknown';
  const dirty = commit !== 'unknown' && !!git('status', '--porcelain');
  return { version, commit, dirty, source: commit === 'unknown' ? REPOSITORY : `${REPOSITORY}/tree/${commit}` };
}

interface Options {
  /** What is built, for SOURCE.txt: "editor", "player"… */
  product: string;
  /** The version it carries (its package.json's). */
  version: string;
  /** The command that builds it from the repository's root, for SOURCE.txt. */
  build: string;
  /** Before the names of SOURCE.txt and THIRD-PARTY-NOTICES.txt, when two builds share a folder (Play next to the editor). */
  prefix?: string;
  /** Only the comment at the top of each script (a worker, built apart: its build's files are the page's). */
  bannerOnly?: boolean;
}

type Output = { type: 'chunk'; code: string; moduleIds?: string[]; modules?: Record<string, unknown> } | { type: 'asset'; originalFileNames?: string[] };

/** The npm package a module comes from: its folder, or null for svertik's own code. */
function packageDir(id: string): string | null {
  const path = id.replace(/^\0/, '').split('?')[0]!;
  const at = path.lastIndexOf('/node_modules/');
  if (at < 0) return null;
  const rest = path.slice(at + '/node_modules/'.length).split('/');
  const name = rest[0]!.startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0]!;
  if (name.startsWith('@svertik/') || name === 'svertik') return null;
  return path.slice(0, at + '/node_modules/'.length) + name;
}

/** Each bundled package, with its licence files (THIRD-PARTY-NOTICES.txt). */
function thirdParty(ids: Iterable<string>): string {
  const dirs = new Set<string>();
  let kernels = false;
  for (const id of ids) {
    if (id.includes('/packages/engine/src/kernels/')) kernels = true;
    const dir = packageDir(id);
    if (dir) dirs.add(dir);
  }
  const packages = [...dirs].map((dir) => {
    const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string; version: string; license?: string; repository?: string | { url?: string } };
    const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f)).sort();
    const repository = typeof json.repository === 'string' ? json.repository : json.repository?.url;
    return { json, repository, texts: files.map((f) => readFileSync(join(dir, f), 'utf8').trim()) };
  });
  packages.sort((a, b) => a.json.name.localeCompare(b.json.name));
  const rule = '='.repeat(80);
  const sections = packages.map(({ json, repository, texts }) =>
    [rule, `${json.name} ${json.version} (${json.license ?? (texts.length ? 'licence in its file below' : 'licence not stated')})${repository ? ` ${repository}` : ''}`, rule, '', texts.length ? texts.join('\n\n') : '(The package ships no licence file: its licence is the one its package.json states.)'].join('\n'));
  const head = 'Third-party software bundled in this build of svertik, with the licence of each. svertik itself is under GPL-3.0-only (LICENSE, NOTICE).';
  const rust = kernels ? `\n\n${readFileSync(join(ROOT, 'packages/kernels/THIRD-PARTY-NOTICES.txt'), 'utf8').trim()}` : '';
  return `${head}\n\n${sections.join('\n\n\n')}${rust}\n`;
}

export function legalNotices({ product, version, build, prefix = '', bannerOnly = false }: Options) {
  const info = buildInfo(version);
  let root = ROOT;
  const short = info.commit.slice(0, 12) + (info.dirty ? ' with uncommitted changes' : '');
  return {
    name: 'svertik-legal-notices',
    config: () => ({ define: { __SVERTIK_BUILD__: JSON.stringify(info) } }),
    // Where the build's own paths start (an asset's original file is relative to it).
    configResolved(config: { root: string }) { root = config.root; },
    buildStart(this: { error(message: string): never }) {
      if (process.env.SVERTIK_REQUIRE_CLEAN !== '1') return;
      if (info.commit === 'unknown') this.error('SVERTIK_REQUIRE_CLEAN: not a git checkout, so no commit names this build’s source.');
      if (info.dirty) this.error('SVERTIK_REQUIRE_CLEAN: uncommitted changes. Commit them, so the build names a commit with its exact source.');
      if (!git('branch', '-r', '--contains', info.commit)) this.error(`SVERTIK_REQUIRE_CLEAN: commit ${info.commit} is on no remote branch. Push it, so its source is public.`);
    },
    // Last, so the comment stays at the very top (Vite puts code of its own before a chunk's in this hook).
    generateBundle: { order: 'post' as const, handler(this: { emitFile(file: { type: 'asset'; fileName: string; source: string }): void }, _options: unknown, bundle: Record<string, Output>) {
      const ids: string[] = [];
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk') ids.push(...(file.moduleIds ?? Object.keys(file.modules ?? {})));
        else ids.push(...(file.originalFileNames ?? []).map((f) => resolve(root, f)));
      }
      const banner = `/*! svertik ${product} ${version} | GPL-3.0-only | Copyright (c) 2026 VERTIK | Source: ${info.source}${info.dirty ? ' (with uncommitted changes)' : ''} | Licence and notices: LICENSE, NOTICE and ${prefix}THIRD-PARTY-NOTICES.txt of this build */\n`;
      for (const file of Object.values(bundle)) if (file.type === 'chunk') file.code = banner + file.code;
      if (bannerOnly) return;
      const source = [
        `svertik ${product} ${version}`,
        '',
        `Built from commit ${info.commit} of ${REPOSITORY}${info.dirty ? ', with uncommitted changes: no published source matches this build exactly' : ''}.`,
        `Its source: ${info.source}`,
        '',
        'To build it again:',
        `  git clone ${REPOSITORY}.git && cd svertik`,
        ...(info.commit === 'unknown' ? [] : [`  git checkout ${info.commit}`]),
        '  pnpm install --frozen-lockfile',
        `  ${build}`,
        '',
        `Licence: GPL-3.0-only (LICENSE). Notices: NOTICE and ${prefix}THIRD-PARTY-NOTICES.txt.`,
        `(${short})`,
        '',
      ].join('\n');
      this.emitFile({ type: 'asset', fileName: 'LICENSE', source: readFileSync(join(ROOT, 'LICENSE'), 'utf8') });
      this.emitFile({ type: 'asset', fileName: 'NOTICE', source: readFileSync(join(ROOT, 'NOTICE'), 'utf8') });
      this.emitFile({ type: 'asset', fileName: `${prefix}SOURCE.txt`, source });
      this.emitFile({ type: 'asset', fileName: `${prefix}THIRD-PARTY-NOTICES.txt`, source: thirdParty(ids) });
    } },
  };
}
