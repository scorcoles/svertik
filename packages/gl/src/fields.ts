// Relief › Inflate's surface worked out on the GPU (the engine's fieldValues, inflate-field.ts, on the CPU): for the
// drawings whose outline changes from frame to frame. All those of a frame are solved together, each in a square of
// N × N texels of its own: the cost is one series of dispatches, however many there are. The distance from the outline
// comes from every edge at once; the membrane (Δh = −1 inside, 0 at the outline) is solved coarse to fine with
// red-black over-relaxed sweeps, the outline where it really is between cells, not on them.
import { Fn, If, Loop, atomicLoad, atomicMax, atomicStore, clamp, dot, float, instanceIndex, instancedArray, int, ivec2, max, min, select, smoothstep, sqrt, storage, textureStore, uint, vec2, vec4 } from 'three/tsl';
import { HalfFloatType, LinearFilter, RGBAFormat } from 'three';
import { StorageBufferAttribute, StorageTexture } from 'three/webgpu';
import { outlineEdges, type SubPath } from '@svertik/engine';
import type { InflateField } from './inflate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Texels a side of each drawing's square and drawings in a row of the sheet: for small drawings, and for the rest. */
const SMALL = [64, 16] as const, LARGE = [128, 8] as const;
/** Edges in all, a sheet. */
const MOST_EDGES = 32768;
/** Empty texels round each drawing. */
const MARGIN = 3;
/** Sweeps (red and black) of each level, finest first, and how far each step goes past its mark. */
const SWEEPS = [8, 10, 12, 16], OMEGA = [1.6, 1.65, 1.65, 1.6];
/** A cell nearer the outline than this (cells) is left out of the solve: two drawings almost touching stay apart. */
const SHALLOW = 0.3;
/** The maxima are kept as whole numbers: this many to one. */
const FIXED = 1e5;

export interface Solver {
  /** A frame begins: the squares of the one before may be used again. */
  begin(): void;
  /** The field of a drawing `size` px large, worked out before the next picture is painted; null: no room left this frame. */
  add(subpaths: readonly SubPath[], size?: number): { field: InflateField; slot: number; turn: number } | null;
  /** Whether a field given before is still there (and then it stays one frame more). */
  holds(slot: number, turn: number): boolean;
  /** Works out what is waiting. */
  flush(): void;
  dispose(): void;
}

export function createSolver(compute: (nodes: unknown) => void): Solver {
  // (Each sheet's buffers are only made when something goes on it.)
  const small = createSheet(compute, ...SMALL), large = createSheet(compute, ...LARGE), first = SMALL[1] ** 2;
  const onLarge = (got: ReturnType<Solver['add']>) => got && { ...got, slot: got.slot + first };
  return {
    begin() { small.begin(); large.begin(); },
    // (Too many large ones: coarser rather than none.)
    add: (subpaths, size = LARGE[0]) => (size > SMALL[0] ? onLarge(large.add(subpaths)) ?? small.add(subpaths) : small.add(subpaths)),
    holds: (slot, turn) => (slot < first ? small.holds(slot, turn) : large.holds(slot - first, turn)),
    flush() { small.flush(); large.flush(); },
    dispose() { small.dispose(); large.dispose(); },
  };
}

function createSheet(compute: (nodes: unknown) => void, SIDE: number, ACROSS: number): Solver {
  const MOST = ACROSS * ACROSS;
  let frame = 0, turns = 0, built: ReturnType<typeof build> | null = null;
  const used = new Int32Array(MOST).fill(-1), turnOf = new Int32Array(MOST).fill(-1);
  let jobs = 0, edges = 0;
  return {
    begin() { frame++; },
    holds(slot, turn) {
      if (turnOf[slot] !== turn) return false;
      used[slot] = frame;
      return true;
    },
    add(subpaths) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const sp of subpaths) {
        for (const p of [sp.start, ...sp.segs.flatMap((g) => [g.c1, g.c2, g.p])]) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
      }
      const w = x1 - x0, h = y1 - y0;
      if (!(w > 0 && h > 0)) return null;
      const cell = Math.max(w, h) / (SIDE - 2 * MARGIN), lines = outlineEdges(subpaths, cell);
      if (jobs >= MOST || edges + lines.length > MOST_EDGES) return null;
      let slot = -1;
      for (let s = 0; s < MOST; s++) if (used[s]! < frame && (slot < 0 || used[s]! < used[slot]!)) slot = s;
      if (slot < 0) return null;
      built ??= build(SIDE, ACROSS);
      const ax = (slot % ACROSS) * SIDE, ay = Math.floor(slot / ACROSS) * SIDE;
      const left = x0 - MARGIN * cell, top = y0 - MARGIN * cell;
      built.params.array.set([Math.ceil(w / cell) + 2 * MARGIN, Math.ceil(h / cell) + 2 * MARGIN, edges, lines.length, left, top, cell, 0, ax, ay, 0, 0], jobs * 12);
      const to = built.edges.array;
      for (const line of lines) to.set(line, edges++ * 4);
      jobs++;
      used[slot] = frame;
      turnOf[slot] = ++turns;
      // (The box the whole sheet of squares would take: the shader reads this drawing's own square of it.)
      const all = SIDE * ACROSS;
      const field: InflateField = {
        texture: built.sheet, box: [left - ax * cell, top - ay * cell, all * cell, all * cell], depth: 1, height: 1,
        solved: [(ax + SIDE / 2) / all, (ay + SIDE / 2) / all],
      };
      return { field, slot, turn: turns };
    },
    flush() {
      if (!jobs || !built) return;
      built.params.needsUpdate = true;
      built.edges.clearUpdateRanges();
      built.edges.addUpdateRange(0, edges * 4);
      built.edges.needsUpdate = true;
      compute(built.run(jobs));
      jobs = edges = 0;
    },
    dispose() { built?.sheet.dispose(); built = null; },
  };
}

function build(SIDE: number, ACROSS: number) {
  const MOST = ACROSS * ACROSS;
  const params = new StorageBufferAttribute(new Float32Array(MOST * 12), 4), edgeList = new StorageBufferAttribute(new Float32Array(MOST_EDGES * 4), 4);
  const P: N = storage(params, 'vec4', MOST * 3).toReadOnly(), E: N = storage(edgeList, 'vec4', MOST_EDGES).toReadOnly();
  const sheet = new StorageTexture(SIDE * ACROSS, SIDE * ACROSS);
  sheet.type = HalfFloatType;
  sheet.format = RGBAFormat;
  sheet.magFilter = sheet.minFilter = LinearFilter;
  sheet.generateMipmaps = false;

  const levels = SWEEPS.map((_, l) => SIDE >> l).filter((n) => n >= 16), starts: number[] = [];
  let total = 0;
  for (const n of levels) { starts.push(total); total += n * n * MOST; }
  /** The signed distance of each texel, in texels; the membrane of every level, in texels²; then its surface near the outline too. */
  const D: N = instancedArray(SIDE * SIDE * MOST, 'float'), H: N = instancedArray(total, 'float'), F: N = instancedArray(SIDE * SIDE * MOST, 'float');
  /** The highest and the deepest of each drawing. */
  const tops: N = (instancedArray(MOST * 2, 'uint') as N).toAtomic();

  const kernels: { node: N; per: number }[] = [];
  const kernel = (per: number, body: () => void): N => {
    const node: N = (Fn(body)() as N).computeKernel([64]);
    kernels.push({ node, per });
    return node;
  };
  /** This invocation's drawing and cell on a grid `n` cells a side. */
  const where = (n: number) => {
    const at: N = int(instanceIndex).toVar(), job: N = at.div(n * n).toVar(), k: N = at.sub(job.mul(n * n)).toVar();
    return { job, i: k.mod(n).toVar(), j: k.div(n).toVar() };
  };
  const inGrid = (i: N, j: N, n: number): N => i.greaterThanEqual(0).and(j.greaterThanEqual(0)).and(i.lessThan(n)).and(j.lessThan(n));
  const texelAt = (job: N, i: N, j: N): N => job.mul(SIDE * SIDE).add(j.mul(SIDE)).add(i);

  const clear = kernel(1, () => { atomicStore(tops.element(instanceIndex.mod(uint(MOST * 2))), uint(0)); });

  const distance = kernel(SIDE * SIDE, () => {
    const { job, i, j } = where(SIDE), a: N = P.element(job.mul(3)).toVar(), b: N = P.element(job.mul(3).add(1)).toVar();
    const out: N = float(-SIDE).toVar();
    If(float(i).lessThan(a.x).and(float(j).lessThan(a.y)), () => {
      const x: N = b.x.add(float(i).add(0.5).mul(b.z)).toVar(), y: N = b.y.add(float(j).add(0.5).mul(b.z)).toVar();
      const best: N = float(1e20).toVar(), turn: N = int(0).toVar();
      const from: N = int(a.z).toVar();
      Loop({ start: int(0), end: int(a.w), type: 'int', condition: '<' } as never, ({ i: n }: N) => {
        const e: N = E.element(from.add(n)).toVar();
        const d: N = e.zw.sub(e.xy).toVar(), q: N = vec2(x, y).sub(e.xy).toVar();
        const t: N = clamp(dot(q, d).div(max(dot(d, d), float(1e-12))), 0, 1);
        const off: N = q.sub(d.mul(t)).toVar();
        best.assign(min(best, dot(off, off)));
        // Inside: the non-zero winding of a ray to the right.
        const down: N = e.y.lessThanEqual(y).toVar(), past: N = e.w.lessThanEqual(y).toVar();
        If(down.notEqual(past), () => {
          If(e.x.add(d.x.mul(q.y).div(d.y)).greaterThan(x), () => { turn.addAssign(select(down, int(1), int(-1))); });
        });
      });
      out.assign(sqrt(best).div(b.z).mul(select(turn.notEqual(0), float(1), float(-1))));
      atomicMax(tops.element(job.mul(2).add(1)), uint(max(out, float(0)).mul(FIXED)));
    });
    D.element(texelAt(job, i, j)).assign(out);
  });

  /** The distance at a cell of a level, in its cells (that of the texel nearest its middle; outside the grid: outside). */
  const distAt = (job: N, i: N, j: N, l: number): N => {
    const f = 1 << l, n = levels[l]!, half = f >> 1;
    return select(inGrid(i, j, n), D.element(texelAt(job, clamp(i, 0, n - 1).mul(f).add(half), clamp(j, 0, n - 1).mul(f).add(half))).div(f), float(-0.5));
  };
  const cellAt = (job: N, i: N, j: N, l: number): N => job.mul(levels[l]! ** 2).add(j.mul(levels[l]!)).add(i).add(starts[l]!);

  /** Each cell of a level from the coarser one, softened (the coarsest: from nothing). */
  const spread = levels.map((n, l) => kernel(n * n, () => {
    const { job, i, j } = where(n);
    if (l === levels.length - 1) { H.element(cellAt(job, i, j, l)).assign(0); return; }
    const m = levels[l + 1]!, pi: N = i.div(2).toVar(), pj: N = j.div(2).toVar();
    const si: N = clamp(pi.add(i.mod(2).mul(2).sub(1)), 0, m - 1).toVar(), sj: N = clamp(pj.add(j.mod(2).mul(2).sub(1)), 0, m - 1).toVar();
    const up = (a: N, b: N): N => H.element(cellAt(job, a, b, l + 1));
    const v: N = up(pi, pj).mul(9).add(up(si, pj).add(up(pi, sj)).mul(3)).add(up(si, sj)).div(16);
    H.element(cellAt(job, i, j, l)).assign(select(distAt(job, i, j, l).greaterThan(SHALLOW), v, float(0)));
  }));

  /** One colour of a sweep. */
  const relax = levels.map((n, l) => [0, 1].map((colour) => kernel(n * n, () => {
    const { job, i, j } = where(n);
    If(i.add(j).mod(2).equal(colour), () => {
      const d: N = distAt(job, i, j, l).toVar();
      If(d.greaterThan(SHALLOW), () => {
        const sum: N = float((1 << l) ** 2).toVar(), share: N = float(0).toVar();
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const ni: N = i.add(di).toVar(), nj: N = j.add(dj).toVar(), dn: N = distAt(job, ni, nj, l).toVar();
          If(dn.greaterThan(SHALLOW), () => { sum.addAssign(H.element(cellAt(job, ni, nj, l))); share.addAssign(1); })
            // (The outline that far along towards it: there the membrane is 0.)
            .Else(() => { share.addAssign(float(1).div(clamp(d.div(max(d.sub(dn), float(1e-4))), 0.1, 1.5))); });
        }
        const at: N = H.element(cellAt(job, i, j, l));
        at.assign(at.add(sum.div(share).sub(at).mul(OMEGA[l]!)));
      });
    });
  })));

  /** The solved membrane, and near the outline (and outside) the one it has a few texels further in carried to it. */
  const finish = kernel(SIDE * SIDE, () => {
    const { job, i, j } = where(SIDE), d: N = D.element(texelAt(job, i, j)).toVar(), solved: N = H.element(cellAt(job, i, j, 0)).toVar();
    const out: N = solved.toVar();
    If(d.lessThan(-4), () => { out.assign(d); }).ElseIf(d.lessThan(3), () => {
      // The way in: the deepest of the cells around.
      const deep: N = d.toVar(), high: N = solved.toVar();
      for (const [di, dj] of [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]] as const) {
        const ni: N = i.add(di).toVar(), nj: N = j.add(dj).toVar();
        If(inGrid(ni, nj, SIDE), () => {
          const dn: N = D.element(texelAt(job, ni, nj)).toVar();
          If(dn.greaterThan(deep), () => { deep.assign(dn); high.assign(H.element(cellAt(job, ni, nj, 0))); });
        });
      }
      If(deep.greaterThan(SHALLOW), () => {
        // A stroke's membrane, s d (2a − d) / 2, through what is solved there.
        const wide: N = max(high.div(deep.mul(0.7)).add(deep.mul(0.5)), deep).toVar();
        const slope: N = high.div(deep.mul(wide.mul(2).sub(deep)));
        const near: N = slope.mul(d).mul(wide.mul(2).sub(max(d, float(0))));
        out.assign(near.add(solved.sub(near).mul(smoothstep(1, 3, d))));
      }).Else(() => { out.assign(d.mul(0.5)); });
    });
    F.element(texelAt(job, i, j)).assign(out);
    atomicMax(tops.element(job.mul(2)), uint(max(out, float(0)).mul(FIXED)));
  });

  // As the CPU's: red the distance, green the height squared, as fractions of their tops; blue and alpha those tops (px).
  const write = kernel(SIDE * SIDE, () => {
    const { job, i, j } = where(SIDE), k: N = texelAt(job, i, j).toVar(), cell: N = P.element(job.mul(3).add(1)).z, to: N = P.element(job.mul(3).add(2)).xy;
    const top: N = max((float as N)(atomicLoad(tops.element(job.mul(2)))).div(FIXED), float(1e-4)).toVar(), deep: N = max((float as N)(atomicLoad(tops.element(job.mul(2).add(1)))).div(FIXED), float(1e-4)).toVar();
    textureStore(sheet as never, (ivec2 as N)(int(to.x).add(i) as never, int(to.y).add(j) as never) as never, (vec4 as N)(clamp(D.element(k).div(deep), -1, 1), clamp(F.element(k).div(top), -4, 1), sqrt(top.mul(4)).mul(cell), deep.mul(cell)) as never).toWriteOnly();
  });

  const order: N[] = [clear, distance];
  for (let l = levels.length - 1; l >= 0; l--) {
    order.push(spread[l]);
    for (let s = 0; s < SWEEPS[l]!; s++) order.push(relax[l]![0], relax[l]![1]);
  }
  order.push(finish, write);
  return {
    params: params as StorageBufferAttribute & { array: Float32Array }, edges: edgeList as StorageBufferAttribute & { array: Float32Array }, sheet,
    /** What works out the first `jobs` drawings. */
    run(jobs: number): N[] {
      for (const { node, per } of kernels) node.dispatchSize = per === 1 ? MOST * 2 : per * jobs;
      return order;
    },
  };
}
