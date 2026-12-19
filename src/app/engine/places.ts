import { writeAnnals } from './annals';
import { HistoryEvent, RealmState, Ruler } from './history';
import { ELEVATION_SCALE_M } from './inspect';
import { BIOMES } from './biomes';
import { NamedFeature } from './naming';
import { Settlement } from './settlements';
import { World } from './world';
import { compass, theName, years } from './words';

const KM_PER_CELL = 5;
const SITE: Record<string, string> = {
  'river mouth': 'at the mouth of a river',
  harbour: 'on a sheltered harbour',
  'river crossing': 'at a river crossing',
  inland: 'inland',
  'new foundation': 'inland',
};

export interface Nearby<T> {
  item: T;
  /** Kilometres. */
  km: number;
  direction: string;
}

export interface PlaceStory {
  settlement: Settlement;
  /** Earlier names, oldest first. */
  formerNames: string[];
  biome: string;
  elevation: number;
  temperature: number;
  intro: string;
  /** Rulers of the place over the chronicle. */
  owners: { realm: number; name: string; from: number; to: number | null }[];
  events: HistoryEvent[];
  censusYears: number[];
  census: number[];
  features: Nearby<NamedFeature>[];
  neighbours: Nearby<Settlement>[];
}

/** Everything the gazetteer page of one settlement says, or null for an unknown id. */
export function describePlace(w: World, id: number): PlaceStory | null {
  const s = w.settlements.find((t) => t.id === id);
  if (!s) return null;
  const h = w.history;
  const { width } = w.heightmap;
  const i = Math.floor(s.y) * width + Math.floor(s.x);

  // Follow renamings backwards from the current name.
  const names = [s.name];
  for (let k = h.events.length - 1; k >= 0; k--) {
    const e = h.events[k];
    if (e.kind !== 'rename') continue;
    const m = /renamed (.+) as (.+)$/.exec(e.text);
    if (m && m[2] === names[0]) names.unshift(m[1]);
  }
  const formerNames = names.slice(0, -1);
  const mentions = (text: string): boolean => names.some((n) => new RegExp(`\\b${escape(n)}\\b`).test(text));
  const events = h.events.filter((e) => mentions(e.text));

  // Who held the place, replaying conquests.
  const owners: PlaceStory['owners'] = [];
  const first = h.initialOwner[id] ?? s.nation;
  const startYear = s.founded ?? 0;
  if (first !== undefined && first >= 0) owners.push({ realm: first, name: w.nations.list[first].name, from: startYear, to: null });
  for (const c of h.conquests) {
    if (c.settlement !== id) continue;
    if (owners.length) owners[owners.length - 1].to = c.year;
    owners.push({ realm: c.to, name: w.nations.list[c.to].name, from: c.year, to: null });
  }

  const censusYears = h.censuses.map((c) => c.year);
  const census = h.censuses.map((c) => c.pop[id] ?? 0);

  const features = w.names.features
    .filter((f) => f.kind !== 'landmass' && f.kind !== 'sea')
    .map((f) => {
      let d = Math.hypot(f.x - s.x, f.y - s.y);
      let dx = f.x - s.x;
      let dy = f.y - s.y;
      for (const [px, py] of f.path ?? []) {
        const pd = Math.hypot(px - s.x, py - s.y);
        if (pd < d) [d, dx, dy] = [pd, px - s.x, py - s.y];
      }
      return { item: f, km: Math.round(d * KM_PER_CELL), direction: d < 1.5 ? 'here' : compass(dx, dy) };
    })
    .filter((f) => f.km < 150)
    .sort((a, b) => a.km - b.km)
    .slice(0, 5);

  const neighbours = w.settlements
    .filter((t) => t.id !== id && t.ruined === undefined)
    .map((t) => ({ item: t, km: Math.round(Math.hypot(t.x - s.x, t.y - s.y) * KM_PER_CELL), direction: compass(t.x - s.x, t.y - s.y) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, 6);

  const sea = w.heightmap.data[i] <= w.heightmap.seaLevel;
  const biome = sea ? 'coast' : BIOMES[w.biomes.map[i]].name.toLowerCase();
  const elevation = sea ? 0 : Math.round((w.heightmap.data[i] - w.heightmap.seaLevel) * ELEVATION_SCALE_M);
  const temperature = w.climate.temperature[i];

  const realm = s.nation >= 0 ? h.realms[s.nation] : null;
  const parts: string[] = [];
  if (s.ruined !== undefined) {
    parts.push(`Once a ${s.rank}, ${s.name} has lain in ruins since the year ${s.ruined}.`);
  } else {
    parts.push(
      `${s.name} is a ${s.rank} of some ${s.population.toLocaleString('en')} people, ${SITE[s.site] ?? 'inland'} among ${biome}, ${elevation} m above the sea.`,
    );
  }
  if (s.founded !== undefined) parts.push(`It was founded in the year ${s.founded} by settlers from ${w.nations.list[first]?.name ?? 'afar'}.`);
  else parts.push(`It was already standing when ${h.era} began.`);
  if (formerNames.length) parts.push(`It has also been called ${formerNames.join(' and ')}.`);
  if (realm && realm.alive && s.ruined === undefined) {
    parts.push(s.capital ? `It is the capital of ${theName(realm.fullName)}.` : `It answers to ${theName(realm.fullName)}.`);
  }
  if (owners.length > 1) parts.push(`It changed hands ${owners.length - 1 === 1 ? 'once' : `${owners.length - 1} times`}.`);
  const peak = Math.max(...census);
  const peakYear = censusYears[census.indexOf(peak)];
  if (peak > 0 && s.ruined === undefined && peak > s.population * 1.25) {
    parts.push(`It was greater in the year ${peakYear}, when some ${round(peak).toLocaleString('en')} lived there.`);
  }
  const faith = w.religions?.faithOf[s.id] ?? -1;
  if (s.culture >= 0) {
    parts.push(
      `Its people are ${theName(w.cultures.list[s.culture].name)}${faith >= 0 && s.ruined === undefined ? `, who follow ${w.religions.list[faith].name}` : ''}.`,
    );
  }

  return {
    settlement: s,
    formerNames,
    biome,
    elevation,
    temperature,
    intro: parts.join(' '),
    owners,
    events,
    censusYears,
    census,
    features,
    neighbours,
  };
}

export interface WarRecord {
  name: string;
  start: number;
  end: number | null;
  enemy: number;
  attacker: boolean;
  outcome: string;
}

export interface RealmStory {
  id: number;
  state: RealmState;
  name: string;
  adjective: string;
  capital: Settlement | null;
  culture: string | null;
  biography: string;
  /** State faith name, if any. */
  faith: string | null;
  rulers: (Ruler & { reign: string })[];
  wars: WarRecord[];
  towns: Settlement[];
  events: HistoryEvent[];
  snapshotYears: number[];
  population: number[];
  army: number[];
  wealth: number[];
}

/** Everything the gazetteer page of one realm says, or null for an unknown id. */
export function describeRealm(w: World, id: number): RealmStory | null {
  const n = w.nations.list[id];
  if (!n) return null;
  const h = w.history;
  const st = h.realms[id];
  const snaps = h.snapshots[id];
  const wars: WarRecord[] = h.wars
    .filter((x) => x.attacker === id || x.defender === id)
    .map((x) => {
      const attacker = x.attacker === id;
      const taken = x.taken.length;
      const outcome =
        x.end === null
          ? 'still being fought'
          : taken
            ? attacker
              ? `won ${taken === 1 ? 'a town' : `${taken} towns`}`
              : `lost ${taken === 1 ? 'a town' : `${taken} towns`}`
            : attacker
              ? 'gained nothing'
              : 'held firm';
      return { name: x.name, start: x.start, end: x.end, enemy: attacker ? x.defender : x.attacker, attacker, outcome };
    });
  return {
    id,
    state: st,
    name: n.name,
    adjective: n.adjective,
    capital: w.settlements.find((s) => s.id === n.capital) ?? null,
    culture: n.culture >= 0 ? w.cultures.list[n.culture].name : null,
    biography: writeAnnals(w).realms[id],
    faith: w.religions?.stateFaith[id] >= 0 ? w.religions.list[w.religions.stateFaith[id]].name : null,
    rulers: st.rulers.map((r) => ({ ...r, reign: r.to === null && st.alive ? `${r.from}–` : `${r.from}–${r.to ?? h.years} (${years((r.to ?? h.years) - r.from)})` })),
    wars,
    towns: w.settlements.filter((s) => s.nation === id && s.ruined === undefined).sort((a, b) => b.population - a.population),
    events: h.events.filter((e) => e.realms.includes(id) && e.kind !== 'succession'),
    snapshotYears: snaps.map((s) => s.year),
    population: snaps.map((s) => s.population),
    army: snaps.map((s) => s.army),
    wealth: snaps.map((s) => s.wealth),
  };
}

function round(v: number): number {
  return v > 1000 ? Math.round(v / 100) * 100 : Math.round(v / 10) * 10;
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

