// What a scene needs before it can be played: only its effects, and only the heavy parts (the SVG
// importer, the fonts) if it really uses them.
//
// This is what makes the minimal player small: the scene's JSON says which effects it uses, and each
// one is a chunk of its own that is only downloaded when the scene asks for it.

import { readPicture } from './brightness';
import { loadFonts, type SceneNode, type SceneV1 } from './document';
import { setSVGImporter } from './importer';
import { initKernels } from './kernels';
import { effectLoaders } from './modifiers/manifest';
import type { ModifierDef } from './modifier';
import type { ModifierInstance } from './engine';

/**
 * The effects that use a Rust kernel (a WebAssembly module, loaded on demand): Metaball's own, and the boolean
 * operations of everything that cuts surfaces (polygon.ts; Gravity and Physics outline their bodies with them).
 * A new effect that imports polygon.ts or clip.ts's `regionOf` goes here: without the kernels its pieces come in
 * another order than in the editor, which always has them.
 */
const kernelEffects = new Set([
  'metaball', 'boolean', 'mask', 'crack', 'damage', 'mosaic', 'partition', 'radialcut', 'voronoi',
  'slices', 'blocks', 'scanlines', 'streaks', 'gravity', 'physics',
]);

/** The types of the effects of a stack (and of the ones nested in them). */
function stackTypes(stack: ModifierInstance[], out: Set<string>): void {
  for (const m of stack) {
    out.add(m.type);
    if (m.children) stackTypes(m.children, out);
  }
}

/** Every effect type the scene uses. */
/** The effect each 3D shape is made solid by (shapes.ts `solid`), without loading the shapes. */
const SOLID_EFFECTS: Record<string, string> = { sphere: 'revolve', cylinder3d: 'revolve', cone: 'revolve', torus: 'revolve', pyramid: 'revolve', cube: 'extrude', prism: 'revolve', platonic: 'polyhedron', model: 'mesh' };

export function sceneEffectTypes(scene: SceneV1): string[] {
  const out = new Set<string>();
  const walk = (nodes: SceneNode[]) => {
    for (const node of nodes) {
      stackTypes(node.stack ?? [], out);
      // A 3D shape's own effect (Revolve, Extrude, Polyhedron: inside it, not in its stack).
      if (node.kind === 'shape' && SOLID_EFFECTS[node.shape]) out.add(SOLID_EFFECTS[node.shape]!);
      if (node.children?.length) walk(node.children);
      if (node.kind === 'group' && node.composition) { walk(node.composition.scene.objects); if (node.composition.modulation) out.add(node.composition.modulation.type); }
    }
  };
  walk(scene.objects);
  return [...out];
}

/** Does the scene have text? (then it needs a font, and opentype.js with it) */
export function sceneHasText(scene: SceneV1): boolean {
  const walk = (nodes: SceneNode[]): boolean =>
    nodes.some((node) => (node.kind === 'shape' && node.shape === 'text') || (!!node.children?.length && walk(node.children)) || (node.kind === 'group' && !!node.composition && walk(node.composition.scene.objects)));
  return walk(scene.objects);
}

/** Does the scene bring the markup of an SVG? (then it needs the importer) */
export function sceneNeedsImporter(scene: SceneV1): boolean {
  const walk = (nodes: SceneNode[]): boolean =>
    nodes.some((node) => node.kind === 'object' || (!!node.children?.length && walk(node.children)) || (node.kind === 'group' && !!node.composition && walk(node.composition.scene.objects)));
  return walk(scene.objects);
}

/** Whether a Field reads another object's brightness (Field › Image). */
function sceneReadsPictures(scene: SceneV1): boolean {
  return /"shape"\s*:\s*"image"/.test(JSON.stringify(scene));
}
/** The pictures the scene's SVG objects carry (their href: data: URLs or addresses). */
function sceneImages(scene: SceneV1): string[] {
  const out = new Set<string>();
  const visit = (nodes: SceneNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'object') for (const m of node.source.matchAll(/<image\b[^>]*?\b(?:xlink:)?href\s*=\s*(["'])(.*?)\1/gis)) out.add(m[2]!);
      if (node.children?.length) visit(node.children);
      if (node.kind === 'group' && node.composition) visit(node.composition.scene.objects);
    }
  };
  visit(scene.objects);
  return [...out];
}

/**
 * Loads what the scene needs and returns the effects to build the engine with.
 * Throws if the scene asks for an effect that doesn't exist.
 */
export async function prepareScene(scene: SceneV1): Promise<ModifierDef<any>[]> {
  const types = sceneEffectTypes(scene);
  const unknown = types.filter((t) => !effectLoaders[t]);
  if (unknown.length) throw new Error(`svertik: unknown effects: ${unknown.join(', ')}`);

  const defs: ModifierDef<any>[] = [];
  await Promise.all(
    types.map(async (type) => {
      defs.push(...(await effectLoaders[type]!()));
    }),
  );

  // The fonts of the texts (and, with them, opentype.js).
  if (sceneHasText(scene)) await loadFonts(scene);
  // The pictures a Field › Image reads, decoded before the first frame (they draw without it; the map would not).
  if (sceneReadsPictures(scene)) await Promise.all(sceneImages(scene).map((href) => readPicture(href)));
  // The heavy kernels (WebAssembly), only if the scene has an effect that uses them. If they cannot
  // be loaded, each effect falls back to its version in TypeScript: the scene still draws (cut pieces, in
  // another order: see polygon.ts).
  if (types.some((t) => kernelEffects.has(t))) await initKernels();
  // The importer of SVG, only if the scene brings the markup of one.
  if (sceneNeedsImporter(scene)) {
    const mod = await import('./import');
    setSVGImporter(mod.parseSVG);
  }

  return defs;
}
