// Event (Impact) and Sound: hits recorded by the live world, nested effects per element, notes keyed once.
import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, parsePatch, sampleScene, SOUND_MATERIALS, SOUND_PRESETS, validateScene, withCharacter, type SceneV1 } from '../src';

describe('Sound patches', () => {
  it('reads every material, and JavaScript-like literals (unquoted keys, single quotes, trailing commas, comments)', () => {
    for (const text of Object.values(SOUND_PRESETS)) expect(parsePatch(text).instrument).toBeTruthy();
    const patch = parsePatch(`{ // a drum
      instrument: 'MembraneSynth', options: { octaves: 4, }, note: "C2", duration: 0.3,
      effects: [{ effect: 'Reverb', decay: 2, wet: .3 }], }`);
    expect(patch).toEqual({ instrument: 'MembraneSynth', options: { octaves: 4 }, note: 'C2', duration: 0.3, effects: [{ effect: 'Reverb', options: { decay: 2, wet: 0.3 } }] });
  });
  it('refuses anything that is not data, or not listed', () => {
    expect(() => parsePatch(`{ instrument: 'Sampler' }`)).toThrow(/instrument must be one of/);
    expect(() => parsePatch(`{ instrument: 'Synth', options: { onload: () => fetch('x') } }`)).toThrow(/Line 1/);
    expect(() => parsePatch(`{ instrument: 'Synth', __proto__: { polluted: true } }`)).toThrow(/can't be a key/);
    expect(() => parsePatch(`{ instrument: 'Synth', effects: [{ effect: 'Player' }] }`)).toThrow(/effect must be one of/);
    expect(() => parsePatch(`{ instrument: 'Synth' } alert(1)`)).toThrow();
  });
});

describe('Event › Impact', () => {
  const scene = (children: unknown[]): SceneV1 => ({ version: 1, document: { width: 400, height: 800 }, objects: [{
    kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', params: { width: 100, height: 100, fill: true }, transform: { y: -200 },
    stack: [
      { id: 'fall', type: 'gravity', params: { time: { $expr: 'scene.time', fallback: 0 }, gravity: 8, bounce: 0.3 } },
      { id: 'hit', type: 'event', params: { trigger: 'impact', threshold: 120, full: 1000, decay: 0.3, time: { $expr: 'scene.time', fallback: 0 } }, children },
    ],
  }] } as unknown as SceneV1);
  const play = (s: SceneV1, until: number) => {
    const e = createEngine(builtins), frames: { t: number; geo: ReturnType<typeof e.evaluateDocument>['geometry'] }[] = [];
    for (let f = 0; f <= until * 30; f++) { const t = f / 30; frames.push({ t, geo: e.evaluateDocument({ ...sampleScene(s, t), at: t } as SceneV1).geometry }); }
    return frames;
  };

  it('leaves one note per hit, keyed, at the hit\'s time, only once it hit', () => {
    const s = scene([{ id: 'tock', type: 'sound', params: { preset: 'wood' } }]);
    expect(validateScene(s).warnings).toEqual([]);
    const frames = play(s, 2);
    const cues = frames.flatMap(({ t, geo }) => geo.shapes.flatMap((x) => (x.sounds ?? []).map((cue) => ({ t, cue }))));
    expect(cues.length).toBeGreaterThan(0);
    // Nothing before the box reaches the floor (≈1.17 s), and every note is at a hit's time, never ahead of the frame.
    for (const { t, cue } of cues) { expect(cue.at).toBeGreaterThan(1); expect(cue.at).toBeLessThanOrEqual(t + 1e-6); }
    const first = cues[0]!.cue;
    expect(first.strength).toBeGreaterThan(0.5);
    expect(first.patch).toBe(SOUND_PRESETS.wood);
    // The same hit keeps its key from frame to frame (the player plays it once); the bounce is another key.
    const keys = [...new Set(cues.map(({ cue }) => cue.key))];
    expect(keys.length).toBeGreaterThanOrEqual(1);
    expect(keys.length).toBeLessThanOrEqual(4);
  });

  it('pans each note by where it happened, and leaves none at no volume', () => {
    const s = scene([{ id: 'tock', type: 'sound', params: { preset: 'wood' } }, { id: 'mute', type: 'sound', params: { preset: 'bell', volume: 0 } }]);
    (s.objects[0] as { transform: { x: number; y: number } }).transform = { x: 150, y: -200 };
    const cues = play(s, 2).flatMap(({ geo }) => geo.shapes.flatMap((x) => x.sounds ?? []));
    expect(cues.length).toBeGreaterThan(0);
    // A box 100–200 px right of the centre of a 400 px wide document: the note sits on the right (by its contact point).
    expect(cues[0]!.x).toBeGreaterThanOrEqual(0.5);
    expect(cues[0]!.x).toBeLessThanOrEqual(1);
    expect(cues.every((c) => c.patch === SOUND_PRESETS.wood)).toBe(true);
  });

  it('applies its nested effects only for Decay seconds after a hit, reading event.strength', () => {
    const s = scene([{ id: 'squash', type: 'transform', params: { scaleY: { $expr: '1 - 0.5 * event.strength', fallback: 1 }, pivot: [0.5, 1] } }]);
    const frames = play(s, 2);
    const height = (i: number) => bounds(frames[i]!.geo).height;
    expect(height(15)).toBeCloseTo(100, 3);
    const hitFrame = frames.findIndex(({ geo }) => bounds(geo).height < 99);
    expect(hitFrame).toBeGreaterThan(30);
    // Squashed right after the hit, back to 100 once Decay (0.3 s) has passed with no other hit.
    expect(height(hitFrame)).toBeLessThan(90);
    expect(frames.some(({ geo }, i) => i > hitFrame + 10 && Math.abs(bounds(geo).height - 100) < 0.5)).toBe(true);
  });

  it('warns about a Sound outside an Event, and about a patch of its own that does not read', () => {
    const s = { version: 1, objects: [{ kind: 'shape', id: 'b', name: 'B', shape: 'rectangle', params: {}, stack: [{ id: 'snd', type: 'sound', params: { patch: '{ instrument: 1 }' } }] }] } as unknown as SceneV1;
    const { warnings } = validateScene(s);
    expect(warnings.some((w) => w.includes('only plays inside an Event'))).toBe(true);
    expect(warnings.some((w) => w.includes('patch doesn'))).toBe(true);
  });
});

describe('Event › Appear, Disappear, Color', () => {
  // Four squares in a row; each one switches at 0.5 s + its u (0, ⅓, ⅔, 1) seconds: shows up, fades out or turns.
  const switching = 'step(0.5 + element.u, scene.time)';
  const scene = (trigger: string, change: unknown): SceneV1 => ({ version: 1, document: { width: 800, height: 400 }, objects: [{
    kind: 'shape', id: 'sq', name: 'Squares', shape: 'rectangle', params: { width: 50, height: 50, fill: true, fillColor: '#ff0000' },
    stack: [
      { id: 'row', type: 'clone', params: { mode: 'grid', columns: 4, rows: 1, spacing: [2, 1] } },
      { id: 'each', type: 'each', params: {}, children: [change] },
      { id: 'turn', type: 'event', params: { trigger, decay: 0.2, time: { $expr: 'scene.time', fallback: 0 } }, children: [
        { id: 'note', type: 'sound', params: { preset: 'glass' } },
        { id: 'pop', type: 'transform', params: { scale: { $expr: '1 + event.strength * (1 - event.age / 0.2)', fallback: 1 } } },
      ] },
    ],
  }] } as unknown as SceneV1);
  const appear = () => scene('appear', { id: 'show', type: 'opacity', params: { opacity: { $expr: switching, fallback: 0 } } });
  const cuesOf = (s: SceneV1, until: number) => {
    const e = createEngine(builtins), cues: { t: number; at: number; key: string }[] = [];
    for (let f = 0; f <= until * 30; f++) {
      const t = f / 30;
      for (const shape of e.evaluateDocument({ ...sampleScene(s, t), at: t } as SceneV1).geometry.shapes)
        for (const cue of shape.sounds ?? []) cues.push({ t, at: cue.at, key: cue.key });
    }
    return cues;
  };
  const startsOf = (cues: { at: number }[]) => [...new Set(cues.map((c) => Math.round(c.at * 30)))].sort((a, b) => a - b);

  it('Appear fires once per element on the frame it shows up, and keeps its key while it lasts', () => {
    const s = appear();
    expect(validateScene(s).warnings).toEqual([]);
    const cues = cuesOf(s, 2);
    expect(new Set(cues.map((c) => c.key)).size).toBe(4);
    expect(startsOf(cues)).toEqual([15, 25, 35, 45]);
    for (const c of cues) { expect(c.at).toBeLessThanOrEqual(c.t + 1e-6); expect(c.t - c.at).toBeLessThanOrEqual(0.2 + 1e-6); }
  });

  it('Disappear and Color fire on their own changes, never on the others', () => {
    expect(startsOf(cuesOf(scene('disappear', { id: 'hide', type: 'opacity', params: { opacity: { $expr: `1 - ${switching}`, fallback: 1 } } }), 2))).toEqual([15, 25, 35, 45]);
    expect(startsOf(cuesOf(scene('color', { id: 'tint', type: 'color', params: { mode: 'shift', hue: { $expr: `180 * ${switching}`, fallback: 0 } } }), 2))).toEqual([15, 25, 35, 45]);
    expect(cuesOf(scene('disappear', { id: 'show', type: 'opacity', params: { opacity: { $expr: switching, fallback: 0 } } }), 2)).toEqual([]);
  });

  it('applies its nested effects only around the change, also on a single frame rendered on its own', () => {
    const width = (t: number) => bounds(createEngine(builtins).evaluateDocument({ ...sampleScene(appear(), t), at: t } as SceneV1).geometry).width;
    const rest = width(1.9);
    expect(width(0.5)).toBeGreaterThan(width(0.45));
    expect(width(1.9)).toBeCloseTo(rest, 3);
  });
});

describe('Sound › Material and Character', () => {
  it('has a patch that reads for every material', () => {
    for (const m of SOUND_MATERIALS) expect(parsePatch(SOUND_PRESETS[m]).instrument).toBeTruthy();
  });

  it('leaves a material as it is with the default Character', () => {
    expect(withCharacter(SOUND_PRESETS.bell, { length: 1, brightness: 0, reverb: 0, echo: 0 })).toBe(SOUND_PRESETS.bell);
  });

  it('stretches the envelopes and adds a filter, a delay and a room', () => {
    const p = parsePatch(withCharacter(SOUND_PRESETS.wood, { length: 2, brightness: -1, reverb: 0.5, echo: 0.5 }));
    const base = parsePatch(SOUND_PRESETS.wood);
    expect(p.duration).toBeCloseTo(base.duration * 2);
    expect((p.options.envelope as { decay: number }).decay).toBeCloseTo((base.options.envelope as { decay: number }).decay * 2);
    expect(p.effects.map((e) => e.effect)).toEqual(['Filter', 'Filter', 'FeedbackDelay', 'Reverb']);
    expect(p.effects[1]!.options.frequency).toBe(300);
    expect(parsePatch(withCharacter(SOUND_PRESETS.wood, { length: 1, brightness: 1, reverb: 0, echo: 0 })).effects.at(-1)!.effect).toBe('EQ3');
  });

  it('rounds the Character, so values that vary share a few instruments', () => {
    const a = withCharacter(SOUND_PRESETS.glass, { length: 1, brightness: 0, reverb: 0.31, echo: 0 });
    const b = withCharacter(SOUND_PRESETS.glass, { length: 1, brightness: 0, reverb: 0.29, echo: 0 });
    expect(a).toBe(b);
  });
});
