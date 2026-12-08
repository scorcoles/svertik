// Chained filters: those of a stack (or those inside RGB Split), in order, each one reading what the
// previous one left. The primitives are written once it is known where the object is (`place`).
import type { FilterStep } from './geometry';
import type { FilterPlace, ModifierDef } from './modifier';

export interface FilterChain {
  /** How far they reach beyond the object's box in total, in document units. */
  pad: number;
  markup(id: string, place: FilterPlace): string;
  /** The same filters as data, for a renderer that computes them itself. */
  steps(place: FilterPlace): FilterStep[];
}

/** A filter with its parameters resolved, and those nested in it (Halo's: they apply to the halo alone). */
export interface ChainFilter { def: ModifierDef<any>; params: Record<string, unknown>; children?: ChainFilter[] }

/** The chain of a list of filters (with their parameters resolved), or null if there are none. */
export function chainFrom(list: ChainFilter[]): FilterChain | null {
  const usable = (all: ChainFilter[]): ChainFilter[] => all.filter((f) => f.def.kind === 'filter' && f.def.filter);
  const filters = usable(list);
  if (!filters.length) return null;
  const padOf = (all: ChainFilter[]): number => usable(all).reduce((sum, f) => sum + (f.def.filterPad?.(f.params as never) ?? 0) + padOf(f.children ?? []), 0);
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
        ...(Array.isArray(center) && typeof center[0] === 'number' && typeof center[1] === 'number' ? { center: place.point(center[0], center[1]) } : {}),
        ...(nested.length ? { children: nested } : {}),
      } as FilterStep;
    });
  return {
    pad: padOf(filters),
    markup: (id, place) => run(filters, 'SourceGraphic', id, place, (n) => `f${n}`),
    steps: (place) => stepsOf(filters, place),
  };
}
