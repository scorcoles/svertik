import { bounds, flatten, insidePolygons, type Geometry, type Shape, type Style, type Vec2 } from '../geometry';
import { defineModifier } from '../modifier';
import { delaunay } from '../delaunay';
import { rng } from '../random';

interface Node {
  geometry: Geometry;
  center: Vec2;
  box: ReturnType<typeof bounds>;
  inside: (point: Vec2) => boolean;
  /** Its outline as segments (the closed contours, or the box), for where a link leaves it. */
  edges: [Vec2, Vec2][];
}

/**
 * Draws links between existing geometry elements. Nearest: each to its nearest neighbours. Mesh: a triangulation
 * of them all (Delaunay), without the links longer than Max distance (a distributed net). Hubs: a number of them,
 * spread over the set, are hubs: every other links to its nearest hub, and the hubs link to each other by the
 * shortest tree that joins them (one hub: a star, a centralized net; several: a decentralized one).
 */
export const network = defineModifier({
  type: 'network',
  label: 'Network',
  kind: 'generator',
  family: 'utils',
  params: {
    mode: { type: 'enum', default: 'nearest', options: ['nearest', 'mesh', 'hubs'] as const, label: 'Mode', animatable: false },
    neighbors: { type: 'number', default: 2, min: 1, max: 8, step: 1, label: 'Neighbors', ramp: false, showIf: { mode: ['nearest'] } },
    hubs: { type: 'number', default: 5, min: 1, max: 64, step: 1, label: 'Hubs', ramp: false, showIf: { mode: ['hubs'] } },
    seed: { type: 'seed', default: 1, label: 'Seed', showIf: { mode: ['hubs'] } },
    maxDistance: { type: 'number', default: 180, min: 0, max: 1200, step: 5, unit: 'px', label: 'Max distance', ramp: false, showIf: { mode: ['nearest', 'mesh'] } },
    gap: { type: 'number', default: 2, min: 0, max: 100, step: 0.5, unit: 'px', label: 'Edge gap', ramp: false },
    elasticity: { type: 'number', display: 'percent', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Elasticity', ramp: false },
    resistance: { type: 'number', default: 3, min: 1, max: 8, step: 0.1, label: 'Resistance', ramp: false },
    width: { type: 'number', default: 1.5, min: 0.1, max: 24, step: 0.1, unit: 'px', label: 'Link width', ramp: false },
  },
  apply(geo, p, ctx): Geometry {
    const sourceShapes = geo.shapes.filter((shape) => !shape.networkLink);
    if (sourceShapes.length < 2) return geo;
    const networkId = ctx.id ?? 'network';
    const tagged = sourceShapes.some((shape) => shape.clone !== undefined);
    const groups = new Map<string, Shape[]>();
    for (const [index, shape] of sourceShapes.entries()) {
      const key = tagged ? `clone:${shape.clone ?? `uncloned:${index}`}` : `shape:${index}`;
      const group = groups.get(key) ?? [];
      group.push(shape);
      groups.set(key, group);
    }
    const nodeForShape = new Map<Shape, number>();
    const nodes: Node[] = [];
    for (const shapes of groups.values()) {
      const geometry = { viewBox: geo.viewBox, shapes };
      const box = bounds(geometry);
      const center: Vec2 = [box.x + box.width / 2, box.y + box.height / 2];
      const polygons = shapes.map((shape) => shape.subpaths.filter((path) => path.closed).map((path) => flatten(path, 12))).filter((rings) => rings.length);
      const inside = polygons.length
        ? (point: Vec2) => polygons.some((rings) => insidePolygons(rings, point))
        : (point: Vec2) => point[0] >= box.x && point[0] <= box.x + box.width && point[1] >= box.y && point[1] <= box.y + box.height;
      if (Number.isFinite(center[0]) && Number.isFinite(center[1])) {
        const node = nodes.length;
        for (const shape of shapes) nodeForShape.set(shape, node);
        const corners: Vec2[] = [[box.x, box.y], [box.x + box.width, box.y], [box.x + box.width, box.y + box.height], [box.x, box.y + box.height]];
        const rings = polygons.length ? polygons.flat() : [corners];
        const edges = rings.flatMap((ring) => ring.map((point, k) => [point, ring[(k + 1) % ring.length]!] as [Vec2, Vec2]));
        nodes.push({ geometry, center, box, inside, edges });
      }
    }
    if (nodes.length < 2) return geo;

    const edges = p.mode === 'mesh' ? meshLinks(nodes, Math.max(0, p.maxDistance))
      : p.mode === 'hubs' ? hubLinks(nodes, Math.max(1, Math.floor(p.hubs)), p.seed)
      : nearestLinks(nodes, p.neighbors, p.maxDistance);

    // Where a link leaves its node: the first crossing of the ray from the centre with the node's outline
    // (exact, instead of sampling the ray); 0 when the centre is outside it or the outline is not crossed.
    const centred = nodes.map((node) => node.inside(node.center));
    const clipFromCenter = (index: number, toward: Vec2, distance: number) => {
      const node = nodes[index]!;
      if (!centred[index]) return 0;
      const [cx, cy] = node.center, [dx, dy] = toward;
      let nearest = Infinity;
      for (const [a, b] of node.edges) {
        const ex = b[0] - a[0], ey = b[1] - a[1];
        const det = dx * ey - dy * ex;
        if (Math.abs(det) < 1e-12) continue;
        const ax = a[0] - cx, ay = a[1] - cy;
        const t = (ax * ey - ay * ex) / det;
        const u = (ax * dy - ay * dx) / det;
        if (t > 1e-9 && u >= 0 && u <= 1 && t < nearest) nearest = t;
      }
      return nearest <= distance ? nearest : 0;
    };

    const lineShapes: Shape[] = [];
    let nextClone = Math.max(-1, ...geo.shapes.map((shape) => shape.clone ?? -1)) + 1;
    for (const edge of edges) {
      const [i, j] = edge.split(':').map(Number) as [number, number];
      const a = nodes[i]!, b = nodes[j]!;
      const dx = b.center[0] - a.center[0], dy = b.center[1] - a.center[1];
      const distance = Math.hypot(dx, dy), direction: Vec2 = [dx / distance, dy / distance];
      const startOffset = clipFromCenter(i, direction, distance) + p.gap;
      const endOffset = clipFromCenter(j, [-direction[0], -direction[1]], distance) + p.gap;
      if (startOffset + endOffset >= distance) continue;
      const start: Vec2 = [a.center[0] + direction[0] * startOffset, a.center[1] + direction[1] * startOffset];
      const end: Vec2 = [b.center[0] - direction[0] * endOffset, b.center[1] - direction[1] * endOffset];
      const source = a.geometry.shapes.find((shape) => shape.style.stroke && shape.style.stroke !== 'none')
        ?? a.geometry.shapes.find((shape) => shape.style.fill && shape.style.fill !== 'none')
        ?? b.geometry.shapes[0];
      const stroke = source?.style.stroke && source.style.stroke !== 'none' ? source.style.stroke
        : source?.style.fill && source.style.fill !== 'none' ? source.style.fill : '#333333';
      const style: Style = { fill: 'none', stroke, 'stroke-width': String(p.width), 'stroke-linecap': 'round' };
      if (source?.style.opacity) style.opacity = source.style.opacity;
      if (source?.style['mix-blend-mode']) style['mix-blend-mode'] = source.style['mix-blend-mode'];
      lineShapes.push({
        style,
        ...(source?.gradients ? { gradients: source.gradients } : {}),
        subpaths: [{ start, segs: [{ c1: [start[0] + (end[0] - start[0]) / 3, start[1] + (end[1] - start[1]) / 3], c2: [start[0] + (end[0] - start[0]) * 2 / 3, start[1] + (end[1] - start[1]) * 2 / 3], p: end }], closed: false }],
        networkLink: { networkId, from: i, to: j, restLength: Math.hypot(end[0] - start[0], end[1] - start[1]), elasticity: p.elasticity, resistance: p.resistance },
        ...(tagged ? { clone: nextClone++ } : {}),
      });
    }
    // Store graph identities on the nodes so Gravity can transform each link end with its body.
    const markedSources = new Map<Shape, Shape>();
    for (const shape of sourceShapes) {
      const node = nodeForShape.get(shape);
      if (node === undefined) continue;
      const refs = (shape.networkNodes ?? []).filter((ref) => ref.networkId !== networkId);
      markedSources.set(shape, { ...shape, networkNodes: [...refs, { networkId, node }] });
    }
    // Links render behind their source nodes; earlier Network links stay excluded from node selection.
    return { viewBox: geo.viewBox, shapes: [...lineShapes, ...geo.shapes.map((shape) => markedSources.get(shape) ?? shape)] };
  },
});

type Centred = { center: Vec2 };
const pair = (i: number, j: number) => `${Math.min(i, j)}:${Math.max(i, j)}`;

/** Nearest: each node to its `neighbors` nearest within `maxDistance` (0: any distance). */
function nearestLinks(nodes: Centred[], neighbors: number, maxDistanceParam: number): Set<string> {
  const maxDistance = Math.max(0, maxDistanceParam);
  // Each node keeps only its `neighbors` nearest, in order (distance, then index), instead of sorting them all.
  const keep = Math.max(0, Math.floor(neighbors));
  const candidates = nodes.map(() => [] as { index: number; distance: number }[]);
  const offer = (near: { index: number; distance: number }[], index: number, distance: number) => {
    const last = near[near.length - 1];
    if (near.length >= keep && last && (distance > last.distance || (distance === last.distance && index > last.index))) return;
    let at = near.length;
    while (at > 0 && (near[at - 1]!.distance > distance || (near[at - 1]!.distance === distance && near[at - 1]!.index > index))) at--;
    near.splice(at, 0, { index, distance });
    if (near.length > keep) near.pop();
  };
  const addPair = (i: number, j: number) => {
    const a = nodes[i]!, b = nodes[j]!;
    const distance = Math.hypot(b.center[0] - a.center[0], b.center[1] - a.center[1]);
    if (distance <= 1e-6 || (maxDistance > 0 && distance > maxDistance)) return;
    offer(candidates[i]!, j, distance);
    offer(candidates[j]!, i, distance);
  };

  // A finite max distance keeps large cloned grids local instead of comparing every pair.
  if (maxDistance > 0) {
    const cellSize = maxDistance;
    const cell = (point: Vec2) => [Math.floor(point[0] / cellSize), Math.floor(point[1] / cellSize)] as const;
    const buckets = new Map<string, number[]>();
    nodes.forEach((node, index) => {
      const [x, y] = cell(node.center), key = `${x},${y}`;
      const bucket = buckets.get(key) ?? [];
      bucket.push(index);
      buckets.set(key, bucket);
    });
    nodes.forEach((node, i) => {
      const [x, y] = cell(node.center);
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        for (const j of buckets.get(`${x + ox},${y + oy}`) ?? []) if (j > i) addPair(i, j);
      }
    });
  } else {
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) addPair(i, j);
  }

  const edges = new Set<string>();
  candidates.forEach((near, i) => {
    for (const candidate of near) {
      const a = Math.min(i, candidate.index), b = Math.max(i, candidate.index);
      edges.add(`${a}:${b}`);
    }
  });
  return edges;
}

/** Mesh: the Delaunay triangulation's sides, without those longer than `maxDistance` (0: all). */
function meshLinks(nodes: Centred[], maxDistance: number): Set<string> {
  const edges = new Set<string>();
  if (nodes.length === 2) edges.add('0:1');
  const xs = nodes.map((n) => n.center[0]), ys = nodes.map((n) => n.center[1]);
  const long = (i: number, j: number) => maxDistance > 0 && Math.hypot(xs[i]! - xs[j]!, ys[i]! - ys[j]!) > maxDistance;
  for (const [a, b, c] of delaunay(xs, ys)) for (const [i, j] of [[a, b], [b, c], [c, a]] as [number, number][]) if (!long(i, j)) edges.add(pair(i, j));
  return edges;
}

/**
 * Hubs: `count` hubs spread over the nodes (the middles of as many groups of them, k-means from a seeded start,
 * each the node nearest its group's middle), every other node to its nearest hub, and the hubs joined by the
 * shortest tree through them.
 */
function hubLinks(nodes: Centred[], count: number, seed: number): Set<string> {
  const n = nodes.length, k = Math.min(count, n);
  const at = (i: number) => nodes[i]!.center;
  const d2 = (a: Vec2, b: Vec2) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  // Middles: one at the node nearest the whole set's middle, the rest picked far from those already taken (k-means++).
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += at(i)[0]; cy += at(i)[1]; }
  const middle: Vec2 = [cx / n, cy / n];
  let first = 0;
  for (let i = 1; i < n; i++) if (d2(at(i), middle) < d2(at(first), middle)) first = i;
  const random = rng(seed * 7919 + 3);
  const middles: Vec2[] = [[...at(first)] as Vec2];
  while (middles.length < k) {
    const far = nodes.map((node) => Math.min(...middles.map((m) => d2(node.center, m))));
    let pick = random() * far.reduce((a, b) => a + b, 0), chosen = n - 1;
    for (let i = 0; i < n; i++) { pick -= far[i]!; if (pick <= 0) { chosen = i; break; } }
    middles.push([...at(chosen)] as Vec2);
  }
  const owner = new Int32Array(n);
  for (let round = 0; round < 12; round++) {
    for (let i = 0; i < n; i++) { let best = 0; for (let h = 1; h < k; h++) if (d2(at(i), middles[h]!) < d2(at(i), middles[best]!)) best = h; owner[i] = best; }
    const sum = middles.map(() => [0, 0, 0] as [number, number, number]);
    for (let i = 0; i < n; i++) { const s = sum[owner[i]!]!; s[0] += at(i)[0]; s[1] += at(i)[1]; s[2]++; }
    // (The first keeps its place at the middle of the set when there is one hub: the star's centre.)
    sum.forEach((s, h) => { if (s[2] && !(k === 1)) middles[h] = [s[0]! / s[2]!, s[1]! / s[2]!]; });
  }
  // Each group's hub: its node nearest its middle.
  const hubs: number[] = middles.map(() => -1);
  for (let i = 0; i < n; i++) { const h = owner[i]!; if (hubs[h]! < 0 || d2(at(i), middles[h]!) < d2(at(hubs[h]!), middles[h]!)) hubs[h] = i; }
  const used = hubs.filter((h) => h >= 0);
  const edges = new Set<string>();
  for (let i = 0; i < n; i++) {
    if (used.includes(i)) continue;
    let best = used[0]!;
    for (const h of used) if (d2(at(i), at(h)) < d2(at(i), at(best))) best = h;
    edges.add(pair(i, best));
  }
  // The hubs: the shortest tree through them (Prim).
  const joined = [used[0]!], left = new Set(used.slice(1));
  while (left.size) {
    let from = -1, to = -1, best = Infinity;
    for (const a of joined) for (const b of left) { const d = d2(at(a), at(b)); if (d < best) { best = d; from = a; to = b; } }
    edges.add(pair(from, to));
    joined.push(to);
    left.delete(to);
  }
  return edges;
}
