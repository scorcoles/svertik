import { defineModifier } from '../modifier';
import { IDENTITY, multiply } from '../matrix';
import { bounds, heightKey, type Geometry, type Shape, type TextureFill } from '../geometry';

/**
 * Relief: depth and light over a drawing, worked out per pixel by svertikGL. Over a Texture or Image Fill before it,
 * the pattern's height (Voronoi cells that bulge, Noise hills, bevelled Checker squares) or the picture's
 * brightness is a surface; Inflate rounds the drawing itself from its outline (a circle becomes a sphere, a letter
 * puffs up), over those or over a plain fill, and Occlusion darkens it towards the outline (where rounded things
 * touch). It is lit from Light angle and Elevation; the light stays put in the document, so a copy that turns
 * shows it moving over its relief. Height › Object takes the height from another object's brightness instead (a
 * height map: a picture, a text, a gradient…), over any fill. Finish: a studio it mirrors (Reflection), metal (Metalness: the reflection takes
 * its colour), round lights in it (Spots) and a thin-film Iridescence. Mirrors: the surface cut into flat tiles,
 * each reflecting one point of the studio, as a disco ball's. The geometry stays flat. SVG and other exports leave it out.
 */
export const relief = defineModifier({
  type: 'relief',
  label: 'Relief',
  kind: 'style',
  params: {
    height: { type: 'enum', default: 'own', options: ['own', 'object'] as const, label: 'Height', animatable: false },
    source: { type: 'node', default: '', label: 'Map', animatable: false, showIf: { height: ['object'] } },
    mapping: { type: 'enum', default: 'local', options: ['local', 'world'] as const, label: 'Mapping', animatable: false, showIf: { height: ['object'] } },
    depth: { type: 'number', default: 12, min: 0, max: 200, step: 0.1, unit: 'px', label: 'Depth' },
    inflate: { type: 'number', display: 'percent', default: 0, min: 0, max: 3, step: 0.01, label: 'Inflate' },
    occlusion: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Occlusion' },
    dome: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Dome' },
    angle: { type: 'angle', default: 225, label: 'Light angle', group: 'Light' },
    elevation: { type: 'number', default: 40, min: 1, max: 90, step: 1, unit: '°', label: 'Elevation', group: 'Light' },
    lights: { type: 'enum', default: 'one', options: ['one', 'rgb'] as const, label: 'Lights', group: 'Light', animatable: false },
    light: { type: 'color', default: '#ffffff', solid: true, label: 'Light color', group: 'Light' },
    ambient: { type: 'number', display: 'percent', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Ambient', group: 'Light' },
    specular: { type: 'number', display: 'percent', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Specular', group: 'Shine' },
    roughness: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Roughness', group: 'Shine' },
    reflection: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Reflection', group: 'Finish' },
    metalness: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Metalness', group: 'Finish' },
    sky: { type: 'color', default: '#dfe8f5', solid: true, label: 'Sky', group: 'Finish' },
    ground: { type: 'color', default: '#4a4642', solid: true, label: 'Ground', group: 'Finish' },
    envRotation: { type: 'angle', default: 0, label: 'Env rotation', group: 'Finish' },
    horizon: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Horizon', group: 'Finish' },
    dispersion: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Dispersion', group: 'Finish' },
    spots: { type: 'number', default: 0, min: 0, max: 200, step: 1, label: 'Spots', group: 'Finish', sliderCurve: 'quadratic' },
    iridescence: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Iridescence', group: 'Finish' },
    thickness: { type: 'number', default: 1, min: 0.1, max: 4, step: 0.01, label: 'Thickness', group: 'Finish' },
    tile: { type: 'number', default: 0, min: 0, max: 200, step: 0.5, unit: 'px', label: 'Tile', group: 'Mirrors', sliderCurve: 'quadratic' },
    gap: { type: 'number', default: 1.5, min: 0, max: 40, step: 0.1, unit: 'px', label: 'Gap', group: 'Mirrors' },
    tilt: { type: 'number', display: 'percent', default: 0.15, min: 0, max: 1, step: 0.01, label: 'Tilt', group: 'Mirrors' },
    parallax: { type: 'number', default: 0, min: 0, max: 100, step: 0.1, unit: 'px', label: 'Parallax', group: 'Parallax' },
    view: { type: 'angle', default: 270, label: 'View angle', group: 'Parallax' },
  },
  apply(geo, p, ctx) {
    const hex = (c: string, or: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : or);
    const light = hex(p.light, '#ffffff');
    const mapping = p.mapping as 'local' | 'world';
    // Height › Object: laid on the drawing's box (a Clone's copies, each on its source's), as an Image Fill's picture.
    const mapped = p.height === 'object' && !!p.source;
    const copies = geo.shapes.filter((shape) => shape.instance);
    const box = !mapped || mapping === 'world' ? null
      : copies.length ? bounds({ viewBox: geo.viewBox, shapes: copies.map((shape) => ({ ...shape, subpaths: shape.instance!.source })) as Shape[] })
      : ctx.bounds;
    const fill = {
      ...(mapped ? { map: { key: heightKey(p.source, mapping), mapping, ...(box ? { frame: [box.x, box.y, box.width, box.height] as [number, number, number, number] } : {}) } } : {}),
      depth: Math.max(0, p.depth), inflate: Math.min(3, Math.max(0, p.inflate)), occlusion: Math.min(1, Math.max(0, p.occlusion)),
      ...domeOf(geo, p.dome), angle: p.angle, elevation: Math.min(90, Math.max(1, p.elevation)),
      ambient: p.ambient, specular: p.specular, roughness: p.roughness, light, ...(p.lights === 'rgb' ? { lights: 'rgb' as const } : {}),
      reflection: p.reflection, metalness: p.metalness, envRotation: p.envRotation, horizon: Math.min(1, Math.max(0, p.horizon)), dispersion: Math.min(1, Math.max(0, p.dispersion)), iridescence: p.iridescence, thickness: Math.max(0.1, p.thickness), parallax: Math.max(0, p.parallax), view: p.view,
      sky: hex(p.sky, '#dfe8f5'), ground: hex(p.ground, '#4a4642'),
      ...(p.spots > 0 ? { spots: Math.round(p.spots) } : {}),
      ...(p.tile > 0 ? { tile: p.tile, gap: Math.max(0, p.gap), tilt: Math.min(1, Math.max(0, p.tilt)) } : {}),
    };
    // Over what is painted per pixel (a Texture's or an Image Fill's) and, rounded by Inflate or cut into Mirrors, over a plain fill:
    // that colour as a flat Texture (one cell far larger than anything drawn, so with no pattern of its own).
    const shapes = geo.shapes.map((shape) => {
      // (A gradient's fill, svertikGL's per pixel too: lit as it is.)
      if (shape.texture || shape.imageFill) return { ...shape, relief: fill };
      if (/^url\(/.test(shape.style.fill ?? '')) {
        if (!mapped) return { ...shape, relief: fill };
        const { materialTransform: moved, ...rest } = shape;
        const own = shape.instance ? shape.instance.matrix : moved ? multiply(moved, shape.patternTransform ?? IDENTITY) : null;
        return { ...rest, ...(own ? { patternTransform: own } : {}), relief: fill };
      }
      const colour = shape.style.fill;
      if (!(mapped || fill.inflate > 0 || fill.occlusion > 0 || (fill.dome ?? 0) > 0 || (fill.tile ?? 0) > 0) || !colour || !/^#[0-9a-f]{6}$/i.test(colour)) return shape;
      const { materialTransform, ...painted } = shape;
      const texture: TextureFill = {
        pattern: 'checker', mapping: 'local', size: 1e6, rotation: 0, offset: [5e5, 5e5], colors: [colour, colour],
        seed: 1, evolution: 0, contrast: 1, jitter: 1, edge: 0, amount: 0.5, warp: 0, warpScale: 0.5,
      };
      return {
        ...painted,
        ...(materialTransform ? { patternTransform: multiply(materialTransform, shape.patternTransform ?? IDENTITY) } : {}),
        texture, relief: fill,
      };
    });
    return { viewBox: geo.viewBox, shapes };
  },
});

/** Dome: the whole drawing's box (all its pieces, as drawn now), for the GPU to bulge it as one. */
function domeOf(geo: Geometry, dome: number): { dome?: number; domeBox?: [number, number, number, number] } {
  const d = Math.min(1, Math.max(0, dome));
  if (!(d > 0)) return {};
  const b = bounds(geo);
  if (!(b.width > 0 && b.height > 0)) return {};
  return { dome: d, domeBox: [b.x, b.y, b.x + b.width, b.y + b.height] };
}
