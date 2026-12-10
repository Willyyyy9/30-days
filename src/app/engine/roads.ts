import { BIOME, Biomes } from './biomes';
import { Hydrology, MinHeap, chaikin, riverThreshold } from './hydrology';
import { Settlement } from './settlements';
import { Heightmap } from './terrain';

export type RouteKind = 'road' | 'track' | 'sea';

export interface Route {
  kind: RouteKind;
  from: number;
  to: number;
  /** Smoothed polyline in map cell coordinates. */
  points: [number, number][];
  /** Length in cells along the raw path. */
  length: number;
}

export interface Roads {
  routes: Route[];
  /** 1 on cells crossed by a land road or track. */
  onRoad: Uint8Array;
  roadLength: number;
  seaLaneLength: number;
}

const NX = [1, -1, 0, 0, 1, 1, -1, -1];
const NY = [0, 0, 1, -1, 1, -1, 1, -1];
const STEP = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

/** Extra cost of crossing each biome on foot or by cart. */
const BIOME_COST: Record<number, number> = {
  [BIOME['glacier']]: 8,
  [BIOME['alpine']]: 4,
  [BIOME['tundra']]: 1.2,
  [BIOME['rainforest']]: 2.2,
  [BIOME['temperate-rainforest']]: 1.4,
  [BIOME['boreal']]: 0.9,
  [BIOME['temperate-forest']]: 0.6,
  [BIOME['tropical-seasonal']]: 0.8,
  [BIOME['desert']]: 1.3,
};

/** Builds the per-cell travel cost for land routes (Infinity = impassable). */
export function landCost(map: Heightmap, biomes: Biomes, hydro: Hydrology): Float32Array {
  const { width, height, data, seaLevel } = map;
  const cost = new Float32Array(data.length).fill(Infinity);
  const thr = riverThreshold(map);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (data[i] <= seaLevel || hydro.lake[i]) continue;
      const slope = Math.abs(data[i + 1] - data[i - 1]) + Math.abs(data[i + width] - data[i - width]);
      const alt = (data[i] - seaLevel) / (1 - seaLevel);
      let c = 1 + slope * 120 + alt * 3 + (BIOME_COST[biomes.map[i]] ?? 0);
      if (hydro.flow[i] >= thr) c += 4; // fords and bridges are costly
      cost[i] = c;
    }
  }
  return cost;
}

/**
 * A* on an 8-connected grid. `cost(i)` is the cost of entering cell i; returns the
 * cell path from a to b or null. `minCost` keeps the octile heuristic admissible.
 */
export function astar(
  width: number,
  height: number,
  a: number,
  b: number,
  cost: (i: number) => number,
  minCost: number,
): number[] | null {
  const n = width * height;
  const g = new Float64Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const bx = b % width;
  const by = (b - bx) / width;
  const h = (i: number): number => {
    const dx = Math.abs((i % width) - bx);
    const dy = Math.abs(Math.floor(i / width) - by);
    return (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)) * minCost;
  };
  const open = new MinHeap();
  g[a] = 0;
  open.push(a, h(a));
  while (open.size) {
    const c = open.pop();
    if (c === b) {
      const path: number[] = [];
      for (let k = b; k >= 0; k = came[k]) path.push(k);
      return path.reverse();
    }
    if (closed[c]) continue;
    closed[c] = 1;
    const cx = c % width;
    const cy = (c - cx) / width;
    for (let k = 0; k < 8; k++) {
      const x = cx + NX[k];
      const y = cy + NY[k];
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const j = y * width + x;
      if (closed[j]) continue;
      const cj = j === b ? Math.max(minCost, cost(j) === Infinity ? minCost : cost(j)) : cost(j);
      if (cj === Infinity) continue;
      const ng = g[c] + cj * STEP[k];
      if (ng < g[j]) {
        g[j] = ng;
        came[j] = c;
        open.push(j, ng + h(j));
      }
    }
  }
  return null;
}

/** Connected-component id per cell for land (or water when `water` is true). */
function components(map: Heightmap, hydro: Hydrology, water: boolean): Int32Array {
  const { width, height, data, seaLevel } = map;
  const id = new Int32Array(data.length).fill(-1);
  const inside = (i: number): boolean => (water ? data[i] <= seaLevel : data[i] > seaLevel && !hydro.lake[i]);
  let next = 0;
  const stack: number[] = [];
  for (let i = 0; i < data.length; i++) {
    if (id[i] >= 0 || !inside(i)) continue;
    id[i] = next;
    stack.push(i);
    while (stack.length) {
      const c = stack.pop()!;
      const x = c % width;
      const y = (c - x) / width;
      for (let k = 0; k < 8; k++) {
        const xx = x + NX[k];
        const yy = y + NY[k];
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
        const j = yy * width + xx;
        if (id[j] < 0 && inside(j)) {
          id[j] = next;
          stack.push(j);
        }
      }
    }
    next++;
  }
  return id;
}

/**
 * Lays out a transport network:
 * - Roads: every city and town joins the network of its landmass, linking to the nearest
 *   already-connected larger place (a population-ordered spanning tree), plus extra links
 *   between nearby cities. Existing roads are cheap to reuse, so routes merge into trunks.
 * - Tracks: villages connect to the nearest town or city within reach.
 * - Sea lanes: each landmass's chief port links to the nearest port on another landmass.
 */
export function generateRoads(
  map: Heightmap,
  biomes: Biomes,
  hydro: Hydrology,
  settlements: Settlement[],
): Roads {
  const { width, height, data, seaLevel } = map;
  const base = landCost(map, biomes, hydro);
  const onRoad = new Uint8Array(data.length);
  const routes: Route[] = [];
  const land = components(map, hydro, false);
  const cell = (s: Settlement): number => Math.floor(s.y) * width + Math.floor(s.x);
  const dist = (a: Settlement, b: Settlement): number => Math.hypot(a.x - b.x, a.y - b.y);
  const roadCost = (i: number): number => (onRoad[i] ? Math.min(base[i], 0.35) : base[i]);

  const addLand = (a: Settlement, b: Settlement, kind: RouteKind): void => {
    const path = astar(width, height, cell(a), cell(b), roadCost, 0.35);
    if (!path || path.length < 2) return;
    for (const i of path) onRoad[i] = 1;
    routes.push(makeRoute(kind, a.id, b.id, path, width));
  };

  // Bigger places first (settlements are sorted by population already).
  const major = settlements.filter((s) => s.rank !== 'village');
  const linked: Settlement[] = [];
  for (const s of major) {
    const peers = linked.filter((t) => land[cell(t)] === land[cell(s)]);
    if (peers.length) {
      const nearest = peers.reduce((p, q) => (dist(q, s) < dist(p, s) ? q : p));
      if (dist(nearest, s) < 160) addLand(s, nearest, 'road');
    }
    linked.push(s);
  }
  // Extra city-to-city links make the network a web rather than a tree.
  const cities = major.filter((s) => s.rank === 'city');
  for (let i = 0; i < cities.length; i++) {
    for (let j = i + 1; j < cities.length; j++) {
      const a = cities[i];
      const b = cities[j];
      if (land[cell(a)] === land[cell(b)] && dist(a, b) < 85) addLand(a, b, 'road');
    }
  }
  for (const v of settlements.filter((s) => s.rank === 'village')) {
    const peers = major.filter((t) => land[cell(t)] === land[cell(v)] && dist(t, v) < 45);
    if (!peers.length) continue;
    const nearest = peers.reduce((p, q) => (dist(q, v) < dist(p, v) ? q : p));
    addLand(v, nearest, 'track');
  }

  // Sea lanes between chief ports of different landmasses (via the same body of water).
  const water = components(map, hydro, true);
  const seaOf = (s: Settlement): number => {
    const c = cell(s);
    for (let k = 0; k < 8; k++) {
      const j = c + NY[k] * width + NX[k];
      if (water[j] >= 0) return water[j];
    }
    return -1;
  };
  const ports = major.filter((s) => s.port);
  const chief = new Map<number, Settlement>();
  for (const p of ports) if (!chief.has(land[cell(p)])) chief.set(land[cell(p)], p);
  const seaCost = (i: number): number => {
    if (data[i] > seaLevel) return Infinity;
    // Prefer open water a little away from the coast.
    return data[i] > seaLevel * 0.95 ? 1.6 : 1;
  };
  const laneDone = new Set<string>();
  for (const p of chief.values()) {
    const others = ports.filter((q) => land[cell(q)] !== land[cell(p)] && seaOf(q) === seaOf(p));
    if (!others.length) continue;
    const q = others.reduce((m, o) => (dist(o, p) < dist(m, p) ? o : m));
    const key = [land[cell(p)], land[cell(q)]].sort().join('-');
    if (laneDone.has(key) || dist(p, q) > 220) continue;
    laneDone.add(key);
    const path = astar(width, height, cell(p), cell(q), (i) => (i === cell(p) ? 1 : seaCost(i)), 1);
    if (path) routes.push(makeRoute('sea', p.id, q.id, path, width));
  }

  let roadLength = 0;
  let seaLaneLength = 0;
  for (let i = 0; i < data.length; i++) if (onRoad[i]) roadLength++;
  for (const r of routes) if (r.kind === 'sea') seaLaneLength += r.length;
  void height;
  return { routes, onRoad, roadLength, seaLaneLength };
}

function makeRoute(kind: RouteKind, from: number, to: number, path: number[], width: number): Route {
  const pts: [number, number][] = path.map((i) => [(i % width) + 0.5, Math.floor(i / width) + 0.5]);
  let length = 0;
  for (let k = 1; k < pts.length; k++) length += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return { kind, from, to, points: chaikin(pts, 2), length };
}
