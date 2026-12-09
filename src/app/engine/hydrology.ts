import { Climate } from './climate';
import { Heightmap } from './terrain';

export interface River {
  /** Polyline in map cell coordinates (cell centres), source → mouth. */
  points: [number, number][];
  /** Discharge at each point (same length as points), in rainfall-cell units. */
  flow: number[];
  /** True when the river reaches the sea (otherwise it ends in a lake or joins another). */
  toSea: boolean;
}

export interface Hydrology {
  /** Index of the cell each land cell drains into (-1 for sea / sinks). */
  downstream: Int32Array;
  /** Accumulated rainfall-weighted flow through each cell. */
  flow: Float32Array;
  /** 1 where a lake sits in a filled basin. */
  lake: Uint8Array;
  rivers: River[];
  lakeCount: number;
  /** Length of the longest river from its source to the sea, in cells. */
  longestCourse: number;
}

/** Binary min-heap keyed by float priority, storing cell indices. */
export class MinHeap {
  private idx: number[] = [];
  private key: number[] = [];
  get size(): number {
    return this.idx.length;
  }
  push(i: number, k: number): void {
    const a = this.idx;
    const b = this.key;
    a.push(i);
    b.push(k);
    let c = a.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (b[p] <= b[c]) break;
      [a[p], a[c]] = [a[c], a[p]];
      [b[p], b[c]] = [b[c], b[p]];
      c = p;
    }
  }
  pop(): number {
    const a = this.idx;
    const b = this.key;
    const top = a[0];
    const li = a.pop()!;
    const lk = b.pop()!;
    if (a.length) {
      a[0] = li;
      b[0] = lk;
      let c = 0;
      for (;;) {
        const l = 2 * c + 1;
        const r = l + 1;
        let m = c;
        if (l < a.length && b[l] < b[m]) m = l;
        if (r < a.length && b[r] < b[m]) m = r;
        if (m === c) break;
        [a[m], a[c]] = [a[c], a[m]];
        [b[m], b[c]] = [b[c], b[m]];
        c = m;
      }
    }
    return top;
  }
}

const NX = [1, -1, 0, 0, 1, 1, -1, -1];
const NY = [0, 0, 1, -1, 1, -1, 1, -1];
const EPS = 1e-5;
const LAKE_DEPTH = 0.014;
const MIN_LAKE_CELLS = 24;

/**
 * Hydrology via priority-flood:
 * 1. Flood inward from the sea in order of elevation. Each land cell drains to the cell that
 *    reached it, which guarantees every drop finds the sea (no dead-end pits).
 * 2. Cells whose filled level sits notably above the ground are lakes.
 * 3. Flow accumulates from ridges to the sea, weighted by local rainfall.
 * 4. Cells above a discharge threshold become rivers, traced into polylines.
 */
export function generateHydrology(map: Heightmap, climate: Climate): Hydrology {
  const { width, height, data, seaLevel } = map;
  const n = width * height;
  const filled = new Float32Array(n);
  const downstream = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  const order: number[] = [];
  const heap = new MinHeap();

  // Seed with every sea cell and every map-edge cell.
  for (let i = 0; i < n; i++) {
    const x = i % width;
    const y = (i - x) / width;
    if (data[i] <= seaLevel || x === 0 || y === 0 || x === width - 1 || y === height - 1) {
      filled[i] = data[i];
      done[i] = 1;
      heap.push(i, data[i]);
    }
  }

  while (heap.size) {
    const c = heap.pop();
    const cx = c % width;
    const cy = (c - cx) / width;
    for (let k = 0; k < 8; k++) {
      const x = cx + NX[k];
      const y = cy + NY[k];
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const j = y * width + x;
      if (done[j]) continue;
      done[j] = 1;
      filled[j] = Math.max(data[j], filled[c] + EPS);
      downstream[j] = c;
      order.push(j);
      heap.push(j, filled[j]);
    }
  }

  // Lakes: noticeably flooded land cells, ignoring tiny puddles.
  const lake = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (data[i] > seaLevel && filled[i] - data[i] > LAKE_DEPTH) lake[i] = 1;
  }
  const lakeCount = pruneSmallRegions(lake, width, height, MIN_LAKE_CELLS);

  // Flow accumulation: process from the last-flooded (highest) cells downward.
  const flow = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (data[i] > seaLevel) flow[i] = 0.15 + climate.moisture[i] * climate.moisture[i];
  }
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k];
    const d = downstream[i];
    if (d >= 0 && data[i] > seaLevel) flow[d] += flow[i];
  }

  // Distance (in cells) from each cell to the sea along its drainage path. Flood order
  // guarantees a cell's downstream neighbour is measured first.
  const toMouth = new Float32Array(n);
  for (const j of order) {
    const d = downstream[j];
    if (d < 0) continue;
    const dx = (j % width) - (d % width);
    toMouth[j] = toMouth[d] + (dx !== 0 && Math.abs(j - d) !== 1 ? Math.SQRT2 : 1);
  }

  const rivers = traceRivers(map, downstream, flow, lake);
  // Longest course: the furthest river source from the sea that is not lake-bound.
  let longestCourse = 0;
  const threshold = riverThreshold(map);
  for (let i = 0; i < n; i++) {
    if (flow[i] >= threshold && data[i] > seaLevel && !lake[i] && toMouth[i] > longestCourse) {
      longestCourse = toMouth[i];
    }
  }

  return { downstream, flow, lake, rivers, lakeCount, longestCourse };
}

/** Threshold of accumulated flow at which a stream is drawn on the map. */
export function riverThreshold(map: Heightmap): number {
  // Scale with map area so a 480×320 map gets a sensible density.
  return (map.width * map.height) / 3500;
}

function traceRivers(
  map: Heightmap,
  downstream: Int32Array,
  flow: Float32Array,
  lake: Uint8Array,
): River[] {
  const { width, data, seaLevel } = map;
  const n = data.length;
  const threshold = riverThreshold(map);
  const isRiver = new Uint8Array(n);
  const hasUpstream = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (data[i] > seaLevel && !lake[i] && flow[i] >= threshold) isRiver[i] = 1;
  }
  for (let i = 0; i < n; i++) {
    if (isRiver[i] && downstream[i] >= 0) hasUpstream[downstream[i]] = 1;
  }

  // Sources sorted by flow at the mouth would be ideal; sorting sources by their own flow
  // descending makes main stems get traced first so tributaries end where they join.
  const sources: number[] = [];
  for (let i = 0; i < n; i++) if (isRiver[i] && !hasUpstream[i]) sources.push(i);

  const visited = new Uint8Array(n);
  const rivers: River[] = [];
  for (const s of sources) {
    const points: [number, number][] = [];
    const fl: number[] = [];
    let c = s;
    let toSea = false;
    for (let guard = 0; guard < n; guard++) {
      const x = c % width;
      const y = (c - x) / width;
      points.push([x + 0.5, y + 0.5]);
      fl.push(flow[c]);
      if (visited[c]) break; // joined an already-traced river
      visited[c] = 1;
      const d = downstream[c];
      if (d < 0) break;
      if (data[d] <= seaLevel) {
        const dx = d % width;
        points.push([dx + 0.5, (d - dx) / width + 0.5]);
        fl.push(flow[c]);
        toSea = true;
        break;
      }
      if (lake[d]) {
        const dx = d % width;
        points.push([dx + 0.5, (d - dx) / width + 0.5]);
        fl.push(flow[c]);
        break;
      }
      c = d;
    }
    if (points.length >= 3) rivers.push({ points: chaikin(points, 2), flow: resampleFlow(fl, 2), toSea });
  }
  return rivers;
}

/** Chaikin corner cutting; keeps endpoints fixed. */
export function chaikin(pts: [number, number][], iterations: number): [number, number][] {
  let p = pts;
  for (let it = 0; it < iterations; it++) {
    const out: [number, number][] = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[i + 1];
      out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25]);
      out.push([ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}

/** Matches flow samples to a Chaikin-smoothed polyline's point count. */
function resampleFlow(fl: number[], iterations: number): number[] {
  let f = fl;
  for (let it = 0; it < iterations; it++) {
    const out = [f[0]];
    for (let i = 0; i < f.length - 1; i++) {
      out.push(f[i] * 0.75 + f[i + 1] * 0.25);
      out.push(f[i] * 0.25 + f[i + 1] * 0.75);
    }
    out.push(f[f.length - 1]);
    f = out;
  }
  return f;
}

/** Clears connected regions (4-neighbour) smaller than `min`; returns regions kept. */
function pruneSmallRegions(mask: Uint8Array, width: number, height: number, min: number): number {
  const seen = new Uint8Array(mask.length);
  let kept = 0;
  const stack: number[] = [];
  const region: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    region.length = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      region.push(c);
      const x = c % width;
      const y = (c - x) / width;
      if (x > 0) visit(c - 1);
      if (x < width - 1) visit(c + 1);
      if (y > 0) visit(c - width);
      if (y < height - 1) visit(c + width);
    }
    if (region.length < min) for (const c of region) mask[c] = 0;
    else kept++;
  }
  return kept;

  function visit(j: number): void {
    if (mask[j] && !seen[j]) {
      seen[j] = 1;
      stack.push(j);
    }
  }
}
