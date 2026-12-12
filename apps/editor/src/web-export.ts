// Export › Web (.zip): the scene as a folder to put on any web server. It is the Play page (play.html, renamed
// index.html) with the engine chunks its build listed in play-manifest.json, and the scene in scene.json next to
// it (Play reads it when its address carries no scene). Only the effects the scene uses ever download. With them
// go the licence and notices of that code (LICENSE, NOTICE, SOURCE.txt, THIRD-PARTY-NOTICES.txt).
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

const escapeAttribute = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The page's address as given (a folder: it ends in "/"), or null when empty or not an http(s) address. */
export function pageAddress(text: string): URL | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.pathname.endsWith('/') && !/\.html?$/i.test(url.pathname)) url.pathname += '/';
    url.search = '';
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

/**
 * The Play page with the scene's name as its title and the tags chat apps and social sites read for a link's
 * preview card (Open Graph, Twitter). The image is preview.jpg next to the page: given the page's address, its
 * full address (what those sites expect); without one, relative (some still follow it).
 */
export function withPreviewTags(html: string, { name, address, image }: { name: string; address: URL | null; image: boolean }): string {
  const title = escapeAttribute(name);
  const tags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="A scene made with svertik." />`,
    ...(address ? [`<meta property="og:url" content="${escapeAttribute(address.href)}" />`] : []),
    ...(image ? [
      `<meta property="og:image" content="${escapeAttribute(address ? new URL('preview.jpg', address).href : 'preview.jpg')}" />`,
      `<meta property="og:image:width" content="1200" />`,
      `<meta property="og:image:height" content="630" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
    ] : []),
  ];
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace('</head>', `    ${tags.join('\n    ')}\n  </head>`);
}

export interface WebOptions {
  /** Where the folder will be served (for the preview's full address); empty is fine. */
  address?: string;
  /** The preview card (1200 × 630 JPEG), saved as preview.jpg. */
  preview?: Blob | null;
}

/** The .zip of the scene's web folder. `base` is where the editor (and its Play page) is served. */
export async function webZip(state: SharedState, options: WebOptions = {}, base = new URL('./', location.href)): Promise<Blob> {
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
    { name: 'index.html', data: withPreviewTags(new TextDecoder().decode(await get('play.html')), { name: state.name, address: pageAddress(options.address ?? ''), image: !!options.preview }) },
    { name: 'scene.json', data: JSON.stringify(state) },
  ];
  // The Play page is svertik's code (GPL-3.0-only): its licence, notices and the exact source it was built from go
  // with it, as the build left them (Play's own source and third-party files, under their usual names).
  for (const [name, path] of [['LICENSE', 'LICENSE'], ['NOTICE', 'NOTICE'], ['SOURCE.txt', 'play-SOURCE.txt'], ['THIRD-PARTY-NOTICES.txt', 'play-THIRD-PARTY-NOTICES.txt']] as const) {
    entries.push({ name, data: await get(path) });
  }
  const favicon = await get('favicon.svg').catch(() => null);
  if (favicon) entries.push({ name: 'favicon.svg', data: favicon });
  if (options.preview) entries.push({ name: 'preview.jpg', data: new Uint8Array(await options.preview.arrayBuffer()) });
  for (const f of files) entries.push({ name: f, data: await get(f) });
  return zip(entries);
}
