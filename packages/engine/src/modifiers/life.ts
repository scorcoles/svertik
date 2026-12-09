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
  // Generations (/C: how many states; a cell that dies goes through C − 2 of dying, where nothing is born).
  'brians-brain': 'B2/S/C3',
  'star-wars': 'B2/S345/C4',
  // Elementary, in one dimension (W and Wolfram's number): each row is the next generation of the one above.
  'rule-30': 'W30',
  'rule-90': 'W90',
  'rule-110': 'W110',
} as const;

type Rule = { kind: 'life'; born: boolean[]; survive: boolean[]; states: number } | { kind: 'elementary'; table: number };
function parseRule(rule: string): Rule {
  const w = rule.match(/^\s*W?\s*(\d+)\s*$/i);
  if (w) return { kind: 'elementary', table: Math.min(255, Number(w[1])) };
  const born = new Array<boolean>(9).fill(false), survive = new Array<boolean>(9).fill(false);
  const b = rule.match(/B([0-8]*)/i)?.[1] ?? '3', s = rule.match(/S([0-8]*)/i)?.[1] ?? '23';
  for (const d of b) born[+d] = true;
  for (const d of s) survive[+d] = true;
  const states = Math.max(2, Math.min(255, Number(rule.match(/C(\d+)/i)?.[1] ?? 2)));
  return { kind: 'life', born, survive, states };
}

/**
 * One generation: each cell's state (0 dead, 1 alive, 2… dying), its species (1…; kept while dying, 0 dead), how
 * long it has been alive and how long dead.
 */
interface World { gen: number; state: Uint8Array; species: Uint8Array; age: Uint32Array; dead: Uint32Array }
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
const tags = new WeakMap<Shape, { state: number; age: number; species: number; shape: Shape }>();
const made = new Map<string, { geo: Geometry; world: World; key: string; result: Geometry }>();

function step(w: World, cols: number, rows: number, cell: Int32Array, wrap: boolean, born: boolean[], survive: boolean[], kinds: number, states: number): World {
  const n = w.species.length;
  const state = new Uint8Array(n), species = new Uint8Array(n), age = new Uint32Array(n), dead = new Uint32Array(n);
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
      if (w.state[j] === 1) { alive++; counts[w.species[j]!]!++; }
    }
    const was = w.state[i]!;
    if (was === 1) {
      if (survive[alive]) { state[i] = 1; species[i] = w.species[i]!; age[i] = w.age[i]! + 1; }
      // It dies: through its dying states first, if the rule has them.
      else if (states > 2) { state[i] = 2; species[i] = w.species[i]!; }
      else dead[i] = 1;
    } else if (was >= 2) {
      // Dying: one state further each generation, and nothing is born here meanwhile.
      if (was + 1 < states) { state[i] = was + 1; species[i] = w.species[i]!; } else dead[i] = 1;
    } else if (born[alive]) {
      // Born: of the species most of its neighbours have (the first of them on a tie).
      let best = 1;
      for (let k = 2; k <= kinds; k++) if (counts[k]! > counts[best]!) best = k;
      state[i] = 1; species[i] = best; age[i] = 1;
    } else dead[i] = w.dead[i]! + 1;
  }
  return { gen: w.gen + 1, state, species, age, dead };
}

/**
 * An elementary automaton's lines up to generation `gen` (the first: `first`), the last `keep` of them. Each cell
 * of a line is born or not by its three above (Wolfram's table), and takes the species most of those have.
 */
interface Lines { gen: number; lines: Uint8Array[] }
function lineStep(line: Uint8Array, table: number, wrap: boolean, kinds: number): Uint8Array {
  const n = line.length, next = new Uint8Array(n), counts = new Array<number>(kinds + 1);
  for (let c = 0; c < n; c++) {
    const at = (k: number) => (wrap ? line[(k + n) % n]! : k < 0 || k >= n ? 0 : line[k]!);
    const l = at(c - 1), m = at(c), r = at(c + 1);
    if (!((table >> ((l ? 4 : 0) | (m ? 2 : 0) | (r ? 1 : 0))) & 1)) continue;
    counts.fill(0);
    for (const s of [l, m, r]) if (s) counts[s]!++;
    let best = m || l || r || 1;
    for (let k = 1; k <= kinds; k++) if (counts[k]! > counts[best]!) best = k;
    next[c] = best;
  }
  return next;
}
const lineWorlds = new Map<string, Lines>();

/** A short fingerprint of a first generation (two different ones give two different worlds). */
function hashStart(a: Uint8Array): string {
  let h1 = 0x811c9dc5, h2 = 7;
  for (let i = 0; i < a.length; i++) { h1 = Math.imul(h1 ^ a[i]!, 16777619); h2 = (h2 * 31 + a[i]! * (i + 1)) | 0; }
  return `${a.length}:${h1 >>> 0}:${h2 >>> 0}`;
}

/**
 * An elementary automaton as a World: generation 0 is the top row (the start's cells, seen from above: a column
 * starts alive if any of its cells does, or the middle one for Center), each row below the next generation, and
 * once the rows are full they roll up, the newest at the bottom.
 */
function elementary(table: number, target: number, initial: Uint8Array, cell: Int32Array, rows: number, cols: number, kinds: number, id: string, wrap: boolean): World {
  let memo = lineWorlds.get(id);
  if (!memo || memo.gen > target) {
    const first = new Uint8Array(cols);
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows && !first[c]; r++) { const i = cell[r * cols + c]!; if (i >= 0 && initial[i]) first[c] = initial[i]!; }
    memo = { gen: 0, lines: [first] };
  }
  for (let budget = 20000; memo.gen < target && budget > 0; budget--) {
    const next = lineStep(memo.lines[memo.lines.length - 1]!, table, wrap, kinds);
    memo = { gen: memo.gen + 1, lines: [...memo.lines.slice(Math.max(0, memo.lines.length - rows + 1)), next] };
  }
  if (lineWorlds.size > 64 && !lineWorlds.has(id)) lineWorlds.clear();
  lineWorlds.set(id, memo);
  const n = initial.length;
  const state = new Uint8Array(n), species = new Uint8Array(n), age = new Uint32Array(n), dead = new Uint32Array(n).fill(1e6);
  memo.lines.forEach((line, r) => {
    for (let c = 0; c < cols; c++) {
      const i = cell[r * cols + c]!;
      if (i >= 0 && line[c]) { state[i] = 1; species[i] = line[c]!; age[i] = 1; }
    }
  });
  return { gen: memo.gen, state, species, age, dead };
}

export const life = defineModifier({
  type: 'life',
  label: 'Life',
  kind: 'effector',
  params: {
    rule: { type: 'enum', default: 'life', options: [...Object.keys(LIFE_RULES), 'custom'] as ('life' | 'custom')[], label: 'Rule', animatable: false },
    custom: { type: 'text', default: 'B3/S23', label: 'Rule text', showIf: { rule: ['custom'] } },
    interval: { type: 'number', default: 0.2, min: 0.01, max: 10, step: 0.01, unit: 's', label: 'Interval', ramp: false },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, unit: 's', label: 'Time', random: false, ramp: false },
    start: { type: 'enum', default: 'random', options: ['random', 'center', 'targets'] as const, label: 'Start', animatable: false },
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
    } else if (p.start === 'center') {
      // One cell alive, in the middle (of the top row, for a rule in one dimension: see below).
      const middle = cell[Math.floor(rows / 2) * cols + Math.floor(cols / 2)]!;
      if (middle >= 0) initial[middle] = 1;
    } else {
      kinds = Math.max(1, Math.min(8, Math.round(p.species)));
      const random = rng(Math.round(p.seed) * 7919 + 17);
      for (let i = 0; i < n; i++) { const alive = random() < p.density; const s = random(); if (alive) initial[i] = 1 + Math.min(kinds - 1, Math.floor(s * kinds)); }
    }

    // The world at this time: carried on from the one remembered when it is the same world further on, else from the start.
    const rule = parseRule(p.rule === 'custom' ? String(p.custom ?? '') : LIFE_RULES[p.rule as keyof typeof LIFE_RULES] ?? 'B3/S23');
    const target = Math.max(0, Math.floor((Number(p.time) || 0) / Math.max(0.01, p.interval) + 1e-9));
    let world: World;
    if (rule.kind === 'elementary') world = elementary(rule.table, target, initial, cell, rows, cols, kinds, `${ctx.id ?? ''}|${rows}x${cols}|${p.wrap}|${kinds}|${rule.table}|${p.start}|${hashStart(initial)}`, p.wrap);
    else {
      const id = `${ctx.id ?? ''}|${rows}x${cols}|${n}|${p.wrap}|${kinds}|${rule.born.join()}|${rule.survive.join()}|${rule.states}|${hashStart(initial)}`;
      let w = worlds.get(id);
      if (!w || w.gen > target) {
        w = { gen: 0, state: initial.map((s) => (s ? 1 : 0)), species: initial, age: new Uint32Array(n).map((_, i) => (initial[i] ? 1 : 0)), dead: new Uint32Array(n).fill(1e6) };
      }
      // A long jump is worked out generation by generation, but not past a limit per frame (it catches up later).
      for (let budget = 20000; w.gen < target && budget > 0; budget--) w = step(w, cols, rows, cell, p.wrap, rule.born, rule.survive, kinds, rule.states);
      if (worlds.size > 64 && !worlds.has(id)) worlds.clear();
      worlds.set(id, w);
      world = w;
    }

    // Between generations: the very same drawing as the frame before, so what follows can keep its own result too.
    const madeKey = JSON.stringify([p.fade, p.amount, ctx.children.map(function strip(c): unknown { return [c.id, c.enabled, c.def.type, c.params, c.children.map(strip)]; })]);
    const before = ctx.id ? made.get(ctx.id) : undefined;
    if (before && before.geo === geo && before.world === world && before.key === madeKey) return before.result;
    // What formulas read after it (element.alive, age, species), on each element's shapes.
    const w = world;
    const fade = Math.max(0, p.fade);
    // Alive: all of it; dying and dead: fading by the generations since it was alive.
    const dyingStates = rule.kind === 'life' ? rule.states - 2 : 0;
    const weightOf = (i: number) => {
      const st = w.state[i]!;
      if (st === 1) return 1;
      const since = st >= 2 ? st - 1 : dyingStates + w.dead[i]!;
      return fade > 0 ? Math.max(0, 1 - since / (fade + 1)) : 0;
    };
    const tagged: Geometry = {
      ...geo,
      shapes: geo.shapes.map((s, si) => {
        const k = keyOf(s, si);
        const i = k >= 0 ? index.get(k) : undefined;
        if (i === undefined) return s;
        // A cell in the same state as last time keeps the very same shape (most of them, dead), so what follows
        // can keep what it made of it.
        const state = w.state[i]!, alive = state === 1 ? 1 : 0, age = alive ? w.age[i]! : 0, species = w.species[i]!;
        const last = tags.get(s);
        if (last && last.state === state && last.age === age && last.species === species) return last.shape;
        const shape = withTags(s, { life: { alive, age, species, state } });
        tags.set(s, { state, age, species, shape });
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
