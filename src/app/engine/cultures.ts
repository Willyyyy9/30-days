import { BIOME, Biomes } from './biomes';
import { Hydrology, MinHeap } from './hydrology';
import { Language, Morpheme, capitalise } from './language';
import { Rng } from './rng';
import { landCost } from './roads';
import { Settlement } from './settlements';
import { Heightmap } from './terrain';

/** A regular sound change applied to every word of a dialect. */
export interface SoundShift {
  from: RegExp;
  to: string;
  label: string;
}

const SHIFT_POOL: readonly SoundShift[] = [
  { from: /k(?=[ei])/g, to: 'ch', label: 'k → ch before e, i' },
  { from: /t(?=[iy])/g, to: 's', label: 't → s before i' },
  { from: /s(?!h)/g, to: 'sh', label: 's → sh' },
  { from: /th/g, to: 't', label: 'th → t' },
  { from: /(?<!t)h/g, to: '', label: 'h is lost' },
  { from: /a(?![aeiou])/g, to: 'o', label: 'a → o' },
  { from: /o(?![aeiou])/g, to: 'u', label: 'o → u' },
  { from: /e(?![aeiou])/g, to: 'ei', label: 'e → ei' },
  { from: /i(?![aeiou])/g, to: 'y', label: 'i → y' },
  { from: /u/g, to: 'ou', label: 'u → ou' },
  { from: /([aeiou])[aeiou]+$/g, to: '$1', label: 'final vowels simplify' },
  { from: /(?<=[aeiou])([pk])(?=[aeiou])/g, to: '$1$1', label: 'medial stops double' },
  { from: /(?<=[aeiou])p(?=[aeiou])/g, to: 'v', label: 'p → v between vowels' },
  { from: /(?<=[aeiou])t(?=[aeiou])/g, to: 'd', label: 't → d between vowels' },
  { from: /(?<=[aeiou])k(?=[aeiou])/g, to: 'g', label: 'k → g between vowels' },
  { from: /^([^aeiou])/g, to: 'a$1', label: 'prothetic a-' },
  { from: /r/g, to: 'l', label: 'r → l' },
  { from: /l(?=[^aeiou]|$)/g, to: 'u', label: 'final l vocalises' },
  { from: /n$/g, to: 'nd', label: 'final n → nd' },
  { from: /([^aeiou])$/g, to: '$1a', label: 'final -a added' },
];

export interface Culture {
  id: number;
  name: string;
  /** Name of the people's tongue, e.g. "Old Varethi" or "Kesh". */
  tongue: string;
  shifts: SoundShift[];
  lexicon: Record<Morpheme, string>;
  /** Settlement index of the hearth (origin city). */
  hearth: number;
  way: string;
  color: readonly [number, number, number];
  /** Fraction of land the culture occupies. */
  share: number;
  settlements: number;
  population: number;
}

export interface Cultures {
  list: Culture[];
  /** Culture id per cell, -1 for sea / unsettled. */
  map: Int16Array;
}

export const CULTURE_COLORS: readonly (readonly [number, number, number])[] = [
  [186, 92, 72],
  [88, 128, 168],
  [196, 160, 72],
  [110, 150, 96],
  [148, 100, 150],
  [92, 160, 150],
  [200, 120, 150],
  [140, 120, 90],
];

export function applyShifts(word: string, shifts: SoundShift[]): string {
  let out = word.toLowerCase();
  for (const s of shifts) out = out.replace(s.from, s.to);
  out = out.replace(/(.)\1\1+/g, '$1$1').replace(/([aeiouy]{3,})/g, (m) => m.slice(0, 2));
  return out.length >= 2 ? out : word.toLowerCase();
}

/** Applies a dialect's sound changes to a (possibly multi-word) proper name. */
export function shiftName(name: string, shifts: SoundShift[]): string {
  return capitalise(
    name
      .split(/([ '-])/)
      .map((p) => (/^[ '-]$/.test(p) ? p : applyShifts(p, shifts)))
      .join(''),
  );
}

function wayOfLife(s: Settlement, biome: number, alt: number): string {
  if (alt > 0.35) return 'highland folk';
  if (s.port) return 'seafarers';
  if (biome === BIOME['desert']) return 'desert nomads';
  if (biome === BIOME['grassland'] || biome === BIOME['savanna'] || biome === BIOME['cold-steppe'])
    return 'herders';
  if (biome === BIOME['boreal'] || biome === BIOME['rainforest'] || biome === BIOME['temperate-rainforest'])
    return 'forest people';
  if (s.onRiver) return 'river farmers';
  return 'farmers';
}

/**
 * Peoples of the world. Hearths are the biggest cities, chosen far apart; each culture
 * then spreads outward over land (multi-source Dijkstra on travel cost, scaled by a
 * per-culture vigour), crossing narrow seas at a high price. Every culture speaks a
 * dialect of the world tongue made by applying a few regular sound shifts, and its
 * settlements are renamed in that dialect.
 */
export function generateCultures(
  rng: Rng,
  map: Heightmap,
  biomes: Biomes,
  hydro: Hydrology,
  settlements: Settlement[],
  language: Language,
): Cultures {
  const { width, height, data, seaLevel } = map;
  const n = data.length;
  const cellOf = (s: Settlement): number => Math.floor(s.y) * width + Math.floor(s.x);

  // Pick hearths: largest places first, at least 70 cells apart.
  const target = rng.int(3, 6);
  const hearths: Settlement[] = [];
  for (const s of settlements) {
    if (s.rank === 'village') continue;
    if (hearths.every((h) => Math.hypot(h.x - s.x, h.y - s.y) > 70)) hearths.push(s);
    if (hearths.length >= target) break;
  }

  const base = landCost(map, biomes, hydro);
  const cost = (i: number): number => {
    if (data[i] <= seaLevel || hydro.lake[i]) return 14; // seafaring is slow but possible
    return base[i] === Infinity ? 14 : base[i];
  };

  const list: Culture[] = hearths.map((h, id) => {
    const crng = rng.fork(`culture:${id}`);
    const shifts: SoundShift[] = [];
    const k = crng.int(2, 4);
    while (shifts.length < k) {
      const s = crng.pick(SHIFT_POOL);
      if (!shifts.includes(s)) shifts.push(s);
    }
    const lexicon = Object.fromEntries(
      Object.entries(language.lexicon).map(([m, w]) => [m, applyShifts(w, shifts)]),
    ) as Record<Morpheme, string>;
    const root = applyShifts(h.name, shifts).split(/[ '-]/)[0];
    const people = capitalise(root.slice(0, 7) + crng.pick(['i', 'an', 'ar', 'en', 'ish', 'ese']));
    const i = cellOf(h);
    return {
      id,
      name: people,
      tongue: people,
      shifts,
      lexicon,
      hearth: h.id,
      way: wayOfLife(h, biomes.map[i], (data[i] - seaLevel) / (1 - seaLevel)),
      color: CULTURE_COLORS[id % CULTURE_COLORS.length],
      share: 0,
      settlements: 0,
      population: 0,
    };
  });
  const vigour = list.map((_, id) => rng.fork(`vigour:${id}`).range(0.75, 1.3));

  const owner = new Int16Array(n).fill(-1);
  // Float64 so stored distances equal computed ones; `done` finalises popped cells.
  const dist = new Float64Array(n).fill(Infinity);
  const done = new Uint8Array(n);
  const heap = new MinHeap();
  hearths.forEach((h, id) => {
    const c = cellOf(h);
    dist[c] = 0;
    owner[c] = id;
    heap.push(c, 0);
  });
  while (heap.size) {
    const c = heap.pop();
    if (done[c]) continue;
    done[c] = 1;
    const cx = c % width;
    const cy = (c - cx) / width;
    const o = owner[c];
    for (let k = 0; k < 4; k++) {
      const x = cx + (k === 0 ? 1 : k === 1 ? -1 : 0);
      const y = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const j = y * width + x;
      if (done[j]) continue;
      const nd = dist[c] + cost(j) / vigour[o];
      if (nd < dist[j]) {
        dist[j] = nd;
        owner[j] = o;
        heap.push(j, nd);
      }
    }
  }

  // Only land carries a culture; very remote land stays unsettled.
  const map2 = new Int16Array(n).fill(-1);
  let land = 0;
  const counts = new Array<number>(list.length).fill(0);
  for (let i = 0; i < n; i++) {
    if (data[i] <= seaLevel || hydro.lake[i]) continue;
    land++;
    if (owner[i] >= 0 && dist[i] < 1400) {
      map2[i] = owner[i];
      counts[owner[i]]++;
    }
  }
  list.forEach((c) => (c.share = counts[c.id] / (land || 1)));

  // Rename settlements in their local dialect, keeping names unique.
  const used = new Set<string>();
  for (const s of settlements) {
    const c = map2[cellOf(s)];
    s.culture = c;
    if (c >= 0) {
      let nm = shiftName(s.name, list[c].shifts);
      if (used.has(nm)) nm = s.name;
      s.name = nm;
      list[c].settlements++;
      list[c].population += s.population;
    }
    used.add(s.name);
  }

  return { list, map: map2 };
}
