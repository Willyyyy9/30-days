import { shiftName } from './cultures';
import { capitalise, word } from './language';
import { Rng } from './rng';
import { World } from './world';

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
  | 'decline';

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
  population: number;
  wealth: number;
  army: number;
  /** 0 (collapse) … 1 (serene). */
  stability: number;
  rulers: Ruler[];
}

export interface RealmSnapshot {
  year: number;
  population: number;
  wealth: number;
  army: number;
  stability: number;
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
    // Settlement totals cover towns; the countryside holds several times as many people.
    population: Math.max(1000, r.population * 3),
    wealth: 10 + (ports.get(r.id) ?? 0) * 6 + r.settlements,
    army: Math.round(r.population * 0.02),
    stability: 0.7,
    rulers: [],
  }));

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
      if (year + reign >= years) return;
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
  const snap = (year: number): void => {
    for (const s of state) {
      snapshots[s.id].push({
        year,
        population: Math.round(s.population),
        wealth: Math.round(s.wealth),
        army: Math.round(s.army),
        stability: Math.round(s.stability * 100) / 100,
      });
    }
  };
  snap(0);

  // Diplomatic standing per neighbour pair, with hysteresis so a relation hovering near a
  // threshold doesn't produce a treaty every few years.
  const standing = new Map<string, 'friend' | 'enemy' | 'neutral'>();
  for (const [a, b] of neighbours) standing.set(`${a},${b}`, 'neutral');

  // --- Yearly loop -----------------------------------------------------------
  const yr = rng.fork('years');
  const golden = new Array<number>(n).fill(-100);
  const unrest = new Array<number>(n).fill(-100);
  for (let year = 1; year <= years; year++) {
    queue.drain(year);
    for (const s of state) {
      const growth = 0.004 + 0.006 * s.stability + yr.range(-0.004, 0.004);
      s.population *= 1 + growth;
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

    // Relations drift; crossing thresholds is newsworthy.
    for (const [a, b] of neighbours) {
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

  events.sort((a, b) => a.year - b.year);
  return { era, years, events, realms: state, snapshots, relations: rel, neighbours };
}
