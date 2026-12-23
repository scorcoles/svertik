import { bounds, instanceOf, mapPoints, placedCopy, type Geometry, type Shape, type SubPath, type Vec2 } from '../geometry';
import { IDENTITY, multiply, type Mat } from '../matrix';
import { defineModifier } from '../modifier';
import { apply as applyTo, drawCards, facing, mul, type CardModel, type Mat3 } from './clone3d';
import { grownBy, turned, type Vec3 } from './extrude';
import { circlePath } from './halftone';

/**
 * Ends: a round dot at the ends of every open path (its start, its end or both), Size px across, in the path's
 * stroke colour or one of its own. The dots are new shapes in front of their path, with its element (a Clone
 * copy's dots are that copy's). Shape › Object puts another object there instead, its longest side Size px, in its own
 * paint; Turn points its right side the way the path goes out of that end. After a Clone 3D of a flat drawing they stand
 * in its space, as cards of it: Orient has them face the viewer, lie on the surface the lines come out to (across each
 * line: on a sphere of rays, on the sphere) or stand along their line.
 */
export const ends = defineModifier({
  type: 'ends',
  label: 'Ends',
  kind: 'generator',
  params: {
    at: { type: 'enum', default: 'end', options: ['end', 'start', 'both'] as const, label: 'At', animatable: false },
    shape: { type: 'enum', default: 'dot', options: ['dot', 'object'] as const, label: 'Shape', animatable: false },
    target: { type: 'node', default: '', label: 'Object', showIf: { shape: ['object'] } },
    orient: { type: 'enum', default: 'viewer', options: ['viewer', 'surface', 'along'] as const, label: 'Orient', animatable: false, in3d: true },
    turn: { type: 'boolean', default: true, label: 'Turn', showIf: { shape: ['object'], orient: ['viewer'] } },
    size: { type: 'number', default: 8, min: 0, max: 400, step: 0.5, unit: 'px', label: 'Size', ramp: false },
    paint: { type: 'enum', default: 'stroke', options: ['stroke', 'color'] as const, label: 'Paint', animatable: false, showIf: { shape: ['dot'] } },
    color: { type: 'color', default: '#ffffff', solid: true, label: 'Color', showIf: { shape: ['dot'], paint: ['color'] } },
  },
  apply(geo, p, ctx) {
    const radius = Math.max(0, p.size) / 2;
    if (!radius) return geo;
    const cards = geo.cards3d && geo.cards3d.shapes === geo.shapes ? geo.cards3d : null;
    if (cards && p.size > 0) {
      const tips = tipCards(cards, p, p.shape === 'object' ? (p.target ? ctx.target?.(p.target, true) ?? null : null) : undefined);
      if (!tips.length) return geo;
      const all = [...cards.cards, ...tips], shapes = drawCards(all, cards.mid, cards.seen, ctx.light, cards.shade, geo.viewBox);
      return { ...geo, shapes, cards3d: { ...cards, shapes, cards: all } };
    }
    if (p.shape === 'object') {
      const drawing = p.target ? ctx.target?.(p.target, true) : null;
      if (!drawing?.shapes.length) return geo;
      const b = bounds(drawing), scale = p.size / (Math.max(b.width, b.height) || 1);
      const middle: Vec2 = [b.x + b.width / 2, b.y + b.height / 2];
      const out: Shape[] = [];
      for (const shape of geo.shapes) {
        out.push(shape);
        const put = (at: Vec2, angle: number) => {
          const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
          const matrix: Mat = [c, s, -s, c, at[0] - c * middle[0] + s * middle[1], at[1] - s * middle[0] - c * middle[1]];
          for (const part of drawing.shapes) {
            const known = instanceOf(part), from = known ? known.source : part.subpaths, by = known ? multiply(matrix, known.matrix) : matrix;
            const { subpaths: _points, instance: _was, clone: _clone, gridRow: _row, gridColumn: _column, ...rest } = part;
            // (Its stroke as much smaller or larger as the object is.)
            const width = part.style['stroke-width'], style = width === undefined ? part.style : { ...part.style, 'stroke-width': String(Number(width) * scale) };
            out.push(placedCopy({
              ...rest, style, instance: { source: from, matrix: by },
              ...(part.imageFill?.mapping === 'world' ? {}
                : part.imageFill || part.texture ? { patternTransform: multiply(matrix, part.patternTransform ?? IDENTITY) }
                : part.materialTransform ? { materialTransform: multiply(matrix, part.materialTransform) } : {}),
              ...(shape.clone !== undefined ? { clone: shape.clone } : {}),
              ...(shape.gridRow !== undefined ? { gridRow: shape.gridRow } : {}),
              ...(shape.gridColumn !== undefined ? { gridColumn: shape.gridColumn } : {}),
              ...(shape.cloneRing !== undefined ? { cloneRing: shape.cloneRing } : {}),
            }, from, by, true));
          }
        };
        for (const sp of shape.subpaths) {
          if (sp.closed || !sp.segs.length) continue;
          if (p.at !== 'end') put(sp.start, p.turn ? heading(sp, true) : 0);
          if (p.at !== 'start') put(sp.segs[sp.segs.length - 1]!.p, p.turn ? heading(sp, false) : 0);
        }
      }
      return { ...geo, shapes: out };
    }
    const shapes: Shape[] = [];
    let any = false;
    for (const shape of geo.shapes) {
      shapes.push(shape);
      const dots: SubPath[] = [];
      for (const sp of shape.subpaths) {
        if (sp.closed || !sp.segs.length) continue;
        const last: Vec2 = sp.segs[sp.segs.length - 1]!.p;
        if (p.at !== 'end') dots.push(circlePath(sp.start[0], sp.start[1], radius, false));
        if (p.at !== 'start') dots.push(circlePath(last[0], last[1], radius, false));
      }
      const paint = p.paint === 'color' ? p.color : shape.style.stroke;
      if (!dots.length || !paint || paint === 'none') continue;
      any = true;
      const style: Shape['style'] = { fill: paint };
      if (p.paint !== 'color' && shape.style['stroke-opacity'] !== undefined) style['fill-opacity'] = shape.style['stroke-opacity'];
      if (shape.style.opacity !== undefined) style.opacity = shape.style.opacity;
      shapes.push({
        subpaths: dots, style,
        ...(shape.clone !== undefined ? { clone: shape.clone } : {}),
        ...(shape.gridRow !== undefined ? { gridRow: shape.gridRow } : {}),
        ...(shape.gridColumn !== undefined ? { gridColumn: shape.gridColumn } : {}),
        ...(shape.cloneRing !== undefined ? { cloneRing: shape.cloneRing } : {}),
        ...(shape.gesture ? { gesture: shape.gesture } : {}),
        ...(shape.gradients && paint.startsWith('url(') ? { gradients: shape.gradients } : {}),
      });
    }
    return any ? { ...geo, shapes } : geo;
  },
});

/** The way an open path goes out of one of its ends (radians): away from the nearest point that isn't the end itself. */
function heading(sp: SubPath, start: boolean): number {
  const points: Vec2[] = [sp.start, ...sp.segs.flatMap((s) => [s.c1, s.c2, s.p])];
  if (start) points.reverse();
  const end = points[points.length - 1]!;
  for (let i = points.length - 2; i >= 0; i--) {
    const dx = end[0] - points[i]![0], dy = end[1] - points[i]![1];
    if (Math.hypot(dx, dy) > 1e-3) return Math.atan2(dy, dx);
  }
  return 0;
}

/** Cards at the ends of a Clone 3D's lines: a dot (`drawing` undefined) or another object, as Orient turns them. */
function tipCards(model: CardModel, p: { at: string; size: number; paint: string; color: string; orient: string; turn: boolean }, drawing: Geometry | null | undefined): CardModel['cards'] {
  const [cx, cy] = model.mid;
  // The drawing about the middle of the cards, its longest side Size.
  let parts: Shape[] | null = null;
  if (drawing !== undefined) {
    if (!drawing?.shapes.length) return [];
    const b = bounds(drawing), scale = p.size / (Math.max(b.width, b.height) || 1), x = b.x + b.width / 2, y = b.y + b.height / 2;
    parts = mapPoints(drawing, (q) => [(q[0] - x) * scale + cx, (q[1] - y) * scale + cy]).shapes.map((shape) => {
      const width = shape.style['stroke-width'], { instance: _instance, ...rest } = shape;
      return width === undefined ? rest : { ...rest, style: { ...shape.style, 'stroke-width': String(Number(width) * scale) } };
    });
  }
  // Facing the viewer: the turn that undoes how the whole is seen (its rows are where x, y and z go).
  const flat = { ...model.seen, pivot: [0, 0] as Vec2, shift: undefined }, grown = grownBy(model.seen) || 1;
  const [ax, ay, az] = [turned(flat, [1, 0, 0]), turned(flat, [0, 1, 0]), turned(flat, [0, 0, 1])];
  const back: Mat3 = [...ax, ...ay, ...az].map((n) => n / grown);
  const spin = (a: number): Mat3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
  const out: CardModel['cards'] = [];
  for (const card of model.cards) {
    const put = (at: Vec2, angle: number) => {
      const to = applyTo(card.m, [at[0] - cx, at[1] - cy, 0]), way = applyTo(card.m, [Math.cos(angle), Math.sin(angle), 0]);
      let m: Mat3;
      if (p.orient === 'surface') m = facing(way);
      else if (p.orient === 'along') m = mul(card.m, spin(angle));
      else { const seen: Vec3 = turned(flat, way); m = drawing !== undefined && p.turn ? mul(back, spin(Math.atan2(seen[1], seen[0]))) : back; }
      const paint = p.paint === 'color' ? p.color : card.shape.style.stroke;
      const dot = (): Shape[] => {
        if (!paint || paint === 'none') return [];
        const { stroke, opacity } = { stroke: card.shape.style['stroke-opacity'], opacity: card.shape.style.opacity };
        return [{ subpaths: [circlePath(cx, cy, p.size / 2, false)], style: { fill: paint, ...(p.paint !== 'color' && stroke !== undefined ? { 'fill-opacity': stroke } : {}), ...(opacity !== undefined ? { opacity } : {}) } }];
      };
      for (const shape of parts ?? dot()) out.push({ ...card, shape, m, t: [to[0] + card.t[0], to[1] + card.t[1], to[2] + card.t[2]] });
    };
    for (const sp of card.shape.subpaths) {
      if (sp.closed || !sp.segs.length) continue;
      if (p.at !== 'end') put(sp.start, heading(sp, true));
      if (p.at !== 'start') put(sp.segs[sp.segs.length - 1]!.p, heading(sp, false));
    }
  }
  return out;
}
