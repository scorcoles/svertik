import { describe, expect, it } from 'vitest';
import { evaluateExpression } from '../src/expression';

const ctx = { time: 7, frame: 0, fps: 30, duration: 3, progress: 0, seedGenerator: 1, custom: { a: 2, k: 0.5 } } as never;
const ev = (e: string) => evaluateExpression(e, ctx);

describe('% as a percentage', () => {
  it('reads a value followed by % and nothing else as hundredths', () => {
    expect(ev('50%')).toBe(0.5);
    expect(ev('12.5 %')).toBe(0.125);
    expect(ev('(20 + 30)%')).toBe(0.5);
    expect(ev('scene.custom.a%')).toBe(0.02);
  });

  it('works before ), commas and operators', () => {
    expect(ev('lerp(20%, 80%, 0.5)')).toBeCloseTo(0.5);
    expect(ev('max(10%, 30%)')).toBeCloseTo(0.3);
    expect(ev('30% * scene.custom.a')).toBeCloseTo(0.6);
    expect(ev('50% / 2')).toBeCloseTo(0.25);
    expect(ev('50%^2')).toBeCloseTo(0.25);
    expect(ev('50% - 10%')).toBeCloseTo(0.4);
    expect(ev('1 - 25%')).toBeCloseTo(0.75);
    expect(ev('-50%')).toBeCloseTo(-0.5);
  });

  it('keeps % as the remainder when a value follows it', () => {
    expect(ev('7 % 3')).toBe(1);
    expect(ev('scene.time % scene.duration')).toBe(1);
    expect(ev('7 % (1 + 2)')).toBe(1);
    expect(ev('7%3')).toBe(1);
    expect(ev('8 % .5')).toBe(0);
  });

  it('mixes both readings', () => {
    expect(ev('7 % 3 + 50%')).toBeCloseTo(1.5);
    expect(ev('50% % 2')).toBeCloseTo(0.5);
  });
});
