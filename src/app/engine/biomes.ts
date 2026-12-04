import { Climate } from './climate';
import { Heightmap } from './terrain';

export interface BiomeDef {
  id: number;
  key: string;
  name: string;
  /** Antique-atlas colour, RGB. */
  color: readonly [number, number, number];
}

/** Biome 0 is always open sea; everything else is land. */
export const BIOMES: readonly BiomeDef[] = [
  { id: 0, key: 'ocean', name: 'Open sea', color: [52, 92, 124] },
  { id: 1, key: 'glacier', name: 'Glacier & ice field', color: [236, 240, 240] },
  { id: 2, key: 'tundra', name: 'Tundra', color: [186, 184, 160] },
  { id: 3, key: 'cold-steppe', name: 'Cold steppe', color: [198, 186, 140] },
  { id: 4, key: 'boreal', name: 'Boreal forest', color: [92, 120, 92] },
  { id: 5, key: 'desert', name: 'Desert', color: [230, 204, 146] },
  { id: 6, key: 'grassland', name: 'Grassland', color: [196, 200, 128] },
  { id: 7, key: 'temperate-forest', name: 'Temperate forest', color: [120, 156, 90] },
  { id: 8, key: 'temperate-rainforest', name: 'Temperate rainforest', color: [72, 128, 96] },
  { id: 9, key: 'savanna', name: 'Savanna', color: [214, 190, 110] },
  { id: 10, key: 'tropical-seasonal', name: 'Tropical seasonal forest', color: [140, 168, 76] },
  { id: 11, key: 'rainforest', name: 'Tropical rainforest', color: [54, 116, 66] },
  { id: 12, key: 'alpine', name: 'Alpine rock', color: [150, 136, 122] },
  { id: 13, key: 'shrubland', name: 'Scrub & heath', color: [176, 168, 112] },
];

export const BIOME = Object.fromEntries(BIOMES.map((b) => [b.key, b.id])) as Record<string, number>;

/**
 * Whittaker-style classification: temperature × moisture, with altitude overrides
 * (alpine rock and permanent ice above the tree line).
 */
export function classifyBiome(temp: number, moisture: number, altitude: number): number {
  if (altitude > 0.6) return temp < -4 ? BIOME['glacier'] : BIOME['alpine'];
  if (temp < -9) return BIOME['glacier'];
  if (temp < -2) return BIOME['tundra'];
  if (temp < 5) return moisture < 0.22 ? BIOME['cold-steppe'] : BIOME['boreal'];
  if (temp < 18) {
    if (moisture < 0.15) return BIOME['desert'];
    if (moisture < 0.3) return BIOME['grassland'];
    if (moisture < 0.42) return BIOME['shrubland'];
    if (moisture < 0.68) return BIOME['temperate-forest'];
    return BIOME['temperate-rainforest'];
  }
  if (moisture < 0.18) return BIOME['desert'];
  if (moisture < 0.38) return BIOME['savanna'];
  if (moisture < 0.62) return BIOME['tropical-seasonal'];
  return BIOME['rainforest'];
}

export interface BiomeShare {
  biome: BiomeDef;
  /** Fraction of land area. */
  share: number;
}

export interface Biomes {
  map: Uint8Array;
  /** Land biomes sorted by area, largest first. */
  shares: BiomeShare[];
}

export function generateBiomes(hm: Heightmap, climate: Climate): Biomes {
  const { data, seaLevel } = hm;
  const map = new Uint8Array(data.length);
  const counts = new Array<number>(BIOMES.length).fill(0);
  let land = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i] <= seaLevel) continue;
    const altitude = (data[i] - seaLevel) / (1 - seaLevel);
    const b = classifyBiome(climate.temperature[i], climate.moisture[i], altitude);
    map[i] = b;
    counts[b]++;
    land++;
  }
  const shares = BIOMES.filter((b) => b.id !== 0 && counts[b.id] / (land || 1) >= 0.005)
    .map((biome) => ({ biome, share: counts[biome.id] / (land || 1) }))
    .sort((a, b) => b.share - a.share);
  return { map, shares };
}
