// svertik open: a scene in the browser, on the editor's local server (running it if there is none).
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Loaded } from './lib';

const REPO = realpathSync(join(import.meta.dirname, '../../..'));
/** A file of the repository as the server gives it. */
const served = (path: string) => `/@fs${sep === '\\' ? '/' : ''}${path.split(sep).map(encodeURIComponent).join('/').replace(/%3A/g, ':')}`;

/**
 * The file the browser reads for `input`: itself, when it is a JSON of the repository with nothing kept outside (so
 * reloading the page shows its changes), or a copy with everything in it.
 */
export function fileToOpen(input: string, { scene, name }: Loaded, repo = REPO): string {
  if (/\.json$/i.test(input)) {
    const path = realpathSync(resolve(input)), inside = relative(repo, path);
    if (!inside.startsWith('..') && resolve(inside) !== inside && !readFileSync(path, 'utf8').includes('"href"')) return path;
  }
  const folder = join(repo, 'node_modules/.cache/svertik-open');
  mkdirSync(folder, { recursive: true });
  const copy = join(folder, `${name.replace(/[^\p{L}\p{N}_-]+/gu, '-') || 'scene'}.json`);
  writeFileSync(copy, JSON.stringify({ svertik: 'project', version: 1, name, scene }));
  return copy;
}

export const openURL = (server: string, path: string, edit: boolean) => `${server.replace(/\/$/, '')}/${edit ? '' : 'play.html'}?scene=${served(path)}`;

/** The editor's server of this repository, if it is running (not another project's on the same port). */
async function running(): Promise<string | null> {
  for (let port = 5173; port < 5178; port++) {
    const url = `http://localhost:${port}`;
    try {
      const answer = await fetch(`${url}${served(join(REPO, 'package.json'))}`, { signal: AbortSignal.timeout(1500) });
      if (answer.ok && (await answer.text()) === readFileSync(join(REPO, 'package.json'), 'utf8') && (await fetch(`${url}/play.html`, { signal: AbortSignal.timeout(1500) }).then((r) => r.text())).includes('/src/play.ts')) return url;
    } catch { /* nobody there */ }
  }
  return null;
}

/** Starts the server; it goes on until this command is stopped. */
function start(): Promise<string> {
const app = join(REPO, 'apps/editor');
  const server = spawn(process.execPath, [join(app, 'node_modules/vite/bin/vite.js')], { cwd: app, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: undefined, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' } });
  // (Stopped with this command however it is stopped, not only by the terminal's Ctrl+C.)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => { server.kill(); process.exit(0); });
  return new Promise((ready, failed) => {
    let said = '';
    server.stdout.on('data', (data) => {
      said += data;
      const url = said.replace(/\x1b\[[\d;]*m/g, '').match(/http:\/\/localhost:\d+/)?.[0];
      if (url) ready(url);
    });
    server.on('error', failed);
    server.on('exit', (code) => failed(new Error(`the editor's server stopped (${code ?? 'signal'})\n${said}`)));
  });
}

function browse(url: string): void {
  if (process.env.BROWSER === 'none') return;
  const [command, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : ['xdg-open', [url]];
  spawn(command as string, args as string[], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

/** Opens a scene in Play, or in the editor. Returns what to say. */
export async function openScene(input: string, loaded: Loaded, edit: boolean): Promise<string> {
  const path = fileToOpen(input, loaded), found = await running(), url = openURL(found ?? (await start()), path, edit);
  browse(url);
  return found ? url : `${url}\nThe editor's server runs until you stop this (Ctrl+C).`;
}
