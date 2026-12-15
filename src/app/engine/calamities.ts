import { shiftName } from './cultures';
import { Namer } from './language';
import { pickGovernment } from './nations';
import { Rng } from './rng';
import { Settlement, habitability } from './settlements';
import { World } from './world';
import type { EventKind, RealmState } from './history';

/** What the calamity & society systems need from the running simulation. */
export interface SimContext {
  w: World;
  rng: Rng;
  state: RealmState[];
  /** Current owner realm per settlement id. */
  owner: number[];
  /** Current population per settlement id. */
  pop: number[];
  /** Founding population per settlement id. */
  pop0: number[];
  log: (year: number, kind: EventKind, realms: number[], text: string) => void;
  neighbours: () => [number, number][];
  /** Realm area share of all claimed land, by realm id. */
  areaShare: () => number[];
}

const DISEASES = ['Fever', 'Pox', 'Sweat', 'Cough', 'Blight', 'Flux', 'Pestilence'];
const COLOURS = ['Grey', 'Red', 'Black', 'White', 'Yellow', 'Weeping', 'Burning', 'Silent'];

/**
 * Plagues, famines, natural disasters, migrations, the rise and ruin of towns, and
 * revolutions. Runs once per simulated year after the economy tick.
 */
export class Calamities {
  private readonly r: Rng;
  private readonly graph = new Map<number, number[]>();
  private readonly byId = new Map<number, Settlement>();
  private plague: { name: string; front: number[]; hit: Set<number>; dead: number; start: number } | null = null;
  private readonly lastFamine: number[];
  private readonly lastRevolt: number[];
  private readonly hab: Float32Array;
  private readonly namer: Namer;
  private nextId: number;

  constructor(private readonly c: SimContext) {
    this.r = c.rng.fork('calamities');
    for (const s of c.w.settlements) this.byId.set(s.id, s);
    for (const route of c.w.roads.routes) {
      this.link(route.from, route.to);
      this.link(route.to, route.from);
    }
    this.lastFamine = c.state.map(() => -100);
    this.lastRevolt = c.state.map(() => -100);
    const w = c.w;
    this.hab = habitability(w.heightmap, w.climate, w.biomes, w.hydrology);
    this.namer = new Namer(this.r.fork('new-towns'), w.names.language);
    this.namer.reserve(w.settlements.map((s) => s.name));
    this.nextId = Math.max(-1, ...w.settlements.map((s) => s.id)) + 1;
  }

  private link(a: number, b: number): void {
    if (!this.graph.has(a)) this.graph.set(a, []);
    this.graph.get(a)!.push(b);
  }

  /** Removes a fraction of a settlement's people, charging the realm (countryside included). */
  private kill(sid: number, frac: number): number {
    const { pop, owner, state } = this.c;
    const lost = pop[sid] * frac;
    pop[sid] -= lost;
    const o = owner[sid];
    if (o >= 0) state[o].population = Math.max(500, state[o].population - lost * 3);
    return lost * 3;
  }

  private realmName(id: number): string {
    return this.c.w.nations.list[id].name;
  }

  tick(year: number): void {
    this.plagues(year);
    this.famines(year);
    this.disasters(year);
    this.ruins(year);
    this.foundations(year);
    this.revolutions(year);
  }

  private plagues(year: number): void {
    const { w, owner, state, log } = this.c;
    const r = this.r;
    if (!this.plague && r.chance(0.006)) {
      const ports = w.settlements.filter((s) => s.port && !s.ruined && owner[s.id] >= 0 && state[owner[s.id]].alive);
      if (ports.length) {
        const start = r.pick(ports);
        const name = `the ${r.pick(COLOURS)} ${r.pick(DISEASES)}`;
        this.plague = { name, front: [start.id], hit: new Set([start.id]), dead: 0, start: year };
        log(year, 'plague', [owner[start.id]], `${cap(name)} came ashore at ${start.name}`);
      }
    }
    const p = this.plague;
    if (!p) return;
    const next: number[] = [];
    for (const sid of p.front) {
      p.dead += this.kill(sid, r.range(0.12, 0.35));
      const o = owner[sid];
      if (o >= 0) state[o].stability = Math.max(0, state[o].stability - 0.02);
      for (const nb of this.graph.get(sid) ?? []) {
        if (!p.hit.has(nb) && r.chance(0.72)) {
          p.hit.add(nb);
          next.push(nb);
        }
      }
    }
    // The sickness lingers in some places for another season.
    for (const sid of p.front) if (r.chance(0.3) && !next.includes(sid)) next.push(sid);
    p.front = next;
    if (!next.length || year - p.start > 12) {
      const realms = [...new Set([...p.hit].map((sid) => owner[sid]).filter((o) => o >= 0))];
      log(
        year,
        'plague',
        realms,
        `${cap(p.name)} burned out after ${Math.max(1, year - p.start)} years, having reached ${p.hit.size} places and killed some ${roundPeople(p.dead)}`,
      );
      // Survivors flee the worst-hit realm for a calmer neighbour.
      if (realms.length) this.migrate(year, realms[0], 'plague');
      this.plague = null;
    }
  }

  private famines(year: number): void {
    const { w, owner, state, log } = this.c;
    const width = w.heightmap.width;
    for (const s of state) {
      if (!s.alive || year - this.lastFamine[s.id] < 30) continue;
      // Dry realms and overcrowded ones starve more often.
      const towns = w.settlements.filter((t) => owner[t.id] === s.id);
      if (!towns.length) continue;
      const wet =
        towns.reduce((a, t) => a + w.climate.moisture[Math.floor(t.y) * width + Math.floor(t.x)], 0) / towns.length;
      const crowding = Math.min(2, s.population / Math.max(1, s.area * 40));
      const p = 0.0008 + (1 - wet) * 0.0018 + crowding * 0.0008 + (s.stability < 0.4 ? 0.002 : 0);
      if (!this.r.chance(p)) continue;
      this.lastFamine[s.id] = year;
      let dead = 0;
      for (const t of towns) dead += this.kill(t.id, this.r.range(0.04, 0.12));
      s.stability = Math.max(0, s.stability - 0.15);
      log(year, 'famine', [s.id], `Famine struck ${this.realmName(s.id)}; some ${roundPeople(dead)} perished`);
      if (this.r.chance(0.6)) this.migrate(year, s.id, 'famine');
    }
  }

  private migrate(year: number, from: number, cause: string): void {
    const { state, neighbours, log } = this.c;
    const options = neighbours()
      .filter(([a, b]) => a === from || b === from)
      .map(([a, b]) => (a === from ? b : a))
      .filter((o) => state[o].alive && state[o].stability > state[from].stability);
    if (!options.length) return;
    const to = options.reduce((m, o) => (state[o].stability > state[m].stability ? o : m));
    const moved = state[from].population * this.r.range(0.03, 0.07);
    state[from].population -= moved;
    state[to].population += moved;
    log(year, 'migration', [from, to], `Fleeing the ${cause}, some ${roundPeople(moved)} people left ${this.realmName(from)} for ${this.realmName(to)}`);
  }

  private disasters(year: number): void {
    const { w, owner, state, log } = this.c;
    const r = this.r;
    const live = (s: Settlement): boolean => !s.ruined && owner[s.id] >= 0 && state[owner[s.id]].alive;
    // Eruptions near the great peaks.
    for (const f of w.names.features) {
      if (f.kind !== 'peak' || !r.chance(0.0012)) continue;
      const near = w.settlements.filter((s) => live(s) && Math.hypot(s.x - f.x, s.y - f.y) < 28);
      let dead = 0;
      for (const s of near) dead += this.kill(s.id, r.range(0.05, 0.25) * (1 - Math.hypot(s.x - f.x, s.y - f.y) / 40));
      const realms = [...new Set(near.map((s) => owner[s.id]))];
      log(year, 'eruption', realms, `${f.name} erupted${near.length ? `, burying fields around ${near.slice(0, 3).map((s) => s.name).join(', ')}` : ''}${dead > 500 ? `; some ${roundPeople(dead)} died` : ''}`);
      for (const o of realms) state[o].stability = Math.max(0, state[o].stability - 0.08);
    }
    for (const s of w.settlements) {
      if (!live(s)) continue;
      if (s.onRiver && s.rank !== 'village' && r.chance(0.0008)) {
        const dead = this.kill(s.id, r.range(0.02, 0.07));
        log(year, 'flood', [owner[s.id]], `The river rose and flooded ${s.name}${dead > 300 ? `, drowning some ${roundPeople(dead)}` : ''}`);
      } else if (s.port && s.rank !== 'village' && r.chance(0.0007)) {
        this.kill(s.id, r.range(0.04, 0.1));
        log(year, 'storm', [owner[s.id]], `A great storm wrecked the harbour of ${s.name}`);
      }
    }
  }

  private ruins(year: number): void {
    const { w, owner, pop, pop0, log } = this.c;
    for (const s of w.settlements) {
      if (s.ruined !== undefined || s.capital) continue;
      if (pop[s.id] < pop0[s.id] * 0.3) {
        s.ruined = year;
        const o = owner[s.id];
        if (s.rank !== 'village') log(year, 'ruin', o >= 0 ? [o] : [], `${s.name} was abandoned and fell into ruin`);
      }
    }
  }

  /** Thriving realms found new towns on good unclaimed sites in their own lands. */
  private foundations(year: number): void {
    const { w, owner, state, pop, pop0, log } = this.c;
    if (year % 5 !== 0) return;
    const { width, data, seaLevel } = w.heightmap;
    for (const s of state) {
      if (!s.alive || s.stability < 0.65 || !this.r.chance(0.035)) continue;
      // Best site in the realm at least 10 cells from any living settlement.
      let best = -1;
      let bestScore = 0;
      const living = w.settlements.filter((t) => t.ruined === undefined);
      for (let tries = 0; tries < 400; tries++) {
        const i = Math.floor(this.r.next() * data.length);
        if (data[i] <= seaLevel || this.hab[i] <= bestScore) continue;
        if (this.ownerOfCell(i) !== s.id) continue;
        const x = (i % width) + 0.5;
        const y = Math.floor(i / width) + 0.5;
        if (living.some((t) => Math.hypot(t.x - x, t.y - y) < 10)) continue;
        best = i;
        bestScore = this.hab[i];
      }
      if (best < 0) continue;
      const culture = w.nations.list[s.id].culture;
      const raw = this.namer.name();
      const name = culture >= 0 ? shiftName(raw, w.cultures.list[culture].shifts) : raw;
      const id = this.nextId++;
      const x = (best % width) + 0.5;
      const y = Math.floor(best / width) + 0.5;
      const town: Settlement = {
        id,
        name,
        rank: 'village',
        x,
        y,
        population: 400,
        port: false,
        onRiver: false,
        site: 'new foundation',
        culture,
        nation: s.id,
        capital: false,
        founded: year,
      };
      w.settlements.push(town);
      owner[id] = s.id;
      pop[id] = 400;
      pop0[id] = 400;
      log(year, 'foundation', [s.id], `Settlers from ${this.realmName(s.id)} founded ${name}`);
    }
  }

  /** Realm owning a cell right now, via the cell's district seat. */
  private ownerOfCell(i: number): number {
    const seat = this.districtSeat?.[i] ?? -1;
    return seat >= 0 ? this.c.owner[seat] : -1;
  }
  districtSeat: Int32Array | null = null;

  private revolutions(year: number): void {
    const { w, state, log, areaShare } = this.c;
    const shares = areaShare();
    for (const s of state) {
      if (!s.alive) continue;
      const nation = w.nations.list[s.id];
      // Proclaiming an empire once a realm holds a third of the world.
      if (shares[s.id] > 0.33 && s.government !== 'Empire') {
        s.government = 'Empire';
        s.fullName = `The ${nation.adjective} Empire`;
        log(year, 'proclamation', [s.id], `${s.rulers.at(-1)!.name} proclaimed ${s.fullName.replace(/^The /, 'the ')}`);
        continue;
      }
      if (s.stability > 0.22 || year - this.lastRevolt[s.id] < 40 || !this.r.chance(0.2)) continue;
      this.lastRevolt[s.id] = year;
      const way = nation.culture >= 0 ? w.cultures.list[nation.culture].way : 'farmers';
      let gov = pickGovernment(this.r, way, false, false);
      for (let k = 0; k < 4 && gov.title === s.government; k++) gov = pickGovernment(this.r, way, false, false);
      const old = s.fullName;
      s.government = gov.title;
      s.fullName = gov.adjectival ? `The ${nation.adjective} ${gov.title}` : `${gov.title} of ${nation.name}`;
      s.stability = 0.5;
      log(year, 'revolution', [s.id], `Revolution overthrew ${old.replace(/^The /, 'the ')}; in its place rose ${s.fullName.startsWith('The ') ? s.fullName.replace(/^The /, 'the ') : `the ${s.fullName}`}`);
    }
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function roundPeople(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} million`;
  if (n >= 1e4) return `${Math.round(n / 1000).toLocaleString('en')},000`;
  if (n >= 1000) return `${Math.round(n / 100) * 100}`.replace(/\B(?=(\d{3})+$)/g, ',');
  return `${Math.max(10, Math.round(n / 10) * 10)}`;
}
