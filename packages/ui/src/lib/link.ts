/**
 * Two linked values: when one changes, the other changes in the same proportion.
 * If the changing one was 0 (no proportion), the other takes the same value.
 */
export function proportional([a, b]: readonly [number, number], i: 0 | 1, v: number): [number, number] {
  const old = i === 0 ? a : b;
  const other = i === 0 ? b : a;
  const k = old === 0 ? null : v / old;
  const o = k === null ? v : Math.round(other * k * 1000) / 1000;
  return i === 0 ? [v, o] : [o, v];
}

/** Any number of linked values (X, Y and Z): when one changes, the others change in the same proportion. */
export function proportionalAll(values: readonly number[], i: number, v: number): number[] {
  const old = values[i]!, k = old === 0 ? null : v / old;
  return values.map((o, j) => (j === i ? v : k === null ? v : Math.round(o * k * 1000) / 1000));
}
