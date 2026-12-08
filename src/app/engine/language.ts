import { Rng } from './rng';

/**
 * A tiny constructed-language generator. Each world gets its own phonology
 * (consonant & vowel inventory, syllable shapes, preferred endings) and a small
 * lexicon of morphemes ("river", "mountain", "lake"…), so every name in a world
 * sounds like it comes from the same tongue.
 */

const CONSONANT_SETS: readonly string[][] = [
  ['p', 't', 'k', 'm', 'n', 'l', 's', 'r', 'h'],
  ['b', 'd', 'g', 'm', 'n', 'r', 'v', 'z', 'l', 'th'],
  ['k', 't', 'q', 'kh', 'sh', 'n', 'm', 'r', 'y'],
  ['f', 'v', 'th', 'dh', 'l', 'r', 'n', 'w', 's', 'g'],
  ['t', 'd', 'k', 'g', 'n', 'ng', 'm', 's', 'l', 'w', 'y'],
  ['ch', 'j', 'sh', 'zh', 'm', 'n', 'l', 'r', 'k', 't'],
  ['p', 'b', 't', 'd', 'k', 'g', 'r', 'l', 'n', 'm', 's', 'v'],
];
const VOWEL_SETS: readonly string[][] = [
  ['a', 'e', 'i', 'o', 'u'],
  ['a', 'i', 'u'],
  ['a', 'e', 'o', 'ae', 'ei'],
  ['a', 'e', 'i', 'o', 'u', 'y'],
  ['a', 'o', 'u', 'au', 'ia'],
  ['e', 'i', 'o', 'ea', 'ou'],
];
const CODA_SETS: readonly string[][] = [
  ['n', 'r', 'l', 's'],
  ['n', 'm', 'ng'],
  ['th', 'n', 'r', 'sk'],
  ['k', 't', 'n'],
  ['l', 'r', 'n', 's', 'th', 'nd'],
];
const SHAPES: readonly string[][] = [
  ['CV', 'CVC', 'CV', 'V'],
  ['CV', 'CV', 'CVC'],
  ['CVC', 'CV', 'VC'],
  ['CV', 'V', 'CVV'],
  ['CVC', 'CVC', 'CV'],
];

export type Morpheme =
  | 'land'
  | 'sea'
  | 'river'
  | 'lake'
  | 'mountain'
  | 'island'
  | 'bay'
  | 'great'
  | 'old'
  | 'north'
  | 'south'
  | 'white'
  | 'red'
  | 'deep';

const MORPHEMES: readonly Morpheme[] = [
  'land', 'sea', 'river', 'lake', 'mountain', 'island', 'bay',
  'great', 'old', 'north', 'south', 'white', 'red', 'deep',
];

export interface Language {
  consonants: string[];
  vowels: string[];
  codas: string[];
  shapes: string[];
  /** Preferred word endings that give the tongue its flavour. */
  endings: string[];
  /** Joiner between compound parts (often empty, sometimes an apostrophe or hyphen). */
  joiner: string;
  /** Whether descriptors precede (true) or follow the noun. */
  modifierFirst: boolean;
  lexicon: Record<Morpheme, string>;
  /** Short display name of the language itself, e.g. "Varethi". */
  name: string;
}

export function generateLanguage(rng: Rng): Language {
  const consonants = shuffleTake(rng, rng.pick(CONSONANT_SETS), rng.int(6, 9));
  const vowels = rng.pick(VOWEL_SETS).slice();
  const codas = rng.pick(CODA_SETS).slice();
  const shapes = rng.pick(SHAPES).slice();
  const lang: Language = {
    consonants,
    vowels,
    codas,
    shapes,
    endings: [],
    joiner: rng.chance(0.15) ? "'" : rng.chance(0.1) ? '-' : '',
    modifierFirst: rng.chance(0.5),
    lexicon: {} as Record<Morpheme, string>,
    name: '',
  };
  lang.endings = Array.from({ length: 3 }, () => syllable(rng, lang, true));
  const used = new Set<string>();
  for (const m of MORPHEMES) {
    let w = '';
    for (let tries = 0; tries < 20; tries++) {
      w = word(rng, lang, 1, 1);
      if (!used.has(w) && w.length >= 2) break;
    }
    used.add(w);
    lang.lexicon[m] = w;
  }
  lang.name = capitalise(word(rng, lang, 1, 2) + rng.pick(['i', 'an', 'ese', 'ic', 'ish', 'ar']));
  return lang;
}

function syllable(rng: Rng, lang: Language, final = false): string {
  const shape = rng.pick(lang.shapes);
  let s = '';
  for (const ch of shape) {
    if (ch === 'C') s += rng.pick(lang.consonants);
    else if (ch === 'V') s += rng.pick(lang.vowels);
  }
  if (final && rng.chance(0.35)) s += rng.pick(lang.codas);
  return s;
}

/** A raw word of `min..max` syllables plus sometimes a characteristic ending. */
export function word(rng: Rng, lang: Language, min = 1, max = 3): string {
  const n = rng.int(min, max);
  let w = '';
  for (let i = 0; i < n; i++) w += syllable(rng, lang, i === n - 1);
  if (lang.endings.length && rng.chance(0.3)) w += rng.pick(lang.endings);
  return tidy(w);
}

/** Collapse awkward clusters so names stay pronounceable. */
function tidy(w: string): string {
  return w
    .replace(/(.)\1\1+/g, '$1$1')
    // Break up harsh clusters of 3+ consonant letters (digraphs like "sh" count as two).
    .replace(/([^aeiouy\s'-]{2})([^aeiouy\s'-]+)/g, '$1e$2')
    .replace(/([aeiouy]{3,})/g, (m) => m.slice(0, 2))
    .replace(/^(.{14}).*$/, '$1');
}

export function capitalise(s: string): string {
  return s
    .split(/([ '-])/)
    .map((p) => (p.length > 1 || /[a-z]/.test(p) ? p.charAt(0).toUpperCase() + p.slice(1) : p))
    .join('');
}

/**
 * Builds a place name: a fresh root, optionally compounded with a morpheme
 * ("river", "mountain"…) and occasionally a descriptor ("great", "white").
 */
export function placeName(rng: Rng, lang: Language, kind?: Morpheme): string {
  let root = word(rng, lang, 1, 2);
  if (kind && rng.chance(0.65)) {
    const suffix = lang.lexicon[kind];
    root = rng.chance(0.75) ? root + lang.joiner + suffix : suffix + lang.joiner + root;
  }
  if (rng.chance(0.15)) {
    const desc = lang.lexicon[rng.pick(['great', 'old', 'white', 'red', 'deep'] as Morpheme[])];
    return capitalise(lang.modifierFirst ? `${desc} ${root}` : `${root} ${desc}`);
  }
  return capitalise(root);
}

/** Generates `count` distinct names of a kind. */
export class Namer {
  private readonly used = new Set<string>();
  constructor(
    private readonly rng: Rng,
    readonly lang: Language,
  ) {}

  /** Marks names as taken (e.g. names already used by another namer). */
  reserve(names: Iterable<string>): void {
    for (const n of names) this.used.add(n);
  }

  name(kind?: Morpheme): string {
    let n = '';
    for (let tries = 0; tries < 30; tries++) {
      n = placeName(this.rng, this.lang, kind);
      if (!this.used.has(n) && n.replace(/[^a-z]/gi, '').length >= 4 && n.length <= 22) break;
    }
    this.used.add(n);
    return n;
  }
}

function shuffleTake<T>(rng: Rng, items: readonly T[], k: number): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, Math.min(k, a.length));
}
