import { Rng } from './rng';
import { Heightmap, TerrainStats, generateHeightmap, terrainStats } from './terrain';

export const WORLD_WIDTH = 480;
export const WORLD_HEIGHT = 320;

export interface World {
  seed: string;
  name: string;
  heightmap: Heightmap;
  stats: TerrainStats;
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
  return {
    seed,
    // Placeholder until the conlang naming system lands (roadmap: Day 5).
    name: seed.replace(/\b\w/g, (c) => c.toUpperCase()),
    heightmap,
    stats: terrainStats(heightmap),
  };
}
