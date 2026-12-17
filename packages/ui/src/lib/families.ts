// Rows that belong together (Start and End, Columns and Rows, Bone 1, 2, 3…): their fields are drawn stuck to each
// other, and a word they share is written once ("Scale X", then "Y").

export type Joined = 'first' | 'middle' | 'last';
export interface FamilyRow { joined?: Joined; short?: string }

const NEXT = new Set(['x y', 'y z', 'start end', 'min max', 'width height', 'columns rows', 'low high', 'from to']);
const follows = (a: string, b: string) => NEXT.has(`${a} ${b}`.toLowerCase()) || (/^\d+$/.test(a) && Number(b) === Number(a) + 1);

/** For each row, its label and whether it can be joined: its place in its family, and the short label it may take. */
export function families(rows: { label: string; joins: boolean }[]): FamilyRow[] {
  const out: FamilyRow[] = rows.map(() => ({}));
  const withPrevious = rows.map((row, i) => {
    const previous = rows[i - 1];
    if (!previous?.joins || !row.joins) return false;
    const a = previous.label.split(' '), b = row.label.split(' ');
    if (a.slice(0, -1).join(' ') !== b.slice(0, -1).join(' ') || !follows(a.at(-1)!, b.at(-1)!)) return false;
    if (b.length > 1) out[i]!.short = b.at(-1)!.replace(/^./, (c) => c.toUpperCase());
    return true;
  });
  for (let i = 0; i < rows.length; i++) {
    const before = withPrevious[i], after = withPrevious[i + 1];
    if (before || after) out[i]!.joined = before ? (after ? 'middle' : 'last') : 'first';
  }
  return out;
}
