import { defineModifier } from '../modifier';

/**
 * Relief: depth and light over what a Texture or Image Fill before it paints, worked out per pixel by svertikGL.
 * The pattern's height (Voronoi cells that bulge, Noise hills, bevelled Checker squares) or the picture's
 * brightness is a surface lit from Light angle and Elevation; the light stays put in the document, so a copy that
 * turns shows it moving over its relief. Finish: a studio it mirrors (Reflection), metal (Metalness: the reflection
 * takes its colour) and a thin-film Iridescence. The geometry stays flat. SVG and other exports leave it out.
 */
export const relief = defineModifier({
  type: 'relief',
  label: 'Relief',
  kind: 'style',
  params: {
    depth: { type: 'number', default: 12, min: 0, max: 200, step: 0.1, unit: 'px', label: 'Depth' },
    angle: { type: 'angle', default: 225, label: 'Light angle', group: 'Light' },
    elevation: { type: 'number', default: 40, min: 1, max: 90, step: 1, unit: '°', label: 'Elevation', group: 'Light' },
    light: { type: 'color', default: '#ffffff', solid: true, label: 'Light color', group: 'Light' },
    ambient: { type: 'number', display: 'percent', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Ambient', group: 'Light' },
    specular: { type: 'number', display: 'percent', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Specular', group: 'Shine' },
    roughness: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Roughness', group: 'Shine' },
    reflection: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Reflection', group: 'Finish' },
    metalness: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Metalness', group: 'Finish' },
    sky: { type: 'color', default: '#dfe8f5', solid: true, label: 'Sky', group: 'Finish' },
    ground: { type: 'color', default: '#4a4642', solid: true, label: 'Ground', group: 'Finish' },
    envRotation: { type: 'angle', default: 0, label: 'Env rotation', group: 'Finish' },
    iridescence: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Iridescence', group: 'Finish' },
    thickness: { type: 'number', default: 1, min: 0.1, max: 4, step: 0.01, label: 'Thickness', group: 'Finish' },
    parallax: { type: 'number', default: 0, min: 0, max: 100, step: 0.1, unit: 'px', label: 'Parallax', group: 'Parallax' },
    view: { type: 'angle', default: 270, label: 'View angle', group: 'Parallax' },
  },
  apply(geo, p) {
    const hex = (c: string, or: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : or);
    const light = hex(p.light, '#ffffff');
    const fill = {
      depth: Math.max(0, p.depth), angle: p.angle, elevation: Math.min(90, Math.max(1, p.elevation)),
      ambient: p.ambient, specular: p.specular, roughness: p.roughness, light,
      reflection: p.reflection, metalness: p.metalness, envRotation: p.envRotation, iridescence: p.iridescence, thickness: Math.max(0.1, p.thickness), parallax: Math.max(0, p.parallax), view: p.view,
      sky: hex(p.sky, '#dfe8f5'), ground: hex(p.ground, '#4a4642'),
    };
    // Only over what is painted per pixel: a Texture's or an Image Fill's.
    const shapes = geo.shapes.map((shape) => (shape.texture || shape.imageFill ? { ...shape, relief: fill } : shape));
    return { viewBox: geo.viewBox, shapes };
  },
});
