import { normaliseSeed } from './seed';
import { Rng } from './rng';
import { generateHeightmap } from './terrain';
import { generateClimate } from './climate';
import { generateBiomes } from './biomes';
import { generateLanguage, Namer } from './language';
import { paintBiomes } from './render';

/** A small, quick sketch of a world: its shape, colours and name, without its history. */
export interface Postcard {
  seed: string;
  name: string;
  tongue: string;
  width: number;
  height: number;
  /** RGBA pixels, width × height. */
  pixels: Uint8ClampedArray;
  /** Share of the map that is land, 0–1. */
  land: number;
}

export const POSTCARD_WIDTH = 144;
export const POSTCARD_HEIGHT = 96;

/**
 * Sketches a world at low resolution. The land is sampled from the same noise
 * as the full world, and the name comes from the same tongue, so a postcard
 * is a faithful (if blurry) preview of the world the seed opens.
 */
export function sketchWorld(rawSeed: string, width = POSTCARD_WIDTH, height = POSTCARD_HEIGHT): Postcard {
  const seed = normaliseSeed(rawSeed);
  const rng = new Rng(seed);
  const heightmap = generateHeightmap(rng.fork('terrain'), width, height);
  const climate = generateClimate(rng.fork('climate'), heightmap);
  const biomes = generateBiomes(heightmap, climate);
  const naming = rng.fork('naming');
  const language = generateLanguage(naming.fork('language'));
  const name = new Namer(naming.fork('names'), language).name('land');
  const pixels = new Uint8ClampedArray(width * height * 4);
  paintBiomes(heightmap, biomes, pixels);
  let land = 0;
  for (const e of heightmap.data) if (e > heightmap.seaLevel) land++;
  return { seed, name, tongue: language.name, width, height, pixels, land: land / heightmap.data.length };
}
