import { describe, expect, it } from 'vitest';
import { tunnelPoint, tunnelValues } from '../src/index';

const box = { x: 0, y: 0, width: 360, height: 200 };
const base = { center: [0.5, 0.5] as [number, number], radius: 500, sweep: 360, width: 0, shift: 0, turn: 0, profile: 'tunnel' };

describe('Tunnel', () => {
  it('takes the middle to Radius straight above the centre, around clockwise, and each px down closer by e^(−2π/width)', () => {
    const u = tunnelValues(base, box)!;
    const [cx, cy] = [180, 100];
    const at = (x: number, y: number) => { const [px, py] = tunnelPoint(u, x, y); return [px - cx, py - cy] as const; };
    // The middle: straight above the centre, Radius away.
    expect(at(180, 100)[0]).toBeCloseTo(0, 6);
    expect(at(180, 100)[1]).toBeCloseTo(-500, 6);
    // A quarter of the width to the right: a quarter turn, clockwise (to the right).
    expect(at(270, 100)[0]).toBeCloseTo(500, 6);
    // 10 px down: closer by e^(−2π·10/360).
    expect(Math.hypot(...at(180, 110))).toBeCloseTo(500 * Math.exp((-2 * Math.PI * 10) / 360), 6);
    // Width sets the turn, not the drawing: a smaller drawing with the same middle and Width wraps the same.
    const wide = tunnelValues({ ...base, width: 360 }, { x: 20, y: 10, width: 320, height: 180 })!;
    expect(tunnelPoint(wide, 100, 70)[0]).toBeCloseTo(tunnelPoint(u, 100, 70)[0], 6);
    expect(tunnelPoint(wide, 100, 70)[1]).toBeCloseTo(tunnelPoint(u, 100, 70)[1], 6);
  });
  it('keeps small squares square (it keeps angles), and Disc takes the bottom edge to the centre', () => {
    const u = tunnelValues(base, box)!;
    const a = tunnelPoint(u, 50, 40), b = tunnelPoint(u, 50.01, 40), c = tunnelPoint(u, 50, 40.01);
    const ab = [b[0] - a[0], b[1] - a[1]], ac = [c[0] - a[0], c[1] - a[1]];
    expect(Math.hypot(ab[0]!, ab[1]!) / Math.hypot(ac[0]!, ac[1]!)).toBeCloseTo(1, 2);
    expect((ab[0]! * ac[0]! + ab[1]! * ac[1]!) / (Math.hypot(ab[0]!, ab[1]!) * Math.hypot(ac[0]!, ac[1]!))).toBeCloseTo(0, 2);
    const d = tunnelValues({ ...base, profile: 'disc' }, box)!;
    const [x, y] = tunnelPoint(d, 120, 200);
    expect(Math.hypot(x - 180, y - 100)).toBeCloseTo(0, 6);
  });
});
