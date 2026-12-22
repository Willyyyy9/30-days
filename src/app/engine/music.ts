import { Rng, hashString } from './rng';
import { World } from './world';

/** Semitone steps of the modes a world can sing in. */
export const MODES: Record<string, number[]> = {
  lydian: [0, 2, 4, 6, 7, 9, 11],
  ionian: [0, 2, 4, 5, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  'double harmonic': [0, 1, 4, 5, 7, 8, 11],
  pentatonic: [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10],
};

/** A note of the melody: scale degree (can exceed the scale, wrapping octaves) and length in beats. */
export interface Note {
  degree: number;
  beats: number;
  /** 0..1 loudness accent. */
  accent: number;
}

export interface Score {
  /** MIDI number of the tonic. */
  root: number;
  mode: string;
  steps: number[];
  /** Beats per minute. */
  tempo: number;
  /** Chance a beat carries a melody note (rain makes busy music). */
  density: number;
  /** The tongue's motif: a phrase built from the sounds of the world's name. */
  motif: Note[];
  /** Chord roots (scale degrees) for the drone, one per bar. */
  progression: number[];
  /** Human description for the UI. */
  description: string;
}

const VOWEL_DEGREE: Record<string, number> = { a: 0, e: 2, i: 4, o: -1, u: -3, y: 5, ä: 1, ö: 3 };

/**
 * Composes a world's music from its climate and tongue: warmth picks the mode,
 * rain the tempo and density, the seed the key, and the vowels of the world's
 * name the shape of its motif. Deterministic per world.
 */
export function composeScore(w: World): Score {
  const r = new Rng(`music:${w.seed}`);
  const t = w.climateStats.meanLandTemp;
  const wet = w.climateStats.meanLandMoisture;
  const desert = w.biomes.shares[0]?.biome.key === 'desert';

  let mode: string;
  if (desert) mode = r.pick(['double harmonic', 'phrygian']);
  else if (t > 22) mode = r.pick(['lydian', 'mixolydian', 'pentatonic']);
  else if (t > 12) mode = r.pick(['ionian', 'mixolydian', 'dorian']);
  else if (t > 3) mode = r.pick(['dorian', 'aeolian', 'minor pentatonic']);
  else mode = r.pick(['aeolian', 'phrygian', 'minor pentatonic']);
  const steps = MODES[mode];

  const root = 45 + (hashString(w.seed) % 12); // A2 … G#3
  const tempo = Math.round(54 + wet * 40 + r.next() * 8);
  const density = Math.min(0.85, 0.3 + wet * 0.55);

  // Motif: each vowel of the world's name becomes a note; consonant clusters lengthen it.
  const name = w.name.toLowerCase();
  const motif: Note[] = [];
  let pending = 1;
  for (const ch of name) {
    const deg = VOWEL_DEGREE[ch];
    if (deg === undefined) {
      if (/[a-z]/.test(ch)) pending = Math.min(3, pending + 0.5);
      continue;
    }
    motif.push({ degree: deg + 4, beats: pending >= 2 ? 2 : 1, accent: motif.length === 0 ? 1 : 0.6 });
    pending = 1;
  }
  if (motif.length < 3) motif.push({ degree: 4, beats: 1, accent: 0.6 }, { degree: 2, beats: 2, accent: 0.5 });
  motif[motif.length - 1].beats = Math.max(2, motif[motif.length - 1].beats);

  const progressions = [
    [0, 3, 4, 0],
    [0, 5, 3, 4],
    [0, 4, 5, 3],
    [0, 0, 3, 4],
    [0, 6, 5, 4],
  ];
  const progression = r.pick(progressions).map((d) => d % steps.length);

  const keyNames = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const description = `${keyNames[root % 12]} ${mode}, ${tempo} beats a minute`;
  return { root, mode, steps, tempo, density, motif, progression, description };
}

/** MIDI note of a scale degree (degrees beyond the scale climb octaves). */
export function degreeToMidi(s: Score, degree: number, octave = 0): number {
  const n = s.steps.length;
  const oct = Math.floor(degree / n);
  const idx = ((degree % n) + n) % n;
  return s.root + 12 * (oct + octave) + s.steps[idx];
}

export function midiToHz(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

/**
 * The endless melody: the motif, then variations on it (transposed to the
 * current chord, reversed, ornamented, or resting), bar after bar.
 */
export function* melody(s: Score, rng: Rng): Generator<Note & { bar: number }> {
  let bar = 0;
  for (;;) {
    const chord = s.progression[bar % s.progression.length];
    const variant = bar % 4 === 0 ? 0 : Math.floor(rng.next() * 4);
    let notes = s.motif.map((n) => ({ ...n }));
    if (variant === 1) notes = notes.map((n) => ({ ...n, degree: n.degree + chord }));
    else if (variant === 2) notes = [...notes].reverse().map((n) => ({ ...n, degree: n.degree + chord }));
    else if (variant === 3) {
      notes = notes.flatMap((n) => (rng.next() < 0.4 ? [{ ...n, beats: n.beats / 2 }, { ...n, degree: n.degree + 1, beats: n.beats / 2, accent: 0.4 }] : [n]));
    }
    for (const n of notes) {
      const rest = rng.next() > s.density + 0.15;
      yield { ...n, accent: rest ? 0 : n.accent, bar };
    }
    // A breath between phrases.
    yield { degree: 0, beats: 2, accent: 0, bar };
    bar++;
  }
}
