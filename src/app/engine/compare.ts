import type { World } from './world';
import { ELEVATION_SCALE_M } from './inspect';
import { capitalise, list } from './words';

const KM2_PER_CELL = 25;

/** One measurable trait of a world, for side-by-side comparison. */
export interface Figure {
  key: string;
  label: string;
  /** Numeric value for comparison, or null for a trait that is only text. */
  value: number | null;
  /** How the value is shown. */
  text: string;
}

const fmt = (n: number): string => Math.round(n).toLocaleString('en-GB');

/** The traits of a world worth comparing, in display order. */
export function worldFigures(w: World): Figure[] {
  const land = w.stats.landRatio * w.heightmap.width * w.heightmap.height;
  const alive = w.history.realms.filter((r) => r.alive);
  const people = alive.reduce((s, r) => s + r.population, 0);
  const towns = w.settlements.length;
  const peak = Math.max(0, (w.stats.peak - w.heightmap.seaLevel) * ELEVATION_SCALE_M);
  const kinds = new Map<string, number>();
  for (const e of w.history.events) kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + 1);
  const k = (...ks: string[]): number => ks.reduce((s, x) => s + (kinds.get(x) ?? 0), 0);
  const living = new Set(w.religions.faithOf.filter((f) => f >= 0));
  const biome = w.biomes.shares[0];
  const fig = (key: string, label: string, value: number | null, text: string): Figure => ({ key, label, value, text });
  return [
    fig('land', 'Land', land * KM2_PER_CELL, `${fmt(land * KM2_PER_CELL)} km²`),
    fig('landShare', 'Share of the map that is land', w.stats.landRatio, `${Math.round(w.stats.landRatio * 100)}%`),
    fig('islands', 'Islands and continents', w.stats.islandCount, fmt(w.stats.islandCount)),
    fig('peak', 'Highest peak', peak, `${fmt(Math.round(peak / 10) * 10)} m`),
    fig('warmth', 'Mean temperature on land', w.climateStats.meanLandTemp, `${Math.round(w.climateStats.meanLandTemp)} °C`),
    fig('rain', 'Rainfall on land', w.climateStats.meanLandMoisture, `${Math.round(w.climateStats.meanLandMoisture * 100)}%`),
    fig('biome', 'Commonest country', null, biome ? `${biome.biome.name} (${Math.round(biome.share * 100)}%)` : '—'),
    fig('tongue', 'Tongue', null, w.names.language.name),
    fig('peoples', 'Peoples', w.cultures.list.length, fmt(w.cultures.list.length)),
    fig('towns', 'Towns and cities', towns, fmt(towns)),
    fig('people', 'People at the last census', people, fmt(people)),
    fig('realms', 'Realms standing', alive.length, `${alive.length} of ${w.history.realms.length}`),
    fig('wars', 'Wars in three centuries', w.history.wars.length, fmt(w.history.wars.length)),
    fig('calamities', 'Plagues, famines and disasters', k('plague', 'famine', 'eruption', 'flood', 'storm'), fmt(k('plague', 'famine', 'eruption', 'flood', 'storm'))),
    fig('revolutions', 'Revolutions', k('revolution'), fmt(k('revolution'))),
    fig('faiths', 'Living faiths', living.size, `${living.size} of ${w.religions.list.length}`),
    fig('era', 'Calendar', null, capitalise(w.history.era)),
  ];
}

const SAYINGS: Record<string, [string, string]> = {
  land: ['larger', 'smaller'],
  peak: ['higher', 'lower'],
  warmth: ['warmer', 'colder'],
  rain: ['wetter', 'drier'],
  people: ['more peopled', 'emptier'],
  wars: ['more warlike', 'more peaceable'],
  calamities: ['more stricken', 'luckier'],
  faiths: ['more varied in faith', 'plainer in faith'],
};

/** Which side is greater for a figure: -1 left, 1 right, 0 about the same (within 5%). */
export function leaning(a: Figure, b: Figure): -1 | 0 | 1 {
  if (a.value === null || b.value === null) return 0;
  const scale = Math.max(Math.abs(a.value), Math.abs(b.value), 1e-9);
  const d = (b.value - a.value) / scale;
  if (a.key === 'warmth') return Math.abs(b.value - a.value) < 1 ? 0 : d > 0 ? 1 : -1;
  return Math.abs(d) < 0.05 ? 0 : d > 0 ? 1 : -1;
}

/** A short paragraph contrasting two worlds, e.g. "Meal is the larger, warmer world…". */
export function compareWorlds(a: World, b: World): string {
  if (a.seed === b.seed) return `${a.name} is compared with itself, and found to be exactly as it is.`;
  const fa = worldFigures(a);
  const fb = worldFigures(b);
  const forA: string[] = [];
  const forB: string[] = [];
  for (let i = 0; i < fa.length; i++) {
    const say = SAYINGS[fa[i].key];
    if (!say) continue;
    const l = leaning(fa[i], fb[i]);
    if (l < 0) forA.push(say[0]);
    else if (l > 0) forB.push(say[0]);
  }
  const nameA = a.name === b.name ? `${a.name} (${a.seed})` : a.name;
  const nameB = a.name === b.name ? `${b.name} (${b.seed})` : b.name;
  const parts: string[] = [];
  if (forA.length) parts.push(`${nameA} is the ${list(forA.slice(0, 4))} world.`);
  if (forB.length) parts.push(`${nameB} is the ${list(forB.slice(0, 4))}.`);
  if (!parts.length) parts.push(`${nameA} and ${nameB} are as alike as two strangers can be.`);
  const sameTongueFamily = a.names.language.name.slice(0, 2) === b.names.language.name.slice(0, 2);
  parts.push(
    sameTongueFamily
      ? `Their tongues, ${a.names.language.name} and ${b.names.language.name}, sound almost like cousins.`
      : `One speaks ${a.names.language.name}, the other ${b.names.language.name}; neither would understand a word of the other.`,
  );
  return parts.join(' ');
}
