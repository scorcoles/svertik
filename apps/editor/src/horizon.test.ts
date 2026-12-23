import { describe, expect, it } from 'vitest';
import { horizonMark, linesPath } from './horizon';

const same: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];

describe('The camera horizon on the stage', () => {
  it('crosses the whole stage', () => {
    expect(horizonMark({ at: [400, 200], along: [1, 0] }, same, [800, 600])).toEqual({ line: [[0, 200], [800, 200]] });
    expect(horizonMark({ at: [0, 0], along: [1, 0] }, [2, 0, 0, 2, 100, 50], [800, 600])).toEqual({ line: [[0, 50], [800, 50]] });
  });
  it('draws the lines of the floor that are on it', () => {
    expect(linesPath([[[0, 0], [10, 10]], [[900, 0], [950, 10]]], same, [800, 600])).toBe('M0.0 0.0L10.0 10.0');
  });
  it('says which way it is when it is out of sight', () => {
    expect(horizonMark({ at: [400, -900], along: [1, 0] }, same, [800, 600])).toMatchObject({ edge: [400, 28], angle: -90 });
    expect(horizonMark({ at: [400, 5000], along: [1, 0] }, same, [800, 600])).toMatchObject({ edge: [400, 572], angle: 90 });
  });
});
