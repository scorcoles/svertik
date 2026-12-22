import { bounds, flatten, insidePolygons, isPendingCopy, placedCopy, type Geometry, type GestureSample, type Shape, type Vec2 } from '../geometry';
import { pointAt, polylines } from '../paths';
import { rng } from '../random';
import { evaluateOwn } from '../expression';
import { defineModifier, deg } from '../modifier';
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
    direction: { type: 'enum', default: 'center', options: ['nw', 'n', 'ne', 'w', 'center', 'e', 'sw', 's', 'se'] as const, group: 'Grid', label: 'Direction', animatable: false },
    // How the cells are laid: square; brick (every other row half a cell along); hexagonal (as brick, rows 3/4 of a
    // cell apart: hexagons with a vertex up fit); triangular (half a cell apart, every other copy turned half a
    // turn: triangles with a vertex up fit). With Spacing 1, fitting tiles leave no gaps.
    lattice: { type: 'enum', default: 'square', options: ['square', 'brick', 'hexagon', 'triangle'] as const, group: 'Grid', label: 'Lattice', animatable: false, showIf: { packLarge: ['off'] } },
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
      const towards = p.direction === 'center' ? '' : p.direction;
      const own = { c: towards.includes('e') ? 0 : towards.includes('w') ? cols - 1 : null, r: towards.includes('s') ? 0 : towards.includes('n') ? rows - 1 : null };
      const across0 = own.c ?? (cols - 1) / 2, down0 = own.r ?? (rows - 1) / 2;
      if (p.packLarge === '2x2') {
        // Shuffle candidate cells so large tiles are spread through the grid, then reserve
        // their 2×2 footprint before placing another copy. Unreserved cells become normal tiles.
        const rand = rng(p.gridSeed);
        const cells = Array.from({ length: cols * rows }, (_, i) => [i % cols, Math.floor(i / cols)] as const);
        for (let i = cells.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [cells[i], cells[j]] = [cells[j]!, cells[i]!];
        }
        const occupied = new Set<string>();
        const has = (c: number, r: number) => occupied.has(`${c},${r}`);
        const add = (c: number, r: number, scale: number, cellWidth = 1, cellHeight = 1) => {
          const gx = c + (cellWidth - 1) / 2;
          const gy = r + (cellHeight - 1) / 2;
          // A copy spanning several cells also covers the gaps between them, so every gap stays the same width:
          // 2 cells across are 2·W + gap wide (not 2·W).
          const sx = (cellWidth * W + (cellWidth - 1) * p.gap) / (W || 1);
          const sy = (cellHeight * H + (cellHeight - 1) * p.gap) / (H || 1);
          copies.push({ dx: (gx - across0) * (W + p.gap), dy: (gy - down0) * (H + p.gap), rot: 0, scale: sx, sy, cells: cellWidth * cellHeight, span: cellWidth, row: r, column: c });
        };
        const targetLarge = Math.round((cols * rows * p.largeRatio) / (1 + 3 * p.largeRatio));
        let largeCount = 0;
        for (const [c, r] of cells) {
          if (has(c, r)) continue;
          const canFitLarge = c + 1 < cols && r + 1 < rows && !has(c + 1, r) && !has(c, r + 1) && !has(c + 1, r + 1);
          if (canFitLarge && largeCount < targetLarge) {
            occupied.add(`${c},${r}`); occupied.add(`${c + 1},${r}`);
            occupied.add(`${c},${r + 1}`); occupied.add(`${c + 1},${r + 1}`);
            add(c, r, 2, 2, 2);
            largeCount++;
          } else {
            occupied.add(`${c},${r}`);
            add(c, r, 1);
          }
        }
      } else {
        // Pitches across and down, and every other row moved along (brick, hexagon); triangles every other turned.
        const lattice = p.lattice;
        const across = (lattice === 'triangle' ? 0.5 : 1) * p.spacing[0] * W;
        const down = (lattice === 'hexagon' ? 0.75 : 1) * p.spacing[1] * H;
        const shifted = lattice === 'brick' || lattice === 'hexagon';
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          // (Its own cell is where the drawing is, and upright.)
          const along = shifted ? ((r % 2) - (own.c === null ? 0.5 : (own.r ?? 0) % 2)) * 0.5 * across : 0;
          const turned = lattice === 'triangle' && (r + c + (own.r ?? 0) + (own.c ?? 0)) % 2 === 1;
          copies.push({ dx: (c - across0) * across + along, dy: (r - down0) * down, rot: turned ? Math.PI : 0, scale: 1, row: r, column: c });
        }
      }
      if (p.fill < 1) fillGrid(copies, p.fill, p.fillDirection, p.fillAngle, p.fillSeed);
      if (fixed && p.cellFit !== 'none') {
        // Each copy into its cell (or the cells it spans): by its own drawing's box, the one it will be a copy of.
        const boxes = new Map<Geometry, { width: number; height: number }>();
        copies.forEach((k, index) => {
          const source = ctx.copySource?.(index) ?? geo;
          let box = boxes.get(source);
          if (!box) boxes.set(source, (box = bounds(source)));
          // (A copy that spans several cells was given their size as its scale: the cells it covers, in drawings.)
          const cw = W * k.scale, ch = H * (k.sy ?? k.scale);
          const sx = box.width > 1e-9 ? cw / box.width : 1, sy = box.height > 1e-9 ? ch / box.height : 1;
          if (p.cellFit === 'stretch') { k.scale = box.width > 1e-9 ? sx : sy; k.sy = box.height > 1e-9 ? sy : sx; return; }
          k.scale = p.cellFit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
          delete k.sy;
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
      const n = Math.max(1, Math.round(p.count));
      // The drawing's Pivot goes to each point (its centre, by default): a hair pivoted at its root grows out of
      // the outline, not across it.
      const px = (p.pivot[0] - 0.5) * b.width, py = (p.pivot[1] - 0.5) * b.height;
      const at = (q: Vec2, rot = 0) => {
        const c = Math.cos(rot), sn = Math.sin(rot);
        copies.push({ dx: q[0] - cx - (c * px - sn * py), dy: q[1] - cy - (sn * px + c * py), rot, scale: 1 });
      };
      if (p.place === 'vertices') {
        for (const s of target.shapes) for (const sp of s.subpaths) {
          at(sp.start);
          // In closed paths the last vertex repeats the first.
          sp.segs.forEach((g, i) => (!sp.closed || i < sp.segs.length - 1) && at(g.p));
        }
      } else if (p.place === 'inside') {
        // The copy's outline (its points around its box's centre), to fit it: the source of the next copy.
        const outline = () => outlineOf(ctx.copySource?.(copies.length) ?? geo);
        if (p.perPiece) {
          // One copy per piece, at its centre or resting on one of its sides; Share leaves some empty. Three
          // numbers per piece in a fixed order, so changing Share or Anchor doesn't reshuffle the rest.
          const rand = rng(p.seed * 7919 + 5);
          for (const piece of piecesOf(target)) {
            const keep = rand(), pick = rand(), turn = rand();
            if (keep >= p.share) continue;
            const placed = p.anchor === 'edge' ? onEdge(piece, outline(), pick, p.margin, p.fit) : atCentre(piece, outline(), p.margin, p.fit, orientOf(piece, p.orient, pick, turn));
            if (placed) copies.push({ dx: placed.at[0] - cx, dy: placed.at[1] - cy, rot: placed.rot, scale: placed.scale });
          }
        } else {
          const polys = target.shapes.flatMap((s) => s.subpaths.filter((sp) => sp.closed).map((sp) => flatten(sp, 8)));
          const whole: Piece = { rings: polys, outer: polys[0] ?? [] };
          const tb = bounds(target);
          const rand = rng(p.seed);
          for (let tries = 0; copies.length < n && tries < n * 200; tries++) {
            const q: Vec2 = [tb.x + rand() * tb.width, tb.y + rand() * tb.height];
            if (!insidePolygons(polys, q)) continue;
            // Fit: as large as it fits there (with Margin to every edge); a point with no room is skipped.
            const rot = orientOf(whole, p.orient, rand(), rand());
            const scale = p.fit ? fitScale(whole, outline(), () => q, rot, p.margin) : 1;
            if (scale > 1e-3) copies.push({ dx: q[0] - cx, dy: q[1] - cy, rot, scale });
          }
        }
      } else {
        // Outline: spread at equal distances along all its paths, as if they were one.
        const lines = polylines(target);
        const total = lines.reduce((sum, l) => sum + l.length, 0);
        const open = lines.length === 1 && !lines[0]!.closed;
        const gap = total / Math.max(1, open ? n - 1 : n);
        for (let i = 0; i < n; i++) {
          let d = i * gap;
          const l = lines.find((x) => (d <= x.length ? true : ((d -= x.length), false))) ?? lines[lines.length - 1]!;
          const { p: q, t, g } = pointAt(l, Math.min(d, l.length));
          at(q, p.align ? Math.atan2(t[1], t[0]) : 0);
          // Along a drawn stroke: how it was drawn there (element.speed, pressure, time).
          if (g) copies[copies.length - 1]!.gesture = g;
        }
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
  },
});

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
interface Copy { dx: number; dy: number; rot: number; scale: number; sy?: number; cells?: number; span?: number; row?: number; column?: number; ring?: number; gesture?: GestureSample }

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

/**
 * Keeps a share (`fill`, by area: a 2×2 copy counts as four cells) of a grid's copies. Each copy gets a key: how
 * far it lies towards `angle` (screen degrees, clockwise; 90 is down, so the grid fills from the bottom),
 * weighted by `direction`, plus a seeded random part. At direction 0 the holes are random; towards 1 the grid
 * grows from that side with a ragged edge (some randomness always stays, so the edge is never a straight cut).
 * Copies keep their order, so per-element effects still number them consistently.
 */
function fillGrid(copies: Copy[], fill: number, direction: number, angle: number, seed: number) {
  if (!copies.length) return;
  const rand = rng(seed);
  const a = (angle * Math.PI) / 180;
  const proj = copies.map((c) => c.dx * Math.cos(a) + c.dy * Math.sin(a));
  const lo = Math.min(...proj), span = Math.max(...proj) - lo || 1;
  const d = Math.max(0, Math.min(1, direction));
  const keyed = copies.map((c, i) => ({ i, key: d * ((proj[i]! - lo) / span) + (1 - d * 0.75) * rand(), area: c.cells ?? c.scale * c.scale }));
  const total = keyed.reduce((sum, k) => sum + k.area, 0);
  const want = Math.max(0, Math.min(1, fill)) * total;
  const keep = new Set<number>();
  let area = 0;
  for (const k of [...keyed].sort((x, y) => y.key - x.key)) {
    if (area >= want - 1e-9) break;
    keep.add(k.i);
    area += k.area;
  }
  const kept = copies.filter((_, i) => keep.has(i));
  copies.length = 0;
  copies.push(...kept);
}

/** A drawing's outline as points around its box's centre, and the box's size (to fit and to rest copies). */
interface Outline { pts: Vec2[]; w: number; h: number }
// One outline per source drawing (a Clone with Fit asks for it once per copy).
const outlines = new WeakMap<Geometry, Outline>();
function outlineOf(g: Geometry): Outline {
  let cached = outlines.get(g);
  if (!cached) outlines.set(g, cached = measureOutline(g));
  return cached;
}
function measureOutline(g: Geometry): Outline {
  const b = bounds(g), ox = b.x + b.width / 2, oy = b.y + b.height / 2;
  const all = g.shapes.flatMap((s) => s.subpaths.flatMap((sp) => flatten(sp, 6))).map(([x, y]): Vec2 => [x - ox, y - oy]);
  // Its convex hull is enough to fit it (exact in convex pieces, a little cautious in others) and far fewer points.
  return { pts: hull(all), w: b.width, h: b.height };
}
/** Convex hull (monotone chain). */
function hull(points: Vec2[]): Vec2[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Vec2[] = [], upper: Vec2[] = [];
  for (const q of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop(); lower.push(q); }
  for (let i = pts.length - 1; i >= 0; i--) { const q = pts[i]!; while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * A piece of the target: its closed outlines (even-odd) and the largest of them. `planes`, when the piece is one
 * convex outline: each side as an inward normal `n` and `c` (inside: n·q ≥ c), so a fit is solved exactly.
 */
interface Piece { rings: Vec2[][]; outer: Vec2[]; planes?: { n: Vec2; c: number }[] }
/** The target's pieces: by copy number when it has them (Partition, Voronoi, Clone…), else one per shape. */
function piecesOf(target: Geometry): Piece[] {
  const tagged = target.shapes.some((s) => s.clone !== undefined);
  const groups = new Map<number, Vec2[][]>();
  target.shapes.forEach((s, i) => {
    const key = tagged ? (s.clone ?? -1 - i) : i;
    const rings = s.subpaths.filter((sp) => sp.closed).map((sp) => flatten(sp, 8));
    if (rings.length) groups.set(key, [...(groups.get(key) ?? []), ...rings]);
  });
  return [...groups.values()].map((rings) => {
    const outer = rings.reduce((a, b) => (Math.abs(areaOf(b)) > Math.abs(areaOf(a)) ? b : a));
    return { rings, outer, ...(rings.length === 1 ? { planes: planesOf(outer) } : {}) };
  });
}
/** The sides of a convex outline as half-planes (inward normals); undefined when it isn't convex. */
function planesOf(ring: Vec2[]): { n: Vec2; c: number }[] | undefined {
  const pts: Vec2[] = [];
  for (const q of ring) { const last = pts[pts.length - 1]; if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-6) pts.push(q); }
  if (pts.length > 1 && Math.hypot(pts[0]![0] - pts[pts.length - 1]![0], pts[0]![1] - pts[pts.length - 1]![1]) <= 1e-6) pts.pop();
  if (pts.length < 3) return undefined;
  const sign = Math.sign(areaOf(pts));
  const planes: { n: Vec2; c: number }[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!, after = pts[(i + 2) % pts.length]!;
    // A turn the other way: not convex.
    const turn = (b[0] - a[0]) * (after[1] - b[1]) - (b[1] - a[1]) * (after[0] - b[0]);
    if (turn * sign < -1e-6 * Math.hypot(b[0] - a[0], b[1] - a[1])) return undefined;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9) continue;
    // Inward normal: left of the direction for a counter-clockwise outline (positive area), right otherwise.
    const n: Vec2 = sign > 0 ? [-(b[1] - a[1]) / len, (b[0] - a[0]) / len] : [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
    planes.push({ n, c: n[0] * a[0] + n[1] * a[1] });
  }
  return planes;
}
/**
 * In a convex piece, the largest scale s and a centre q for the copy turned by `rot`: every side asks
 * n·q + s·reach ≥ c + margin (reach: how close the copy's outline gets to that side, per unit of scale). A small
 * linear programme in (q, s), solved at its corners; when several centres give the same scale (a piece longer than
 * the copy), the one nearest the piece's centre. Both change smoothly as the piece moves, so animated pieces
 * carry their copies without jumps.
 */
function convexBest(planes: { n: Vec2; c: number }[], src: Outline, rot: number, margin: number, centre: Vec2): { at: Vec2; scale: number } | null {
  const c = Math.cos(rot), s = Math.sin(rot);
  const reach = planes.map(({ n }) => src.pts.reduce((m, [x, y]) => Math.min(m, n[0] * (x * c - y * s) + n[1] * (x * s + y * c)), 0));
  const rows = planes.map(({ n, c: k }, i) => [n[0], n[1], reach[i]!, k + margin] as const);
  const feasible = (qx: number, qy: number, sc: number) => rows.every(([a, b, r, k]) => a * qx + b * qy + r * sc >= k - 1e-6 * (1 + Math.abs(k)));
  let best = -Infinity;
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) for (let k = j + 1; k < rows.length; k++) {
    const [a1, b1, r1, k1] = rows[i]!, [a2, b2, r2, k2] = rows[j]!, [a3, b3, r3, k3] = rows[k]!;
    const det = a1 * (b2 * r3 - r2 * b3) - b1 * (a2 * r3 - r2 * a3) + r1 * (a2 * b3 - b2 * a3);
    if (Math.abs(det) < 1e-12) continue;
    const sc = (a1 * (b2 * k3 - k2 * b3) - b1 * (a2 * k3 - k2 * a3) + k1 * (a2 * b3 - b2 * a3)) / det;
    if (sc <= best) continue;
    const qx = (k1 * (b2 * r3 - r2 * b3) - b1 * (k2 * r3 - r2 * k3) + r1 * (k2 * b3 - b2 * k3)) / det;
    const qy = (a1 * (k2 * r3 - r2 * k3) - k1 * (a2 * r3 - r2 * a3) + r1 * (a2 * k3 - k2 * a3)) / det;
    if (feasible(qx, qy, sc)) best = sc;
  }
  if (!(best > 0) || !Number.isFinite(best)) return null;
  // Every centre where that scale fits (a hair smaller, so it has some room): the piece's sides moved in. Take the
  // point of it nearest the piece's centre.
  const scale = best * (1 - 1e-4);
  let poly: Vec2[] = [[centre[0] - 1e6, centre[1] - 1e6], [centre[0] + 1e6, centre[1] - 1e6], [centre[0] + 1e6, centre[1] + 1e6], [centre[0] - 1e6, centre[1] + 1e6]];
  for (const [a, b, r, k] of rows) {
    const limit = k - r * scale, side = (q: Vec2) => a * q[0] + b * q[1] - limit;
    const next: Vec2[] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!, q = poly[(i + 1) % poly.length]!, sp = side(p), sq = side(q);
      if (sp >= 0) next.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    poly = next;
    if (!poly.length) break;
  }
  if (!poly.length) return null;
  if (insidePolygons([poly], centre)) return { at: centre, scale };
  let at = poly[0]!, d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!, dx = q[0] - p[0], dy = q[1] - p[1], len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((centre[0] - p[0]) * dx + (centre[1] - p[1]) * dy) / len)) : 0;
    const x = p[0] + dx * t, y = p[1] + dy * t, e = Math.hypot(centre[0] - x, centre[1] - y);
    if (e < d) { d = e; at = [x, y]; }
  }
  return { at, scale };
}

/**
 * In a convex piece, the largest scale s at which every point base + s·v (one v per outline point) keeps `margin`
 * from every side: each side and point give s ≤ (n·base − c − margin) / −(n·v) when n·v < 0. 0 if base itself
 * is too close.
 */
function convexScale(planes: { n: Vec2; c: number }[], base: Vec2, vs: Vec2[], margin: number): number {
  let best = Infinity;
  for (const { n, c } of planes) {
    const room = n[0] * base[0] + n[1] * base[1] - c - margin;
    if (room < -1e-6) return 0;
    for (const v of vs) {
      const toward = n[0] * v[0] + n[1] * v[1];
      // Points that slide along a side (the base of a copy resting on it) don't approach it: rounding aside.
      if (toward < -1e-9) best = Math.min(best, Math.max(0, room) / -toward);
    }
  }
  return Number.isFinite(best) ? best : 0;
}
function areaOf(ring: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  return a / 2;
}
/** Distance from q to the piece's nearest edge. */
function edgeDistance(piece: Piece, [x, y]: Vec2): number {
  let best = Infinity;
  for (const ring of piece.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j]!, [bx, by] = ring[i]!;
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}
/**
 * The largest scale at which the outline, turned by `rot` and centred where `at(scale)` says, lies inside the
 * piece with `margin` to every edge (a bisection; 0 when it doesn't fit at all).
 */
function fitScale(piece: Piece, src: Outline, at: (scale: number) => Vec2, rot: number, margin: number, from = 0): number {
  const c = Math.cos(rot), s = Math.sin(rot);
  if (piece.planes) {
    // Exact, with no search: `at` is linear in the scale (a fixed centre, or one that moves out with the size).
    const base = at(0), one = at(1), slope: Vec2 = [one[0] - base[0], one[1] - base[1]];
    const scale = convexScale(piece.planes, base, src.pts.map(([x, y]): Vec2 => [x * c - y * s + slope[0], x * s + y * c + slope[1]]), margin);
    return scale > from ? scale : from > 0 ? 0 : scale;
  }
  const fits = (k: number) => {
    const [ox, oy] = at(k);
    return src.pts.every(([x, y]) => {
      const q: Vec2 = [ox + (x * c - y * s) * k, oy + (x * s + y * c) * k];
      return insidePolygons(piece.rings, q) && edgeDistance(piece, q) >= margin - 1e-3 - margin * 1e-3;
    });
  };
  let lo = 0, hi = 1;
  // The piece's size over the copy's: no scale above it can fit.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of piece.outer) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  hi = Math.max(x1 - x0, y1 - y0) / Math.max(1e-6, Math.min(src.w || Infinity, src.h || Infinity) || 1);
  if (!Number.isFinite(hi) || hi <= 0) return 0;
  // `from`: a scale to beat (the best spot so far); a spot where even that doesn't fit is given up at once.
  if (from > 0) { if (from >= hi || !fits(from)) return 0; lo = from; }
  for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  return lo;
}

/**
 * The turn of a copy (Orient): 0 upright, any angle at random, or parallel to one of the piece's sides (picked
 * by `pick`, longer ones likelier), its bottom facing that side, as Anchor Edge turns it.
 */
function orientOf(piece: Piece, orient: string, pick: number, turn: number): number {
  if (orient === 'random') return turn * Math.PI * 2;
  if (orient !== 'side') return 0;
  const side = pickSide(piece, pick, 0);
  return side ? Math.atan2(side.n[0], -side.n[1]) : 0;
}

/**
 * Anchor Center: the copy turned by `rot` at the piece's centre; with Fit, at the point of the piece where it
 * fits largest (a coarse grid over the piece, then a finer one around the best spot), as large as fits there.
 */
function atCentre(piece: Piece, src: Outline, margin: number, fit: boolean, rot: number): { at: Vec2; rot: number; scale: number } | null {
  const ring = piece.outer;
  let a = 0, x = 0, y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
    a += f; x += (ring[j]![0] + ring[i]![0]) * f; y += (ring[j]![1] + ring[i]![1]) * f;
  }
  if (Math.abs(a) < 1e-9) return null;
  const centre: Vec2 = [x / (3 * a), y / (3 * a)];
  if (!fit) return { at: centre, rot, scale: 1 };
  // A convex piece: solved exactly (the largest scale and where), so it changes smoothly when the piece moves.
  if (piece.planes) {
    const exact = convexBest(piece.planes, src, rot, margin, centre);
    return exact && exact.scale > 1e-3 ? { at: exact.at, rot, scale: exact.scale } : null;
  }
  const scaleAt = (q: Vec2, from: number) => fitScale(piece, src, () => q, rot, margin, from);
  let best = { at: centre, scale: insidePolygons(piece.rings, centre) ? scaleAt(centre, 0) : 0 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [px, py] of ring) { x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py); }
  let half: Vec2 = [(x1 - x0) / 2, (y1 - y0) / 2], around: Vec2 = [(x0 + x1) / 2, (y0 + y1) / 2];
  for (const steps of [7, 5, 5]) {
    for (let i = 0; i < steps; i++) for (let j = 0; j < steps; j++) {
      const q: Vec2 = [around[0] + half[0] * ((2 * i) / (steps - 1) - 1), around[1] + half[1] * ((2 * j) / (steps - 1) - 1)];
      if (!insidePolygons(piece.rings, q)) continue;
      const scale = scaleAt(q, best.scale);
      if (scale > best.scale) best = { at: q, scale };
    }
    around = best.at;
    half = [half[0] / (steps - 1), half[1] / (steps - 1)];
  }
  return best.scale > 1e-3 ? { at: best.at, rot, scale: best.scale } : null;
}

/**
 * A side of the piece, picked by `pick` as a direction (0–1 of a turn): the side that faces it most. A moving
 * piece keeps facing that way with the same side, so an animated piece doesn't swap sides from frame to frame.
 * With its unit direction and inward normal.
 */
function pickSide(piece: Piece, pick: number, margin: number): { a: Vec2; b: Vec2; length: number; u: Vec2; n: Vec2 } | null {
  const sides = sidesOf(piece.outer).filter((e) => e.length > margin * 2 + 1).map((side) => {
    const [ax, ay] = side.a, [bx, by] = side.b;
    const u: Vec2 = [(bx - ax) / side.length, (by - ay) / side.length];
    const mid: Vec2 = [(ax + bx) / 2, (ay + by) / 2];
    // Inward: the side of the edge the piece is on.
    let n: Vec2 = [-u[1], u[0]];
    const probe = Math.max(0.5, Math.min(side.length * 0.01, 2));
    if (!insidePolygons(piece.rings, [mid[0] + n[0] * probe, mid[1] + n[1] * probe])) n = [-n[0], -n[1]];
    return { ...side, u, n };
  });
  if (!sides.length) return null;
  // Outward towards the picked direction: the largest dot product of the outward normal with it.
  const want: Vec2 = [Math.cos(pick * Math.PI * 2), Math.sin(pick * Math.PI * 2)];
  return sides.reduce((best, e) => (-(e.n[0] * want[0] + e.n[1] * want[1]) > -(best.n[0] * want[0] + best.n[1] * want[1]) ? e : best));
}

/**
 * Anchor Edge: the copy resting on one of the piece's sides (picked by `pick`, longer sides likelier), turned so
 * its top points into the piece and the bottom of its box sits `margin` px from that side, centred on it.
 */
function onEdge(piece: Piece, src: Outline, pick: number, margin: number, fit: boolean): { at: Vec2; rot: number; scale: number } | null {
  const side = pickSide(piece, pick, margin);
  if (!side) return null;
  const mid: Vec2 = [(side.a[0] + side.b[0]) / 2, (side.a[1] + side.b[1]) / 2];
  const [nx, ny] = side.n;
  // The copy's down (+y) points out of the piece.
  const rot = Math.atan2(nx, -ny);
  const at = (scale: number): Vec2 => [mid[0] + nx * (margin + (scale * src.h) / 2), mid[1] + ny * (margin + (scale * src.h) / 2)];
  const scale = fit ? fitScale(piece, src, at, rot, margin) : 1;
  return scale > 1e-3 ? { at: at(scale), rot, scale } : null;
}
/** The straight sides of an outline: runs of nearly collinear segments joined (under 3° of turn). */
function sidesOf(ring: Vec2[]): { a: Vec2; b: Vec2; length: number }[] {
  const pts = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.slice(0, -1) : ring;
  if (pts.length < 3) return [];
  const corner = (i: number) => {
    const p = pts[(i - 1 + pts.length) % pts.length]!, q = pts[i]!, r = pts[(i + 1) % pts.length]!;
    const a1 = Math.atan2(q[1] - p[1], q[0] - p[0]), a2 = Math.atan2(r[1] - q[1], r[0] - q[0]);
    let d = Math.abs(a2 - a1); if (d > Math.PI) d = 2 * Math.PI - d;
    return d > (3 * Math.PI) / 180;
  };
  const corners = pts.map((_, i) => i).filter(corner);
  if (corners.length < 2) return [];
  return corners.map((c, i) => {
    const a = pts[c]!, b = pts[corners[(i + 1) % corners.length]!]!;
    return { a, b, length: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  });
}

