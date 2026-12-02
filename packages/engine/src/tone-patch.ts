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

/** The materials Sound offers; each is a patch, and Custom starts from one of them. */
export const SOUND_PRESETS: Record<'wood' | 'metal' | 'paper' | 'glass' | 'drum', string> = {
  wood: `{
  instrument: 'MembraneSynth',
  options: { pitchDecay: 0.008, octaves: 2, envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.05 } },
  note: 'G4',
  duration: 0.08,
  effects: [{ effect: 'Filter', frequency: 2400, type: 'lowpass' }],
}`,
  metal: `{
  instrument: 'MetalSynth',
  options: { frequency: 320, harmonicity: 5.1, modulationIndex: 24, resonance: 3200, octaves: 1.2, envelope: { attack: 0.001, decay: 0.35, release: 0.1 } },
  duration: 0.25,
  effects: [],
}`,
  paper: `{
  instrument: 'NoiseSynth',
  options: { noise: { type: 'pink' }, envelope: { attack: 0.001, decay: 0.06, sustain: 0 } },
  duration: 0.06,
  effects: [{ effect: 'Filter', frequency: 3000, type: 'bandpass', Q: 0.8 }],
}`,
  glass: `{
  instrument: 'FMSynth',
  options: { harmonicity: 3.01, modulationIndex: 14, envelope: { attack: 0.001, decay: 0.6, sustain: 0, release: 0.4 }, modulationEnvelope: { attack: 0.002, decay: 0.2, sustain: 0 } },
  note: 'E6',
  duration: 0.3,
  effects: [{ effect: 'Reverb', decay: 1.8, wet: 0.25 }],
}`,
  drum: `{
  instrument: 'MembraneSynth',
  options: { pitchDecay: 0.05, octaves: 6, envelope: { attack: 0.001, decay: 0.5, sustain: 0, release: 0.2 } },
  note: 'C2',
  duration: 0.4,
  effects: [],
}`,
};
