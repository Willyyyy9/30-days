import { shiftName } from './cultures';
import { HistoryEvent } from './history';
import { capitalise as capWords, word } from './language';
import { NamedFeature } from './naming';
import { Rng } from './rng';
import { Settlement } from './settlements';
import { World } from './world';
import { list, theName } from './words';

export type FaithKind = 'ancestral' | 'prophetic' | 'schism';

export interface Faith {
  id: number;
  name: string;
  kind: FaithKind;
  /** Name of the god (or first god) at the heart of the faith. */
  deity: string;
  /** Epithet of the deity, e.g. "Mother of Rivers". */
  title: string;
  /** Culture whose people first held it, -1 if none. */
  culture: number;
  founded: number;
  /** Prophet for prophetic faiths, breakaway leader for schisms. */
  founder: string | null;
  /** Settlement id where it began. */
  origin: number;
  holySite: string;
  tenets: string[];
  myth: string;
  /** Faith it split from, for schisms. */
  parent: number;
  color: readonly [number, number, number];
  /** End-of-chronicle reach. */
  adherents: number;
  places: number;
}

export interface Religions {
  list: Faith[];
  /** Faith per settlement id at the end of the chronicle (-1 for none / ruins). */
  faithOf: number[];
  /** Faith per settlement id every ten years. */
  timeline: { year: number; faith: number[] }[];
  /** State faith per realm at the end (-1 if fallen or none). */
  stateFaith: number[];
  /** The world's creation story, as told by its most widespread faith. */
  creation: { faith: number; text: string };
}

export const FAITH_COLORS: readonly (readonly [number, number, number])[] = [
  [214, 170, 70],
  [120, 70, 140],
  [60, 140, 150],
  [190, 90, 60],
  [90, 120, 60],
  [160, 60, 90],
  [70, 90, 160],
  [200, 130, 150],
  [110, 100, 80],
  [60, 160, 110],
];

const TITLES: Record<string, string[]> = {
  seafarers: ['Lord of the Deep', 'Keeper of Tides', 'the Drowned King'],
  'river farmers': ['Mother of Rivers', 'the Silt Queen', 'Giver of Floods'],
  'highland folk': ['the Sky Father', 'Watcher on the Heights', 'the Stone Crown'],
  herders: ['the Wind Shepherd', 'the Horse Mother', 'Lord of the Long Grass'],
  'forest people': ['the Green Hunter', 'Old Antlers', 'the Hidden One'],
  'desert nomads': ['the Burning Eye', 'Lady of Mirages', 'the Thirst'],
  farmers: ['the Harvest Queen', 'the Sower', 'Lord of the Furrow'],
};

const TENETS = [
  'the dead are given back to the sea',
  'the temple fire must never be allowed to die',
  'an oath sworn over running water cannot be broken',
  'the priesthood passes from mother to daughter',
  'rulers are chosen by the god, and may be unchosen',
  'every seventh year all debts are forgiven',
  'dreams are prophecy and must be told at dawn',
  'the true name of the god is never spoken aloud',
  'a stranger must be fed for three days without question',
  'music is the only true prayer',
  'temples are built without roofs, open to the sky',
  'iron may not touch an altar',
  'the first fruit of every harvest is burned',
  'there is no afterlife, only the memory of the living',
  'the stars are the eyes of the ancestors',
  'no one may own land; it is lent by the god',
];

const MAX_STEPS = 31;

/**
 * Faiths of the world: an ancestral faith for each people, prophets who rise in
 * great cities, and schisms that tear realms from their mother church. Faiths
 * spread town to town along roads and sea lanes, pulled by population, zeal and
 * the state faith of each realm. Runs after the political history and appends
 * its events to the chronicle.
 */
export function spreadFaiths(rng: Rng, w: World): Religions {
  const h = w.history;
  const lang = w.names.language;
  const byId = new Map<number, Settlement>();
  for (const s of w.settlements) byId.set(s.id, s);
  const graph = new Map<number, number[]>();
  const link = (a: number, b: number): void => {
    if (!graph.has(a)) graph.set(a, []);
    graph.get(a)!.push(b);
  };
  for (const r of w.roads.routes) {
    link(r.from, r.to);
    link(r.to, r.from);
  }
  const events: HistoryEvent[] = [];
  const faiths: Faith[] = [];
  const zeal: number[] = [];
  /** Year a prophetic faith began; its zeal burns hottest in the first decades. */
  const fervour: number[] = [];
  const zealAt = (f: number, year: number): number => {
    const since = fervour[f] === undefined ? Infinity : year - fervour[f];
    return zeal[f] * (since < 60 ? 1.6 - since / 100 : 1);
  };
  const usedNames = new Set<string>();

  const deityName = (r: Rng, culture: number): string => {
    const base = capWords(word(r, lang, 1, 2));
    return culture >= 0 ? shiftName(base, w.cultures.list[culture].shifts) : base;
  };
  const holySiteFor = (s: Settlement, way: string): NamedFeature | null => {
    const want = way === 'highland folk' ? ['peak'] : way === 'seafarers' ? ['sea', 'island'] : way.includes('river') ? ['river', 'lake'] : ['peak', 'lake', 'river'];
    let best: NamedFeature | null = null;
    let bestD = Infinity;
    for (const f of w.names.features) {
      if (f.kind === 'landmass') continue;
      const pts = f.path ?? [[f.x, f.y]];
      let d = Infinity;
      for (const [x, y] of pts) d = Math.min(d, Math.hypot(x - s.x, y - s.y));
      if (!want.includes(f.kind)) d *= 2.5;
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    return best;
  };
  const unique = (candidates: string[], r: Rng): string => {
    for (let k = 0; k < 8; k++) {
      const n = r.pick(candidates);
      if (!usedNames.has(n)) {
        usedNames.add(n);
        return n;
      }
    }
    const n = `${candidates[0]} (${usedNames.size})`;
    usedNames.add(n);
    return n;
  };
  const pickTenets = (r: Rng, holy: string): string[] => {
    const pool = [...TENETS];
    const out = [`each believer must go once on pilgrimage to ${holy}`];
    while (out.length < 3) out.push(pool.splice(Math.floor(r.next() * pool.length), 1)[0]);
    return out;
  };

  const addFaith = (f: Omit<Faith, 'id' | 'color' | 'adherents' | 'places'>, z: number): Faith => {
    const faith: Faith = { ...f, id: faiths.length, color: FAITH_COLORS[faiths.length % FAITH_COLORS.length], adherents: 0, places: 0 };
    faiths.push(faith);
    zeal.push(z);
    return faith;
  };

  // --- Ancestral faiths, one per people ---------------------------------------
  for (const c of w.cultures.list) {
    const r = rng.fork(`ancestral-${c.id}`);
    const hearth = w.settlements[c.hearth] ?? w.settlements.find((s) => s.culture === c.id);
    if (!hearth) continue;
    const deity = deityName(r, c.id);
    const title = r.pick(TITLES[c.way] ?? TITLES['farmers']);
    const holy = holySiteFor(hearth, c.way);
    const holyName = holy?.name ?? hearth.name;
    const name = unique([`the Rites of ${deity}`, `the Old Faith of the ${c.name}`, `the Hearthfire of ${deity}`, `the Mysteries of ${holyName}`], r);
    addFaith(
      {
        name,
        kind: 'ancestral',
        deity,
        title,
        culture: c.id,
        founded: 0,
        founder: null,
        origin: hearth.id,
        holySite: holyName,
        tenets: pickTenets(r, holyName),
        myth: `The ${c.name} say that ${deity}, ${title}, first walked among mortals at ${holyName}, and that the ${c.name} were the first people ${deity} made.`,
        parent: -1,
      },
      0.8 + r.next() * 0.3,
    );
  }

  // Every settlement starts with the faith of its people.
  const faithOf: number[] = [];
  const ancestralOf = new Map<number, number>();
  for (const f of faiths) ancestralOf.set(f.culture, f.id);
  for (const s of w.settlements) faithOf[s.id] = s.founded !== undefined ? -1 : (ancestralOf.get(s.culture) ?? (faiths.length ? 0 : -1));

  // --- Scheduled prophets ------------------------------------------------------
  const prophetYears: number[] = [];
  const prophets = 1 + (rng.chance(0.6) ? 1 : 0);
  for (let k = 0; k < prophets; k++) {
    let y = 0;
    for (let tries = 0; tries < 10; tries++) {
      y = Math.round(rng.range(40, 230) / 10) * 10;
      if (prophetYears.every((p) => Math.abs(p - y) >= 40)) break;
    }
    prophetYears.push(y);
  }
  const usedCities = new Set<number>();
  let schismDone = false;

  // --- Ownership replay ----------------------------------------------------------
  const owner = h.initialOwner.slice();
  const conquests = [...h.conquests].sort((a, b) => a.year - b.year);
  let q = 0;
  const stateFaith: number[] = w.nations.list.map(() => -1);
  const capitals = new Set(w.nations.list.map((n) => n.capital));
  const timeline: Religions['timeline'] = [];

  for (let step = 0; step < Math.min(MAX_STEPS, h.censuses.length); step++) {
    const year = h.censuses[step].year;
    const pop = h.censuses[step].pop;
    while (q < conquests.length && conquests[q].year <= year) {
      owner[conquests[q].settlement] = conquests[q].to;
      q++;
    }
    const alive = (s: Settlement): boolean => (s.founded === undefined || s.founded <= year) && !(s.ruined !== undefined && s.ruined <= year);
    const ownerOf = (s: Settlement): number => owner[s.id] ?? s.nation;
    const r = rng.fork(`step-${step}`);

    // State faiths follow the capital.
    for (const n of w.nations.list) {
      const realm = h.realms[n.id];
      const fell = !realm.alive && (realm.rulers.at(-1)?.to ?? h.years) <= year;
      const f = fell || ownerOf(byId.get(n.capital)!) !== n.id ? -1 : faithOf[n.capital];
      if (step > 0 && f >= 0 && f !== stateFaith[n.id] && stateFaith[n.id] >= 0) {
        events.push({ year, kind: 'conversion', realms: [n.id], text: `${n.name} embraced ${faiths[f].name}` });
      }
      stateFaith[n.id] = f;
    }

    // Prophets arise in great cities.
    for (const py of prophetYears) {
      if (py !== year) continue;
      const cities = w.settlements.filter((s) => alive(s) && s.rank !== 'village' && ownerOf(s) >= 0 && !usedCities.has(s.id));
      if (!cities.length) continue;
      cities.sort((a, b) => (pop[b.id] ?? 0) - (pop[a.id] ?? 0));
      const city = cities[Math.floor(r.next() * Math.min(6, cities.length))];
      const culture = city.culture;
      const founder = deityName(r, culture);
      const deity = deityName(r, culture);
      const way = culture >= 0 ? w.cultures.list[culture].way : 'farmers';
      const holy = holySiteFor(city, way);
      const holyName = holy?.name ?? city.name;
      const name = unique([`the Way of ${founder}`, `the Light of ${holyName}`, `the Church of ${deity} Ascended`, `the Covenant of ${founder}`], r);
      const f = addFaith(
        {
          name,
          kind: 'prophetic',
          deity,
          title: r.pick(['the One Above', 'the Unseen', 'the Last God', 'the Lamp in the Dark']),
          culture,
          founded: year,
          founder,
          origin: city.id,
          holySite: holyName,
          tenets: pickTenets(r, holyName),
          myth: `It is told that ${founder} fasted for forty days at ${holyName}, until ${deity} spoke from the silence and named ${founder} the last of the prophets.`,
          parent: -1,
        },
        1.7 + r.next() * 0.4,
      );
      usedCities.add(city.id);
      // The first disciples carry the word to the next towns down the road.
      faithOf[city.id] = f.id;
      for (const nId of graph.get(city.id) ?? []) if (r.chance(0.6)) faithOf[nId] = f.id;
      fervour[f.id] = year;
      events.push({ year, kind: 'faith', realms: [ownerOf(city)], text: `The prophet ${founder} began to preach ${f.name} in ${city.name}` });
    }

    // A schism: a widespread faith loses one realm.
    if (!schismDone && year >= 100 && r.chance(0.12)) {
      const reach = new Map<number, Map<number, number>>();
      for (const s of w.settlements) {
        const f = faithOf[s.id];
        const o = ownerOf(s);
        if (f < 0 || o < 0 || !alive(s)) continue;
        if (!reach.has(f)) reach.set(f, new Map());
        reach.get(f)!.set(o, (reach.get(f)!.get(o) ?? 0) + 1);
      }
      for (const [f, realms] of reach) {
        if (realms.size < 2 || faiths[f].kind === 'schism') continue;
        const ranked = [...realms].sort((a, b) => b[1] - a[1]);
        const [realm, count] = ranked[1];
        if (count < 4 || stateFaith[realm] !== f) continue;
        const base = faiths[f];
        const leader = deityName(r, w.nations.list[realm].culture);
        const adj = w.nations.list[realm].adjective;
        const name = unique([`the ${adj} Rite`, `the Reformed Church of ${base.deity}`, `the Old Believers of ${base.deity}`], r);
        const nf = addFaith(
          {
            name,
            kind: 'schism',
            deity: base.deity,
            title: base.title,
            culture: w.nations.list[realm].culture,
            founded: year,
            founder: leader,
            origin: w.nations.list[realm].capital,
            holySite: base.holySite,
            tenets: [...base.tenets.slice(0, 2), r.pick(TENETS.filter((t) => !base.tenets.includes(t)))],
            myth: `${leader} taught that the priests of ${base.name.replace(/^the /, 'the ')} had forgotten ${base.deity}'s true words, and that ${theName(h.realms[realm].fullName)} alone still kept them.`,
            parent: f,
          },
          1.3,
        );
        for (const s of w.settlements) if (faithOf[s.id] === f && ownerOf(s) === realm) faithOf[s.id] = nf.id;
        stateFaith[realm] = nf.id;
        events.push({ year, kind: 'schism', realms: [realm], text: `${leader} led ${w.nations.list[realm].name} out of ${base.name}, founding ${nf.name}` });
        schismDone = true;
        break;
      }
    }

    // Spread along roads and sea lanes.
    const next = faithOf.slice();
    for (const s of w.settlements) {
      if (!alive(s)) continue;
      const o = ownerOf(s);
      if (faithOf[s.id] < 0) {
        // New foundations take their realm's faith, or a neighbour's.
        next[s.id] = o >= 0 && stateFaith[o] >= 0 ? stateFaith[o] : (graph.get(s.id) ?? []).map((n) => faithOf[n]).find((f) => f >= 0) ?? -1;
        continue;
      }
      const pressure = new Map<number, number>();
      const own = faithOf[s.id];
      pressure.set(own, (pop[s.id] ?? 0) * zealAt(own, year) * 1.4);
      for (const nId of graph.get(s.id) ?? []) {
        const nb = byId.get(nId);
        const f = faithOf[nId];
        if (!nb || f < 0 || !alive(nb)) continue;
        pressure.set(f, (pressure.get(f) ?? 0) + (pop[nId] ?? 0) * zealAt(f, year));
      }
      if (o >= 0 && stateFaith[o] >= 0) {
        const sf = stateFaith[o];
        pressure.set(sf, (pressure.get(sf) ?? 0) + (pop[s.id] ?? 0) * 0.7 * zealAt(sf, year));
        if (sf === own && capitals.has(s.id)) pressure.set(own, pressure.get(own)! * 3);
      }
      let total = 0;
      let best = own;
      let bestP = 0;
      for (const [f, p] of pressure) {
        total += p;
        if (f !== own && p > bestP) {
          best = f;
          bestP = p;
        }
      }
      const stubborn = capitals.has(s.id) ? 0.35 : 1;
      if (best !== own && total > 0 && r.chance(0.45 * stubborn * (bestP / total))) next[s.id] = best;
    }
    for (let i = 0; i < next.length; i++) faithOf[i] = next[i];
    timeline.push({ year, faith: faithOf.slice() });
  }

  // Final reach.
  for (const s of w.settlements) {
    if (s.ruined !== undefined) {
      faithOf[s.id] = -1;
      continue;
    }
    const f = faithOf[s.id];
    if (f < 0) continue;
    faiths[f].adherents += s.population;
    faiths[f].places++;
  }
  for (const n of w.nations.list) if (!h.realms[n.id].alive) stateFaith[n.id] = -1;

  // Extinct faiths are remembered in the chronicle.
  for (const f of faiths) {
    if (f.places === 0) {
      const lastStep = timeline.findIndex((t, k) => k > 0 && !t.faith.includes(f.id) && timeline[k - 1].faith.includes(f.id));
      if (lastStep > 0) events.push({ year: timeline[lastStep].year, kind: 'faith', realms: [], text: `The last followers of ${f.name} fell silent` });
    }
  }

  h.events.push(...events);
  h.events.sort((a, b) => a.year - b.year);

  const main = [...faiths].sort((a, b) => b.adherents - a.adherents)[0];
  return {
    list: faiths,
    faithOf,
    timeline,
    stateFaith,
    creation: { faith: main?.id ?? -1, text: main ? creationMyth(rng.fork('myth'), w, main) : '' },
  };
}

/** A creation story stitched from the world's own sea, peaks, rivers and lands. */
function creationMyth(r: Rng, w: World, f: Faith): string {
  const biggest = (kind: string): NamedFeature | undefined => w.names.features.filter((x) => x.kind === kind).sort((a, b) => b.size - a.size)[0];
  const sea = biggest('sea')?.name ?? 'the Endless Water';
  const peak = biggest('peak')?.name ?? 'the First Mountain';
  const river = biggest('river')?.name ?? 'the First River';
  const land = biggest('landmass')?.name ?? w.name;
  const people = f.culture >= 0 ? `the ${w.cultures.list[f.culture].name}` : 'the first people';
  const rival = capWords(word(r, w.names.language, 1, 2));
  const d = f.deity;
  const variants = [
    `In the beginning there was only ${sea}, without shore and without bottom, and ${d}, ${f.title}, slept beneath it for an age of ages. ` +
      `When ${d} woke, the first ground to break the water was the summit of ${peak}, and the rest of ${land} rose after it like a whale coming up to breathe. ` +
      `${d} wept at the sight of the dry land, and the tears ran down the mountain and became ${river}, which has never stopped running. ` +
      `From the clay of its banks ${d} shaped ${people}, and gave them ${w.name} to keep until the waters return.`,
    `Before there was land, ${d}, ${f.title}, walked alone across an empty sky. Growing weary, ${d} cast down a stone to rest upon, and the stone became ${peak}. ` +
      `Where ${d} struck it with a staff, ${river} poured out and carved the valleys of ${land}; where the staff's shadow fell, the forests grew. ` +
      `The spray that rose from the falls became the stars, and the warmth of ${d}'s breath became ${people}. ` +
      `So it is said that ${w.name} is only the resting place of a god who will one day stand up and walk on.`,
    `${d} and ${rival} were born of one egg that floated on ${sea}. They quarrelled over which of them had broken the shell, and fought for a thousand years. ` +
      `At last ${d}, ${f.title}, threw ${rival} down; the body of ${rival} became ${land}, the broken bones became ${peak} and its sister heights, and the blood became ${river}. ` +
      `${people.charAt(0).toUpperCase() + people.slice(1)} were made from the last breath of ${rival}, which is why they are quarrelsome, and from the mercy of ${d}, which is why they can be forgiven.`,
  ];
  return r.pick(variants);
}

/** Readable summary of a faith's beliefs, e.g. "They hold that A, that B and that C." */
export function tenetLine(f: Faith): string {
  return `They hold that ${list(f.tenets.map((t, i) => (i ? `that ${t}` : t)))}.`;
}
