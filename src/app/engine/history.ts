import { capitalise as upFirst, list, theName, years as spanOf } from './words';
import { shiftName } from './cultures';
import { capitalise, word } from './language';
import { Rng } from './rng';
import { World } from './world';
import { Districts, buildDistricts } from './districts';
import { Calamities } from './calamities';

/** Years simulated by the chronicle. */
export const HISTORY_YEARS = 300;
const SNAPSHOT_EVERY = 10;

export type EventKind =
  | 'founding'
  | 'succession'
  | 'golden-age'
  | 'unrest'
  | 'treaty'
  | 'rivalry'
  | 'growth'
  | 'decline'
  | 'war'
  | 'battle'
  | 'conquest'
  | 'peace'
  | 'annexation'
  | 'rename'
  | 'plague'
  | 'famine'
  | 'eruption'
  | 'flood'
  | 'storm'
  | 'migration'
  | 'ruin'
  | 'foundation'
  | 'revolution'
  | 'proclamation'
  | 'faith'
  | 'schism'
  | 'conversion';

export interface HistoryEvent {
  year: number;
  kind: EventKind;
  /** Realm ids involved; the first is the subject. */
  realms: number[];
  /** Short factual line; Day 16's chronicle writer turns these into prose. */
  text: string;
}

export interface Ruler {
  name: string;
  epithet: string;
  from: number;
  to: number | null;
}

export interface RealmState {
  id: number;
  /** Current style and government (revolutions and proclamations change them). */
  fullName: string;
  government: string;
  population: number;
  wealth: number;
  army: number;
  /** 0 (collapse) … 1 (serene). */
  stability: number;
  rulers: Ruler[];
  alive: boolean;
  /** How the realm ended, if it did. */
  fate: string | null;
  /** Land area in cells at the end of the chronicle. */
  area: number;
  /** Label anchor (map cells) for the final territory. */
  x: number;
  y: number;
}

export interface Conquest {
  year: number;
  settlement: number;
  from: number;
  to: number;
}

export interface War {
  attacker: number;
  defender: number;
  start: number;
  end: number | null;
  name: string;
  /** Settlement ids that changed hands. */
  taken: number[];
}

export interface RealmSnapshot {
  year: number;
  population: number;
  wealth: number;
  army: number;
  stability: number;
  /** Realm title at the time, since revolutions and proclamations change it. */
  fullName: string;
}

export interface History {
  /** Name of the calendar era, e.g. "the Kailian Reckoning". */
  era: string;
  years: number;
  events: HistoryEvent[];
  realms: RealmState[];
  /** Per realm, a snapshot every 10 years. */
  snapshots: RealmSnapshot[][];
  /** Symmetric relations matrix in [-1, 1] at the end of the simulation. */
  relations: number[][];
  /** Realm pairs that share a land border or a sea lane. */
  neighbours: [number, number][];
  wars: War[];
  conquests: Conquest[];
  districts: Districts;
  /** Founding owner of each settlement (by id). */
  initialOwner: number[];
  /** Owner of each settlement at the end of the chronicle (by id). */
  owner: number[];
  /** Realm per land cell at the end of the chronicle. */
  territory: Int16Array;
  /** Settlement populations (by id) every 10 years; 0 before a foundation. */
  censuses: { year: number; pop: number[] }[];
}

/** Realm per cell for a given year, replaying conquests up to and including that year. */
export function territoryAt(h: History, year: number): Int16Array {
  const owner = h.initialOwner.slice();
  for (const c of h.conquests) if (c.year <= year) owner[c.settlement] = c.to;
  const t = new Int16Array(h.districts.seat.length).fill(-1);
  for (let i = 0; i < t.length; i++) {
    const s = h.districts.seat[i];
    if (s >= 0) t[i] = owner[s] ?? -1;
  }
  return t;
}

const EPITHETS = [
  'the Bold', 'the Wise', 'the Young', 'the Pious', 'the Fair', 'the Cruel', 'the Builder',
  'the Unready', 'the Lame', 'the Just', 'the Silent', 'the Great', 'the Red', 'the Generous',
  'the Navigator', 'the Scholar', 'Ironhand', 'the Peaceful', 'the Elder', 'Twice-Crowned',
];

/** Min-heap of events keyed by year, so later systems can schedule into the future. */
class EventQueue {
  private items: { year: number; seq: number; run: () => void }[] = [];
  private seq = 0;
  schedule(year: number, run: () => void): void {
    this.items.push({ year, seq: this.seq++, run });
    this.items.sort((a, b) => a.year - b.year || a.seq - b.seq);
  }
  /** Runs every event due on or before `year`. */
  drain(year: number): void {
    while (this.items.length && this.items[0].year <= year) this.items.shift()!.run();
  }
}

/** Realm pairs touching by land (4-neighbour territory contact) or linked by a sea lane. */
export function realmNeighbours(w: World): [number, number][] {
  const { width, height } = w.heightmap;
  const m = w.nations.map;
  const pairs = new Set<string>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = m[y * width + x];
      if (a < 0) continue;
      for (const j of [x < width - 1 ? y * width + x + 1 : -1, y < height - 1 ? (y + 1) * width + x : -1]) {
        const b = j >= 0 ? m[j] : -1;
        if (b >= 0 && b !== a) pairs.add(a < b ? `${a},${b}` : `${b},${a}`);
      }
    }
  }
  const nationOf = new Map(w.settlements.map((s) => [s.id, s.nation]));
  for (const r of w.roads.routes) {
    if (r.kind !== 'sea') continue;
    const a = nationOf.get(r.from) ?? -1;
    const b = nationOf.get(r.to) ?? -1;
    if (a >= 0 && b >= 0 && a !== b) pairs.add(a < b ? `${a},${b}` : `${b},${a}`);
  }
  return [...pairs].map((p) => p.split(',').map(Number) as [number, number]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
}

/**
 * Year-by-year simulation scaffold. Each realm tracks population, wealth, army and
 * stability; relations drift between neighbours; rulers live, die and are succeeded.
 * An event queue lets systems schedule consequences in later years. Wars, disasters and
 * migrations plug into this loop on the following days.
 */
export function simulateHistory(rng: Rng, w: World, years = HISTORY_YEARS): History {
  const realms = w.nations.list;
  const n = realms.length;
  const queue = new EventQueue();
  const events: HistoryEvent[] = [];
  const log = (year: number, kind: EventKind, ids: number[], text: string): void => {
    events.push({ year, kind, realms: ids, text });
  };

  const capitalCulture = (id: number): number => realms[id].culture;
  const rulerName = (r: Rng, id: number): string => {
    const base = capitalise(word(r, w.names.language, 1, 2));
    const c = capitalCulture(id);
    return c >= 0 ? shiftName(base, w.cultures.list[c].shifts) : base;
  };

  // --- Initial state ---------------------------------------------------------
  const ports = new Map<number, number>();
  for (const s of w.settlements) if (s.port && s.nation >= 0) ports.set(s.nation, (ports.get(s.nation) ?? 0) + 1);
  const state: RealmState[] = realms.map((r) => ({
    id: r.id,
    fullName: r.fullName,
    government: r.government,
    // Settlement totals cover towns; the countryside holds several times as many people.
    population: Math.max(1000, r.population * 3),
    wealth: 10 + (ports.get(r.id) ?? 0) * 6 + r.settlements,
    army: Math.round(r.population * 0.02),
    stability: 0.7,
    rulers: [],
    alive: true,
    fate: null,
    area: r.area,
    x: r.x,
    y: r.y,
  }));

  // --- Districts & ownership ---------------------------------------------------
  const districts = buildDistricts(w);
  const byId = new Map(w.settlements.map((s) => [s.id, s]));
  // Settlements founded during the chronicle join later, so fall back to a search.
  const settlementById = {
    get: (id: number) => byId.get(id) ?? w.settlements.find((s) => s.id === id),
  };
  const owner: number[] = [];
  for (const s of w.settlements) owner[s.id] = s.nation;
  const initialOwner = owner.slice();
  const pop: number[] = [];
  const pop0: number[] = [];
  for (const s of w.settlements) pop[s.id] = pop0[s.id] = s.population;
  const seatArea = new Map<number, number>();
  for (const seat of districts.seat) if (seat >= 0) seatArea.set(seat, (seatArea.get(seat) ?? 0) + 1);
  const conquests: Conquest[] = [];
  const wars: War[] = [];
  const atWar = new Map<number, War>();
  const currentNeighbours = (): [number, number][] => {
    const set = new Set<string>();
    for (const [p, q] of districts.adjacent) {
      const a = owner[p];
      const b = owner[q];
      if (a >= 0 && b >= 0 && a !== b && state[a].alive && state[b].alive) set.add(a < b ? `${a},${b}` : `${b},${a}`);
    }
    return [...set].map((k) => k.split(',').map(Number) as [number, number]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  };

  const neighbours = realmNeighbours(w);
  const rel: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (const [a, b] of neighbours) {
    const same = realms[a].culture >= 0 && realms[a].culture === realms[b].culture;
    const v = same ? 0.25 : -0.1;
    rel[a][b] = rel[b][a] = v;
  }

  const crowning = (id: number, year: number): void => {
    const r = rng.fork(`ruler:${id}:${year}`);
    const prev = state[id].rulers.at(-1);
    if (prev) prev.to = year;
    const ruler: Ruler = { name: rulerName(r, id), epithet: r.pick(EPITHETS), from: year, to: null };
    state[id].rulers.push(ruler);
    const reign = r.int(6, 42);
    queue.schedule(year + reign, () => {
      if (year + reign >= years || !state[id].alive) return;
      const heir = state[id].rulers.at(-1)!;
      const disputed = r.chance(0.25 + (1 - state[id].stability) * 0.4);
      crowning(id, year + reign);
      const next = state[id].rulers.at(-1)!;
      if (disputed) {
        state[id].stability = Math.max(0, state[id].stability - 0.2);
        log(year + reign, 'succession', [id], `${heir.name} ${heir.epithet} of ${realms[id].name} died; the succession of ${next.name} was disputed`);
      } else {
        log(year + reign, 'succession', [id], `${next.name} succeeded ${heir.name} ${heir.epithet} in ${realms[id].name}`);
      }
    });
    return;
  };

  for (const r of realms) {
    const cap = w.settlements.find((s) => s.id === r.capital);
    crowning(r.id, 0);
    const ruler = state[r.id].rulers[0];
    log(0, 'founding', [r.id], `${r.fullName} was founded at ${cap?.name ?? 'its capital'} under ${ruler.name} ${ruler.epithet}`);
  }

  const snapshots: RealmSnapshot[][] = realms.map(() => []);
  const censuses: History['censuses'] = [];
  const snap = (year: number): void => {
    for (const s of state) {
      snapshots[s.id].push({
        year,
        population: Math.round(s.population),
        wealth: Math.round(s.wealth),
        army: Math.round(s.army),
        stability: Math.round(s.stability * 100) / 100,
        fullName: s.fullName,
      });
    }
    const census: number[] = [];
    for (const t of w.settlements) census[t.id] = t.ruined !== undefined ? 0 : Math.round(pop[t.id] ?? 0);
    censuses.push({ year, pop: census });
  };
  snap(0);

  // Diplomatic standing per neighbour pair, with hysteresis so a relation hovering near a
  // threshold doesn't produce a treaty every few years.
  const standing = new Map<string, 'friend' | 'enemy' | 'neutral'>();
  for (const [a, b] of neighbours) standing.set(`${a},${b}`, 'neutral');

  // --- War machinery -------------------------------------------------------------
  const wr = rng.fork('war');
  const warName = (a: number, b: number): string => {
    const kinds = ['War', 'War', 'Border War', 'War of the Marches', 'Long War', 'Crown War'];
    const k = wr.pick(kinds);
    return k === 'War' ? `the ${realms[a].name}–${realms[b].name} War` : `the ${k} of ${realms[b].name}`;
  };
  const distanceToRealm = (sid: number, realm: number): number => {
    const s = settlementById.get(sid)!;
    let best = Infinity;
    for (const t of w.settlements) if (owner[t.id] === realm) best = Math.min(best, Math.hypot(t.x - s.x, t.y - s.y));
    return best;
  };
  const transfer = (sid: number, to: number, year: number): void => {
    const from = owner[sid];
    const s = settlementById.get(sid)!;
    owner[sid] = to;
    conquests.push({ year, settlement: sid, from, to });
    const people = pop[sid] * 3;
    state[from].population = Math.max(500, state[from].population - people);
    state[to].population += people;
    // A conqueror of another people may rename the place in its own dialect.
    const ruling = realms[to].culture;
    if (ruling >= 0 && ruling !== s.culture && wr.chance(0.35)) {
      const old = s.name;
      const renamed = shiftName(old, w.cultures.list[ruling].shifts);
      if (renamed !== old && !w.settlements.some((t) => t.name === renamed)) {
        s.name = renamed;
        log(year, 'rename', [to], `The ${w.cultures.list[ruling].name} renamed ${old} as ${renamed}`);
      }
    }
  };
  const endWar = (war: War, year: number, text: string): void => {
    war.end = year;
    atWar.delete(war.attacker);
    atWar.delete(war.defender);
    rel[war.attacker][war.defender] = rel[war.defender][war.attacker] = -0.2;
    standing.set(war.attacker < war.defender ? `${war.attacker},${war.defender}` : `${war.defender},${war.attacker}`, 'neutral');
    log(year, 'peace', [war.attacker, war.defender], text);
  };
  const fight = (war: War, year: number): void => {
    const A = state[war.attacker];
    const D = state[war.defender];
    // Defenders fight better at home; stability is morale.
    const pa = A.army * (0.6 + A.stability * 0.6) * wr.range(0.7, 1.3);
    const pd = D.army * (0.7 + D.stability * 0.6) * 1.15 * wr.range(0.7, 1.3);
    const attackerWins = pa > pd;
    const [win, lose] = attackerWins ? [A, D] : [D, A];
    lose.army *= wr.range(0.7, 0.88);
    win.army *= wr.range(0.88, 0.96);
    lose.stability = Math.max(0, lose.stability - 0.05);
    A.stability = Math.max(0, A.stability - 0.01);
    D.stability = Math.max(0, D.stability - 0.02);

    if (attackerWins) {
      // Take the defender's district nearest the attacker's lands; the capital falls last.
      const held = w.settlements.filter((s) => owner[s.id] === war.defender && s.founded === undefined);
      const capital = realms[war.defender].capital;
      const targets = held.length > 1 ? held.filter((s) => s.id !== capital) : held;
      const target = targets
        .map((s) => ({ s, d: distanceToRealm(s.id, war.attacker) }))
        .sort((p, q) => p.d - q.d || q.s.population - p.s.population)[0]?.s;
      if (target) {
        const big = target.rank !== 'village';
        if (big) log(year, 'battle', [war.attacker, war.defender], `${realms[war.attacker].name} besieged and took ${target.name} from ${realms[war.defender].name}`);
        transfer(target.id, war.attacker, year);
        war.taken.push(target.id);
        // Villages around a captured town usually follow it.
        if (target.id === capital) {
          for (const s of w.settlements) if (owner[s.id] === war.defender) transfer(s.id, war.attacker, year);
          D.alive = false;
          D.fate = `annexed by ${theName(A.fullName)} in ${year}`;
          D.army = 0;
          const last = D.rulers.at(-1);
          if (last) last.to = year;
          log(year, 'annexation', [war.attacker, war.defender], `${upFirst(theName(D.fullName))} fell; its capital ${target.name} was annexed by ${realms[war.attacker].name}`);
          war.end = year;
          atWar.delete(war.attacker);
          atWar.delete(war.defender);
          return;
        }
      }
    } else if (wr.chance(0.25)) {
      log(year, 'battle', [war.defender, war.attacker], `${realms[war.defender].name} threw back the armies of ${realms[war.attacker].name}`);
    }

    // Peace comes with exhaustion, time, or a lopsided result.
    const length = year - war.start;
    const exhausted = A.army < D.army * 0.6 || A.stability < 0.3;
    if (exhausted || wr.chance(Math.min(0.5, 0.08 + length * 0.04))) {
      const taken = war.taken.filter((id) => owner[id] === war.attacker).map((id) => settlementById.get(id)!.name);
      const terms = taken.length
        ? `${realms[war.defender].name} ceded ${taken.length > 3 ? `${taken.length} towns and villages` : list(taken)}`
        : 'with no change of borders';
      endWar(war, year, `Peace ended ${war.name} after ${spanOf(length)}${taken.length ? '; ' : ', '}${terms}`);
    }
  };

  // --- Calamities & society --------------------------------------------------------
  const areaShare = (): number[] => {
    const a = new Array<number>(n).fill(0);
    let total = 0;
    for (const [seat, cells] of seatArea) {
      const o = owner[seat];
      if (o >= 0) a[o] += cells;
      total += cells;
    }
    return a.map((v) => v / (total || 1));
  };
  const calamities = new Calamities({
    w,
    rng,
    state,
    owner,
    pop,
    pop0,
    log,
    neighbours: () => currentNeighbours(),
    areaShare,
  });
  calamities.districtSeat = districts.seat;

  // --- Yearly loop -----------------------------------------------------------
  const yr = rng.fork('years');
  const growthOf = new Array<number>(n).fill(0);
  const golden = new Array<number>(n).fill(-100);
  const unrest = new Array<number>(n).fill(-100);
  for (let year = 1; year <= years; year++) {
    queue.drain(year);
    for (const s of state) {
      if (!s.alive) continue;
      const growth = 0.004 + 0.006 * s.stability + yr.range(-0.004, 0.004);
      s.population *= 1 + growth;
      growthOf[s.id] = growth;
      s.wealth = Math.max(1, s.wealth * (1 + 0.01 * (s.stability - 0.45)) + yr.range(-0.5, 0.6));
      s.army += (s.population * 0.01 - s.army) * 0.05;
      // Stability mean-reverts toward 0.65 with noise.
      s.stability = Math.max(0, Math.min(1, s.stability + (0.65 - s.stability) * 0.05 + yr.range(-0.03, 0.03)));

      if (s.stability > 0.8 && s.wealth > 25 && year - golden[s.id] > 60) {
        golden[s.id] = year;
        log(year, 'golden-age', [s.id], `A golden age began in ${realms[s.id].name} under ${s.rulers.at(-1)!.name}`);
      }
      if (s.stability < 0.35 && year - unrest[s.id] > 25) {
        unrest[s.id] = year;
        log(year, 'unrest', [s.id], `Unrest spread through ${realms[s.id].name}`);
      }
    }

    for (const t of w.settlements) {
      const o = owner[t.id];
      if (o >= 0 && t.ruined === undefined) pop[t.id] *= 1 + growthOf[o];
    }
    calamities.tick(year);

    // --- Wars ---------------------------------------------------------------
    const nb = currentNeighbours();
    for (const [a, b] of nb) {
      if (atWar.has(a) || atWar.has(b)) continue;
      const sa = state[a];
      const sb = state[b];
      const [strong, weak] = sa.army >= sb.army ? [a, b] : [b, a];
      const edge = Math.min(2.5, state[strong].army / Math.max(1, state[weak].army));
      const foreign = realms[a].culture !== realms[b].culture;
      // Hostility, an army edge, a foreign people and a tottering neighbour all invite war.
      const pDeclare =
        0.002 +
        Math.max(0, -rel[a][b]) * 0.035 * edge +
        (foreign ? 0.004 : 0) +
        (state[weak].stability < 0.4 ? 0.02 : 0);
      if (!wr.chance(pDeclare)) continue;
      const war: War = {
        attacker: strong,
        defender: weak,
        start: year,
        end: null,
        name: warName(strong, weak),
        taken: [],
      };
      wars.push(war);
      atWar.set(strong, war);
      atWar.set(weak, war);
      log(year, 'war', [strong, weak], `${realms[strong].name} declared war on ${realms[weak].name}, beginning ${war.name}`);
    }
    for (const war of [...new Set(atWar.values())]) {
      if (war.start === year) continue;
      fight(war, year);
    }

    // Relations drift; crossing thresholds is newsworthy.
    for (const [a, b] of currentNeighbours()) {
      if (!standing.has(`${a},${b}`)) standing.set(`${a},${b}`, 'neutral');
      const before = rel[a][b];
      const after = Math.max(-1, Math.min(1, before * 0.98 + yr.range(-0.08, 0.08)));
      rel[a][b] = rel[b][a] = after;
      void before;
      const key = `${a},${b}`;
      const st = standing.get(key)!;
      if (st !== 'friend' && after >= 0.5) {
        standing.set(key, 'friend');
        log(year, 'treaty', [a, b], `${realms[a].name} and ${realms[b].name} swore a treaty of friendship`);
      } else if (st !== 'enemy' && after <= -0.5) {
        standing.set(key, 'enemy');
        log(year, 'rivalry', [a, b], `Enmity grew between ${realms[a].name} and ${realms[b].name}`);
      } else if ((st === 'friend' && after < 0.1) || (st === 'enemy' && after > -0.1)) {
        standing.set(key, 'neutral');
      }
    }
    if (year % SNAPSHOT_EVERY === 0) snap(year);
  }

  const eraRng = rng.fork('era');
  const first = realms.length
    ? [...realms].sort((a, b) => b.area - a.area)[0]
    : null;
  const era = first
    ? `the ${capitalise(first.name)} Reckoning`
    : `the ${capitalise(word(eraRng, w.names.language, 1, 2))} Reckoning`;

  // Final territory, areas and label anchors.
  const territory = new Int16Array(districts.seat.length).fill(-1);
  const sx = new Float64Array(n);
  const sy = new Float64Array(n);
  const area = new Int32Array(n);
  const { width } = w.heightmap;
  for (let i = 0; i < territory.length; i++) {
    const seat = districts.seat[i];
    if (seat < 0) continue;
    const o = owner[seat];
    territory[i] = o;
    if (o < 0) continue;
    area[o]++;
    sx[o] += (i % width) + 0.5;
    sy[o] += Math.floor(i / width) + 0.5;
  }
  for (const st of state) {
    st.area = area[st.id];
    if (!area[st.id]) continue;
    const cx = sx[st.id] / area[st.id];
    const cy = sy[st.id] / area[st.id];
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < territory.length; i += 2) {
      if (territory[i] !== st.id) continue;
      const d = Math.hypot((i % width) + 0.5 - cx, Math.floor(i / width) + 0.5 - cy);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      st.x = (best % width) + 0.5;
      st.y = Math.floor(best / width) + 0.5;
    }
  }
  // Settlements now answer to their final masters.
  for (const s of w.settlements) {
    s.population = Math.round(pop[s.id] / 10) * 10;
    if (s.founded !== undefined) {
      const i = Math.floor(s.y) * width + Math.floor(s.x);
      owner[s.id] = territory[i];
    }
    s.nation = owner[s.id];
    s.capital = s.nation >= 0 && state[s.nation].alive && realms[s.nation].capital === s.id;
  }

  events.sort((a, b) => a.year - b.year);
  return {
    era,
    years,
    events,
    realms: state,
    snapshots,
    relations: rel,
    neighbours,
    wars,
    conquests,
    districts,
    initialOwner,
    owner,
    territory,
    censuses,
  };
}
