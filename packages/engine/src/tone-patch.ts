/**
 * Sound patches: a Tone.js instrument and its effects described as data (never run as code), so a scene shared by
 * a link can't execute anything. The text looks like a JavaScript object literal (unquoted keys, single or double
 * quotes, trailing commas, comments); only plain values are read, and only the instruments and effects listed here.
 */

export const PATCH_INSTRUMENTS = ['Synth', 'MonoSynth', 'FMSynth', 'AMSynth', 'DuoSynth', 'MembraneSynth', 'MetalSynth', 'PluckSynth', 'NoiseSynth'] as const;
export const PATCH_EFFECTS = ['Reverb', 'Freeverb', 'JCReverb', 'FeedbackDelay', 'PingPongDelay', 'Chorus', 'Phaser', 'Tremolo', 'Vibrato', 'Distortion', 'Chebyshev', 'BitCrusher', 'Filter', 'AutoFilter', 'EQ3', 'Compressor'] as const;

export type PatchValue = number | string | boolean | null | PatchValue[] | { [key: string]: PatchValue };
export interface SoundPatch {
  instrument: (typeof PATCH_INSTRUMENTS)[number];
  /** The instrument's options, as Tone.js takes them. */
  options: Record<string, PatchValue>;
  /** The base note ('C3', or a frequency in Hz); left out for MetalSynth and NoiseSynth. */
  note?: string | number;
  /** How long each hit holds, seconds. */
  duration: number;
  /** Effects after it, in order: `{ effect: 'Reverb', decay: 1.5, wet: 0.2 }`. */
  effects: { effect: (typeof PATCH_EFFECTS)[number]; options: Record<string, PatchValue> }[];
}

/** Reads a patch; throws with a readable message (and the line) if it isn't one. */
export function parsePatch(text: string): SoundPatch {
  const value = readLiteral(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('A patch is an object: { instrument: \'MembraneSynth\', … }.');
  const { instrument, options = {}, note, duration = 0.2, effects = [] } = value as Record<string, PatchValue>;
  if (typeof instrument !== 'string' || !(PATCH_INSTRUMENTS as readonly string[]).includes(instrument)) throw new Error(`instrument must be one of: ${PATCH_INSTRUMENTS.join(', ')}.`);
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error('options must be an object.');
  if (note !== undefined && typeof note !== 'string' && typeof note !== 'number') throw new Error('note must be a note name (\'C3\') or a frequency.');
  if (typeof duration !== 'number' || !(duration > 0) || duration > 10) throw new Error('duration must be seconds, above 0 and up to 10.');
  if (!Array.isArray(effects)) throw new Error('effects must be a list.');
  const chain = effects.map((entry, i) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`effects[${i}] must be an object.`);
    const { effect, ...rest } = entry as Record<string, PatchValue>;
    if (typeof effect !== 'string' || !(PATCH_EFFECTS as readonly string[]).includes(effect)) throw new Error(`effects[${i}].effect must be one of: ${PATCH_EFFECTS.join(', ')}.`);
    return { effect: effect as SoundPatch['effects'][number]['effect'], options: rest };
  });
  return { instrument: instrument as SoundPatch['instrument'], options: options as Record<string, PatchValue>, ...(note !== undefined ? { note } : {}), duration, effects: chain };
}

/** A JavaScript-like literal: objects, arrays, strings, numbers, true/false/null. Nothing is evaluated. */
function readLiteral(text: string): PatchValue {
  let i = 0;
  const line = () => text.slice(0, i).split('\n').length;
  const fail = (message: string): never => { throw new Error(`Line ${line()}: ${message}`); };
  const space = () => {
    for (;;) {
      while (i < text.length && /\s/.test(text[i]!)) i++;
      if (text.startsWith('//', i)) { while (i < text.length && text[i] !== '\n') i++; continue; }
      if (text.startsWith('/*', i)) { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 2; continue; }
      return;
    }
  };
  const value = (): PatchValue => {
    space();
    const c = text[i];
    if (c === '{') {
      i++; const out: Record<string, PatchValue> = {};
      for (;;) {
        space();
        if (text[i] === '}') { i++; return out; }
        let key: string;
        if (text[i] === '"' || text[i] === "'") key = string();
        else { const m = /^[A-Za-z_$][\w$]*/.exec(text.slice(i)); if (!m) fail('expected a key'); key = m![0]; i += key.length; }
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') fail(`"${key}" can't be a key`);
        space(); if (text[i] !== ':') fail(`expected ":" after ${key}`); i++;
        out[key] = value();
        space();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return out; }
        fail('expected "," or "}"');
      }
    }
    if (c === '[') {
      i++; const out: PatchValue[] = [];
      for (;;) {
        space();
        if (text[i] === ']') { i++; return out; }
        out.push(value());
        space();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return out; }
        fail('expected "," or "]"');
      }
    }
    if (c === '"' || c === "'") return string();
    const m = /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(text.slice(i));
    if (m) { i += m[0].length; return Number(m[0]); }
    for (const [word, v] of [['true', true], ['false', false], ['null', null]] as const) if (text.startsWith(word, i)) { i += word.length; return v; }
    return fail(c === undefined ? 'unexpected end' : `unexpected "${c}"`);
  };
  const string = (): string => {
    const quote = text[i++]; let out = '';
    while (i < text.length && text[i] !== quote) { if (text[i] === '\\') i++; out += text[i++] ?? ''; }
    if (text[i] !== quote) fail('unterminated string');
    i++; return out;
  };
  const result = value();
  space();
  if (i < text.length) fail(`unexpected "${text[i]}" after the patch`);
  return result;
}

/** The materials Sound offers, each a patch (an agent may write its own in Sound's `patch`). */
export const SOUND_MATERIALS = ['wood', 'marimba', 'metal', 'bell', 'glass', 'pluck', 'bass', 'pad', 'paper', 'click', 'drum', 'kick', 'snare', 'hihat'] as const;
export type SoundMaterial = (typeof SOUND_MATERIALS)[number];

export const SOUND_PRESETS: Record<SoundMaterial, string> = {
  wood: `{
  instrument: 'MembraneSynth',
  options: { pitchDecay: 0.008, octaves: 2, envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.05 } },
  note: 'G4',
  duration: 0.08,
  effects: [{ effect: 'Filter', frequency: 2400, type: 'lowpass' }],
}`,
  marimba: `{
  instrument: 'FMSynth',
  options: { harmonicity: 4, modulationIndex: 2, oscillator: { type: 'sine' }, envelope: { attack: 0.001, decay: 0.5, sustain: 0, release: 0.3 }, modulationEnvelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.05 } },
  note: 'C5',
  duration: 0.3,
  effects: [],
}`,
  metal: `{
  instrument: 'MetalSynth',
  options: { frequency: 320, harmonicity: 5.1, modulationIndex: 24, resonance: 3200, octaves: 1.2, envelope: { attack: 0.001, decay: 0.35, release: 0.1 } },
  duration: 0.25,
  effects: [],
}`,
  bell: `{
  instrument: 'FMSynth',
  options: { harmonicity: 1.41, modulationIndex: 8, envelope: { attack: 0.001, decay: 2, sustain: 0, release: 1.5 }, modulationEnvelope: { attack: 0.001, decay: 0.8, sustain: 0, release: 0.5 } },
  note: 'A4',
  duration: 1,
  effects: [{ effect: 'Reverb', decay: 2.5, wet: 0.2 }],
}`,
  glass: `{
  instrument: 'FMSynth',
  options: { harmonicity: 3.01, modulationIndex: 14, envelope: { attack: 0.001, decay: 0.6, sustain: 0, release: 0.4 }, modulationEnvelope: { attack: 0.002, decay: 0.2, sustain: 0 } },
  note: 'E6',
  duration: 0.3,
  effects: [{ effect: 'Reverb', decay: 1.8, wet: 0.25 }],
}`,
  pluck: `{
  instrument: 'PluckSynth',
  options: { attackNoise: 1, dampening: 4000, resonance: 0.92 },
  note: 'C4',
  duration: 0.5,
  effects: [],
}`,
  bass: `{
  instrument: 'MonoSynth',
  options: { oscillator: { type: 'sawtooth' }, filter: { Q: 2, type: 'lowpass' }, envelope: { attack: 0.005, decay: 0.3, sustain: 0, release: 0.2 }, filterEnvelope: { attack: 0.001, decay: 0.2, sustain: 0, baseFrequency: 120, octaves: 3 } },
  note: 'C2',
  duration: 0.3,
  effects: [],
}`,
  pad: `{
  instrument: 'AMSynth',
  options: { harmonicity: 2, envelope: { attack: 0.4, decay: 0.8, sustain: 0.6, release: 1.5 } },
  note: 'C4',
  duration: 1.2,
  effects: [{ effect: 'Reverb', decay: 3, wet: 0.35 }],
}`,
  paper: `{
  instrument: 'NoiseSynth',
  options: { noise: { type: 'pink' }, envelope: { attack: 0.001, decay: 0.06, sustain: 0 } },
  duration: 0.06,
  effects: [{ effect: 'Filter', frequency: 3000, type: 'bandpass', Q: 0.8 }],
}`,
  click: `{
  instrument: 'Synth',
  options: { oscillator: { type: 'square' }, envelope: { attack: 0.001, decay: 0.015, sustain: 0, release: 0.01 } },
  note: 'C6',
  duration: 0.02,
  effects: [],
}`,
  drum: `{
  instrument: 'MembraneSynth',
  options: { pitchDecay: 0.05, octaves: 6, envelope: { attack: 0.001, decay: 0.5, sustain: 0, release: 0.2 } },
  note: 'C2',
  duration: 0.4,
  effects: [],
}`,
  kick: `{
  instrument: 'MembraneSynth',
  options: { pitchDecay: 0.02, octaves: 10, envelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.1 } },
  note: 'C1',
  duration: 0.3,
  effects: [],
}`,
  snare: `{
  instrument: 'NoiseSynth',
  options: { noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.15, sustain: 0 } },
  duration: 0.15,
  effects: [{ effect: 'Filter', frequency: 1800, type: 'bandpass', Q: 0.6 }],
}`,
  hihat: `{
  instrument: 'MetalSynth',
  options: { frequency: 200, harmonicity: 5.1, modulationIndex: 32, resonance: 4000, octaves: 1.5, envelope: { attack: 0.001, decay: 0.05, release: 0.01 } },
  duration: 0.05,
  effects: [{ effect: 'Filter', frequency: 7000, type: 'highpass' }],
}`,
};

/** How Sound's Character changes a material: Length (×), Brightness (−1 dull … 1 bright), Reverb and Echo (0–1). */
export interface SoundCharacter { length: number; brightness: number; reverb: number; echo: number }

/** The envelopes in an instrument's options whose times Length stretches. */
const ENVELOPES = ['envelope', 'modulationEnvelope', 'filterEnvelope'];

/**
 * A patch with a Character on top, as patch text (what a note carries, and what the player builds its instruments
 * from): Length stretches the hold and the envelopes' decay and release, Brightness ends it in a low-pass (dull) or
 * lifts its highs (bright), Echo and Reverb add a delay and a room. Values are rounded so a handful of instruments
 * serve a scene even if they vary. Unchanged (and a patch that doesn't read) comes back as it was.
 */
export function withCharacter(text: string, c: SoundCharacter): string {
  const q = (v: number, step: number) => Math.round(v / step) * step;
  const length = Math.max(0.1, q(c.length, 0.05)), brightness = Math.max(-1, Math.min(1, q(c.brightness, 0.05)));
  const reverb = Math.max(0, Math.min(1, q(c.reverb, 0.05))), echo = Math.max(0, Math.min(1, q(c.echo, 0.05)));
  if (length === 1 && brightness === 0 && reverb === 0 && echo === 0) return text;
  let patch: SoundPatch;
  try { patch = parsePatch(text); } catch { return text; }
  const options: Record<string, PatchValue> = { ...patch.options };
  if (length !== 1) {
    for (const name of ENVELOPES) {
      const env = options[name];
      if (!env || typeof env !== 'object' || Array.isArray(env)) continue;
      const out = { ...env };
      for (const key of ['decay', 'release']) if (typeof out[key] === 'number') out[key] = (out[key] as number) * length;
      options[name] = out;
    }
  }
  const effects: Record<string, PatchValue>[] = patch.effects.map((e) => ({ effect: e.effect, ...e.options }));
  if (brightness < 0) effects.push({ effect: 'Filter', type: 'lowpass', frequency: Math.round(20000 * (300 / 20000) ** -brightness) });
  if (brightness > 0) effects.push({ effect: 'EQ3', low: -6 * brightness, mid: 0, high: 12 * brightness });
  if (echo > 0) effects.push({ effect: 'FeedbackDelay', delayTime: 0.25, feedback: 0.25 + 0.35 * echo, wet: 0.6 * echo });
  if (reverb > 0) effects.push({ effect: 'Reverb', decay: 1 + 4 * reverb, wet: 0.7 * reverb });
  return JSON.stringify({ instrument: patch.instrument, options, ...(patch.note !== undefined ? { note: patch.note } : {}), duration: Math.min(10, patch.duration * length), effects });
}
