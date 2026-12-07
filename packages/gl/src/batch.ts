// The shader of svertikGL's Each (each.ts): every copy placed, bent and coloured on the GPU, from its floats
// (each.ts's COPY), the frame's values (uniforms) and the Each's nested effects compiled into the shader itself.
// `copyOf` in each.ts is the same thing on the CPU, step by step: change them together.
import { ELEMENT_FIELDS } from '@svertik/engine';
import type { InstancedInterleavedBuffer } from 'three';
import { Fn, abs, attribute, cos, float, floor, instanceIndex, instancedBufferAttribute, length, max, min, mix, select, sin, sqrt, uniform, varying, vec2, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { noiseNode, type NoiseTables } from './deform';
import { COPY, elementSlot, type EachProgram, type EachStep } from './each';
import { formulaNode, type Formula, type FormulaNodes } from './formula';

// TSL's node types are too strict to write this with; it works on untyped nodes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** What changes per frame, set by the painter. */
export interface BatchUniforms {
  /** The program's frame values, by slot. */
  frame: N[];
  /** The first copy's depth (each next one a little nearer, see painter.ts), and the steps a copy takes: 2 with fill and stroke. */
  depth: N;
  layers: N;
  /** The steps of depth from a copy to the next (more than `layers` when other batches' copies go between). */
  stride: N;
  /** The opacity of fills and of strokes. */
  fillOpacity: N;
  strokeOpacity: N;
  /** The stroke's width in the document, and the scale the mesh's own matrix adds to the copies'. */
  width: N;
  scale: N;
  /** Shape: how much each of its values stretches the drawing, per unit (the binding's). */
  stretch: N[];
  /** The warps after the copies are placed (each.ts Warp), six numbers each: see `warped`. */
  warps: N[][];
}

export function batchUniforms(program: EachProgram, warps: readonly string[] = []): BatchUniforms {
  return {
    frame: Array.from({ length: program.formulas.slots }, () => uniform(0)),
    depth: uniform(0),
    layers: uniform(1),
    stride: uniform(1),
    fillOpacity: uniform(1),
    strokeOpacity: uniform(1),
    width: uniform(1),
    scale: uniform(1),
    stretch: (program.steps.find((step) => step.type === 'stretch')?.parts ?? []).map(() => uniform(1)),
    warps: warps.map(() => [uniform(0), uniform(0), uniform(1), uniform(0), uniform(0), uniform(0)]),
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
 * A warp of the whole drawing, after its copies are placed (the engine's deformers that follow an Each or a Clone,
 * left to the GPU: each.ts Warp). `u`: its numbers (six at most).
 * - spherize (modifiers/spherize.ts): centre x and y, radius, strength (signed). Inside the circle a point goes
 *   out (or in) along its radius by the engine's profile; the edge stays.
 * - twist (twist.ts): centre x and y, radius, angle (radians). Turned about the centre, most at it, nothing at the edge.
 * - cylinder (cylinder.ts): centre x and y, the cylinder's radius, its turn (radians), perspective.
 * - wave (wave.ts): amplitude, 2π / wavelength, direction and phase (radians). Moved across the direction.
 * - bend (bend.ts): centre x and y, the bend's radius, 1 along x or 0 along y.
 */
function warped(kind: string, u: N[], x: N, y: N): [N, N] {
  if (kind === 'spherize') {
    const dx = x.sub(u[0]).toVar(), dy = y.sub(u[1]).toVar();
    const r = length(vec2(dx, dy)).toVar();
    const d = min(r.div(max(u[2], float(1e-9))), float(1)).toVar();
    const k = min(abs(u[3]), float(1));
    const bulge = select(u[3].greaterThan(0), sin(d.mul(Math.PI / 2)), float(1).sub(cos(d.mul(Math.PI / 2))));
    const f = d.add(bulge.sub(d).mul(k)).mul(u[2]).div(max(r, float(1e-9)));
    const by = select(r.lessThan(u[2]).and(r.greaterThan(0)), f, float(1)).toVar();
    return [u[0].add(dx.mul(by)).toVar(), u[1].add(dy.mul(by)).toVar()];
  }
  if (kind === 'twist') {
    const dx = x.sub(u[0]).toVar(), dy = y.sub(u[1]).toVar();
    const t = max(float(1).sub(length(vec2(dx, dy)).div(max(u[2], float(1e-9)))), float(0)).toVar();
    const th = u[3].mul(t).mul(t).mul(float(3).sub(t.mul(2))).toVar();
    const c = cos(th).toVar(), s = sin(th).toVar();
    return [u[0].add(dx.mul(c)).sub(dy.mul(s)).toVar(), u[1].add(dx.mul(s)).add(dy.mul(c)).toVar()];
  }
  if (kind === 'cylinder') {
    const theta = x.sub(u[0]).div(u[2]).add(u[3]).toVar();
    // (1 in front, −1 behind: what is behind is drawn smaller.)
    const k = float(1).add(u[4].mul(cos(theta).sub(1)).mul(0.5)).toVar();
    return [u[0].add(u[2].mul(sin(theta)).mul(k)).toVar(), u[1].add(y.sub(u[1]).mul(k)).toVar()];
  }
  if (kind === 'wave') {
    const ux = cos(u[2]).toVar(), uy = sin(u[2]).toVar();
    const off = u[0].mul(sin(x.mul(ux).add(y.mul(uy)).mul(u[1]).add(u[3]))).toVar();
    return [x.sub(uy.mul(off)).toVar(), y.add(ux.mul(off)).toVar()];
  }
  if (kind === 'bend') {
    const along = u[3].greaterThan(0.5);
    // Along the axis and across it.
    const a = select(along, x.sub(u[0]), y.sub(u[1])).toVar(), v = select(along, y.sub(u[1]), u[0].sub(x)).toVar();
    const phi = a.div(u[2]).toVar(), r = u[2].sub(v).toVar();
    const na = r.mul(sin(phi)).toVar(), nv = u[2].sub(r.mul(cos(phi))).toVar();
    return [select(along, u[0].add(na), u[0].sub(nv)).toVar(), select(along, u[1].add(nv), u[1].add(na)).toVar()];
  }
  return [x, y];
}

/**
 * The position, colour and opacity nodes of an Each's copies, for a geometry made by meshes.ts copyGeometry: the
 * fill's vertices as they are, the stroke's pushed as wide as each copy needs.
 */
export function batchNodes(program: EachProgram, buffer: InstancedInterleavedBuffer, uniforms: BatchUniforms, tables: NoiseTables, warps: readonly string[] = []): { position: Node; color: Node; opacity: Node } {
  const { stride } = program;
  // One attribute per four floats, however many times they are read (a draw has 16 at most).
  const slots = new Map<number, N>();
  const slot = (at: number): N => {
    let node = slots.get(at);
    if (!node) slots.set(at, (node = instancedBufferAttribute(buffer as never, 'vec4', stride, at)));
    return node;
  };
  const part = (at: number): N => slot(at - (at % 4))['xyzw'[at % 4]!];
  const nodes: FormulaNodes = {
    frame: (s) => uniforms.frame[s],
    column: (s) => part(COPY.columns + s),
    element: (field) => part(elementSlot(field)),
  };
  const value = (formula: Formula): N => formulaNode(formula, nodes);
  /** 0 on the fill's vertices, 1 on the stroke's. */
  const layer: N = (attribute('push', 'vec3') as N).z;

  const position = Fn(() => {
    const m0 = slot(COPY.matrix), m1 = slot(COPY.matrix + 4);
    const box: N = slot(COPY.box);
    let tilt: (EachStep & { type: 'project' }) | null = null;
    // Shape: the drawing stretched about its origin before anything else (see each.ts).
    let stretch: [N, N] | null = null;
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
      } else if (step.type === 'project') {
        tilt = step;
        after = [float(1), float(0), float(0), float(1), float(0), float(0)];
      } else if (step.type === 'stretch') {
        let sx: N = float(1), sy: N = float(1);
        for (const [j, part] of step.parts.entries()) {
          const by = max(abs(value(part.value).mul(uniforms.stretch[j])), float(1e-6)).toVar();
          if (part.axis !== 'y') sx = sx.mul(by);
          if (part.axis !== 'x') sy = sy.mul(by);
        }
        stretch = [sx.toVar(), sy.toVar()];
      } else if (step.type === 'noise') {
        bend = { amount: value(step.amount), scale: value(step.scale), evolution: value(step.evolution).toVar() };
        after = [float(1), float(0), float(0), float(1), float(0), float(0)];
      }
    }
    // The engine doesn't scale strokes with their shape: each copy's is made thinner by all that scales it.
    const scale = scaleOf(before).mul(after ? scaleOf(after) : 1).mul(uniforms.scale);
    const width = min(uniforms.width.mul(20), uniforms.width.div(max(float(1e-6), scale)));
    const centre = attribute('position', 'vec3') as N, push = attribute('push', 'vec3') as N;
    let src: N;
    // (The outline's own point, without the stroke's push: what a warp moves.)
    const mid: N = stretch ? vec2(centre.x.mul(stretch[0]), centre.y.mul(stretch[1])) : centre;
    if (stretch) {
      // The outline stretched; the stroke still as wide all along it: pushed along the stretched outline's
      // normal (the old one, squeezed the other way), as far as before.
      const way: N = vec2(push.x.div(stretch[0]), push.y.div(stretch[1])).toVar();
      const far: N = length(push.xy).div(max(length(way), float(1e-9))).mul(width);
      src = vec2(centre.x.mul(stretch[0]).add(way.x.mul(far)), centre.y.mul(stretch[1]).add(way.y.mul(far))).toVar();
    } else src = centre.add(push.mul(width));
    const place = (src: N): [N, N] => {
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
    if (tilt && after) {
      // Transform 3D, as the engine's (modifiers/rotate3d.ts): turned about Z, X and Y, then seen from `d` away.
      const px = box.x.add(value(tilt.pivot[0]).mul(box.z)).toVar(), py = box.y.add(value(tilt.pivot[1]).mul(box.w)).toVar();
      const d = value(tilt.perspective).mul(max(box.z, box.w)).toVar();
      const rx = value(tilt.rotateX).mul(Math.PI / 180).toVar(), ry = value(tilt.rotateY).mul(Math.PI / 180).toVar(), rz = value(tilt.rotateZ).mul(Math.PI / 180).toVar();
      const x0 = x.sub(px).toVar(), y0 = y.sub(py).toVar();
      const x1 = x0.mul(cos(rz)).sub(y0.mul(sin(rz))).toVar(), y1 = x0.mul(sin(rz)).add(y0.mul(cos(rz))).toVar();
      const y2 = y1.mul(cos(rx)).toVar(), z2 = y1.mul(sin(rx)).toVar();
      const x3 = x1.mul(cos(ry)).add(z2.mul(sin(ry))).toVar(), z3 = z2.mul(cos(ry)).sub(x1.mul(sin(ry))).add(value(tilt.translateZ)).toVar();
      const f = d.div(max(d.sub(z3), d.mul(0.05))).toVar();
      const tx = px.add(x3.mul(f)).toVar(), ty = py.add(y2.mul(f)).toVar();
      x = after[0].mul(tx).add(after[2].mul(ty)).add(after[4]);
      y = after[1].mul(tx).add(after[3].mul(ty)).add(after[5]);
    }
    return [x, y];
    };
    let [x, y] = place(src);
    if (warps.length) {
      // Warps move the outline, and the stroke stays as wide as it was along it (as the engine's, which strokes
      // the moved outline): the outline's point warped, and the stroke's pushed from it as far as before, the way
      // the warp turns it.
      const [cx, cy] = place(mid);
      const px: N = x.toVar(), py: N = y.toVar();
      const wide = length(vec2(px.sub(cx), py.sub(cy))).toVar();
      let at: [N, N] = [cx.toVar(), cy.toVar()], out: [N, N] = [px, py];
      warps.forEach((kind, i) => { at = warped(kind, uniforms.warps[i]!, at[0], at[1]); out = warped(kind, uniforms.warps[i]!, out[0], out[1]); });
      const wx = out[0].sub(at[0]).toVar(), wy = out[1].sub(at[1]).toVar();
      const far = wide.div(max(length(vec2(wx, wy)), float(1e-9)));
      x = at[0].add(wx.mul(far));
      y = at[1].add(wy.mul(far));
    }
    // A copy's stroke is over its own fill, and both under the next copy.
    return vec3(x, y, uniforms.depth.add(float(instanceIndex).mul(uniforms.stride).add(layer).mul(DEPTH_STEP)));
  })();

  // Each colour: the copy's own, or the entry at its index (floored, wrapping) of the last palette for it.
  const colourOf = (at: number, target: 'fill' | 'stroke'): N => {
    let palette: (EachStep & { type: 'palette' }) | undefined;
    for (const step of program.steps) if (step.type === 'palette' && (step.target === target || step.target === 'both')) palette = step;
    if (!palette) return vec3(part(at), part(at + 1), part(at + 2));
    const { colors, index } = palette, n = colors.length;
    return Fn(() => {
      const i = floor(value(index)).toVar();
      const k = i.sub(floor(i.div(n)).mul(n)).toVar();
      const entries: N[] = colors.map((c) => vec3(c[0], c[1], c[2]));
      return entries.slice(0, -1).reduceRight((rest: N, c: N, at: number) => select(k.lessThan(at + 0.5), c, rest), entries[n - 1]);
    })();
  };
  const color = mix(colourOf(COPY.fill, 'fill'), colourOf(COPY.color, 'stroke'), layer);
  // Opacity nested in the Each: each one keeps that much of what there is.
  let opacity: N = mix(uniforms.fillOpacity, uniforms.strokeOpacity, layer);
  for (const step of program.steps) if (step.type === 'opacity') opacity = opacity.mul(value(step.opacity).clamp(0, 1));
  return { position: position as unknown as Node, color: varying(color) as unknown as Node, opacity: varying(opacity) as unknown as Node };
}

// Keeps the element order the shader reads in step with the engine's list.
if (ELEMENT_FIELDS.length !== 9) throw new Error('svertikGL: element.* changed; update each.ts COPY');
