import { describe, expect, it } from 'vitest';
import { families } from './families';

const of = (...labels: string[]) => families(labels.map((label) => ({ label, joins: true })));

describe('families', () => {
  it('joins rows that go together and writes a shared word once', () => {
    expect(of('Taper start', 'Taper end', 'Amount')).toEqual([{ joined: 'first' }, { joined: 'last', short: 'End' }, {}]);
    expect(of('Columns', 'Rows')).toEqual([{ joined: 'first' }, { joined: 'last' }]);
    expect(of('Bone 1', 'Bone 2', 'Bone 3')).toEqual([{ joined: 'first' }, { joined: 'middle', short: '2' }, { joined: 'last', short: '3' }]);
  });
  it('leaves apart rows that only look alike', () => {
    expect(of('Tilt Y', 'Spin Z')).toEqual([{}, {}]);
    expect(of('Size variation', 'Rotation variation')).toEqual([{}, {}]);
  });
  it('does not join a row that cannot be (a formula)', () => {
    expect(families([{ label: 'Start', joins: true }, { label: 'End', joins: false }])).toEqual([{}, {}]);
  });
});
