import type { Shape, SubPath, Vec2 } from '../geometry';
import { defineModifier } from '../modifier';
import { circlePath } from './halftone';

/**
 * Ends: a round dot at the ends of every open path (its start, its end or both), Size px across, in the path's
 * stroke colour or one of its own. The dots are new shapes in front of their path, with its element (a Clone
 * copy's dots are that copy's).
 */
export const ends = defineModifier({
  type: 'ends',
  label: 'Ends',
  kind: 'generator',
  params: {
    at: { type: 'enum', default: 'end', options: ['end', 'start', 'both'] as const, label: 'At', animatable: false },
    size: { type: 'number', default: 8, min: 0, max: 400, step: 0.5, unit: 'px', label: 'Size', ramp: false },
    paint: { type: 'enum', default: 'stroke', options: ['stroke', 'color'] as const, label: 'Paint', animatable: false },
    color: { type: 'color', default: '#ffffff', solid: true, label: 'Color', showIf: { paint: ['color'] } },
  },
  apply(geo, p) {
    const radius = Math.max(0, p.size) / 2;
    if (!radius) return geo;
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
