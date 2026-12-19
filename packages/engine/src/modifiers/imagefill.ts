import { defineModifier } from '../modifier';
import { IDENTITY, multiply } from '../matrix';
import { bounds, type Shape } from '../geometry';
import { picturedSolid } from '../picture3d';
import { asFaces } from '../solidshape';
import { blendParam, laid, paintOpacityParam } from './laid';

/** Paints each filled path from another node's raster image in a shared, movable material frame. */
export const imagefill = defineModifier({
  type: 'imagefill',
  label: 'Image Fill',
  kind: 'style',
  params: {
    source: { type: 'node', default: '', label: 'Source', animatable: false, accepts: 'image' },
    hideSource: { type: 'boolean', default: true, label: 'Hide source', group: 'Source', animatable: false },
    fit: { type: 'enum', default: 'cover', options: ['cover', 'contain', 'stretch'] as const, label: 'Fit', animatable: false },
    scale: { type: 'number', default: 1, min: 0.1, max: 5, step: 0.01, group: 'Adjust', label: 'Scale' },
    position: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Adjust', label: 'Position', min: 0 },
    rotation: { type: 'angle', default: 0, group: 'Adjust', label: 'Rotation' },
    mapping: { type: 'enum', default: 'local', options: ['local', 'world'] as const, label: 'Mapping', animatable: false },
    repeat: { type: 'enum', default: 'none', options: ['none', 'repeat', 'mirror'] as const, label: 'Repeat', animatable: false },
    blend: blendParam,
    opacity: paintOpacityParam,
  },
  apply(whole, p, ctx) {
    let geo = whole;
    if (!p.source) return geo;
    const source = ctx.target?.(p.source)?.shapes.find((shape) => shape.image)?.image;
    if (!source) return geo;
    const frame = ctx.scene?.documentFrame ?? ctx.scene?.frame;
    // (Without a fixed document there is nowhere to stay: local.)
    const world = p.mapping === 'world' && !!frame && !!ctx.scene?.document;
    // On a solid it goes round its surface, and the solid stays one for what follows (a Material, a Clone 3D, a 3D camera).
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid && !world && (!p.blend || p.blend === 'normal')) {
      return picturedSolid(geo, solid, ctx.light, {
        href: source.href, sourceWidth: source.width, sourceHeight: source.height, fit: p.fit as 'cover' | 'contain' | 'stretch', scale: p.scale,
        position: [Math.max(0, Math.min(1, p.position[0])), Math.max(0, Math.min(1, p.position[1]))],
        ...(p.repeat !== 'none' ? { repeat: p.repeat as 'repeat' | 'mirror' } : {}), ...(p.rotation ? { rotation: p.rotation } : {}),
        ...(p.opacity < 1 ? { fade: Math.max(0, p.opacity) } : {}),
      });
    }
    geo = asFaces(geo);
    // World: the document's box, where it stays (the object's own placement, folded in later, is undone here).
    // Local: the stack keeps its original source bounds even after Crack has emitted many pieces, so every shard
    // samples the same region of one frame; Clone copies (which keep their source) each have it fitted to that source.
    const copies = geo.shapes.filter((shape) => shape.instance);
    const box = world ? frame!
      : copies.length ? bounds({ viewBox: geo.viewBox, shapes: copies.map((shape) => ({ ...shape, subpaths: shape.instance!.source })) as Shape[] })
      : ctx.bounds;
    const shapes = geo.shapes.flatMap((shape): Shape[] => {
      if ((shape.style.fill ?? 'black') === 'none') return [shape];
      if (box.width <= 0 || box.height <= 0) return [shape];
      const { materialTransform, ...painted } = shape;
      // (A copy's own matrix takes its source to where it is, whatever moved it after the Clone: an Each, a Transform.)
      const frameOf = world ? { patternTransform: ctx.scene!.document! }
        : shape.instance ? { patternTransform: shape.instance.matrix }
        : materialTransform ? { patternTransform: multiply(materialTransform, shape.patternTransform ?? IDENTITY) } : {};
      return laid(shape, {
        ...painted,
        ...frameOf,
        imageFill: {
          href: source.href,
          ...(world ? { mapping: 'world' as const } : {}),
          ...(p.repeat !== 'none' ? { repeat: p.repeat as 'repeat' | 'mirror' } : {}),
          ...(p.rotation ? { rotation: p.rotation } : {}),
          x: box.x, y: box.y, width: box.width, height: box.height,
          sourceWidth: source.width, sourceHeight: source.height,
          fit: p.fit as 'cover' | 'contain' | 'stretch',
          scale: p.scale,
          position: [Math.max(0, Math.min(1, p.position[0])), Math.max(0, Math.min(1, p.position[1]))] as [number, number],
          background: shape.style.fill ?? '#000000',
        },
      }, p.blend, 'imageFill', 'fill', p.opacity);
    });
    return { viewBox: geo.viewBox, shapes };
  },
});
