import { Biomes } from './biomes';
import { Cultures, applyShifts } from './cultures';
import { Hydrology, MinHeap } from './hydrology';
import { capitalise } from './language';
import { Rng } from './rng';
import { landCost } from './roads';
import { Settlement } from './settlements';
import { Heightmap } from './terrain';

export interface Nation {
  id: number;
  /** Short name, e.g. "Kailia". */
  name: string;
  /** Full style, e.g. "Kingdom of Kailia" or "The Kailian Republic". */
  fullName: string;
  government: string;
  /** Adjectival form, e.g. "Kailian". */
  adjective: string;
  /** Settlement id of the capital. */
  capital: number;
  /** Culture of the capital (the realm's ruling people), -1 if none. */
  culture: number;
  color: readonly [number, number, number];
  /** Area in cells. */
  area: number;
  population: number;
  settlements: number;
  /** Label anchor (map cells): a territory cell near its centroid. */
  x: number;
  y: number;
}

export interface Nations {
  list: Nation[];
  /** Nation id per cell, -1 for sea / unclaimed land. */
  map: Int16Array;
}

const SEA_COST = 28;
const FOREIGN_CULTURE = 2.4;
const REACH = 420;

/** Soft parchment-friendly colours spaced around the hue wheel. */
export function nationColor(i: number): [number, number, number] {
  const h = (i * 0.618034 + 0.08) % 1;
  const s = 0.38;
  const l = 0.62 + (i % 2) * 0.06;
  const f = (n: number): number => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/**
 * Realms grow outward from their capitals (every city, plus the chief town of any
 * landmass without one). Expansion is a weighted multi-source Dijkstra: travel cost
 * divided by the capital's strength, made dearer across seas and into lands of another
 * people, so borders follow mountains, straits and cultural frontiers.
 */
export function generateNations(
  rng: Rng,
  map: Heightmap,
  biomes: Biomes,
  hydro: Hydrology,
  settlements: Settlement[],
  cultures: Cultures,
): Nations {
  const { width, height, data, seaLevel } = map;
  const n = data.length;
  const cellOf = (s: Settlement): number => Math.floor(s.y) * width + Math.floor(s.x);

  // Landmass ids, to give island realms a capital of their own.
  const landId = new Int32Array(n).fill(-1);
  {
    let next = 0;
    const stack: number[] = [];
    for (let i = 0; i < n; i++) {
      if (landId[i] >= 0 || data[i] <= seaLevel) continue;
      landId[i] = next;
      stack.push(i);
      while (stack.length) {
        const c = stack.pop()!;
        const x = c % width;
        const y = (c - x) / width;
        for (const j of [x > 0 ? c - 1 : -1, x < width - 1 ? c + 1 : -1, y > 0 ? c - width : -1, y < height - 1 ? c + width : -1]) {
          if (j >= 0 && landId[j] < 0 && data[j] > seaLevel) {
            landId[j] = next;
            stack.push(j);
          }
        }
      }
      next++;
    }
  }

  const capitals: Settlement[] = settlements.filter((s) => s.rank === 'city');
  const covered = new Set(capitals.map((s) => landId[cellOf(s)]));
  for (const s of settlements) {
    if (s.rank !== 'town' || covered.has(landId[cellOf(s)])) continue;
    covered.add(landId[cellOf(s)]);
    capitals.push(s);
  }

  const strength = capitals.map((c) => Math.sqrt(c.population / 10000) * rng.fork(`might:${c.id}`).range(0.8, 1.25));
  const base = landCost(map, biomes, hydro);
  const owner = new Int16Array(n).fill(-1);
  const dist = new Float64Array(n).fill(Infinity);
  const done = new Uint8Array(n);
  const heap = new MinHeap();
  capitals.forEach((c, id) => {
    const i = cellOf(c);
    dist[i] = 0;
    owner[i] = id;
    heap.push(i, 0);
  });
  while (heap.size) {
    const c = heap.pop();
    if (done[c]) continue;
    done[c] = 1;
    const o = owner[c];
    const ruling = cultures.map[cellOf(capitals[o])];
    const cx = c % width;
    const cy = (c - cx) / width;
    for (let k = 0; k < 4; k++) {
      const x = cx + (k === 0 ? 1 : k === 1 ? -1 : 0);
      const y = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const j = y * width + x;
      if (done[j]) continue;
      let step = base[j] === Infinity ? SEA_COST : base[j];
      if (cultures.map[j] >= 0 && ruling >= 0 && cultures.map[j] !== ruling) step *= FOREIGN_CULTURE;
      const nd = dist[c] + step / strength[o];
      if (nd < dist[j] && nd < REACH) {
        dist[j] = nd;
        owner[j] = o;
        heap.push(j, nd);
      }
    }
  }

  // Territory is land only.
  const territory = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (data[i] > seaLevel && !hydro.lake[i] && owner[i] >= 0) territory[i] = owner[i];

  const sx = new Float64Array(capitals.length);
  const sy = new Float64Array(capitals.length);
  const area = new Int32Array(capitals.length);
  for (let i = 0; i < n; i++) {
    const o = territory[i];
    if (o < 0) continue;
    area[o]++;
    sx[o] += (i % width) + 0.5;
    sy[o] += Math.floor(i / width) + 0.5;
  }

  const totalLand = area.reduce((a, b) => a + b, 0) || 1;
  const list: Nation[] = capitals.map((cap, id) => {
    const nrng = rng.fork(`nation:${id}`);
    const culture = cultures.map[cellOf(cap)];
    const c = culture >= 0 ? cultures.list[culture] : null;
    const root = (c ? applyShifts(cap.name, c.shifts) : cap.name.toLowerCase()).split(/[ '-]/)[0].slice(0, 8);
    const name = capitalise(root + nrng.pick(['ia', 'a', 'or', 'en', 'esh', 'and', 'ar']));
    const adjective = capitalise(root + nrng.pick(['ian', 'ic', 'ene', 'ish']));
    const big = area[id] / totalLand > 0.3;
    const government = pickGovernment(nrng, c?.way ?? 'farmers', big, cap.port);
    const fullName = government.adjectival ? `The ${adjective} ${government.title}` : `${government.title} of ${name}`;
    // Anchor the label on territory nearest the centroid.
    const cx = area[id] ? sx[id] / area[id] : cap.x;
    const cy = area[id] ? sy[id] / area[id] : cap.y;
    let best = cellOf(cap);
    let bestD = Infinity;
    for (let i = 0; i < n; i += 3) {
      if (territory[i] !== id) continue;
      const d = Math.hypot((i % width) + 0.5 - cx, Math.floor(i / width) + 0.5 - cy);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return {
      id,
      name,
      fullName,
      government: government.title,
      adjective,
      capital: cap.id,
      culture,
      color: nationColor(id),
      area: area[id],
      population: 0,
      settlements: 0,
      x: (best % width) + 0.5,
      y: Math.floor(best / width) + 0.5,
    };
  });

  for (const s of settlements) {
    const o = territory[cellOf(s)];
    s.nation = o;
    s.capital = o >= 0 && list[o].capital === s.id;
    if (o >= 0) {
      list[o].population += s.population;
      list[o].settlements++;
    }
  }

  return { list, map: territory };
}

export function pickGovernment(
  rng: Rng,
  way: string,
  big: boolean,
  port: boolean,
): { title: string; adjectival: boolean } {
  if (big) return rng.pick([{ title: 'Empire', adjectival: true }, { title: 'High Kingdom', adjectival: false }]);
  const pool: { title: string; adjectival: boolean }[] = [
    { title: 'Kingdom', adjectival: false },
    { title: 'Principality', adjectival: false },
    { title: 'Republic', adjectival: true },
    { title: 'Duchy', adjectival: false },
  ];
  if (way === 'herders' || way === 'desert nomads') pool.push({ title: 'Khanate', adjectival: false }, { title: 'Horde', adjectival: true });
  if (way === 'seafarers' || port) pool.push({ title: 'Thalassocracy', adjectival: true }, { title: 'Free Port', adjectival: false });
  if (way === 'highland folk') pool.push({ title: 'Clanholds', adjectival: true }, { title: 'Theocracy', adjectival: true });
  if (way === 'forest people') pool.push({ title: 'Confederacy', adjectival: true });
  if (way === 'river farmers' || way === 'farmers') pool.push({ title: 'League', adjectival: true }, { title: 'Theocracy', adjectival: true });
  return rng.pick(pool);
}
