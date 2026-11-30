import { describe, expect, it } from 'vitest';
import { Editor } from './editor.svelte';

const editor = () => {
  const e = new Editor();
  e.scene = {
    version: 1,
    objects: [{ kind: 'shape', id: 'box', name: 'Box', stack: [], shape: 'rectangle', params: { width: 20, height: 20 } }],
    animation: { duration: 2, fps: 30, tracks: [
      { id: 'x', node: 'box', on: 'node', param: 'x', keys: [{ t: 0, value: 0, ease: 'linear' }, { t: 2, value: 100 }] },
      { id: 'y', node: 'box', on: 'node', param: 'y', keys: [{ t: 0, value: 0 }, { t: 1, value: 50 }] },
    ] },
  };
  e.selected = 'box';
  return e;
};
const tracks = (e: Editor) => e.scene!.animation!.tracks;

describe('position track in the editor', () => {
  it('joins x and y into one path with a key wherever either had one', () => {
    const e = editor();
    e.joinPosition('box');
    expect(tracks(e).map((tr) => tr.param)).toEqual(['position']);
    const keys = tracks(e)[0]!.keys;
    expect(keys.map((k) => k.t)).toEqual([0, 1, 2]);
    expect(keys[1]!.value).toEqual([50, 50]);
    expect(keys[0]).toMatchObject({ ease: 'linear', in: [0, 0], out: [0, 0] });
  });
  it('separates a path back into x and y', () => {
    const e = editor();
    e.joinPosition('box');
    e.setPositionOrient('box', true);
    e.separatePosition('box');
    expect(tracks(e).map((tr) => tr.param).sort()).toEqual(['x', 'y']);
    expect(tracks(e).find((tr) => tr.param === 'y')!.keys.map((k) => k.value)).toEqual([0, 50, 50]);
  });
  it('keys the pair when x changes, and moves a key from the motion path', () => {
    const e = editor();
    e.joinPosition('box');
    e.setTime(1);
    e.setNode('box', 'x', 70);
    expect(tracks(e)[0]!.keys.find((k) => k.t === 1)!.value).toEqual([70, 50]);
    e.setPositionKey('box', 2, 10, 20);
    expect(tracks(e)[0]!.keys.find((k) => k.t === 2)!.value).toEqual([10, 20]);
    e.setPositionTangents('box', 1, { in: [-5, 0], out: [5, 0] });
    expect(tracks(e)[0]!.keys.find((k) => k.t === 1)).toMatchObject({ in: [-5, 0], out: [5, 0] });
    e.setPositionTangents('box', 1, null);
    expect(tracks(e)[0]!.keys.find((k) => k.t === 1)!.in).toBeUndefined();
  });
  it('the ◇ of a not yet animated position starts a position track', () => {
    const e = editor();
    e.scene!.animation!.tracks = [];
    e.toggleKey({ node: 'box', on: 'node', param: 'position' });
    expect(tracks(e)[0]).toMatchObject({ param: 'position', keys: [{ t: 0, value: [0, 0] }] });
  });
});
