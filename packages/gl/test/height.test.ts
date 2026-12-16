import { describe, expect, it } from 'vitest';
import { apply, type Mat } from '@svertik/engine';
import { heightPlace } from '../src/texture';

const square = (w: number, h: number) => [{ closed: true, start: [0, 0] as [number, number], segs: ([[w, 0], [w, h], [0, h], [0, 0]] as [number, number][]).map((p) => ({ c1: p, c2: p, p })) }];
const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

describe('Relief: where a height map goes', () => {
  it('covers the drawing without distortion, going along with it', () => {
    // A square map over a 200 × 100 drawing moved to (500, 0): 200 × 200, centred.
    const place = heightPlace({ key: 'm', mapping: 'local', frame: [0, 0, 200, 100] }, [7, 7, 50, 50], { subpaths: square(200, 100), toLocal: [1, 0, 0, 1, -500, 0] })!;
    expect(apply(place, [0, 0])).toEqual([500, -50]);
    expect(apply(place, [1, 1])).toEqual([700, 150]);
  });
  it('on a Clone, covers the drawing its copies share', () => {
    const place = heightPlace({ key: 'm', mapping: 'local', frame: [0, 0, 900, 900] }, [0, 0, 50, 50], { subpaths: square(40, 40), toLocal: IDENTITY, local: true })!;
    expect(apply(place, [1, 1])).toEqual([40, 40]);
  });
  it('goes where the picture of an Image Fill is, and stays where it is in World', () => {
    const picture: Mat = [30, 0, 0, 20, 5, 5];
    expect(heightPlace({ key: 'm', mapping: 'local' }, [0, 0, 50, 50], { subpaths: square(40, 40), toLocal: IDENTITY, picture })).toBe(picture);
    expect(heightPlace({ key: 'm', mapping: 'world' }, [10, 20, 50, 60], { subpaths: square(40, 40), toLocal: IDENTITY, picture })).toEqual([50, 0, 0, 60, 10, 20]);
  });
});
