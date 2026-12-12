import type { Geometry, SoundCue } from './geometry';
import { parsePatch, type SoundPatch } from './tone-patch';

/**
 * Plays the notes Sound leaves in an evaluated scene (Event › Sound), with Tone.js, loaded the first time there is
 * one to play. Each note plays once, when its time comes; a step back in time (a seek, a loop) arms them again.
 * Browsers only let a page make sound after a click or a key on it: before that, notes pass in silence.
 */
export interface ImpactAudio {
  /** Plays the notes of `geo` whose time came since the last call. `time`: the scene's, seconds. */
  update(geo: Geometry, time: number): void;
  /** Muted: notes pass without sounding (and don't pile up for later). */
  muted: boolean;
  /** Master volume, 0–1 (the scene's `volume`): multiplies every note. */
  volume: number;
  /**
   * The browser keeps audio off until a gesture on the page (a click, a tap, a key): true while a note wanted to
   * sound and could not. The first gesture turns it on; a host can meanwhile say so ("click to hear it").
   */
  readonly blocked: boolean;
  /** Arms every note again (a restart). */
  reset(): void;
  dispose(): void;
}

/** Notes older than this when first seen (a jump forward) are skipped, not played late. */
const LATE = 0.25;
/** At most this many notes start in one frame (the strongest). */
const PER_FRAME = 8;
/** Voices per patch: notes of one material overlap up to this many. */
const VOICES = 6;

type Tone = typeof import('tone');
interface Voice { synth: any; panner: any }
interface Instrument { patch: SoundPatch; voices: Voice[]; next: number; base: number; nodes: any[] }

/**
 * The output of the current Tone context (live, or an offline one), once: a compressor and a limiter, so many notes
 * at once (a pile of bodies hitting) get quieter together instead of clipping into a rasp.
 */
const mastered = new WeakSet<object>();
function master(T: any) {
  const out = T.getDestination();
  if (mastered.has(out)) return;
  mastered.add(out);
  out.chain(new T.Compressor({ threshold: -18, ratio: 4, attack: 0.003, release: 0.15 }), new T.Limiter(-1));
}

/** A patch built as Tone.js nodes, in the current Tone context (live, or an offline one): null if it doesn't read. */
function buildInstrument(T: any, text: string): Instrument | null {
  try {
    const patch = parsePatch(text);
    master(T);
    // The effects, in order, to the speakers; each voice goes through its own panner into the first.
    const effects = patch.effects.map((e) => new T[e.effect](e.options));
    const chain = [...effects, T.getDestination()];
    for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]);
    const voices: Voice[] = Array.from({ length: VOICES }, () => {
      const panner = new T.Panner(0), synth = new T[patch.instrument](patch.options);
      synth.connect(panner);
      panner.connect(chain[0]);
      return { synth, panner };
    });
    const base = patch.note === undefined ? (typeof patch.options.frequency === 'number' ? patch.options.frequency : 200) : T.Frequency(patch.note).toFrequency();
    return { patch, voices, next: 0, base, nodes: [...effects, ...voices.flatMap((v) => [v.synth, v.panner])] };
  } catch {
    return null;
  }
}

/** One note on the next voice of `made`, at `time` (Tone's clock): pitch from the element's size, level from the hit. */
function strike(made: Instrument, cue: SoundCue, time: number, master: number) {
  const voice = made.voices[made.next]!;
  made.next = (made.next + 1) % made.voices.length;
  voice.panner.pan.setValueAtTime(Math.max(-1, Math.min(1, cue.x * cue.pan)), time);
  // Larger elements sound lower: an octave down per doubling of size from 100 px, scaled by Size pitch.
  const semitones = cue.pitch - cue.sizePitch * 12 * Math.log2(Math.max(4, cue.size) / 100);
  const frequency = made.base * 2 ** (semitones / 12);
  const velocity = Math.max(0, Math.min(1, master * cue.volume * (0.25 + 0.75 * cue.strength)));
  const length = made.patch.duration;
  try {
    if (made.patch.instrument === 'NoiseSynth') voice.synth.triggerAttackRelease(length, time, velocity);
    else if (made.patch.instrument === 'MetalSynth') { voice.synth.frequency.setValueAtTime(frequency, time); voice.synth.triggerAttackRelease(length, time, velocity); }
    else voice.synth.triggerAttackRelease(frequency, length, time, velocity);
  } catch { /* a voice still busy: skip this note */ }
}

/**
 * The notes of a clip as audio (the MP4 export): each cue once, at its own time, rendered offline by Tone.js with
 * the same instruments as live. `duration`: seconds; `volume`: the scene's master volume. Null when there's none.
 */
export async function renderImpactAudio(cues: SoundCue[], duration: number, volume = 1, sampleRate = 48000): Promise<AudioBuffer | null> {
  const once = new Map<string, SoundCue>();
  for (const cue of cues) if (!once.has(cue.key) && cue.at >= 0 && cue.at < duration) once.set(cue.key, cue);
  if (!once.size || !(duration > 0)) return null;
  const T = await import('tone') as any;
  const rendered = await T.Offline(() => {
    const instruments = new Map<string, Instrument | null>();
    for (const cue of [...once.values()].sort((a, b) => a.at - b.at)) {
      if (!instruments.has(cue.patch)) instruments.set(cue.patch, buildInstrument(T, cue.patch));
      const made = instruments.get(cue.patch);
      if (made) strike(made, cue, cue.at, volume);
    }
  }, duration, 2, sampleRate);
  return rendered.get() as AudioBuffer;
}

export function createImpactAudio(): ImpactAudio {
  let tone: Tone | null = null;
  let loading: Promise<void> | null = null;
  let blocked = false;
  let listening = false;
  const played = new Set<string>();
  const instruments = new Map<string, Instrument | null>();
  let last = -Infinity;

  // A context with room to spare ('balanced'): with the smallest buffers ('interactive', the default) a phone busy
  // drawing and simulating runs short of audio now and then, and the notes crackle.
  const load = () => loading ??= import('tone').then((module) => {
    try { (module as any).setContext(new (module as any).Context({ latencyHint: 'balanced' })); } catch { /* keep its own */ }
    tone = module;
  }).catch(() => { loading = null; });
  const instrument = (text: string): Instrument | null => {
    if (!instruments.has(text)) instruments.set(text, buildInstrument(tone, text));
    return instruments.get(text)!;
  };
  const play = (cue: SoundCue) => {
    const made = instrument(cue.patch);
    if (made && tone) strike(made, cue, (tone as any).now(), audio.volume);
  };

  const running = () => (tone as any)?.getContext?.().state === 'running';
  // Audio starts only from a gesture (hovering is not one), and only inside it: every gesture tries until it runs.
  // (A start outside one, on a phone, is left pending: waiting for it would ignore the gestures after it.)
  const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const;
  const unlock = () => {
    if (!tone) return;
    void (tone as any).start().then(() => {
      if (!running()) return;
      blocked = false;
      stopListening();
    }).catch(() => {});
  };
  // The page already had a gesture (the editor's Play button, a click): the browser lets it start now.
  const activated = () => typeof navigator !== 'undefined' && (navigator as any).userActivation?.hasBeenActive === true;
  const stopListening = () => {
    if (!listening) return;
    listening = false;
    for (const type of GESTURES) removeEventListener(type, unlock, true);
  };
  const listen = () => {
    if (listening || typeof addEventListener !== 'function') return;
    listening = true;
    for (const type of GESTURES) addEventListener(type, unlock, true);
  };

  // In a browser, ready from the start: Tone.js loading and the first gesture heard, even before any note (a
  // tap that comes first would otherwise go by, and a phone only lets audio start inside one).
  if (typeof window !== 'undefined') { void load(); listen(); }

  const audio: ImpactAudio = {
    muted: false,
    get blocked() { return blocked; },
    volume: 1,
    update(geo, time) {
      if (time < last - 1e-6) played.clear();
      last = time;
      const cues = geo.shapes.flatMap((s) => s.sounds ?? []);
      if (!cues.length) return;
      const due: SoundCue[] = [];
      for (const cue of cues) {
        if (played.has(cue.key) || cue.at > time + 1e-6) continue;
        // Too late (a jump forward) or muted: it passes without sounding.
        if (audio.muted || time - cue.at > LATE) { played.add(cue.key); continue; }
        due.push(cue);
      }
      if (!due.length) return;
      // The first notes wait (up to LATE) while Tone.js loads.
      if (!tone) { void load(); return; }
      for (const cue of due) played.add(cue.key);
      // Still locked: these notes pass in silence (no start() per note: the browser refuses and warns each time).
      // A page that already had a gesture (the editor's Play button, a click) may start now; else the next one does.
      if (!running()) {
        if (activated()) unlock();
        if (!running()) { blocked = true; listen(); }
        return;
      }
      due.sort((a, b) => b.strength - a.strength).slice(0, PER_FRAME).forEach(play);
    },
    reset() { played.clear(); last = -Infinity; },
    dispose() {
      stopListening();
      for (const made of instruments.values()) for (const node of made?.nodes ?? []) node.dispose?.();
      instruments.clear();
    },
  };
  return audio;
}
