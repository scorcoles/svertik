// What leaves the editor: flat SVG and the scene JSON (code.ts builds the JS).
import type { SceneV1 } from '@svertik/engine';

/**
 * JSON that stays readable without ballooning: anything whose one-line form fits in `width` characters
 * (a point, a Bézier segment, a modifier's params) goes on one line; only larger values open up.
 * `JSON.stringify(value, null, 2)` puts every number on its own line, which makes a geometry huge.
 */
export function compactJSON(value: unknown, width = 100, indent = ''): string {
  const flat = JSON.stringify(value);
  if (flat === undefined || flat.length + indent.length <= width || value === null || typeof value !== 'object') return flat;
  const inner = indent + '  ';
  if (Array.isArray(value)) {
    // Arrays of small items (numbers, points) fill lines instead of one item each.
    const items = value.map((v) => compactJSON(v === undefined ? null : v, width, inner));
    if (items.every((s) => !s.includes('\n'))) {
      const lines: string[] = [];
      let line = '';
      for (const item of items) {
        if (line && inner.length + line.length + item.length + 2 > width) { lines.push(line); line = ''; }
        line += (line ? ', ' : '') + item;
      }
      if (line) lines.push(line);
      return `[\n${lines.map((l) => inner + l).join(',\n')}\n${indent}]`;
    }
    return `[\n${items.map((s) => inner + s).join(',\n')}\n${indent}]`;
  }
  const entries = Object.entries(value).filter(([, v]) => v !== undefined && typeof v !== 'function');
  return `{\n${entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${compactJSON(v, width, inner)}`).join(',\n')}\n${indent}}`;
}

/** The scene as JSON, without what it can rebuild (the geometry of packs that keep their original). */
export const sceneJSON = (scene: SceneV1) => compactJSON(scene);

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

// File System Access API (Chromium): not in TypeScript's DOM lib yet.
interface SaveFilePickerOptions { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }
type SavePicker = (options?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>;

/** True where the browser can save to a file the user picks (Chrome, Edge); elsewhere saving downloads. */
export const canPickFiles = () => typeof window !== 'undefined' && 'showSaveFilePicker' in window;

/**
 * Saves a project for real: into `handle` when there is one, otherwise into a file the user picks
 * (Save as). Returns the handle written, null if the user cancelled, or 'downloaded' where the browser
 * can't pick files and the text went out as a download.
 */
/**
 * Writes the SVGs a project keeps outside (Document › SVGs off) where it points to them: next to the project file.
 * A browser can't write beside a file it saved, so it asks once for the folder the project is in (opening the
 * picker there) and keeps that folder for later saves; files already there with the same text are left alone.
 * Without the File System Access API each SVG is downloaded. Resolves to the folder written to, 'downloaded',
 * 'cancelled' (no folder picked) or 'elsewhere' (a folder that isn't the project's).
 */
export async function saveSourceFiles(
  files: ReadonlyMap<string, string>, project: FileSystemFileHandle | 'downloaded', folder: FileSystemDirectoryHandle | null,
): Promise<FileSystemDirectoryHandle | 'downloaded' | 'cancelled' | 'elsewhere'> {
  if (project === 'downloaded' || !('showDirectoryPicker' in window)) {
    for (const [name, text] of files) download(name.replace(/^.*[\\/]/, ''), text, /\.json$/i.test(name) ? 'application/json' : 'image/svg+xml');
    return 'downloaded';
  }
  let dir = folder;
  if (!dir || !(await dir.resolve(project))?.length) {
    try {
      dir = await (window as unknown as { showDirectoryPicker: (o: object) => Promise<FileSystemDirectoryHandle> })
        .showDirectoryPicker({ id: 'svertik-project', mode: 'readwrite', startIn: project });
    } catch (error) {
      if ((error as DOMException)?.name === 'AbortError') return 'cancelled';
      throw error;
    }
  }
  // The project's own folder: its file is right inside it (hrefs are relative to the project).
  if ((await dir.resolve(project))?.length !== 1) return 'elsewhere';
  for (const [href, text] of files) {
    const parts = href.split(/[\\/]/).filter((part) => part && part !== '.');
    if (!parts.length || parts.includes('..')) continue;
    let at = dir;
    for (const part of parts.slice(0, -1)) at = await at.getDirectoryHandle(part, { create: true });
    const handle = await at.getFileHandle(parts.at(-1)!, { create: true });
    if ((await (await handle.getFile()).text()) === text) continue;
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
  }
  return dir;
}

export async function saveProjectFile(text: string, suggestedName: string, handle: FileSystemFileHandle | null): Promise<FileSystemFileHandle | 'downloaded' | null> {
  if (!canPickFiles()) {
    download(suggestedName, text, 'application/json');
    return 'downloaded';
  }
  let target = handle;
  if (!target) {
    try {
      target = await (window as unknown as { showSaveFilePicker: SavePicker }).showSaveFilePicker({
        suggestedName,
        types: [{ description: 'svertik project', accept: { 'application/json': ['.json'] } }],
      });
    } catch (error) {
      if ((error as DOMException)?.name === 'AbortError') return null;
      throw error;
    }
  }
  const writable = await target.createWritable();
  await writable.write(text);
  await writable.close();
  return target;
}
