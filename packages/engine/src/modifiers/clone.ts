import { fillGrid, fitInCell, GRID_DIRECTIONS, latticeCells, LATTICES, ownCell, packedCells } from './lattice';
import { bounds, isPendingCopy, placedCopy, type Geometry, type GestureSample, type Shape, type Vec2 } from '../geometry';
import { placesOn } from './onobject';
import { rng } from '../random';
import { evaluateOwn } from '../expression';
import { defineModifier, deg, type ModifierContext } from '../modifier';
import { IDENTITY, multiply, type Mat } from '../matrix';

/**
 * Duplicates the drawing: in a grid, a circle or a line.
 * The copies spread around the original, or from it towards a side (Direction), and the viewBox grows to fit them.
 * In `object` mode, on another object: along its outline, on its vertices or inside it (random, with a seed).
 */
export const clone = defineModifier({
  type: 'clone',
  label: 'Clone',
  kind: 'generator',
  reframe: true,
  params: {
    mode: { type: 'enum', default: 'grid', options: ['grid', 'radial', 'linear', 'object', 'spiral'] as const, animatable: false },
    count: { type: 'number', default: 6, min: 1, max: 2048, step: 1, label: 'Count', ramp: false, sliderCurve: 'quadratic', random: [3, 16], showIf: { mode: ['radial', 'linear', 'object', 'spiral'] } },
    columns: { type: 'number', default: 3, min: 1, max: 256, step: 1, group: 'Grid', ramp: false, sliderCurve: 'quadratic', pair: 'rows', random: [2, 8] },
    rows: { type: 'number', default: 3, min: 1, max: 256, step: 1, group: 'Grid', ramp: false, sliderCurve: 'quadratic', random: [2, 8] },
    // Which way the grid grows from the drawing: around it, or towards a side or a corner, the drawing staying put.
    direction: { type: 'enum', default: 'center', options: GRID_DIRECTIONS, group: 'Grid', label: 'Direction', animatable: false },
    // How the cells are laid: square; brick (every other row half a cell along); hexagonal (as brick, rows 3/4 of a
    // cell apart: hexagons with a vertex up fit); triangular (half a cell apart, every other copy turned half a
    // turn: triangles with a vertex up fit). With Spacing 1, fitting tiles leave no gaps.
    lattice: { type: 'enum', default: 'square', options: LATTICES, group: 'Grid', label: 'Lattice', animatable: false, showIf: { packLarge: ['off'] } },
    spacing: { type: 'point', default: [1.1, 1.1], unit: 'fraction', group: 'Grid', label: 'Spacing', handle: false, linkable: true, showIf: { packLarge: ['off'] } },
    packLarge: { type: 'enum', default: 'off', options: ['off', '2x2'] as const, group: 'Grid', label: 'Pack large copies', animatable: false },
    largeRatio: { type: 'number', default: 0.16, min: 0, max: 0.5, step: 0.01, group: 'Grid', label: 'Big / normal', ramp: false, showIf: { packLarge: ['2x2'] } },
    gridSeed: { type: 'seed', default: 1, group: 'Grid', label: 'Seed', showIf: { packLarge: ['2x2'] } },
    gap: { type: 'number', default: 12, min: 0, max: 500, step: 1, unit: 'px', group: 'Grid', label: 'Gap', showIf: { packLarge: ['2x2'] } },
    // Cells of a size of their own, instead of the drawing's: each copy fitted into its cell by its own box (copies of
    // different drawings, a Random Instance's, each fitted as it is).
    cell: { type: 'enum', default: 'drawing', options: ['drawing', 'fixed'] as const, group: 'Grid', label: 'Cell', animatable: false },
    cellSize: { type: 'point', default: [100, 100], unit: 'px', step: 1, min: 1, group: 'Grid', label: 'Cell size', handle: false, linkable: true, showIf: { cell: ['fixed'] } },
    cellFit: { type: 'enum', default: 'contain', options: ['contain', 'cover', 'stretch', 'none'] as const, group: 'Grid', label: 'Fit in cell', animatable: false, showIf: { cell: ['fixed'] } },
    // Partial grids: keep a share of the cells, at random or growing from one side (a skyline).
    fill: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, group: 'Grid', label: 'Fill', ramp: false, random: [0.4, 0.9] },
    fillDirection: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, group: 'Grid', label: 'Fill direction', ramp: false, random: [0, 1] },
    fillAngle: { type: 'angle', default: 90, group: 'Grid', label: 'Fill angle', ramp: false, random: false },
    fillSeed: { type: 'seed', default: 1, group: 'Grid', label: 'Fill seed' },
    radius: { type: 'number', default: 1, min: 0, max: 5, step: 0.01, unit: 'fraction', group: 'Radial', ramp: false },
    rings: { type: 'number', default: 1, min: 1, max: 64, step: 1, group: 'Radial', label: 'Rings', ramp: false, sliderCurve: 'quadratic' },
    ringSpacing: { type: 'number', default: 1.1, min: 0, max: 5, step: 0.01, unit: 'fraction', group: 'Radial', label: 'Ring spacing', ramp: false },
    // Copies added in each ring outwards (Count in the innermost): 4, 5, 6… with Count 4 and 1 here.
    ringAdd: { type: 'number', default: 0, min: -64, max: 64, step: 1, group: 'Radial', label: 'Per ring', ramp: false },
    align: { type: 'boolean', default: true, label: 'Align' },
    startAngle: { type: 'angle', default: 0, group: 'Radial', label: 'Start' },
    // Spiral: each copy Angle further round than the one before and further out. Even: out by the square root of
    // its number, the copies about Step sizes apart all over a disc (Angle 137.5°, the golden angle: a sunflower's
    // seeds); Linear: out by Step sizes a turn, arms that wind out (an Archimedean spiral).
    spiralAngle: { type: 'angle', default: 137.508, group: 'Spiral', label: 'Angle' },
    spiralStep: { type: 'number', default: 0.6, min: 0, max: 10, step: 0.01, unit: 'fraction', group: 'Spiral', label: 'Step' },
    spiralGrowth: { type: 'enum', default: 'even', options: ['even', 'linear'] as const, group: 'Spiral', label: 'Growth', animatable: false },
    offset: { type: 'point', default: [1.1, 0], unit: 'fraction', group: 'Linear', label: 'Offset', handle: false },
    // Around the drawing, or on from it: it is the first one and stays put.
    lineDirection: { type: 'enum', default: 'both', options: ['both', 'forward'] as const, group: 'Linear', label: 'Direction', animatable: false },
    scaleStep: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, group: 'Linear', label: 'Scale step' },
    rotateStep: { type: 'angle', default: 0, group: 'Linear', label: 'Rotate step' },
    even: { type: 'boolean', default: false, group: 'Linear', label: 'Even gaps', animatable: false },
    target: { type: 'node', default: '', group: 'Object', label: 'Object' },
    place: { type: 'enum', default: 'contour', options: ['contour', 'vertices', 'inside'] as const, group: 'Object', label: 'Place', animatable: false },
    seed: { type: 'seed', default: 1, group: 'Object' },
    // Inside, one copy per piece of the object (its elements: Partition, Voronoi, Mosaic, Crack pieces, Clone copies…).
    perPiece: { type: 'boolean', default: false, group: 'Object', label: 'Per piece', animatable: false, showIf: { place: ['inside'] } },
    anchor: { type: 'enum', default: 'center', options: ['center', 'edge'] as const, group: 'Object', label: 'Anchor', animatable: false, showIf: { place: ['inside'], perPiece: ['true'] } },
    // How each copy is turned before it is fitted: upright, at random, or parallel to one of its piece's sides.
    orient: { type: 'enum', default: 'upright', options: ['upright', 'random', 'side'] as const, group: 'Object', label: 'Orient', animatable: false, showIf: { place: ['inside'], anchor: ['center'] } },
    fit: { type: 'boolean', default: false, group: 'Object', label: 'Fit', animatable: false, showIf: { place: ['inside'] } },
    margin: { type: 'number', default: 12, min: 0, max: 400, step: 0.5, unit: 'px', group: 'Object', label: 'Margin', ramp: false, showIf: { place: ['inside'] } },
    share: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, group: 'Object', label: 'Share', ramp: false, showIf: { place: ['inside'], perPiece: ['true'] } },
    // Per-copy variation, for every mode: fixed (not animated) random values from their own seed.
    jitter: { type: 'point', default: [0, 0], unit: 'fraction', group: 'Variation', label: 'Position jitter', handle: false, linkable: true },
    scaleMin: { type: 'number', default: 1, min: 0.05, max: 4, step: 0.01, group: 'Variation', label: 'Scale min', ramp: false, neutral: 1, random: [0.5, 1] },
    scaleMax: { type: 'number', default: 1, min: 0.05, max: 4, step: 0.01, group: 'Variation', label: 'Scale max', ramp: false, neutral: 1, random: [1, 1.8] },
    rotateJitter: { type: 'angle', default: 0, group: 'Variation', label: 'Rotation jitter', ramp: false, random: false },
    pivot: { type: 'point', default: [0.5, 0.5], unit: 'fraction', group: 'Variation', label: 'Pivot', handle: false },
    variationSeed: { type: 'seed', default: 1, group: 'Variation', label: 'Variation seed' },
  },
  apply(geo, p, ctx) {
    const b = bounds(geo);
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    // In a grid of fixed cells, the cell is the unit the grid is measured in (Spacing, Gap, Jitter).
    const fixed = p.mode === 'grid' && p.cell === 'fixed';
    const W = fixed ? Math.max(1, p.cellSize[0]) : ctx.bounds.width;
    const H = fixed ? Math.max(1, p.cellSize[1]) : ctx.bounds.height;
    const size = Math.max(W, H);

    // Each copy: offset, rotation and scale around the centre of the drawing.
    const copies: Copy[] = [];
    if (p.mode === 'grid') {
      const cols = Math.max(1, Math.round(p.columns));
      const rows = Math.max(1, Math.round(p.rows));
      // The cell the drawing is in, across and down: the middle one, or the one at the side the grid grows from.
      const { across: across0, down: down0 } = ownCell(cols, rows, p.direction);
      if (p.packLarge === '2x2') {
        for (const { column, row, span } of packedCells(cols, rows, p.largeRatio, p.gridSeed)) {
          // A copy spanning several cells also covers the gaps between them, so every gap stays the same width:
          // 2 cells across are 2·W + gap wide (not 2·W).
          const middle = (span - 1) / 2, more = (span - 1) * p.gap;
          copies.push({ dx: (column + middle - across0) * (W + p.gap), dy: (row + middle - down0) * (H + p.gap), rot: 0, scale: (span * W + more) / (W || 1), sy: (span * H + more) / (H || 1), cells: span * span, span, row, column });
        }
      } else {
        for (const { x, y, turned, row, column } of latticeCells(cols, rows, p.direction, p.lattice))
          copies.push({ dx: x * p.spacing[0] * W, dy: y * p.spacing[1] * H, rot: turned ? Math.PI : 0, scale: 1, row, column });
      }
      if (p.fill < 1) copies.splice(0, copies.length, ...fillGrid(copies, (k) => ({ x: k.dx, y: k.dy, area: k.cells ?? k.scale * k.scale }), p.fill, p.fillDirection, p.fillAngle, p.fillSeed));
      if (fixed && p.cellFit !== 'none') {
        // Each copy into its cell (or the cells it spans): by its own drawing's box, the one it will be a copy of.
        const boxes = new Map<Geometry, { width: number; height: number }>();
        copies.forEach((k, index) => {
          const source = ctx.copySource?.(index) ?? geo;
          let box = boxes.get(source);
          if (!box) boxes.set(source, (box = bounds(source)));
          // (A copy that spans several cells was given their size as its scale: the cells it covers, in drawings.)
          [k.scale, k.sy] = fitInCell(box, W * k.scale, H * (k.sy ?? k.scale), p.cellFit);
          if (p.cellFit !== 'stretch') delete k.sy;
        });
      }
    } else if (p.mode === 'radial') {
      const rings = Math.max(1, Math.min(64, Math.round(p.rings)));
      const gap = Math.max(0, p.ringSpacing) * size;
      for (let ring = 0; ring < rings; ring++) {
        const R = Math.max(0, p.radius) * size + ring * gap;
        // Count, or its formula worked out for this ring (this.ring: 1 the innermost), plus Per ring.
        const own = ctx.perElement?.count;
        const base = own !== undefined ? Number(evaluateOwn({ count: own, ring: ring + 1 }, ctx.expressions).count) : p.count;
        const n = Math.max(1, Math.min(1024, Math.round((Number.isFinite(base) ? base : p.count) + ring * p.ringAdd)));
        for (let i = 0; i < n; i++) {
          const a = deg(p.startAngle) + (i / n) * Math.PI * 2;
          copies.push({ dx: Math.cos(a) * R, dy: Math.sin(a) * R, rot: p.align ? a + Math.PI / 2 : 0, scale: 1, ring: ring + 1 });
        }
      }
    } else if (p.mode === 'spiral') {
      const n = Math.max(1, Math.min(4096, Math.round(p.count)));
      const turn = deg(p.spiralAngle), step = Math.max(0, p.spiralStep) * size;
      for (let i = 0; i < n; i++) {
        const a = i * turn;
        const R = p.spiralGrowth === 'linear' ? step * i * Math.abs(p.spiralAngle) / 360 : step * Math.sqrt(i);
        copies.push({ dx: Math.cos(a) * R, dy: Math.sin(a) * R, rot: p.align ? a + Math.PI / 2 : 0, scale: 1 });
      }
    } else if (p.mode === 'object') {
      const target = p.target ? ctx.target?.(p.target) : null;
      if (!target) return geo;
      // The drawing's Pivot goes to each point of an outline (its centre, by default): a hair pivoted at its root
      // grows out of the outline, not across it.
      const px = (p.pivot[0] - 0.5) * b.width, py = (p.pivot[1] - 0.5) * b.height;
      for (const { at: [x, y], rot, scale, gesture } of placesOn(target, p, (k) => ctx.copySource?.(k) ?? geo)) {
        const c = Math.cos(rot), sn = Math.sin(rot), [ox, oy] = p.place === 'inside' ? [0, 0] : [c * px - sn * py, sn * px + c * py];
        copies.push({ dx: x - cx - ox, dy: y - cy - oy, rot, scale, ...(gesture ? { gesture } : {}) });
      }
    } else {
      const n = Math.max(1, Math.round(p.count));
      const ox = p.offset[0] * W, oy = p.offset[1] * H;
      const d = Math.hypot(ox, oy);
      if (p.even && d > 0 && n > 1) {
        // Equal gaps between copies of different sizes: each step is the gap (the scale-1 one)
        // plus half a copy on each side, at its scale. Then the whole set is centred (or goes on from the first).
        const [ux, uy] = [ox / d, oy / d];
        const extent = Math.abs(ux) * b.width + Math.abs(uy) * b.height;
        const gap = d - extent;
        const scales = Array.from({ length: n }, (_, i) => Math.pow(p.scaleStep, i));
        const pos = [0];
        for (let i = 1; i < n; i++) pos.push(pos[i - 1]! + gap + (extent * (scales[i - 1]! + scales[i]!)) / 2);
        const mid = p.lineDirection === 'forward' ? 0 : (pos[0]! + pos[n - 1]!) / 2;
        for (let i = 0; i < n; i++) copies.push({ dx: ux * (pos[i]! - mid), dy: uy * (pos[i]! - mid), rot: deg(p.rotateStep) * i, scale: scales[i]! });
      } else {
        for (let i = 0; i < n; i++) {
          const t = p.lineDirection === 'forward' ? i : i - (n - 1) / 2;
          copies.push({ dx: t * ox, dy: t * oy, rot: deg(p.rotateStep) * i, scale: Math.pow(p.scaleStep, i) });
        }
      }
    }

    // Variation: four numbers per copy in a fixed order, so toggling one control does not reshuffle the others.
    const vary = rng(p.variationSeed);
    const lo = Math.min(p.scaleMin, p.scaleMax), hi = Math.max(p.scaleMin, p.scaleMax);
    // Pivot: the point of the drawing (a fraction of its box) that the scale and the turn leave where it was.
    const pivotX = (p.pivot[0] - 0.5) * b.width, pivotY = (p.pivot[1] - 0.5) * b.height;
    const pivoted = pivotX !== 0 || pivotY !== 0;
    const pivotAt = (k: Copy): Vec2 => {
      const c = Math.cos(k.rot), sn = Math.sin(k.rot), x = pivotX * k.scale, y = pivotY * (k.sy ?? k.scale);
      return [c * x - sn * y, sn * x + c * y];
    };
    for (const k of copies) {
      const [jx, jy, s, r] = [vary(), vary(), vary(), vary()];
      const was = pivoted ? pivotAt(k) : null;
      k.dx += (jx * 2 - 1) * p.jitter[0] * W;
      k.dy += (jy * 2 - 1) * p.jitter[1] * H;
      const f = lo + (hi - lo) * s;
      k.scale *= f;
      if (k.sy !== undefined) k.sy *= f;
      k.rot += (r * 2 - 1) * deg(p.rotateJitter);
      if (was) {
        const now = pivotAt(k);
        k.dx += was[0] - now[0];
        k.dy += was[1] - now[1];
      }
    }

    return handOver(geo, copies, ctx);
  },
});

/**
 * The copies of a drawing, each where `copies` says: a shape for each, or their matrices alone when a renderer asked
 * for them packed. (Clone's, and a flat Clone 3D's.)
 */
export function handOver(geo: Geometry, copies: readonly Copy[], ctx: Pick<ModifierContext, 'packed' | 'copySource' | 'following'>): Geometry {
  const own = bounds(geo), cx = own.x + own.width / 2, cy = own.y + own.height / 2;
  // A renderer that draws the copies itself asked for them packed (see ModifierContext.packed): their matrices in
  // one block, no shape per copy (thousands of copies that change every frame would leave as many behind).
  if (ctx.packed && !ctx.copySource && geo.shapes.length && copies.length) {
    const sourceBox = bounds(geo);
    const sourceX = sourceBox.x + sourceBox.width / 2, sourceY = sourceBox.y + sourceBox.height / 2;
    const matrices = new Float64Array(copies.length * 6);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    copies.forEach((k, index) => {
      const c = Math.cos(k.rot), s = Math.sin(k.rot);
      const sx = k.scale, sy = k.sy ?? k.scale;
      const a = sx * c, b2 = sx * s, c2 = -sy * s, d = sy * c;
      const e = cx - a * sourceX - c2 * sourceY + k.dx, f = cy - b2 * sourceX - d * sourceY + k.dy;
      // The drawing's box where the copy puts it (a little more than its points when it is turned).
      for (let corner = 0; corner < 4; corner++) {
        const x = sourceBox.x + (corner & 1 ? sourceBox.width : 0), y = sourceBox.y + (corner & 2 ? sourceBox.height : 0);
        const px = a * x + c2 * y + e, py = b2 * x + d * y + f;
        if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
      }
      matrices.set([a, b2, c2, d, e, f], index * 6);
    });
    const box: [number, number, number, number] = [x0, y0, x1, y1];
    // Each copy's grid cell, for what moves copies between cells (Hop).
    const gridded = copies.some((k) => k.row !== undefined);
    const cells = gridded ? Int32Array.from(copies.flatMap((k) => [k.row ?? -1, k.column ?? -1])) : undefined;
    // One shape per shape of the drawing, all with the copies' matrices (its own before them if it was a copy).
    const shapes = geo.shapes.map((shape) => {
      const { subpaths: from, ...rest } = shape;
      if (!shape.instance) return { ...rest, subpaths: [], packed: { source: from, matrices, box, ...(cells ? { cells } : {}) } };
      const own = new Float64Array(matrices.length);
      for (let i = 0; i < copies.length; i++) own.set(multiply(Array.from(matrices.subarray(i * 6, i * 6 + 6)) as unknown as Mat, shape.instance.matrix), i * 6);
      return { ...rest, subpaths: [], packed: { source: shape.instance.source, matrices: own, box, ...(cells ? { cells } : {}) } };
    });
    return { viewBox: fitViewBox(geo.viewBox, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }), shapes };
  }

  // Copies of several drawings (a Random Instance's): packed too, one shape per drawing with the matrices of the copies
  // that drew it, when each drawing is of one paint and all of the same, so their order between drawings shows nothing.
  if (ctx.packed && ctx.copySource && geo.shapes.length && copies.length) {
    const groups = new Map<Geometry, { merged: Shape; x: number; y: number; box: Box; matrices: number[] }>();
    // (Copies that Gravity drops are not to lie on one another: of any paints.)
    const falls = ctx.following?.[0] === 'gravity';
    let style: string | undefined, plain = true;
    for (const [index, k] of copies.entries()) {
      const source = ctx.copySource(index);
      let group = groups.get(source);
      if (!group) {
        const merged = mergedOf(source);
        const paint = merged && JSON.stringify(merged.style);
        if (!merged || (style !== undefined && paint !== style && !falls)) { plain = false; break; }
        style = paint!;
        const box = bounds(source);
        groups.set(source, (group = { merged, x: box.x + box.width / 2, y: box.y + box.height / 2, box, matrices: [] }));
      }
      const c = Math.cos(k.rot), s = Math.sin(k.rot), sx = k.scale, sy = k.sy ?? k.scale;
      const a = sx * c, b2 = sx * s, c2 = -sy * s, d = sy * c;
      group.matrices.push(a, b2, c2, d, cx - a * group.x - c2 * group.y + k.dx, cy - b2 * group.x - d * group.y + k.dy);
    }
    if (plain) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const shapes = [...groups.values()].map(({ merged, box: sb, matrices: list }) => {
        const matrices = Float64Array.from(list);
        let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
        for (let i = 0; i < matrices.length; i += 6) {
          const [a, b2, c2, d, e, f] = matrices.subarray(i, i + 6) as unknown as number[];
          for (let corner = 0; corner < 4; corner++) {
            const x = sb.x + (corner & 1 ? sb.width : 0), y = sb.y + (corner & 2 ? sb.height : 0);
            const px = a! * x + c2! * y + e!, py = b2! * x + d! * y + f!;
            if (px < gx0) gx0 = px; if (px > gx1) gx1 = px; if (py < gy0) gy0 = py; if (py > gy1) gy1 = py;
          }
        }
        x0 = Math.min(x0, gx0); y0 = Math.min(y0, gy0); x1 = Math.max(x1, gx1); y1 = Math.max(y1, gy1);
        const { subpaths: from, ...rest } = merged;
        return { ...rest, subpaths: [], packed: { source: from, matrices, box: [gx0, gy0, gx1, gy1] as [number, number, number, number], apart: true } };
      });
      return { viewBox: fitViewBox(geo.viewBox, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }), shapes };
    }
  }

  const shapes: Shape[] = [];
  // What each source drawing gives its copies, read once: its centre and its shapes without their points.
  const sources = new Map<Geometry, { x: number; y: number; parts: { rest: Omit<Shape, 'subpaths'>; from: Shape['subpaths']; exact: boolean; shape: Shape }[] }>();
  const sourceOf = (source: Geometry) => {
    let hit = sources.get(source);
    if (!hit) {
      const box = bounds(source);
      hit = { x: box.x + box.width / 2, y: box.y + box.height / 2, parts: source.shapes.map((shape) => {
        // Its `instance` still says what its points are when it has none, or when nothing has touched it.
        const exact = !shape.instance || isPendingCopy(shape);
        const { subpaths: from, ...rest } = shape;
        return { rest, from, exact, shape };
      }) };
      sources.set(source, hit);
    }
    return hit;
  };
  for (const [index, k] of copies.entries()) {
    const c = Math.cos(k.rot);
    const s = Math.sin(k.rot);
    const sx = k.scale, sy = k.sy ?? k.scale;
    const { x: sourceX, y: sourceY, parts } = sourceOf(ctx.copySource?.(index) ?? geo);
    const matrix: Mat = [sx * c, sx * s, -sy * s, sy * c, cx - sx * c * sourceX + sy * s * sourceY + k.dx, cy - sx * s * sourceX - sy * c * sourceY + k.dy];
    for (const { rest, from, exact, shape } of parts) {
      shapes.push(placedCopy({
        ...rest,
        // A placed copy of its source shape (or of what that one already was a copy of): drawn as a <use>.
        instance: shape.instance ? { source: shape.instance.source, matrix: multiply(matrix, shape.instance.matrix) } : { source: from, matrix },
        ...(shape.imageFill?.mapping === 'world' ? {}
          : shape.imageFill || shape.texture
          ? { patternTransform: multiply(matrix, shape.patternTransform ?? IDENTITY) }
          : { materialTransform: multiply(matrix, shape.materialTransform ?? IDENTITY) }),
        clone: index,
        ...(shape.clone !== undefined ? { part: shape.clone } : {}),
        gridRow: k.row,
        gridColumn: k.column,
        ...(k.ring ? { cloneRing: k.ring } : {}),
        ...(k.gesture ? { gesture: k.gesture } : {}),
        ...(k.span && k.span > 1 ? { gridSpan: k.span } : {}),
      }, from, matrix, exact));
    }
  }

  const out: Geometry = { viewBox: geo.viewBox, shapes };
  return { ...out, viewBox: fitViewBox(geo.viewBox, bounds(out)) };
}

type Box = { x: number; y: number; width: number; height: number };
const mergedDrawings = new WeakMap<Geometry, Shape | null>();
/**
 * A drawing as one shape, when all its shapes are filled with one paint and nothing else (no stroke, image, gradient,
 * deformation…) and fill by their winding (overlaps add up as they would drawn one over another); null otherwise.
 */
function mergedOf(source: Geometry): Shape | null {
  if (mergedDrawings.has(source)) return mergedDrawings.get(source)!;
  let out: Shape | null = null;
  const first = source.shapes[0];
  const simple = (shape: Shape) =>
    !shape.image && !shape.imageFill && !shape.texture && !shape.relief && !shape.deform?.length && !shape.batch && !shape.packed && !shape.gradients && !shape.wrap &&
    !shape.softBody && (shape.style['fill-rule'] ?? 'nonzero') === 'nonzero' && (!shape.style.stroke || shape.style.stroke === 'none');
  if (first && source.shapes.every((shape) => simple(shape) && JSON.stringify(shape.style) === JSON.stringify(first.style))) {
    const { instance: _i, clone: _c, part: _pt, gridRow: _r, gridColumn: _col, gridSpan: _s, cloneRing: _ring, gesture: _gesture, materialTransform: _m, subpaths: _p, ...rest } = first;
    // (The same outline twice, as a Mirror leaves on its axis, fills as once: kept once, for renderers that fill
    // overlapping outlines one by one.)
    const seen = new Set<string>();
    const subpaths = source.shapes.flatMap((shape) => shape.subpaths).filter((sp) => {
      // (Its points rounded, in any order: a mirrored outline runs the other way.)
      const key = [sp.start, ...sp.segs.map((g) => g.p)].map(([x, y]) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`).sort().join(' ') + (sp.closed ? 'z' : '');
      return !seen.has(key) && !!seen.add(key);
    });
    out = { ...rest, subpaths };
  }
  mergedDrawings.set(source, out);
  return out;
}

/** A copy: its offset, rotation and scale around the drawing's centre (`sy`: a different vertical scale; `cells`: grid cells it covers; `span`: cells along each side). */
export interface Copy { dx: number; dy: number; rot: number; scale: number; sy?: number; cells?: number; span?: number; row?: number; column?: number; ring?: number; gesture?: GestureSample }

/** Grows the viewBox just enough to fit everything, with a 5 % margin. */
export function fitViewBox([x, y, w, h]: [number, number, number, number], b: { x: number; y: number; width: number; height: number }): [number, number, number, number] {
  const m = Math.max(b.width, b.height) * 0.05;
  const x0 = Math.min(x, b.x - m);
  const y0 = Math.min(y, b.y - m);
  const x1 = Math.max(x + w, b.x + b.width + m);
  const y1 = Math.max(y + h, b.y + b.height + m);
  if (x0 === x && y0 === y && x1 === x + w && y1 === y + h) return [x, y, w, h];
  const r = (n: number) => Math.round(n * 100) / 100;
  return [r(x0), r(y0), r(x1 - x0), r(y1 - y0)];
}
