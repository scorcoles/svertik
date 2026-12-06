// The shader of svertikGL's Each (each.ts): every copy placed, bent and coloured on the GPU, from its floats
// (each.ts's COPY), the frame's values (uniforms) and the Each's nested effects compiled into the shader itself.
// `copyOf` in each.ts is the same thing on the CPU, step by step: change them together.
import { ELEMENT_FIELDS } from '@svertik/engine';
import type { InstancedInterleavedBuffer } from 'three';
import { Fn, abs, attribute, cos, float, floor, instanceIndex, instancedBufferAttribute, max, min, select, sin, sqrt, uniform, varying, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { noiseNode, type NoiseTables } from './deform';
import { COPY, elementSlot, type EachProgram } from './each';
import { formulaNode, type Formula, type FormulaNodes } from './formula';

// TSL's node types are too strict to write this with; it works on untyped nodes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** What changes per frame, set by the painter. */
export interface BatchUniforms {
  /** The program's frame values, by slot. */
  frame: N[];
  /** The first copy's depth (each next one a little nearer, see painter.ts). */
  depth: N;
  /** The stroke's width in the document, and the scale the mesh's own matrix adds to the copies'. */
  width: N;
  scale: N;
}

export function batchUniforms(program: EachProgram): BatchUniforms {
  return {
    frame: Array.from({ length: program.formulas.slots }, () => uniform(0)),
    depth: uniform(0),
    width: uniform(1),
    scale: uniform(1),
  };
}

/** How far apart in depth two copies drawn together are. */
export const DEPTH_STEP = 1e-3;

type M6 = [N, N, N, N, N, N];
/** a · b for 2D matrices [a b c d e f] (b first). */
const compose = (a: M6, b: M6): M6 => [
  a[0].mul(b[0]).add(a[2].mul(b[1])),
  a[1].mul(b[0]).add(a[3].mul(b[1])),
  a[0].mul(b[2]).add(a[2].mul(b[3])),
  a[1].mul(b[2]).add(a[3].mul(b[3])),
  a[0].mul(b[4]).add(a[2].mul(b[5])).add(a[4]),
  a[1].mul(b[4]).add(a[3].mul(b[5])).add(a[5]),
].map((n) => n.toVar()) as M6;
const scaleOf = (m: M6): N => sqrt(abs(m[0].mul(m[3]).sub(m[1].mul(m[2]))));

/**
 * The position and colour nodes of an Each's copies. `widened`: the geometry is a stroke's frame (meshes.ts
 * strokeFrame), made as wide as each copy needs here.
 */
export function batchNodes(program: EachProgram, buffer: InstancedInterleavedBuffer, uniforms: BatchUniforms, tables: NoiseTables, widened: boolean): { position: Node; color: Node } {
  const { stride } = program;
  const slot = (at: number): N => instancedBufferAttribute(buffer as never, 'vec4', stride, at);
  const part = (at: number): N => slot(at - (at % 4))['xyzw'[at % 4]!];
  const nodes: FormulaNodes = {
    frame: (s) => uniforms.frame[s],
    column: (s) => part(COPY.columns + s),
    element: (field) => part(elementSlot(field)),
  };
  const value = (formula: Formula): N => formulaNode(formula, nodes);

  const position = Fn(() => {
    const m0 = slot(COPY.matrix), m1 = slot(COPY.matrix + 4), box = slot(COPY.box);
    let before: M6 = [m0.x, m0.y, m0.z, m0.w, m1.x, m1.y];
    let after: M6 | null = null;
    let bend: { amount: N; scale: N; evolution: N } | null = null;
    for (const step of program.steps) {
      if (step.type === 'transform') {
        const px = box.x.add(value(step.pivot[0]).mul(box.z)).toVar(), py = box.y.add(value(step.pivot[1]).mul(box.w)).toVar();
        const turn = value(step.rotation).mul(Math.PI / 180).toVar(), scale = value(step.scale).toVar();
        const a = cos(turn).mul(scale).toVar(), b = sin(turn).mul(scale).toVar();
        const t: M6 = [a, b, b.negate(), a, px.sub(a.mul(px)).add(b.mul(py)).add(value(step.x)), py.sub(b.mul(px)).sub(a.mul(py)).add(value(step.y))];
        if (after) after = compose(t, after); else before = compose(t, before);
      } else if (step.type === 'noise') {
        bend = { amount: value(step.amount), scale: value(step.scale), evolution: value(step.evolution).toVar() };
        after = [float(1), float(0), float(0), float(1), float(0), float(0)];
      }
    }
    // The engine doesn't scale strokes with their shape: each copy's is made thinner by all that scales it.
    let src: N = attribute('position', 'vec3');
    if (widened) {
      const scale = scaleOf(before).mul(after ? scaleOf(after) : 1).mul(uniforms.scale);
      const width = min(uniforms.width.mul(20), uniforms.width.div(max(float(1e-6), scale)));
      src = (attribute('center', 'vec3') as N).add((attribute('push', 'vec3') as N).mul(width));
    }
    let x: N = before[0].mul(src.x).add(before[2].mul(src.y)).add(before[4]).toVar();
    let y: N = before[1].mul(src.x).add(before[3].mul(src.y)).add(before[5]).toVar();
    if (bend && after) {
      // Noise, as the engine's (modifiers/noise.ts): on the copy's box, by its size.
      const noise = noiseNode(tables);
      const size = max(box.z, box.w).toVar();
      const frequency = bend.scale.div(max(size, float(1e-6))), amount = bend.amount.mul(size);
      const u = x.sub(box.x).mul(frequency).add(bend.evolution).toVar(), v = y.sub(box.y).mul(frequency).toVar();
      const dx = x.add(noise(u, v, m1.z).mul(amount)).toVar();
      const dy = y.add(noise(u, v.add(bend.evolution), m1.w).mul(amount)).toVar();
      x = after[0].mul(dx).add(after[2].mul(dy)).add(after[4]);
      y = after[1].mul(dx).add(after[3].mul(dy)).add(after[5]);
    }
    return vec3(x, y, uniforms.depth.add(float(instanceIndex).mul(DEPTH_STEP)));
  })();

  // The stroke's colour: the copy's own, or the last palette's entry at its index (floored, wrapping).
  let palette: (typeof program.steps)[number] | undefined;
  for (const step of program.steps) if (step.type === 'palette') palette = step;
  let color: N = vec3(part(COPY.color), part(COPY.color + 1), part(COPY.color + 2));
  if (palette?.type === 'palette') {
    const { colors, index: at } = palette, n = colors.length;
    color = Fn(() => {
      const index = floor(value(at)).toVar();
      const k = index.sub(floor(index.div(n)).mul(n)).toVar();
      const entries: N[] = colors.map((c) => vec3(c[0], c[1], c[2]));
      return entries.slice(0, -1).reduceRight((rest: N, c: N, i: number) => select(k.lessThan(i + 0.5), c, rest), entries[n - 1]);
    })();
  }
  return { position: position as unknown as Node, color: varying(color) as unknown as Node };
}

// Keeps the element order the shader reads in step with the engine's list.
if (ELEMENT_FIELDS.length !== 9) throw new Error('svertikGL: element.* changed; update each.ts COPY');
