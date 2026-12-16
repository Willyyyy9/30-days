import { HistoryEvent, territoryAt } from './history';
import { Settlement } from './settlements';
import { World } from './world';

/** A realm as it stood in a given year. */
export interface RealmAt {
  id: number;
  fullName: string;
  /** Land area in cells. */
  area: number;
  population: number;
  /** Label anchor: the owned cell nearest the territory's centroid. */
  x: number;
  y: number;
}

/** The whole political picture of a world in one year of its chronicle. */
export interface WorldAt {
  year: number;
  territory: Int16Array;
  /** Settlements standing (or lying in ruin) that year, with that year's owner and capital flags. */
  settlements: Settlement[];
  /** Realms holding land that year, largest first. */
  realms: RealmAt[];
  /** The most recent events up to and including the year, newest first. */
  recent: HistoryEvent[];
}

/**
 * Reconstructs the map at `year` from the recorded history: borders replay
 * conquests, settlements appear when founded and crumble when ruined, and
 * realm titles follow the decennial snapshots.
 */
export function worldAt(w: World, year: number, recentCount = 4): WorldAt {
  const h = w.history;
  const y = Math.max(0, Math.min(h.years, Math.round(year)));
  const territory = territoryAt(h, y);
  const owner = h.initialOwner.slice();
  for (const c of h.conquests) if (c.year <= y) owner[c.settlement] = c.to;

  const { width } = w.heightmap;
  const n = w.nations.list.length;
  const area = new Int32Array(n);
  const sx = new Float64Array(n);
  const sy = new Float64Array(n);
  for (let i = 0; i < territory.length; i++) {
    const o = territory[i];
    if (o < 0) continue;
    area[o]++;
    sx[o] += (i % width) + 0.5;
    sy[o] += Math.floor(i / width) + 0.5;
  }

  const settlements: Settlement[] = [];
  for (const s of w.settlements) {
    if (s.founded !== undefined && s.founded > y) continue;
    const ruined = s.ruined !== undefined && s.ruined <= y ? s.ruined : undefined;
    let nation = owner[s.id];
    if (nation === undefined) {
      // Foundations are not district seats; they answer to whoever holds their land.
      nation = territory[Math.floor(s.y) * width + Math.floor(s.x)];
    }
    const capital = nation >= 0 && area[nation] > 0 && w.nations.list[nation].capital === s.id;
    settlements.push({ ...s, ruined, nation, capital });
  }

  const pop = new Float64Array(n);
  for (const s of settlements) if (s.nation >= 0 && s.ruined === undefined) pop[s.nation] += s.population;

  const realms: RealmAt[] = [];
  for (let id = 0; id < n; id++) {
    if (!area[id]) continue;
    const cx = sx[id] / area[id];
    const cy = sy[id] / area[id];
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < territory.length; i += 2) {
      if (territory[i] !== id) continue;
      const d = Math.hypot((i % width) + 0.5 - cx, Math.floor(i / width) + 0.5 - cy);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const snaps = h.snapshots[id];
    let snap = snaps[0];
    for (const s of snaps) if (s.year <= y) snap = s;
    realms.push({
      id,
      fullName: snap?.fullName ?? h.realms[id].fullName,
      area: area[id],
      population: snap ? snap.population : Math.round(pop[id]),
      x: best >= 0 ? (best % width) + 0.5 : cx,
      y: best >= 0 ? Math.floor(best / width) + 0.5 : cy,
    });
  }
  realms.sort((a, b) => b.area - a.area);

  const recent: HistoryEvent[] = [];
  for (let i = h.events.length - 1; i >= 0 && recent.length < recentCount; i--) {
    if (h.events[i].year <= y) recent.push(h.events[i]);
  }
  return { year: y, territory, settlements, realms, recent };
}
