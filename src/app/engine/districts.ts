import { World } from './world';

export interface Districts {
  /** Settlement id governing each land cell (-1 for sea / unclaimed). */
  seat: Int32Array;
  /** Pairs of settlement ids whose districts touch, or that a sea lane joins. */
  adjacent: [number, number][];
}

/**
 * Splits every realm into districts: each claimed land cell belongs to the nearest
 * settlement (by steps over land) of the same founding realm. Districts are the unit
 * that changes hands in wars, so borders move in believable chunks.
 */
export function buildDistricts(w: World): Districts {
  const { width, height, data } = w.heightmap;
  const nation = w.nations.map;
  const n = data.length;
  const seat = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (const s of w.settlements) {
    const i = Math.floor(s.y) * width + Math.floor(s.x);
    if (nation[i] < 0 || seat[i] >= 0) continue;
    seat[i] = s.id;
    queue[tail++] = i;
  }
  while (head < tail) {
    const c = queue[head++];
    const x = c % width;
    const y = (c - x) / width;
    for (const j of [x > 0 ? c - 1 : -1, x < width - 1 ? c + 1 : -1, y > 0 ? c - width : -1, y < height - 1 ? c + width : -1]) {
      if (j < 0 || seat[j] >= 0 || nation[j] !== nation[c]) continue;
      seat[j] = seat[c];
      queue[tail++] = j;
    }
  }
  // Pockets of a realm without a settlement fall to its capital.
  const capitalOf = new Map(w.nations.list.map((r) => [r.id, r.capital]));
  for (let i = 0; i < n; i++) if (seat[i] < 0 && nation[i] >= 0) seat[i] = capitalOf.get(nation[i]) ?? -1;

  const pairs = new Set<string>();
  const add = (a: number, b: number): void => {
    if (a >= 0 && b >= 0 && a !== b) pairs.add(a < b ? `${a},${b}` : `${b},${a}`);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (x < width - 1) add(seat[i], seat[i + 1]);
      if (y < height - 1) add(seat[i], seat[i + width]);
    }
  }
  for (const r of w.roads.routes) if (r.kind === 'sea') add(r.from, r.to);
  const adjacent = [...pairs].map((p) => p.split(',').map(Number) as [number, number]);
  adjacent.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  return { seat, adjacent };
}
