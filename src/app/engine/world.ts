import { Rng } from './rng';
import { Biomes, generateBiomes } from './biomes';
import { Hydrology, generateHydrology } from './hydrology';
import { Names, generateNames } from './naming';
import { Settlement, generateSettlements } from './settlements';
import { Roads, generateRoads } from './roads';
import { Cultures, generateCultures } from './cultures';
import { Nations, generateNations } from './nations';
import { History, simulateHistory } from './history';
import { Religions, spreadFaiths } from './religions';
import { Arms, allArms } from './heraldry';
import { Climate, ClimateStats, climateStats, generateClimate } from './climate';
import { Heightmap, TerrainStats, generateHeightmap, terrainStats } from './terrain';

export const WORLD_WIDTH = 480;
export const WORLD_HEIGHT = 320;

export interface World {
  seed: string;
  name: string;
  heightmap: Heightmap;
  stats: TerrainStats;
  climate: Climate;
  climateStats: ClimateStats;
  biomes: Biomes;
  hydrology: Hydrology;
  names: Names;
  settlements: Settlement[];
  roads: Roads;
  cultures: Cultures;
  nations: Nations;
  history: History;
  religions: Religions;
  /** Coat of arms per realm id. */
  arms: Arms[];
}

/** Normalises user input into a canonical seed (case- and whitespace-insensitive). */
export function normaliseSeed(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 64);
}

/** The single entry point: one seed in, one entire world out. */
export function generateWorld(rawSeed: string, width = WORLD_WIDTH, height = WORLD_HEIGHT): World {
  const seed = normaliseSeed(rawSeed);
  const rng = new Rng(seed);
  const heightmap = generateHeightmap(rng.fork('terrain'), width, height);
  const climate = generateClimate(rng.fork('climate'), heightmap);
  const hydrology = generateHydrology(heightmap, climate);
  const names = generateNames(rng.fork('naming'), heightmap, hydrology);
  const biomes = generateBiomes(heightmap, climate);
  const settlements = generateSettlements(
    rng.fork('settlements'),
    heightmap,
    climate,
    biomes,
    hydrology,
    names,
  );
  const cultures = generateCultures(
    rng.fork('cultures'),
    heightmap,
    biomes,
    hydrology,
    settlements,
    names.language,
  );
  const nations = generateNations(rng.fork('nations'), heightmap, biomes, hydrology, settlements, cultures);
  const world: World = {
    seed,
    name: names.worldName,
    heightmap,
    stats: terrainStats(heightmap),
    climate,
    climateStats: climateStats(heightmap, climate),
    biomes,
    hydrology,
    names,
    settlements,
    roads: generateRoads(heightmap, biomes, hydrology, settlements),
    cultures,
    nations,
    history: undefined as unknown as History,
    religions: undefined as unknown as Religions,
    arms: [],
  };
  world.history = simulateHistory(rng.fork('history'), world);
  world.religions = spreadFaiths(rng.fork('faiths'), world);
  world.arms = allArms(world);
  return world;
}
