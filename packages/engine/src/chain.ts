// Chained filters: those of a stack (or those inside RGB Split), in order, each one reading what the
// previous one left. The primitives are written once it is known where the object is (`place`).
import type { FilterStep } from './geometry';
import type { FilterPlace, ModifierDef } from './modifier';
import { spotsOf } from './area-field';

export interface FilterChain {
  /** How far they reach beyond the object's box in total, in document units. */
  pad: number;
  /** Its area is the whole document (a filter whose picture may go anywhere: Feedback). */
  page: boolean;
  /** The same for a box of that size (some reach farther on a larger drawing). */
  padFor(box: { width: number; height: number }): number;
  markup(id: string, place: FilterPlace): string;
  /** The same filters as data, for a renderer that computes them itself. */
  steps(place: FilterPlace): FilterStep[];
}

/** A filter with its parameters resolved, and those nested in it (Halo's: they apply to the halo alone). */
export interface ChainFilter { def: ModifierDef<any>; params: Record<string, unknown>; children?: ChainFilter[] }

/**
 * Area › Points whose points carry the effect's own amount (Blur's px): the effect at the largest of them, each
 * point its share of it (0–1). What the filters draw from then: the same as one amount and an area.
 */
function withPoints(f: ChainFilter): ChainFilter {
  const spec = f.def.params?.points as { type?: string; stands?: string } | undefined;
  if (f.params.area !== 'points' || spec?.type !== 'points' || !spec.stands || !Array.isArray(f.params.points)) return f;
  const points = (f.params.points as unknown[]).filter((q): q is number[] => Array.isArray(q) && typeof q[0] === 'number' && typeof q[1] === 'number');
  const most = points.reduce((m, q) => Math.max(m, Number.isFinite(q[2]) ? Math.max(0, q[2]!) : 0), 0);
  return {
    ...f,
    params: { ...f.params, [spec.stands]: most, points: points.map((q) => [q[0], q[1], most > 0 ? Math.max(0, q[2] ?? 0) / most : 0]) },
  };
}

/** The object's box in the document, turned as it is: its top left corner and its two sides (Neon's lens). */
function sheetOf(place: FilterPlace): FilterStep['sheet'] {
  const at = place.point(0, 0), right = place.point(1, 0), low = place.point(0, 1);
  return { at: [at[0], at[1]], across: [right[0] - at[0], right[1] - at[1]], down: [low[0] - at[0], low[1] - at[1]] };
}

/** The chain of a list of filters (with their parameters resolved), or null if there are none. */
export function chainFrom(list: ChainFilter[]): FilterChain | null {
  // (Each list's points are resolved once: done again, their shares would be read as amounts.)
  const isFilter = (f: ChainFilter) => f.def.kind === 'filter' && !!f.def.filter;
  // (Each list's points are resolved once, nested ones too: done again, their shares would be read as amounts.)
  const resolved = (all: ChainFilter[]): ChainFilter[] => all.map((f) => ({ ...(isFilter(f) ? withPoints(f) : f), ...(f.children ? { children: resolved(f.children) } : {}) }));
  const usable = (all: ChainFilter[]): ChainFilter[] => all.filter(isFilter);
  const filters = usable(resolved(list));
  if (!filters.length) return null;
  const padOf = (all: ChainFilter[], box?: { width: number; height: number }): number => usable(all).reduce((sum, f) => sum + (f.def.filterPad?.(f.params as never, box) ?? 0) + padOf(f.children ?? [], box), 0);
  // The primitives of a run of filters, each reading the one before: from `input`, the last one into `last`
  // (results in between are named after `id`, which no other run shares).
  const run = (all: ChainFilter[], input: string, id: string, place: FilterPlace, name: (n: number) => string): string => {
    // What each type of filter first read (for Halo: all the Halos of a stack measure from the same drawing).
    const bases = new Map<string, string>();
    return all
      .map((f, n) => {
        const out = name(n);
        const nested = usable(f.children ?? []);
        const inner = nested.length ? (from: string, to: string) => run(nested, from, `${id}-${n}-in`, place, (k) => (k === nested.length - 1 ? to : `${id}-${n}-in${k}`)) : undefined;
        const base = bases.get(f.def.type);
        if (base === undefined) bases.set(f.def.type, input);
        const m = f.def.filter!(f.params as never, { input, out, id: `${id}-${n}`, ...(base !== undefined ? { base } : {}) }, place, inner);
        input = out;
        return m;
      })
      .join('');
  };
  // (As data, a filter may also hold deformers: a renderer that computes it itself warps its picture with them.)
  const stepsOf = (all: ChainFilter[], place: FilterPlace, nested = false): FilterStep[] =>
    all.filter((f) => (f.def.kind === 'filter' && f.def.filter) || (nested && f.def.kind === 'deformer')).map((f) => {
      if (f.def.kind === 'deformer') {
        const a = place.point(0, 0), b = place.point(1, 1);
        return { type: f.def.type, params: f.params, size: place.size, rotation: place.rotation, box: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])] };
      }
      const center = f.params.center;
      const nested = stepsOf(f.children ?? [], place, true);
      return {
        type: f.def.type,
        params: f.params,
        size: place.size,
        rotation: place.rotation,
        ...(place.bare ? { bare: true } : {}),
        // (A filter over the whole document measures its Center in it: Feedback turns about a point of the page.)
        ...(Array.isArray(center) && typeof center[0] === 'number' && typeof center[1] === 'number'
          ? { center: f.def.page && place.region ? [place.region[0] + center[0] * place.region[2], place.region[1] + center[1] * place.region[3]] as [number, number] : place.point(center[0], center[1]) }
          : {}),
        ...(f.params.area === 'points' && Array.isArray(f.params.points) ? { spots: spotsOf(f.params.points, place) } : {}),
        ...(nested.length ? { children: nested } : {}),
        ...(f.def.type === 'neon' ? { sheet: sheetOf(place) } : {}),
      } as FilterStep;
    });
  return {
    pad: padOf(filters),
    page: filters.some((f) => f.def.page),
    padFor: (box) => padOf(filters, box),
    markup: (id, place) => run(filters, 'SourceGraphic', id, place, (n) => `f${n}`),
    steps: (place) => stepsOf(filters, place),
  };
}
