import type { World } from './world';
import type { Route, RouteKind } from './roads';
import type { Settlement } from './settlements';
import { BIOMES } from './biomes';
import { riverThreshold } from './hydrology';
import { ELEVATION_SCALE_M } from './inspect';
import { Rng } from './rng';
import { capitalise, list, theName } from './words';

const KM_PER_CELL = 5;
/** Kilometres a traveller covers in a day on each kind of route. */
const KM_PER_DAY: Record<RouteKind, number> = { road: 32, track: 20, sea: 110 };
/** Days spent waiting in port for a ship. */
const PORT_WAIT = 1;

export interface Leg {
  from: Settlement;
  to: Settlement;
  kind: RouteKind;
  km: number;
  days: number;
  /** Polyline in map cells, oriented from → to. */
  points: [number, number][];
  /** Land kinds crossed, in order, without repeats (e.g. ["grassland", "temperate forest"]). */
  country: string[];
  /** Named rivers forded or bridged (unnamed ones count only towards `streams`). */
  rivers: string[];
  streams: number;
  /** Highest point of the leg, metres. */
  summit: number;
  /** Realms entered along the way (by full name), in order. */
  borders: string[];
}

export interface Journey {
  from: Settlement;
  to: Settlement;
  legs: Leg[];
  km: number;
  days: number;
}

/** Towns that lie on the road and sea network, so a journey can start or end there. */
/** Ids of the towns reachable from a town by road, track or sea lane (itself included). */
export function reachableFrom(w: World, id: number): Set<number> {
  const seen = new Set([id]);
  const queue = [id];
  while (queue.length) {
    const c = queue.pop()!;
    for (const r of w.roads.routes) {
      const n = r.from === c ? r.to : r.to === c ? r.from : -1;
      if (n >= 0 && !seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen;
}

export function connectedTowns(w: World): Settlement[] {
  const on = new Set<number>();
  for (const r of w.roads.routes) on.add(r.from).add(r.to);
  return w.settlements.filter((s) => on.has(s.id) && s.ruined === undefined);
}

/** The quickest way between two towns along roads, tracks and sea lanes, or null if none. */
export function planJourney(w: World, fromId: number, toId: number): Journey | null {
  const byId = new Map(w.settlements.map((s) => [s.id, s]));
  const from = byId.get(fromId);
  const to = byId.get(toId);
  if (!from || !to || fromId === toId) return null;
  const edges = new Map<number, { route: Route; next: number; days: number }[]>();
  const add = (a: number, route: Route, b: number): void => {
    const km = route.length * KM_PER_CELL;
    const days = km / KM_PER_DAY[route.kind] + (route.kind === 'sea' ? PORT_WAIT : 0);
    if (!edges.has(a)) edges.set(a, []);
    edges.get(a)!.push({ route, next: b, days });
  };
  for (const r of w.roads.routes) {
    add(r.from, r, r.to);
    add(r.to, r, r.from);
  }
  // Dijkstra over towns (few hundred nodes: a plain scan is quick enough).
  const best = new Map<number, number>([[fromId, 0]]);
  const via = new Map<number, { prev: number; route: Route }>();
  const done = new Set<number>();
  for (;;) {
    let c = -1;
    let cd = Infinity;
    for (const [id, d] of best) if (!done.has(id) && d < cd) [c, cd] = [id, d];
    if (c < 0 || c === toId) break;
    done.add(c);
    for (const e of edges.get(c) ?? []) {
      const nd = cd + e.days;
      if (nd < (best.get(e.next) ?? Infinity)) {
        best.set(e.next, nd);
        via.set(e.next, { prev: c, route: e.route });
      }
    }
  }
  if (!via.has(toId)) return null;
  const hops: { a: number; b: number; route: Route }[] = [];
  for (let k = toId; k !== fromId; ) {
    const v = via.get(k)!;
    hops.unshift({ a: v.prev, b: k, route: v.route });
    k = v.prev;
  }
  const legs = hops.map((h) => describeLeg(w, byId.get(h.a)!, byId.get(h.b)!, h.route));
  return {
    from,
    to,
    legs,
    km: legs.reduce((s, l) => s + l.km, 0),
    days: legs.reduce((s, l) => s + l.days, 0),
  };
}

function describeLeg(w: World, from: Settlement, to: Settlement, route: Route): Leg {
  const points = route.from === from.id ? route.points : [...route.points].reverse();
  const km = route.length * KM_PER_CELL;
  const days = km / KM_PER_DAY[route.kind] + (route.kind === 'sea' ? PORT_WAIT : 0);
  const { width, height, data, seaLevel } = w.heightmap;
  const country: string[] = [];
  const rivers: string[] = [];
  const borders: string[] = [];
  let streams = 0;
  let summit = 0;
  let wasRiver = false;
  let owner = w.history.owner[from.id];
  let candidate = -1;
  let run = 0;
  const threshold = riverThreshold(w.heightmap);
  const named = w.names.features.filter((f) => f.kind === 'river' && f.path);
  for (const [px, py] of densify(points)) {
    const x = Math.max(0, Math.min(width - 1, Math.round(px)));
    const y = Math.max(0, Math.min(height - 1, Math.round(py)));
    const i = y * width + x;
    if (route.kind === 'sea' || data[i] <= seaLevel) continue;
    summit = Math.max(summit, (data[i] - seaLevel) * ELEVATION_SCALE_M);
    const biome = BIOMES[w.biomes.map[i]].name.toLowerCase();
    if (country.at(-1) !== biome) country.push(biome);
    const river = w.hydrology.flow[i] > threshold && !w.hydrology.lake[i];
    if (river && !wasRiver) {
      const name = named.find((f) => f.path!.some(([rx, ry]) => Math.abs(rx - x) <= 2 && Math.abs(ry - y) <= 2))?.name;
      if (name && !rivers.includes(name)) rivers.push(name);
      else if (!name) streams++;
    }
    wasRiver = river;
    // A border counts once the road has stayed in the new realm for a while, so a
    // road that runs along a frontier does not hop back and forth across it.
    const o = w.history.territory[i];
    if (o >= 0 && o !== owner) {
      run = o === candidate ? run + 1 : 1;
      candidate = o;
      if (run >= 8) {
        owner = o;
        const realm = w.history.realms[o];
        if (realm && !borders.includes(realm.fullName) && o !== w.history.owner[from.id]) borders.push(realm.fullName);
      }
    } else if (o === owner) run = 0;
  }
  return { from, to, kind: route.kind, km, days, points, country: tidy(country), rivers, streams, summit, borders };
}

/** Points every cell or so along a polyline, so nothing narrow is stepped over. */
function densify(points: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 1; k < points.length; k++) {
    const [ax, ay] = points[k - 1];
    const [bx, by] = points[k];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 2));
    for (let t = 0; t < n; t++) out.push([ax + ((bx - ax) * t) / n, ay + ((by - ay) * t) / n]);
  }
  if (points.length) out.push(points[points.length - 1]);
  return out;
}

/** Drops one-cell flickers between two kinds of land (A B A → A), keeping the order. */
function tidy(kinds: string[]): string[] {
  const seen: string[] = [];
  for (const k of kinds) if (!seen.includes(k)) seen.push(k);
  return seen.slice(0, 4);
}

const dayWords = (d: number): string => {
  const n = Math.max(1, Math.round(d));
  return n === 1 ? 'a day' : n === 2 ? 'two days' : n === 3 ? 'three days' : `${n} days`;
};
const km = (n: number): string => `${Math.round(n / 5) * 5} km`;

/** A good first journey for a world: from its greatest town to the farthest town reachable from it. */
export function suggestJourney(w: World): Journey | null {
  const towns = connectedTowns(w);
  // Start from the greatest town whose network reaches at least one other town or city.
  for (const from of towns.slice(0, 8)) {
    const reach = reachableFrom(w, from.id);
    const far = towns
      .filter((t) => t.id !== from.id && reach.has(t.id))
      .sort((a, b) => (b.rank !== 'village' ? 1 : 0) - (a.rank !== 'village' ? 1 : 0) || Math.hypot(b.x - from.x, b.y - from.y) - Math.hypot(a.x - from.x, a.y - from.y));
    if (!far.length) continue;
    const j = planJourney(w, from.id, far[0].id);
    if (j) return j;
  }
  return null;
}

/** The journey told as a traveller's account: an opening, one paragraph per leg, an arrival. */
export function travelogue(w: World, j: Journey): string[] {
  const rng = new Rng(`travel ${w.seed} ${j.from.id} ${j.to.id}`);
  const realmOf = (s: Settlement): string | null => {
    const r = w.history.realms[w.history.owner[s.id]];
    return r ? theName(r.fullName) : null;
  };
  const faithOf = (s: Settlement): string | null => {
    const f = w.religions.list[w.religions.faithOf[s.id]];
    return f ? f.name.replace(/^the /i, '') : null;
  };
  const sea = w.names.features.find((f) => f.kind === 'sea')?.name;
  const out: string[] = [];
  const startRealm = realmOf(j.from);
  out.push(
    `From ${j.from.name}${startRealm ? ` in ${startRealm}` : ''} to ${j.to.name} is ${km(j.km)} by the way travellers go, ` +
      `${dayWords(j.days)} on the road${j.legs.some((l) => l.kind === 'sea') ? ' and at sea' : ''}, ` +
      `with ${j.legs.length === 1 ? 'no stop between' : `${j.legs.length - 1 === 1 ? 'one stop' : `${j.legs.length - 1} stops`} on the way`}.`,
  );
  j.legs.forEach((leg, n) => {
    const s: string[] = [];
    const first = n === 0;
    const set = first ? rng.pick(['Setting out from', 'Leaving', 'Departing']) : rng.pick(['From', 'Onward from', 'Out of']);
    if (leg.kind === 'sea') {
      s.push(
        `${set} ${leg.from.name}, the traveller waits for a ship and sails ${km(leg.km)}${sea ? ` across the ${sea}` : ''} to ${leg.to.name}, ` +
          `${rng.pick(['a passage of', 'some', 'a crossing of'])} ${dayWords(leg.days - PORT_WAIT)} with fair winds.`,
      );
    } else {
      const way = leg.kind === 'road' ? rng.pick(['the high road', 'the road', 'the king’s way', 'the paved road']) : rng.pick(['a cart track', 'a drovers’ track', 'a footpath']);
      s.push(`${set} ${leg.from.name}, ${way} runs ${km(leg.km)} to ${leg.to.name}, ${dayWords(leg.days)} on foot.`);
      if (leg.country.length) {
        const lead = leg.country.length === 1 ? `It keeps to ${leg.country[0]} all the way` : `It passes through ${list(leg.country)}`;
        s.push(`${lead}${leg.summit > 1500 ? `, climbing as high as ${Math.round(leg.summit / 50) * 50} m` : ''}.`);
      }
      const crossings: string[] = leg.rivers.map((r) => `the ${r}`);
      if (leg.streams) crossings.push(leg.streams === 1 ? 'a nameless stream' : `${leg.streams} nameless streams`);
      if (crossings.length) s.push(`${capitalise(rng.pick(['it fords', 'it crosses', 'there are bridges over']))} ${list(crossings)}.`);
    }
    for (const b of leg.borders) s.push(`${rng.pick(['At the border the traveller enters', 'Here begins', 'A boundary stone marks the edge of'])} ${theName(b)}.`);
    const last = n === j.legs.length - 1;
    if (!last) {
      const faith = faithOf(leg.to);
      const notes = [`${leg.to.name} is a ${leg.to.rank} of ${leg.to.population.toLocaleString('en-GB')}`];
      if (faith && rng.chance(0.5)) notes.push(`where the ${faith} is kept`);
      s.push(`${notes.join(', ')}; ${rng.pick(['a good place to rest', 'travellers stay a night', 'the inns are crowded on market days', 'fresh horses can be had'])}.`);
    }
    out.push(s.join(' '));
  });
  const endRealm = realmOf(j.to);
  const endFaith = faithOf(j.to);
  out.push(
    `At last, ${j.to.name}: a ${j.to.rank} of ${j.to.population.toLocaleString('en-GB')} ${j.to.site === 'inland' ? 'inland' : `by the ${j.to.site}`}` +
      `${endRealm ? `, in ${endRealm}` : ''}${endFaith ? `, keeping the ${endFaith}` : ''}.`,
  );
  return out;
}
