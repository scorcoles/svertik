// toCode ↔ runCode: every doc recipe, printed as svertikJS and run again, validates, prints the
// same code a second time and draws the same paths.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { builtins, createEngine, sampleScene, validateScene, type SceneV1 } from '@svertik/engine';
import { describe, expect, it } from 'vitest';
import { runCode, toCode } from '../src';

const root = join(import.meta.dirname, '../../..');
const recipes = [...readFileSync(join(root, 'docs/SCENE_RECIPES.md'), 'utf8').matchAll(/```json\n([\s\S]*?)\n```/g)]
  .map((m) => { try { return JSON.parse(m[1]!) as SceneV1; } catch { return null; } })
  .filter((s): s is SceneV1 => !!s && Array.isArray(s.objects))
  .map((s, i) => [`recipe ${i + 1}`, s] as const);

// A fresh engine each time: Trace draws its trail from what the engine has already seen.
const paths = (s: SceneV1, t: number) => [...createEngine(builtins).toSVG(sampleScene(s, t)).matchAll(/ d="([^"]*)"/g)].map((m) => m[1]);

describe.each(recipes)('%s', (_name, original) => {
  it('round-trips through svertikJS', () => {
    const code = toCode(original);
    const { scene } = runCode(code);
    if (!validateScene(original, builtins).errors.length) expect(validateScene(scene, builtins).errors).toEqual([]);
    expect(toCode(scene)).toBe(code);
    for (const t of [0, Math.min(0.5, original.animation?.duration ?? 0)]) expect(paths(scene, t)).toEqual(paths(original, t));
  });
});
