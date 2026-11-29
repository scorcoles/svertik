import { expect, it } from 'vitest';
import type { SceneNode } from '@svertik/engine';
import { boxSelection } from './box-selection';

it('selects contained objects, including groups, and excludes partial, hidden, locked and empty objects', () => {
  const objects: SceneNode[] = ['inside', 'partial', 'hidden', 'locked', 'empty', 'group'].map(id => ({ kind: 'group', id, name: id, children: [], stack: [], visible: id !== 'hidden' }));
  const hits = boxSelection(objects, { x: -20, y: -20, width: 40, height: 40 }, id => id === 'partial' ? { x: 10, y: 10, width: 30, height: 30 } : { x: 0, y: 0, width: id === 'empty' ? 0 : 10, height: id === 'empty' ? 0 : 10 }, id => id === 'locked');
  expect(hits).toEqual(['inside', 'group']);
});
