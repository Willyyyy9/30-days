import { normaliseSeed } from './seed';
export { normaliseSeed };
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


/** Stages of world generation, with the share of total time each roughly takes. */
export const STAGES: readonly { id: string; label: string; weight: number }[] = [
  { id: 'terrain', label: 'raising the land', weight: 0.12 },
  { id: 'climate', label: 'turning the winds', weight: 0.1 },
  { id: 'rivers', label: 'running the rivers', weight: 0.12 },
  { id: 'names', label: 'naming the world', weight: 0.04 },
  { id: 'settlements', label: 'founding the towns', weight: 0.08 },
  { id: 'peoples', label: 'gathering the peoples', weight: 0.14 },
  { id: 'realms', label: 'drawing the borders', weight: 0.1 },
  { id: 'roads', label: 'laying the roads', weight: 0.1 },
  { id: 'history', label: 'writing three hundred years', weight: 0.14 },
  { id: 'faiths', label: 'kindling the faiths', weight: 0.06 },
];

export type StageReporter = (stage: string, label: string, done: number) => void;

/** The single entry point: one seed in, one entire world out. */
export function generateWorld(rawSeed: string, width = WORLD_WIDTH, height = WORLD_HEIGHT, report?: StageReporter): World {
  const seed = normaliseSeed(rawSeed);
  const rng = new Rng(seed);
  let done = 0;
  const stage = (id: string): void => {
    const s = STAGES.find((x) => x.id === id)!;
    report?.(id, s.label, done);
    done += s.weight;
  };
  stage('terrain');
  const heightmap = generateHeightmap(rng.fork('terrain'), width, height);
  stage('climate');
  const climate = generateClimate(rng.fork('climate'), heightmap);
  stage('rivers');
  const hydrology = generateHydrology(heightmap, climate);
  stage('names');
  const names = generateNames(rng.fork('naming'), heightmap, hydrology);
  const biomes = generateBiomes(heightmap, climate);
  stage('settlements');
  const settlements = generateSettlements(
    rng.fork('settlements'),
    heightmap,
    climate,
    biomes,
    hydrology,
    names,
  );
  stage('peoples');
  const cultures = generateCultures(
    rng.fork('cultures'),
    heightmap,
    biomes,
    hydrology,
    settlements,
    names.language,
  );
  stage('realms');
  const nations = generateNations(rng.fork('nations'), heightmap, biomes, hydrology, settlements, cultures);
  stage('roads');
  const roads = generateRoads(heightmap, biomes, hydrology, settlements);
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
    roads,
    cultures,
    nations,
    history: undefined as unknown as History,
    religions: undefined as unknown as Religions,
    arms: [],
  };
  stage('history');
  world.history = simulateHistory(rng.fork('history'), world);
  stage('faiths');
  world.religions = spreadFaiths(rng.fork('faiths'), world);
  world.arms = allArms(world);
  report?.('done', 'done', 1);
  return world;
}
