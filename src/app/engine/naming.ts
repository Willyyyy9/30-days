import { Hydrology } from './hydrology';
import { Language, Namer, generateLanguage } from './language';
import { Rng } from './rng';
import { Heightmap } from './terrain';

export type FeatureKind =
  | 'landmass'
  | 'island'
  | 'peak'
  | 'river'
  | 'lake'
  | 'sea'
  | 'city'
  | 'town'
  | 'nation';

export interface NamedFeature {
  kind: FeatureKind;
  name: string;
  /** Label anchor in map cell coordinates. */
  x: number;
  y: number;
  /** Kind-specific magnitude: cells for areas, discharge for rivers, elevation for peaks. */
  size: number;
  /** For rivers: the course (map cells, source → mouth) to curve the label along. */
  path?: [number, number][];
}

export interface Names {
  language: Language;
  worldName: string;
  features: NamedFeature[];
}

const MAX_LANDMASSES = 6;
const MAX_PEAKS = 4;
const MAX_RIVERS = 6;
const MAX_LAKES = 4;

/** Names the world and its most notable features in the world's own tongue. */
export function generateNames(rng: Rng, map: Heightmap, hydro: Hydrology): Names {
  const language = generateLanguage(rng.fork('language'));
  const namer = new Namer(rng.fork('names'), language);
  const worldName = namer.name('land');
  const features: NamedFeature[] = [];

  // Sea: anchor at the deepest water cell.
  const { data, seaLevel, width } = map;
  // Deepest water away from the map edge, so the label has room.
  let deep = -1;
  const m = Math.round(map.height * 0.15);
  for (let i = 0; i < data.length; i++) {
    const x = i % width;
    const y = (i - x) / width;
    if (x < m * 1.5 || y < m || x >= width - m * 1.5 || y >= map.height - m) continue;
    if (data[i] <= seaLevel && (deep < 0 || data[i] < data[deep])) deep = i;
  }
  if (deep < 0) deep = 0;
  features.push({ kind: 'sea', name: namer.name('sea'), ...xy(deep, width), size: 0 });

  // Landmasses & islands.
  const land = regions(data.length, width, map.height, (i) => data[i] > seaLevel);
  land.sort((a, b) => b.cells.length - a.cells.length);
  const biggest = land[0]?.cells.length ?? 0;
  for (const r of land.slice(0, MAX_LANDMASSES)) {
    if (r.cells.length < 40) break;
    const major = r.cells.length > biggest * 0.25;
    features.push({
      kind: major ? 'landmass' : 'island',
      name: namer.name(major ? 'land' : 'island'),
      ...centroidOnRegion(r.cells, width),
      size: r.cells.length,
    });
  }

  // Peaks: highest points at least ~40 cells apart.
  const byHeight = Array.from(data.keys())
    .filter((i) => data[i] > seaLevel)
    .sort((a, b) => data[b] - data[a]);
  const peaks: number[] = [];
  for (const i of byHeight) {
    if (peaks.length >= MAX_PEAKS) break;
    const p = xy(i, width);
    if (peaks.every((q) => dist(p, xy(q, width)) > 40)) peaks.push(i);
  }
  for (const i of peaks) {
    features.push({ kind: 'peak', name: namer.name('mountain'), ...xy(i, width), size: data[i] });
  }

  // Rivers: the largest by discharge at the mouth, labelled at their midpoint.
  const rivers = hydro.rivers
    .filter((r) => r.toSea && r.points.length > 12)
    .sort((a, b) => b.flow[b.flow.length - 1] - a.flow[a.flow.length - 1])
    .slice(0, MAX_RIVERS);
  for (const r of rivers) {
    const mid = r.points[Math.floor(r.points.length * 0.55)];
    features.push({
      kind: 'river',
      name: namer.name('river'),
      x: mid[0],
      y: mid[1],
      size: r.flow[r.flow.length - 1],
      path: r.points,
    });
  }

  // Lakes.
  const lakes = regions(data.length, width, map.height, (i) => hydro.lake[i] === 1);
  lakes.sort((a, b) => b.cells.length - a.cells.length);
  for (const r of lakes.slice(0, MAX_LAKES)) {
    features.push({
      kind: 'lake',
      name: namer.name('lake'),
      ...centroidOnRegion(r.cells, width),
      size: r.cells.length,
    });
  }

  return { language, worldName, features };
}

function xy(i: number, width: number): { x: number; y: number } {
  const x = i % width;
  return { x: x + 0.5, y: (i - x) / width + 0.5 };
}

function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Centroid, snapped to the region cell nearest to it (so crescents label on land). */
function centroidOnRegion(cells: number[], width: number): { x: number; y: number } {
  let sx = 0;
  let sy = 0;
  for (const c of cells) {
    const p = xy(c, width);
    sx += p.x;
    sy += p.y;
  }
  const centre = { x: sx / cells.length, y: sy / cells.length };
  let best = cells[0];
  let bestD = Infinity;
  for (const c of cells) {
    const d = dist(centre, xy(c, width));
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return xy(best, width);
}

function regions(
  n: number,
  width: number,
  height: number,
  inside: (i: number) => boolean,
): { cells: number[] }[] {
  const seen = new Uint8Array(n);
  const out: { cells: number[] }[] = [];
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    if (seen[i] || !inside(i)) continue;
    const cells: number[] = [];
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      const x = c % width;
      const y = (c - x) / width;
      const nb = [x > 0 ? c - 1 : -1, x < width - 1 ? c + 1 : -1, y > 0 ? c - width : -1, y < height - 1 ? c + width : -1];
      for (const k of nb) {
        if (k >= 0 && !seen[k] && inside(k)) {
          seen[k] = 1;
          stack.push(k);
        }
      }
    }
    out.push({ cells });
  }
  return out;
}
