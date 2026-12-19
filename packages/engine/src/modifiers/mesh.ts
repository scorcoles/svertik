import { defineModifier } from '../modifier';
import type { Shape } from '../geometry';
import { IDENTITY } from '../matrix';
import { modelOf, type Model3D } from '../model3d';
import { showSolid } from '../solidshape';
import { extent, solidView, SOLID_VIEW_PARAMS, type Face, type Vec3 } from './extrude';

const recent = <T>(most: number) => {
  const held = new Map<string, T>();
  return (key: string, make: () => T): T => {
    let v = held.get(key);
    if (v === undefined) v = make(); else held.delete(key);
    held.set(key, v);
    if (held.size > most) held.delete(held.keys().next().value!);
    return v;
  };
};
/** The faces of each model at each size, and those painted: the last few. */
const built = recent<{ faces: Face[]; laid: number }>(12), painted = recent<Face[]>(24);
const PLAIN = { subpaths: [], style: {} } as unknown as Shape;

/** `side`: its longest side, px. Each part's faces hang on a shape of its own. */
function facesOf(m: Model3D, side: number, cx: number, cy: number, apart: boolean): { faces: Face[]; laid: number } {
  const at = (i: number): Vec3 => [cx + m.positions[i * 3]! * side, cy + m.positions[i * 3 + 1]! * side, m.positions[i * 3 + 2]! * side];
  // Its pictures' places in px: as large as makes them cover what its surface does, so a Texture keeps its size there.
  let surface = 0, sheet = 0;
  for (let i = 0; i < m.index.length; i += 3) {
    const [a, b, c] = [m.index[i]!, m.index[i + 1]!, m.index[i + 2]!], u = (q: number, k: number) => m.uv[q * 2 + k]!;
    const flat = Math.abs((u(b, 0) - u(a, 0)) * (u(c, 1) - u(a, 1)) - (u(b, 1) - u(a, 1)) * (u(c, 0) - u(a, 0)));
    if (!Number.isFinite(flat)) continue;
    const [p, q, r] = [at(a), at(b), at(c)], e = [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as Vec3, f = [r[0] - p[0], r[1] - p[1], r[2] - p[2]] as Vec3;
    sheet += flat; surface += Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
  }
  const laid = sheet > 1e-9 ? Math.sqrt(surface / sheet) : side;
  const faces = m.parts.flatMap((part): Face[] => {
    const base = apart ? { ...PLAIN } : PLAIN, out: Face[] = [];
    for (let i = part.from; i < part.from + part.count; i += 3) {
      const ids = [m.index[i]!, m.index[i + 1]!, m.index[i + 2]!], points = ids.map(at);
      // (Where it says nothing of how a picture lies on it, as seen from the front.)
      const uv = ids.map((q, k): [number, number] => (Number.isFinite(m.uv[q * 2]!) ? [m.uv[q * 2]! * laid, m.uv[q * 2 + 1]! * laid] : [points[k]![0], points[k]![1]]));
      out.push({ points, base, paint: 'fill', uv, corners: ids, normals: ids.map((q): Vec3 => [m.normals[q * 3]!, m.normals[q * 3 + 1]!, m.normals[q * 3 + 2]!]), ...(part.twoSided ? { twoSided: true } : {}) });
    }
    return out;
  });
  return { faces, laid };
}

/**
 * Mesh: the 3D model an object of shape Model carries, in place of its drawing, its longest side as wide as that is: in
 * its own colours and pictures, or all in the drawing's paint. A solid as any other, lit by the document's light.
 */
export const mesh = defineModifier({
  type: 'mesh',
  label: 'Mesh',
  kind: 'generator',
  params: {
    mesh: { type: 'text', default: '', label: 'Mesh', animatable: false, random: false },
    paint: { type: 'enum', default: 'model', options: ['model', 'one'] as const, label: 'Colors', animatable: false },
    ...SOLID_VIEW_PARAMS,
  },
  apply(geo, p, ctx) {
    const m = modelOf(p.mesh), base = geo.shapes[0], b = ctx.bounds;
    // (With no model there is nothing to draw: its drawing is only a size.)
    if (!m || !base) return ctx.id?.endsWith('~solid') ? { ...geo, shapes: [] } : geo;
    const apart = p.paint === 'model', body = `${p.mesh}|${b.x},${b.y},${b.width},${b.height}|${apart}`;
    const { faces: plain, laid } = built(body, () => facesOf(m, Math.max(b.width, b.height), b.x + b.width / 2, b.y + b.height / 2, apart));
    const faces = painted(`${body}|${JSON.stringify([base.style, base.gradients ?? 0])}`, () => {
      const { patternTransform: _p, ...rest } = base;
      const paints = m.parts.map((part): Shape => {
        if (!apart) return base;
        const href = part.picture === undefined ? undefined : m.pictures[part.picture];
        return { ...rest, style: { ...base.style, fill: part.color }, ...(href ? { patternTransform: IDENTITY, imageFill: { href, x: 0, y: 0, width: laid, height: laid, sourceWidth: 1, sourceHeight: 1, fit: 'stretch' as const, scale: 1, position: [0.5, 0.5] as [number, number], background: part.color, repeat: 'repeat' as const } } : {}) };
      });
      let i = 0;
      return m.parts.flatMap((part, k) => Array.from({ length: part.count / 3 }, (): Face => ({ ...plain[i++]!, base: paints[k]! })));
    });
    return showSolid(geo.viewBox, { faces, body: plain, view: solidView(p, b), shade: p.shade, size: sizeOf(plain) }, ctx.light, ctx.solids ?? false);
  },
});
const sizes = new WeakMap<readonly Face[], number>();
const sizeOf = (faces: readonly Face[]): number => { let s = sizes.get(faces); if (s === undefined) sizes.set(faces, (s = extent(faces.flatMap((f) => f.points)))); return s; };
