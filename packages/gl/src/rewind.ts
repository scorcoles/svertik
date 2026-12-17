// Simulations that can be taken to any moment, backwards too (a scroll, a playhead being dragged). A simulation only
// steps forwards, so its state is kept every so often and the nearest one before the moment asked is stepped on from.
// Its steps fall on a fixed grid of the clock, and what is left up to the moment is one shorter step on a state put
// aside: a moment always gives the same picture, wherever it is reached from, and moves as finely as it is asked.

/** What a Rewind asks of the simulation it moves. Slots are numbers; a saved one is kept until it is saved again. */
export interface Rewindable {
  /** Starts it again, as it is at `time`. */
  lay(time: number): void;
  /** One step of `dt` seconds that ends at `time`. */
  step(time: number, dt: number): void;
  save(slot: number): void;
  restore(slot: number): void;
}

/** Seconds a step of the grid covers; grid steps between states kept, at first (past the most it may keep, every other one goes). */
export const REWIND_STEP = 3 / 60;
const EVERY = 5;
/** Past this many seconds it starts from CATCH_UP before the moment asked, not from 0 (an endless scene). */
const FROM_START = 24;
const CATCH_UP = 10;
/** The slot of the state put aside for the short step. */
const ASIDE = 0;
const EPSILON = 1e-6;

export interface Rewind {
  /** Takes it to `time`. `look`: what its picture depends on besides the time; another one for a moment already seen (it was edited) starts it again. */
  go(time: number, look: string): void;
  /** What is kept no longer holds (the simulation was stepped or started by others). */
  forget(): void;
}

/** `most`: how many states it may keep. */
export function createRewind(sim: Rewindable, most = 28): Rewind {
  /** The grid step it is at (the short step apart), the one it started from and whether a short step has been taken. */
  let at = -1, from = 0, short = false, every = EVERY, shown = NaN, stale = true;
  /** The slot of the state kept at each grid step. */
  let kept = new Map<number, number>();
  const free: number[] = [], looks = new Map<number, string>();
  let slots = ASIDE, aside = -1;

  const start = (target: number, time: number) => {
    for (const slot of kept.values()) free.push(slot);
    kept.clear(); looks.clear();
    from = at = time <= FROM_START ? 0 : target - Math.round(CATCH_UP / REWIND_STEP);
    every = EVERY; aside = -1; short = false; stale = false;
    sim.lay(at * REWIND_STEP);
    keep();
  };
  const keep = () => {
    if (kept.has(at)) return;
    if (kept.size >= most) {
      every *= 2;
      for (const [step, slot] of kept) if ((step - from) % every) { kept.delete(step); free.push(slot); }
      if ((at - from) % every) return;
    }
    const slot = free.pop() ?? ++slots;
    sim.save(slot);
    kept.set(at, slot);
  };

  return {
    go(time, look) {
      const moment = Math.round(time * 1000), was = looks.get(moment);
      if (was !== undefined && was !== look) stale = true;
      // (Edited while still: it carries on as it is until the time moves.)
      if (time === shown) return;
      const target = Math.floor(time / REWIND_STEP + EPSILON);
      if (stale || target < from) start(target, time);
      if (looks.size > 20000) looks.clear();
      looks.set(moment, look);
      shown = time;
      let near = -1;
      for (const step of kept.keys()) if (step <= target && step > near) near = step;
      if (target < at || near > at) { sim.restore(kept.get(near)!); at = near; short = false; }
      else if (short) { sim.restore(ASIDE); short = false; }
      while (at < target) {
        at++;
        sim.step(at * REWIND_STEP, REWIND_STEP);
        if ((at - from) % every === 0) keep();
      }
      const rest = time - at * REWIND_STEP;
      if (rest <= EPSILON) return;
      if (aside !== at) { sim.save(ASIDE); aside = at; }
      sim.step(time, rest);
      short = true;
    },
    forget() { stale = true; shown = NaN; },
  };
}
