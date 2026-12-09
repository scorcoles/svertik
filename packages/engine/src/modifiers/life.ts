import { bounds, flatten, insidePolygons, withTags, type Geometry, type Shape, type Vec2 } from '../geometry';
import { defineModifier } from '../modifier';
import { rng } from '../random';
import { applyWeighted, keyFor } from './weighted';

/**
 * Life: a cellular automaton on the elements of a grid (Clone copies, Mosaic tiles…). Each element is a cell,
 * alive or dead; every Interval seconds a generation goes by under a Rule (born with B neighbours alive, survives
 * with S). The effects nested in it apply to the cells alive (Fade: a dead one keeps fading for that many
 * generations). It starts at random (Density, Seed, Species) or from other objects (Targets): the cells inside each
 * one start alive, each target a species of its own, and a cell that is born takes the species most of its
 * neighbours have. It leaves `element.alive`, `element.age` (generations alive) and `element.species` (1, 2…) on
 * each element, for an Each after it.
 */

/** Rules as B/S: how many live neighbours bring a dead cell to life, and keep a live one alive. */
export const LIFE_RULES = {
  life: 'B3/S23',
  highlife: 'B36/S23',
  seeds: 'B2/S',
  'day-night': 'B3678/S34678',
  maze: 'B3/S12345',
  coral: 'B3/S45678',
  'life-without-death': 'B3/S012345678',
  '2x2': 'B36/S125',
} as const;

function parseRule(rule: string): { born: boolean[]; survive: boolean[] } {
  const born = new Array<boolean>(9).fill(false), survive = new Array<boolean>(9).fill(false);
  const b = rule.match(/B([0-8]*)/i)?.[1] ?? '3', s = rule.match(/S([0-8]*)/i)?.[1] ?? '23';
  for (const d of b) born[+d] = true;
  for (const d of s) survive[+d] = true;
  return { born, survive };
}

/** One generation: alive cells (species 1…, 0 dead), how long each has been alive and how long dead. */
interface World { gen: number; species: Uint8Array; age: Uint32Array; dead: Uint32Array }
/** Memory per Life: the world at the last generation worked out, to carry on from it rather than start over. */
const worlds = new Map<string, World>();
/** A number per drawing (the engine keeps a drawing that hasn't changed as the same object), for the starts' memory. */
const drawingIds = new WeakMap<Geometry, number>();
let nextDrawing = 1;
const drawingId = (g: Geometry) => drawingIds.get(g) ?? (drawingIds.set(g, nextDrawing), nextDrawing++);
/** The first generation from targets, while neither the grid nor the targets change (finding the cells inside is the costly part). */
const starts = new Map<string, Uint8Array>();
/** What each Life made last, while neither the drawing nor the generation nor its settings change (frames between generations). */
/** Each cell's last tagged shape, by the shape that came in. */
const tags = new WeakMap<Shape, { alive: number; age: number; species: number; shape: Shape }>();
const made = new Map<string, { geo: Geometry; world: World; key: string; result: Geometry }>();

function step(w: World, cols: number, rows: number, cell: Int32Array, wrap: boolean, born: boolean[], survive: boolean[], kinds: number): World {
  const n = w.species.length;
  const species = new Uint8Array(n), age = new Uint32Array(n), dead = new Uint32Array(n);
  const counts = new Array<number>(kinds + 1);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = cell[r * cols + c]!;
    if (i < 0) continue;
    counts.fill(0);
    let alive = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      let rr = r + dr, cc = c + dc;
      if (wrap) { rr = (rr + rows) % rows; cc = (cc + cols) % cols; } else if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
      const j = cell[rr * cols + cc]!;
      if (j < 0) continue;
      const s = w.species[j]!;
      if (s) { alive++; counts[s]!++; }
    }
    const was = w.species[i]!;
    if (was ? survive[alive] : born[alive]) {
      if (was) species[i] = was;
      else {
        // Born: of the species most of its neighbours have (the first of them on a tie).
        let best = 1;
        for (let k = 2; k <= kinds; k++) if (counts[k]! > counts[best]!) best = k;
        species[i] = best;
      }
      age[i] = was ? w.age[i]! + 1 : 1;
    } else dead[i] = was ? 1 : w.dead[i]! + 1;
  }
  return { gen: w.gen + 1, species, age, dead };
}

/** A short fingerprint of a first generation (two different ones give two different worlds). */
function hashStart(a: Uint8Array): string {
  let h1 = 0x811c9dc5, h2 = 7;
  for (let i = 0; i < a.length; i++) { h1 = Math.imul(h1 ^ a[i]!, 16777619); h2 = (h2 * 31 + a[i]! * (i + 1)) | 0; }
  return `${a.length}:${h1 >>> 0}:${h2 >>> 0}`;
}

export const life = defineModifier({
  type: 'life',
  label: 'Life',
  kind: 'effector',
  params: {
    rule: { type: 'enum', default: 'life', options: [...Object.keys(LIFE_RULES), 'custom'] as ('life' | 'custom')[], label: 'Rule', animatable: false },
    custom: { type: 'text', default: 'B3/S23', label: 'B/S', showIf: { rule: ['custom'] } },
    interval: { type: 'number', default: 0.2, min: 0.01, max: 10, step: 0.01, unit: 's', label: 'Interval', ramp: false },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, unit: 's', label: 'Time', random: false, ramp: false },
    start: { type: 'enum', default: 'random', options: ['random', 'targets'] as const, label: 'Start', animatable: false },
    density: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Density', ramp: false },
    species: { type: 'number', default: 1, min: 1, max: 8, step: 1, label: 'Species', ramp: false, animatable: false, showIf: { start: ['random'] } },
    seed: { type: 'seed', default: 1 },
    targets: { type: 'nodes', default: [], label: 'Targets', animatable: false, random: false, showIf: { start: ['targets'] } },
    wrap: { type: 'boolean', default: true, label: 'Wrap edges', animatable: false },
    fade: { type: 'number', default: 0, min: 0, max: 50, step: 1, label: 'Fade', ramp: false },
    amount: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Amount', ramp: false },
  },
  apply(geo, p, ctx) {
    // The cells: each element with its grid place (its first shape's row and column).
    const keyOf = keyFor(geo, 'elements');
    const first = new Map<number, Shape>();
    geo.shapes.forEach((s, i) => { const k = keyOf(s, i); if (k >= 0 && !first.has(k)) first.set(k, s); });
    const keys = [...first.keys()].sort((a, b) => a - b);
    let rows = 0, cols = 0;
    for (const k of keys) { const s = first.get(k)!; rows = Math.max(rows, (s.gridRow ?? -1) + 1); cols = Math.max(cols, (s.gridColumn ?? -1) + 1); }
    if (!rows || !cols || !keys.length) return geo;
    const index = new Map(keys.map((k, i) => [k, i]));
    const cell = new Int32Array(rows * cols).fill(-1);
    for (const k of keys) { const s = first.get(k)!; if (s.gridRow !== undefined && s.gridColumn !== undefined) cell[s.gridRow * cols + s.gridColumn] = index.get(k)!; }

    // The first generation: at random, or the cells inside each target (its species: its place in the list).
    const n = keys.length;
    const initial = new Uint8Array(n);
    let kinds = 1;
    if (p.start === 'targets') {
      const ids = Array.isArray(p.targets) ? p.targets : [];
      kinds = Math.max(1, Math.min(255, ids.length));
      const others = ids.map((id) => ctx.target?.(id) ?? null);
      const startKey = `${p.density}|${p.seed}|${ctx.id ?? ''}|${drawingId(geo)}|${others.map((o) => (o ? drawingId(o) : 0)).join(',')}`;
      const known = starts.get(startKey);
      if (known && known.length === n) initial.set(known);
      else {
      const partsOf = new Map<number, Shape[]>();
      geo.shapes.forEach((s, i) => { const k = keyOf(s, i); if (k >= 0) (partsOf.get(k) ?? partsOf.set(k, []).get(k)!).push(s); });
      // Inside a target, each cell starts alive at Density (1: all of it, solid; less: a shape full of life that keeps its outline a while).
      const random = rng(Math.round(p.seed) * 7919 + 17);
      others.forEach((other, t) => {
        const polys = other ? other.shapes.flatMap((s) => s.subpaths.filter((sp) => sp.closed).map((sp) => flatten(sp))) : [];
        if (!polys.length) return;
        keys.forEach((k, i) => {
          if (initial[i]) return;
          const b = bounds({ viewBox: geo.viewBox, shapes: partsOf.get(k)! });
          const c: Vec2 = [b.x + b.width / 2, b.y + b.height / 2];
          if (insidePolygons(polys, c) && random() < p.density) initial[i] = t + 1;
        });
      });
      if (starts.size > 64) starts.clear();
      starts.set(startKey, initial.slice());
      }
    } else {
      kinds = Math.max(1, Math.min(8, Math.round(p.species)));
      const random = rng(Math.round(p.seed) * 7919 + 17);
      for (let i = 0; i < n; i++) { const alive = random() < p.density; const s = random(); if (alive) initial[i] = 1 + Math.min(kinds - 1, Math.floor(s * kinds)); }
    }

    // The world at this time: carried on from the one remembered when it is the same world further on, else from the start.
    const rule = parseRule(p.rule === 'custom' ? String(p.custom ?? '') : LIFE_RULES[p.rule as keyof typeof LIFE_RULES] ?? 'B3/S23');
    const target = Math.max(0, Math.floor((Number(p.time) || 0) / Math.max(0.01, p.interval) + 1e-9));
    const id = `${ctx.id ?? ''}|${rows}x${cols}|${n}|${p.wrap}|${kinds}|${rule.born.join()}|${rule.survive.join()}|${hashStart(initial)}`;
    let world = worlds.get(id);
    if (!world || world.gen > target) {
      world = { gen: 0, species: initial, age: new Uint32Array(n).map((_, i) => (initial[i] ? 1 : 0)), dead: new Uint32Array(n).fill(1e6) };
    }
    // A long jump is worked out generation by generation, but not past a limit per frame (it catches up later).
    for (let budget = 20000; world.gen < target && budget > 0; budget--) world = step(world, cols, rows, cell, p.wrap, rule.born, rule.survive, kinds);
    if (worlds.size > 64 && !worlds.has(id)) worlds.clear();
    worlds.set(id, world);

    // Between generations: the very same drawing as the frame before, so what follows can keep its own result too.
    const madeKey = JSON.stringify([p.fade, p.amount, ctx.children.map(function strip(c): unknown { return [c.id, c.enabled, c.def.type, c.params, c.children.map(strip)]; })]);
    const before = ctx.id ? made.get(ctx.id) : undefined;
    if (before && before.geo === geo && before.world === world && before.key === madeKey) return before.result;
    // What formulas read after it (element.alive, age, species), on each element's shapes.
    const w = world;
    const fade = Math.max(0, p.fade);
    const weightOf = (i: number) => (w.species[i] ? 1 : fade > 0 ? Math.max(0, 1 - w.dead[i]! / (fade + 1)) : 0);
    const tagged: Geometry = {
      ...geo,
      shapes: geo.shapes.map((s, si) => {
        const k = keyOf(s, si);
        const i = k >= 0 ? index.get(k) : undefined;
        if (i === undefined) return s;
        // A cell in the same state as last time keeps the very same shape (most of them, dead), so what follows
        // can keep what it made of it.
        const alive = w.species[i] ? 1 : 0, age = alive ? w.age[i]! : 0, species = w.species[i]!;
        const last = tags.get(s);
        if (last && last.alive === alive && last.age === age && last.species === species) return last.shape;
        const shape = withTags(s, { life: { alive, age, species } });
        tags.set(s, { alive, age, species, shape });
        return shape;
      }),
    };
    const result = ctx.children.some((c) => c.enabled) ? applyWeighted(tagged, ctx, keyOf, (key) => weightOf(index.get(key) ?? 0), p.amount) : tagged;
    if (ctx.id) {
      if (made.size > 64 && !made.has(ctx.id)) made.clear();
      made.set(ctx.id, { geo, world, key: madeKey, result });
    }
    return result;
  },
});
