import { expect, it } from 'vitest';
import { parseNumber } from './scrub';
it('a number field also takes a sum: 360*2 is 720', () => {
  expect(parseNumber('360*2')).toBe(720);
  expect(parseNumber('100 / 4')).toBe(25);
  expect(parseNumber('(20+5)*4')).toBe(100);
  expect(parseNumber('-90+15')).toBe(-75);
  expect(parseNumber('2x45')).toBe(90);
  expect(parseNumber('1,5*2')).toBe(3);
  expect(parseNumber('12')).toBe(12);
  expect(parseNumber('abc')).toBeNull();
  expect(parseNumber('2*')).toBeNull();
  expect(parseNumber('1/0')).toBeNull();
});
