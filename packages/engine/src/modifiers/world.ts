import { IDENTITY, multiply } from '../matrix';
import { bounds, type ReliefFill, type Shape } from '../geometry';
import { defineModifier } from '../modifier';
import { relief } from './relief';

const SCENES = ['sphere', 'blobs', 'lattice'] as const;
// Its light and finish are a Relief's (the same shading on the GPU), less what only a surface over a pattern has.
const { depth: _depth, parallax: _parallax, view: _view, ...lighting } = relief.params;

/**
 * World: a small 3D world raymarched inside every filled path by svertikGL: a Sphere, Blobs that drift and melt
 * together, or an endless Lattice, seen through its own camera (Distance, FOV, Rotation) and lit as a Relief is
 * (light, shine and finish). The shape stays flat for every other effect, and 3D never hides other objects: the
 * layers' order stays. SVG and other exports draw the fill colour instead.
 */
export const world = defineModifier({
  type: 'world',
  label: 'World',
  kind: 'style',
  params: {
    scene: { type: 'enum', default: 'blobs', options: SCENES, label: 'Scene', animatable: false },
    colors: { type: 'palette', default: ['#ff5a36', '#ffc857', '#09fdd1', '#4d8dff'], label: 'Colors', animatable: false },
    count: { type: 'number', default: 5, min: 1, max: 8, step: 1, label: 'Count', showIf: { scene: ['blobs'] } },
    blend: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Blend', showIf: { scene: ['blobs'] } },
    evolution: { type: 'number', default: 0, step: 0.01, label: 'Evolution', showIf: { scene: ['blobs'] } },
    cell: { type: 'number', default: 1.5, min: 0.5, max: 10, step: 0.01, label: 'Cell', showIf: { scene: ['lattice'] } },
    size: { type: 'number', display: 'percent', default: 0.35, min: 0.05, max: 1, step: 0.01, label: 'Size', showIf: { scene: ['lattice'] } },
    background: { type: 'enum', default: 'fill', options: ['fill', 'transparent'] as const, label: 'Background', animatable: false },
    quality: { type: 'enum', default: 'medium', options: ['low', 'medium', 'high'] as const, label: 'Quality', animatable: false },
    distance: { type: 'number', default: 4, min: 1.2, max: 30, step: 0.01, label: 'Distance', group: 'Camera' },
    fov: { type: 'number', default: 45, min: 10, max: 120, step: 1, unit: '°', label: 'FOV', group: 'Camera' },
    rotateX: { type: 'angle', default: -20, label: 'Rotation X', group: 'Camera' },
    rotateY: { type: 'angle', default: 30, label: 'Rotation Y', group: 'Camera' },
    rotateZ: { type: 'angle', default: 0, label: 'Rotation Z', group: 'Camera' },
    ...lighting,
  },
  apply(geo, p, ctx) {
    const colors = p.colors.filter((c: string) => /^#[0-9a-f]{6}$/i.test(c));
    if (!colors.length) return geo;
    const hex = (c: string, or: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : or);
    const light: ReliefFill = {
      depth: 0, parallax: 0, view: 270, angle: p.angle, elevation: Math.min(90, Math.max(1, p.elevation)), light: hex(p.light, '#ffffff'),
      ambient: p.ambient, specular: p.specular, roughness: p.roughness, reflection: p.reflection, metalness: p.metalness,
      sky: hex(p.sky, '#dfe8f5'), ground: hex(p.ground, '#4a4642'), envRotation: p.envRotation, iridescence: p.iridescence, thickness: Math.max(0.1, p.thickness),
    };
    // Framed in the drawing's box; Clone copies (which keep their source) each frame it on that source, as Image Fill does.
    const copies = geo.shapes.filter((shape) => shape.instance);
    const box = copies.length ? bounds({ viewBox: geo.viewBox, shapes: copies.map((shape) => ({ ...shape, subpaths: shape.instance!.source })) as Shape[] }) : ctx.bounds;
    if (!(box.width > 0) || !(box.height > 0)) return geo;
    const fill = {
      scene: p.scene as (typeof SCENES)[number], colors,
      count: Math.round(Math.min(8, Math.max(1, p.count))), blend: p.blend, evolution: p.evolution, cell: Math.max(0.5, p.cell), size: p.size,
      distance: Math.max(1.2, p.distance), fov: Math.min(120, Math.max(10, p.fov)), rotation: [p.rotateX, p.rotateY, p.rotateZ] as [number, number, number],
      background: p.background as 'fill' | 'transparent', quality: p.quality as 'low' | 'medium' | 'high',
      x: box.x, y: box.y, width: box.width, height: box.height, light,
    };
    const shapes = geo.shapes.map((shape) => {
      if ((shape.style.fill ?? 'black') === 'none') return shape;
      const { materialTransform, ...painted } = shape;
      const frame = shape.instance ? { patternTransform: shape.instance.matrix }
        : materialTransform ? { patternTransform: multiply(materialTransform, shape.patternTransform ?? IDENTITY) } : {};
      return { ...painted, ...frame, world: fill };
    });
    return { viewBox: geo.viewBox, shapes };
  },
});
