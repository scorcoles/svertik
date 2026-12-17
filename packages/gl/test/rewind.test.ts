import { describe, expect, it } from 'vitest';
import { REWIND_STEP, createRewind } from '../src/rewind';

/** A simulation whose state tells every step it took, and what it was asked to do. */
const made = () => {
  let state = '';
  const slots = new Map<number, string>(), count = { lay: 0, steps: 0 };
  const rewind = createRewind({
    lay: (time) => { state = `from ${time.toFixed(3)}`; count.lay++; },
    step: (time, dt) => { state += ` ${time.toFixed(3)}/${dt.toFixed(3)}`; count.steps++; },
    save: (slot) => { slots.set(slot, state); },
    restore: (slot) => { if (!slots.has(slot)) throw new Error('nothing kept there'); state = slots.get(slot)!; },
  });
  return { go: (time: number, look = '') => { rewind.go(time, look); return state; }, rewind, count, slots };
};

describe('Rewind', () => {
  it('gives a moment the same state from wherever it is reached', () => {
    const sim = made(), straight = (time: number) => made().go(time);
    for (const time of [0, 1.234, 1.24, 0.31, 0.3, 4, 3.999, 2, 11, 10.95, 0.01, 0, 7.77, 7.75, 7.8]) expect(sim.go(time)).toBe(straight(time));
    expect(sim.count.lay).toBe(1);
  });
  it('goes back with a few steps, not from the start', () => {
    const sim = made();
    for (let time = 0; time <= 10; time += 1 / 60) sim.go(time);
    for (let time = 10; time >= 0; time -= 1 / 60) { const before = sim.count.steps; sim.go(time); expect(sim.count.steps - before).toBeLessThanOrEqual(10); }
    expect(sim.count.lay).toBe(1);
  });
  it('keeps a bounded number of states, however long it runs', () => {
    const sim = made();
    sim.go(0);
    for (let time = 0; time <= 300; time += 0.5) sim.go(time);
    expect(sim.slots.size).toBeLessThanOrEqual(29);
    const steps = sim.count.steps;
    sim.go(150);
    expect(sim.count.lay).toBe(1);
    expect(sim.count.steps - steps).toBeLessThan(30 / REWIND_STEP);
  });
  it('starts again once edited, when the time moves', () => {
    const sim = made();
    sim.go(2, 'a');
    const still = sim.go(2, 'b');
    expect(sim.count.lay).toBe(1); expect(still).toBe(made().go(2));
    sim.go(1.5, 'b');
    expect(sim.count.lay).toBe(2);
    sim.rewind.forget(); sim.go(1.5, 'b');
    expect(sim.count.lay).toBe(3);
  });
});
