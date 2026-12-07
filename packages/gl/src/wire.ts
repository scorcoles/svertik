// Wire view for svertikGL: a frame's geometry as outlines only, for the painter to draw as it draws any other.
// Every shape becomes a thin line in its object's wire colour: no fills, gradients, pictures, filters, masks or
// blending. Copies drawn together (each.ts) stay one draw: their batch is given the line and the colour, and what
// the Each itself does to their colour and opacity is left out.
import { parseColor, type Geometry, type Shape } from '@svertik/engine';
import { COPY, eachBatchOf, type EachBatch, type EachBinding, type EachProgram } from './each';

export interface WireOptions {
  /** The line's colour for an object (by the shape's `node`). */
  color: (node: string | undefined) => string;
  /** The line's width, in the document's units (a pixel of the screen, for the caller to work out). */
  width: number;
  opacity?: number;
}

const programs = new WeakMap<EachProgram, EachProgram>();
/** The copies' floats with the line's colour, per batch buffer (a Clone keeps its own from frame to frame). */
const buffers = new WeakMap<Float32Array, Float32Array>();
const bindings = new WeakMap<EachBinding, { key: string; version: number; binding: EachBinding }>();
const shapes = new WeakMap<Shape, { key: string; shape: Shape }>();

function wireBatch(batch: EachBatch, color: string, style: Shape['style'], key: string): EachBatch {
  const { binding } = batch;
  let kept = bindings.get(binding);
  if (!kept || kept.key !== key || kept.version !== binding.version) {
    let program = programs.get(binding.program);
    if (!program) programs.set(binding.program, (program = { ...binding.program, steps: binding.program.steps.filter((step) => step.type !== 'palette' && step.type !== 'shift' && step.type !== 'opacity'), fixedColors: [] }));
    let data = buffers.get(binding.data);
    if (!data || data.length !== binding.data.length) buffers.set(binding.data, (data = new Float32Array(binding.data.length)));
    const { layout } = binding;
    const wired: EachBinding = {
      ...binding, program, data,
      layout: { ...layout, fill: false, stroke: true, drawing: { ...layout.drawing, style } },
      fills: new Array(layout.count).fill('none'), strokes: new Array(layout.count).fill(color),
    };
    bindings.set(binding, (kept = { key, version: binding.version, binding: wired }));
  }
  // (A Clone's own floats change in place from frame to frame: copied every time, a few kB.)
  const data = kept.binding.data, c = parseColor(color) ?? [34, 211, 238, 1], { stride } = kept.binding.program, n = kept.binding.layout.count;
  data.set(binding.data);
  for (let i = 0; i < n; i++) { const o = i * stride + COPY.color; data[o] = c[0] / 255; data[o + 1] = c[1] / 255; data[o + 2] = c[2] / 255; }
  // (Its floats were written again: the painter sends them.)
  kept.binding.version = ++wireTick;
  kept.binding.seeds = binding.seeds; kept.binding.seedsVersion = binding.seedsVersion;
  kept.binding.columns = binding.columns; kept.binding.stretch = binding.stretch;
  const { tints: _tints, ...rest } = batch;
  return { ...rest, binding: kept.binding };
}
let wireTick = 0;

export function wireGeometry(geo: Geometry, options: WireOptions): Geometry {
  const opacity = String(options.opacity ?? 0.78), width = String(options.width);
  const one = (shape: Shape, node: string | undefined): Shape => {
    const color = options.color(shape.node ?? node);
    const key = `${color}|${width}|${opacity}`;
    const batch = eachBatchOf(shape);
    const kept = batch ? undefined : shapes.get(shape);
    if (kept && kept.key === key) return kept.shape;
    const style: Shape['style'] = { fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'butt', opacity };
    const { wrap: _wrap, gradients: _gradients, image: _image, imageFill: _imageFill, materialTransform: _material, patternTransform: _pattern, ...rest } = shape;
    const out: Shape = { ...rest, style };
    if (shape.local) out.local = { ...shape.local, shape: one(shape.local.shape, shape.node ?? node) };
    if (batch) out.batch = wireBatch(batch, color, style, key);
    else shapes.set(shape, { key, shape: out });
    return out;
  };
  const { filters: _filters, background: _background, ...frame } = geo;
  return { ...frame, shapes: geo.shapes.filter((shape) => shape.subpaths.length || shape.batch || shape.packed).map((shape) => one(shape, shape.node)) };
}
