// Export › Web (.zip): the scene as a folder to put on any web server. It is the Play page (play.html, renamed
// index.html) with the engine chunks its build listed in play-manifest.json, and the scene in scene.json next to
// it (Play reads it when its address carries no scene). Only the effects the scene uses ever download.
import type { SharedState } from './share';
import { zip, type ZipEntry } from './zip';

interface ManifestChunk { file: string; imports?: string[]; dynamicImports?: string[]; css?: string[]; assets?: string[] }

/** The files the Play page needs, from its build manifest: its entry and everything it may import. */
export function playFiles(manifest: Record<string, ManifestChunk>): string[] {
  const files = new Set<string>();
  const seen = new Set<string>();
  const visit = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    const chunk = manifest[key];
    if (!chunk) return;
    files.add(chunk.file);
    for (const f of [...(chunk.css ?? []), ...(chunk.assets ?? [])]) files.add(f);
    for (const k of [...(chunk.imports ?? []), ...(chunk.dynamicImports ?? [])]) visit(k);
  };
  visit('play.html');
  // The page itself goes in as index.html.
  files.delete('play.html');
  return [...files].sort();
}

/** The .zip of the scene's web folder. `base` is where the editor (and its Play page) is served. */
export async function webZip(state: SharedState, base = new URL('./', location.href)): Promise<Blob> {
  const res = await fetch(new URL('play-manifest.json', base)).catch(() => null);
  // A server may answer a missing file with a page (the dev server, a 404): not JSON.
  const manifest = res?.ok ? await res.json().catch(() => null) as Record<string, ManifestChunk> | null : null;
  if (!manifest?.['play.html']) throw new Error('Web export works in the built editor only (it packs its Play page).');
  const files = playFiles(manifest);
  const get = async (path: string) => {
    const r = await fetch(new URL(path, base));
    if (!r.ok) throw new Error(`Missing ${path}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  const entries: ZipEntry[] = [
    { name: 'index.html', data: await get('play.html') },
    { name: 'scene.json', data: JSON.stringify(state) },
  ];
  const favicon = await get('favicon.svg').catch(() => null);
  if (favicon) entries.push({ name: 'favicon.svg', data: favicon });
  for (const f of files) entries.push({ name: f, data: await get(f) });
  return zip(entries);
}
