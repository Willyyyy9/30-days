import { BIOME } from './biomes';
import { Biomes } from './biomes';
import { Climate } from './climate';
import { Hydrology, riverThreshold } from './hydrology';
import { Namer } from './language';
import { Names, NamedFeature } from './naming';
import { Rng } from './rng';
import { Heightmap } from './terrain';

export type SettlementRank = 'city' | 'town' | 'village';

export interface Settlement {
  id: number;
  name: string;
  rank: SettlementRank;
  x: number;
  y: number;
  population: number;
  port: boolean;
  onRiver: boolean;
  /** Short human reason for the site, e.g. "river mouth". */
  site: string;
  /** Culture id (-1 when outside any culture), set by the cultures pass. */
  culture: number;
  /** Nation id (-1 when unclaimed), set by the nations pass. */
  nation: number;
  /** True for a realm's capital. */
  capital: boolean;
  /** Year the place was founded, when it rose during the chronicle. */
  founded?: number;
  /** Year the place was ruined, if it was. */
  ruined?: number;
}

/** How hospitable each biome is to farming and settlement (0..1). */
const FERTILITY: Record<number, number> = {
  [BIOME['glacier']]: 0,
  [BIOME['tundra']]: 0.08,
  [BIOME['cold-steppe']]: 0.25,
  [BIOME['boreal']]: 0.35,
  [BIOME['desert']]: 0.06,
  [BIOME['grassland']]: 0.9,
  [BIOME['shrubland']]: 0.55,
  [BIOME['temperate-forest']]: 0.8,
  [BIOME['temperate-rainforest']]: 0.6,
  [BIOME['savanna']]: 0.6,
  [BIOME['tropical-seasonal']]: 0.7,
  [BIOME['rainforest']]: 0.4,
  [BIOME['alpine']]: 0.03,
};

const SPACING: Record<SettlementRank, number> = { city: 30, town: 15, village: 8 };
const QUOTA: Record<SettlementRank, number> = { city: 8, town: 22, village: 60 };

/** Habitability score per cell; 0 for water and uninhabitable ground. */
export function habitability(
  map: Heightmap,
  climate: Climate,
  biomes: Biomes,
  hydro: Hydrology,
): Float32Array {
  const { width, height, data, seaLevel } = map;
  const n = data.length;
  const score = new Float32Array(n);
  const thr = riverThreshold(map);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (data[i] <= seaLevel || hydro.lake[i]) continue;
      const fert = FERTILITY[biomes.map[i]] ?? 0;
      if (fert <= 0) continue;
      const slope =
        Math.abs(data[i + 1] - data[i - 1]) + Math.abs(data[i + width] - data[i - width]);
      const flat = Math.max(0, 1 - slope * 40);
      const alt = (data[i] - seaLevel) / (1 - seaLevel);
      const t = climate.temperature[i];
      const comfort = Math.max(0, 1 - Math.abs(t - 15) / 22);

      let water = 0;
      let coast = false;
      let lakeShore = false;
      for (let k = -1; k <= 1; k++) {
        for (let l = -1; l <= 1; l++) {
          const j = i + k * width + l;
          if (data[j] <= seaLevel) coast = true;
          else if (hydro.lake[j]) lakeShore = true;
        }
      }
      if (hydro.flow[i] >= thr) water += 0.45 + 0.12 * Math.log2(hydro.flow[i] / thr + 1);
      if (coast) water += 0.35;
      if (lakeShore) water += 0.3;
      // River mouths: the best harbours of all.
      if (coast && hydro.flow[i] >= thr) water += 0.4;

      score[i] = fert * (0.35 + 0.65 * flat) * (0.3 + 0.7 * comfort) * (1 - alt * 0.8) * (0.4 + water);
    }
  }
  return score;
}

/**
 * Places cities, then towns, then villages on the best remaining sites, each rank
 * keeping its own minimum distance from every settlement already placed.
 */
export function generateSettlements(
  rng: Rng,
  map: Heightmap,
  climate: Climate,
  biomes: Biomes,
  hydro: Hydrology,
  names: Names,
): Settlement[] {
  const { width, data, seaLevel } = map;
  const score = habitability(map, climate, biomes, hydro);
  // A little seeded jitter so ties and near-ties resolve differently per world.
  const jitter = rng.fork('jitter');
  const candidates: number[] = [];
  for (let i = 0; i < score.length; i++) {
    if (score[i] > 0.02) {
      score[i] *= 0.9 + jitter.next() * 0.2;
      candidates.push(i);
    }
  }
  candidates.sort((a, b) => score[b] - score[a]);
  const best = candidates.length ? score[candidates[0]] : 1;

  const namer = new Namer(rng.fork('names'), names.language);
  namer.reserve(names.features.map((f) => f.name));
  namer.reserve([names.worldName]);
  const popRng = rng.fork('population');
  const thr = riverThreshold(map);
  const out: Settlement[] = [];

  for (const rank of ['city', 'town', 'village'] as SettlementRank[]) {
    const spacing = SPACING[rank];
    let placed = 0;
    for (const i of candidates) {
      if (placed >= QUOTA[rank]) break;
      const x = (i % width) + 0.5;
      const y = Math.floor(i / width) + 0.5;
      const tooClose = out.some(
        (s) => Math.hypot(s.x - x, s.y - y) < Math.max(spacing, SPACING[s.rank] * 0.6),
      );
      if (tooClose) continue;
      const q = score[i] / best;
      if (rank === 'city' && q < 0.35) break;
      if (rank === 'town' && q < 0.15) break;

      let port = false;
      for (const j of [i - 1, i + 1, i - width, i + width]) if (data[j] <= seaLevel) port = true;
      const onRiver = hydro.flow[i] >= thr;
      const base = rank === 'city' ? 40000 : rank === 'town' ? 6000 : 500;
      const population = Math.round((base * (0.6 + q) * (0.7 + popRng.next() * 0.8)) / 10) * 10;
      out.push({
        id: out.length,
        name: namer.name(),
        rank,
        x,
        y,
        population,
        port,
        onRiver,
        culture: -1,
        nation: -1,
        capital: false,
        site: port && onRiver ? 'river mouth' : port ? 'harbour' : onRiver ? 'river crossing' : 'inland',
      });
      placed++;
    }
  }

  // The most populous city is the capital of the realm (until nations arrive on Day 10).
  out.sort((a, b) => b.population - a.population);
  out.forEach((s, k) => (s.id = k));
  return out;
}

/** Label features for cities and towns (villages stay unlabelled to keep the map clean). */
export function settlementLabels(settlements: Settlement[]): NamedFeature[] {
  return settlements
    .filter((s) => s.rank !== 'village' && s.ruined === undefined)
    .map((s) => ({ kind: s.rank as 'city' | 'town', name: s.name, x: s.x, y: s.y, size: s.population }));
}
