// SVG sources outside the project: an object can point to its SVG (`href`) instead of carrying it.
import type { SceneV1 } from './scene';

interface ObjectLike { kind: 'object'; name?: string; source?: unknown; href?: unknown; packed?: unknown }

const isObjectNode = (v: unknown): v is ObjectLike => !!v && typeof v === 'object' && (v as { kind?: unknown }).kind === 'object';

/** Every object node in the scene, wherever it is: groups, layers, compositions and packs' originals. */
function eachObject(value: unknown, visit: (node: ObjectLike) => void): void {
  if (Array.isArray(value)) for (const item of value) eachObject(item, visit);
  else if (value && typeof value === 'object') {
    if (isObjectNode(value)) visit(value);
    for (const child of Object.values(value)) if (child && typeof child === 'object') eachObject(child, visit);
  }
}

interface BakeLike { data?: unknown; href?: unknown; check?: unknown }
/** Every bake of the scene and of its compositions (a simulation worked out beforehand, `SceneV1.bakes`), with its effect's id. */
function eachBake(scene: SceneV1, visit: (bakes: Record<string, BakeLike>, id: string) => void): void {
  const bakes = scene.bakes as Record<string, BakeLike> | undefined;
  for (const id of Object.keys(bakes ?? {})) visit(bakes!, id);
  const inside = (nodes: SceneV1['objects']) => { for (const n of nodes) { if (n.kind === 'group' && n.composition) eachBake(n.composition.scene, visit); if (n.children) inside(n.children); } };
  inside(scene.objects);
}

/** The scene with the bakes that have a file of their own (`href`) left out, and those files' text. */
export function detachBakes(scene: SceneV1): { scene: SceneV1; files: Map<string, string> } {
  const out = structuredClone(scene), files = new Map<string, string>();
  eachBake(out, (bakes, id) => {
    const { href, check, ...bake } = bakes[id]!;
    if (typeof href !== 'string' || !href || !bake.data) return;
    files.set(href, JSON.stringify({ svertik: 'bake', ...bake }));
    bakes[id] = { href, ...(check ? { check } : {}) };
  });
  return { scene: out, files };
}

/** A file name from the object's name: "Star Logo" → "Star Logo.svg". */
const fileName = (name: string | undefined) => {
  const base = (name ?? '').replace(/\.svg$/i, '').replace(/[\\/:*?"<>|]/g, '_').trim() || 'drawing';
  return `${base}.svg`;
};

/**
 * The scene with its SVG sources left out: each object keeps an `href` (a file name, relative to the project)
 * and an empty `source`. The same SVG gets the same file; different SVGs never share one.
 */
export function detachSources(scene: SceneV1): { scene: SceneV1; files: Map<string, string> } {
  const out = structuredClone(scene);
  const files = new Map<string, string>(); // href → SVG
  const byText = new Map<string, string>(); // SVG → href
  eachObject(out, (node) => {
    if (typeof node.source !== 'string' || !node.source) return;
    let href = byText.get(node.source);
    if (!href) {
      href = typeof node.href === 'string' && node.href ? node.href : fileName(node.name);
      const [stem, ext] = [href.replace(/\.svg$/i, ''), /\.svg$/i.test(href) ? href.slice(-4) : ''];
      for (let i = 2; files.has(href) && files.get(href) !== node.source; i++) href = `${stem}-${i}${ext}`;
      files.set(href, node.source);
      byText.set(node.source, href);
    }
    node.href = href;
    node.source = '';
  });
  return { scene: out, files };
}

/** The `href`s whose SVG (or bake) isn't in the scene yet (each once, in order). */
export function missingSources(scene: SceneV1): string[] {
  const out = new Set<string>();
  eachObject(scene, (node) => {
    if (typeof node.href === 'string' && node.href && !node.source) out.add(node.href);
  });
  eachBake(scene, (bakes, id) => { const { href, data } = bakes[id]!; if (typeof href === 'string' && href && !data) out.add(href); });
  return [...out];
}

/**
 * The scene with the SVGs it points to filled in. `files` is looked up by `href`, then by its bare file name
 * (so "art/logo.svg" also matches a dropped "logo.svg"). The `href` stays, so the project can be saved
 * without them again.
 */
export function attachSources(scene: SceneV1, files: ReadonlyMap<string, string> | Record<string, string>): SceneV1 {
  const map = files instanceof Map ? files : new Map(Object.entries(files));
  const bare = new Map([...map].map(([k, v]) => [k.replace(/^.*[\\/]/, ''), v]));
  const out = structuredClone(scene);
  eachObject(out, (node) => {
    if (typeof node.href !== 'string' || !node.href || node.source) return;
    const svg = map.get(node.href) ?? bare.get(node.href.replace(/^.*[\\/]/, ''));
    if (svg !== undefined) node.source = svg;
  });
  eachBake(out, (bakes, id) => {
    const bake = bakes[id]!;
    if (typeof bake.href !== 'string' || !bake.href || bake.data) return;
    const text = map.get(bake.href) ?? bare.get(bake.href.replace(/^.*[\\/]/, ''));
    if (text === undefined) return;
    // (Another file by that name: still missing, and the scene simulates.)
    try { const { svertik, ...read } = JSON.parse(text) as { svertik?: string }; if (svertik === 'bake') bakes[id] = { ...read, ...bake }; } catch { /* not JSON */ }
  });
  return out;
}

/** Loads the missing SVGs with `read` (a path or URL, relative to the project) and fills them in. */
export async function resolveSources(scene: SceneV1, read: (href: string) => Promise<string> | string): Promise<SceneV1> {
  const missing = missingSources(scene);
  if (!missing.length) return scene;
  const files = new Map<string, string>();
  for (const href of missing) files.set(href, await read(href));
  return attachSources(scene, files);
}
