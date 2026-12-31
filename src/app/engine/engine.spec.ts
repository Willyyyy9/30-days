import { Rng, hashString } from './rng';
import { Simplex2 } from './noise';
import { generateWorld, normaliseSeed } from './world';
import { worldAt } from './timeline';
import { writeAnnals } from './annals';
import { describePeople, describePlace, describeRealm } from './places';
import { MODES, composeScore, degreeToMidi, melody } from './music';
import { armsLayers, blazonOf, TINCTURES } from './heraldry';
import { sketchWorld } from './postcard';
import { dayNumber, seedOfTheDay } from './daily';
import { compareWorlds, leaning, worldFigures } from './compare';
import { connectedTowns, planJourney, reachableFrom, suggestJourney, travelogue } from './travel';

describe('Rng', () => {
  it('is deterministic for a given seed', () => {
    const a = new Rng('ember');
    const b = new Rng('ember');
    for (let i = 0; i < 50; i++) expect(a.next()).toBe(b.next());
  });

  it('differs between seeds', () => {
    expect(new Rng('ember').next()).not.toBe(new Rng('embers').next());
  });

  it('stays within [0,1)', () => {
    const r = new Rng(1);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('forks independent but reproducible streams', () => {
    expect(new Rng('x').fork('a').next()).toBe(new Rng('x').fork('a').next());
    expect(new Rng('x').fork('a').next()).not.toBe(new Rng('x').fork('b').next());
  });

  it('hashes strings to unsigned 32-bit ints', () => {
    const h = hashString('hello');
    expect(Number.isInteger(h)).toBe(true);
    expect(h).toBeGreaterThanOrEqual(0);
    expect(h).toBeLessThan(2 ** 32);
  });
});

describe('Simplex2', () => {
  it('produces bounded values', () => {
    const n = new Simplex2(new Rng('noise'));
    for (let i = 0; i < 500; i++) {
      const v = n.fbm(i * 0.137, i * 0.071);
      expect(Math.abs(v)).toBeLessThanOrEqual(1.01);
    }
  });
});

describe('generateWorld', () => {
  it('normalises seeds', () => {
    expect(normaliseSeed('  Salt   Harbour ')).toBe('salt harbour');
  });

  it('is reproducible and seed-sensitive', () => {
    const a = generateWorld('Salt Harbour', 64, 48);
    const b = generateWorld('salt harbour', 64, 48);
    const c = generateWorld('other place', 64, 48);
    expect(Array.from(a.heightmap.data)).toEqual(Array.from(b.heightmap.data));
    expect(Array.from(a.heightmap.data)).not.toEqual(Array.from(c.heightmap.data));
  });

  it('creates both land and sea', () => {
    const w = generateWorld('archipelago', 120, 80);
    expect(w.stats.landRatio).toBeGreaterThan(0.05);
    expect(w.stats.landRatio).toBeLessThan(0.95);
  });
});

describe('climate', () => {
  it('is reproducible and cooler on mountains', () => {
    const w = generateWorld('climate test', 120, 80);
    const again = generateWorld('climate test', 120, 80);
    expect(Array.from(w.climate.moisture)).toEqual(Array.from(again.climate.moisture));

    const { data, seaLevel, width } = w.heightmap;
    // Compare highest land cell to the lowest land cell in the same row.
    let peakI = 0;
    for (let i = 0; i < data.length; i++) if (data[i] > data[peakI]) peakI = i;
    const row = Math.floor(peakI / width);
    let lowI = -1;
    for (let x = 0; x < width; x++) {
      const i = row * width + x;
      if (data[i] > seaLevel && (lowI < 0 || data[i] < data[lowI])) lowI = i;
    }
    expect(w.climate.temperature[peakI]).toBeLessThan(w.climate.temperature[lowI]);
  });

  it('keeps moisture in [0,1] and names a wind direction', () => {
    const w = generateWorld('rain shadow', 120, 80);
    for (const m of w.climate.moisture) {
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThanOrEqual(1);
    }
    expect(w.climate.windFrom).toMatch(/north|south|east|west/);
  });
});

import { BIOME, classifyBiome } from './biomes';

describe('biomes', () => {
  it('classifies the Whittaker extremes', () => {
    expect(classifyBiome(26, 0.9, 0.1)).toBe(BIOME['rainforest']);
    expect(classifyBiome(26, 0.05, 0.1)).toBe(BIOME['desert']);
    expect(classifyBiome(-15, 0.5, 0.1)).toBe(BIOME['glacier']);
    expect(classifyBiome(10, 0.5, 0.8)).toBe(BIOME['alpine']);
    expect(classifyBiome(2, 0.6, 0.2)).toBe(BIOME['boreal']);
  });

  it('assigns land biomes only on land and shares sum to 1', () => {
    const w = generateWorld('biome test', 120, 80);
    const { data, seaLevel } = w.heightmap;
    for (let i = 0; i < data.length; i++) {
      if (data[i] <= seaLevel) expect(w.biomes.map[i]).toBe(0);
      else expect(w.biomes.map[i]).toBeGreaterThan(0);
    }
    const total = w.biomes.shares.reduce((s, b) => s + b.share, 0);
    expect(total).toBeGreaterThan(0.95);
    expect(total).toBeLessThanOrEqual(1.0000001);
  });
});

import { chaikin } from './hydrology';

describe('hydrology', () => {
  it('drains every land cell to the sea', () => {
    const w = generateWorld('river test', 120, 80);
    const { data, seaLevel } = w.heightmap;
    const { downstream } = w.hydrology;
    for (let i = 0; i < data.length; i += 7) {
      if (data[i] <= seaLevel) continue;
      let c = i;
      let steps = 0;
      while (data[c] > seaLevel && downstream[c] >= 0 && steps < data.length) {
        c = downstream[c];
        steps++;
      }
      // Either reached the sea or the map edge (edge cells are sinks).
      const x = c % 120;
      const y = Math.floor(c / 120);
      expect(data[c] <= seaLevel || x === 0 || y === 0 || x === 119 || y === 79).toBe(true);
    }
  });

  it('accumulates flow downstream and is reproducible', () => {
    const a = generateWorld('river test', 120, 80).hydrology;
    const b = generateWorld('river test', 120, 80).hydrology;
    expect(a.rivers.length).toBe(b.rivers.length);
    for (let i = 0; i < a.flow.length; i++) {
      const d = a.downstream[i];
      if (d >= 0 && a.flow[i] > 0) expect(a.flow[d]).toBeGreaterThan(0);
    }
  });

  it('smooths polylines keeping endpoints', () => {
    const out = chaikin([[0, 0], [1, 0], [1, 1]], 1);
    expect(out[0]).toEqual([0, 0]);
    expect(out[out.length - 1]).toEqual([1, 1]);
    expect(out.length).toBe(6);
  });
});

import { generateLanguage, placeName } from './language';

describe('language & naming', () => {
  it('generates a reproducible language with a full lexicon', () => {
    const a = generateLanguage(new Rng('tongue'));
    const b = generateLanguage(new Rng('tongue'));
    expect(a).toEqual(b);
    expect(Object.keys(a.lexicon).length).toBe(14);
    expect(new Set(Object.values(a.lexicon)).size).toBeGreaterThan(10);
  });

  it('produces capitalised, bounded names', () => {
    const lang = generateLanguage(new Rng('names'));
    const rng = new Rng('x');
    for (let i = 0; i < 100; i++) {
      const n = placeName(rng, lang, 'river');
      expect(n.charAt(0)).toBe(n.charAt(0).toUpperCase());
      expect(n.length).toBeLessThan(40);
    }
  });

  it('names the world and notable features distinctly', () => {
    const w = generateWorld('salt harbour', 160, 110);
    expect(w.name.length).toBeGreaterThan(2);
    const kinds = new Set(w.names.features.map((f) => f.kind));
    expect(kinds.has('sea')).toBe(true);
    expect(kinds.has('peak')).toBe(true);
    const names = w.names.features.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

import { clampPan, inspectCell } from './inspect';

describe('inspector', () => {
  it('reports sea depth, land elevation and a nearest feature', () => {
    const w = generateWorld('salt harbour', 160, 110);
    const { data, seaLevel, width } = w.heightmap;
    const seaI = data.findIndex((v) => v <= seaLevel);
    const landI = data.findIndex((v) => v > seaLevel + 0.05);
    const sea = inspectCell(w, seaI % width, Math.floor(seaI / width), 1e9)!;
    const land = inspectCell(w, landI % width, Math.floor(landI / width), 1e9)!;
    expect(sea.water).toBe('sea');
    expect(sea.elevation).toBeLessThanOrEqual(0);
    expect(land.elevation).toBeGreaterThan(0);
    expect(land.nearest).not.toBeNull();
    expect(inspectCell(w, -1, 5, 1)).toBeNull();
  });

  it('clamps pan to keep content covering the viewport', () => {
    expect(clampPan(50, 2, 100)).toBe(0);
    expect(clampPan(-500, 2, 100)).toBe(-100);
    expect(clampPan(-40, 2, 100)).toBe(-40);
    expect(clampPan(-10, 1, 100)).toBe(0);
  });
});

describe('settlements', () => {
  it('places spaced, named, reproducible settlements on land', () => {
    const w = generateWorld('salt harbour', 240, 160);
    const again = generateWorld('salt harbour', 240, 160);
    expect(w.settlements.map((s) => s.name)).toEqual(again.settlements.map((s) => s.name));
    expect(w.settlements.length).toBeGreaterThan(5);
    const { data, seaLevel, width } = w.heightmap;
    for (const s of w.settlements) {
      const i = Math.floor(s.y) * width + Math.floor(s.x);
      expect(data[i]).toBeGreaterThan(seaLevel);
      expect(w.hydrology.lake[i]).toBe(0);
    }
    const cities = w.settlements.filter((s) => s.rank === 'city');
    for (let a = 0; a < cities.length; a++)
      for (let b = a + 1; b < cities.length; b++)
        expect(Math.hypot(cities[a].x - cities[b].x, cities[a].y - cities[b].y)).toBeGreaterThanOrEqual(30);
    expect(new Set(w.settlements.map((s) => s.name)).size).toBe(w.settlements.length);
  });
});

import { astar } from './roads';

describe('roads', () => {
  it('A* finds the straight path on a uniform grid and avoids walls', () => {
    const p = astar(10, 10, 0, 9, () => 1, 1)!;
    expect(p.length).toBe(10);
    // Wall at x=5 except y=9.
    const wall = (i: number): number => (i % 10 === 5 && Math.floor(i / 10) < 9 ? Infinity : 1);
    const q = astar(10, 10, 0, 9, wall, 1)!;
    expect(q).not.toBeNull();
    expect(q.every((i) => wall(i) !== Infinity)).toBe(true);
  });

  it('connects settlements with routes that stay on land', () => {
    const w = generateWorld('salt harbour', 240, 160);
    const roads = w.roads.routes.filter((r) => r.kind === 'road');
    expect(roads.length).toBeGreaterThan(3);
    expect(w.roads.roadLength).toBeGreaterThan(0);
    const { data, seaLevel } = w.heightmap;
    for (let i = 0; i < data.length; i++) if (w.roads.onRoad[i]) expect(data[i]).toBeGreaterThan(seaLevel);
  });
});

import { applyShifts } from './cultures';

describe('cultures', () => {
  it('applies sound shifts in order', () => {
    expect(applyShifts('kira', [{ from: /k(?=[ei])/g, to: 'ch', label: '' }])).toBe('chira');
  });

  it('assigns every hearth its own culture and stays reproducible', () => {
    const w = generateWorld('salt harbour', 240, 160);
    const again = generateWorld('salt harbour', 240, 160);
    expect(w.cultures.list.length).toBeGreaterThanOrEqual(1);
    expect(w.cultures.list.map((c) => c.name)).toEqual(again.cultures.list.map((c) => c.name));
    const { width } = w.heightmap;
    for (const c of w.cultures.list) {
      const h = w.settlements.find((s) => s.id === c.hearth)!;
      expect(w.cultures.map[Math.floor(h.y) * width + Math.floor(h.x)]).toBe(c.id);
    }
    expect(new Set(w.settlements.map((s) => s.name)).size).toBe(w.settlements.length);
  });
});

import { nationColor } from './nations';

describe('nations', () => {
  it('gives each capital its own realm containing it', () => {
    const w = generateWorld('salt harbour', 240, 160);
    const { width } = w.heightmap;
    expect(w.nations.list.length).toBeGreaterThan(1);
    for (const r of w.nations.list) {
      const cap = w.settlements.find((s) => s.id === r.capital)!;
      expect(cap.capital).toBe(w.history.realms[r.id].alive);
      expect(w.nations.map[Math.floor(cap.y) * width + Math.floor(cap.x)]).toBe(r.id);
      expect(r.fullName).toContain(r.government);
    }
    const { data, seaLevel } = w.heightmap;
    for (let i = 0; i < data.length; i++) if (data[i] <= seaLevel) expect(w.nations.map[i]).toBe(-1);
  });

  it('produces valid colours', () => {
    for (let i = 0; i < 20; i++) for (const v of nationColor(i)) expect(v >= 0 && v <= 255).toBe(true);
  });
});

import { HISTORY_YEARS } from './history';

describe('history', () => {
  it('simulates a reproducible, ordered chronicle with founding events', () => {
    const w = generateWorld('salt harbour', 240, 160);
    const again = generateWorld('salt harbour', 240, 160);
    const h = w.history;
    expect(h.events.map((e) => e.text)).toEqual(again.history.events.map((e) => e.text));
    expect(h.events.filter((e) => e.kind === 'founding').length).toBe(w.nations.list.length);
    for (let i = 1; i < h.events.length; i++) expect(h.events[i].year).toBeGreaterThanOrEqual(h.events[i - 1].year);
    expect(h.events.every((e) => e.year >= 0 && e.year <= HISTORY_YEARS)).toBe(true);
    expect(h.snapshots[0].length).toBe(HISTORY_YEARS / 10 + 1);
    for (const r of h.realms) {
      expect(r.rulers.length).toBeGreaterThan(1);
      expect(r.stability).toBeGreaterThanOrEqual(0);
      expect(r.stability).toBeLessThanOrEqual(1);
    }
  });
});

import { territoryAt } from './history';

describe('wars & conquest', () => {
  it('replays conquests consistently into the final territory', () => {
    for (const seed of ['salt harbour', 'moth', 'amber']) {
      const w = generateWorld(seed, 240, 160);
      const h = w.history;
      const replay = territoryAt(h, h.years);
      expect(Array.from(replay)).toEqual(Array.from(h.territory));
      // At year 0 the map matches the founding realms on every claimed cell.
      const start = territoryAt(h, 0);
      for (let i = 0; i < start.length; i++) if (w.nations.map[i] >= 0) expect(start[i]).toBe(w.nations.map[i]);
      for (const r of h.realms) if (!r.alive) expect(r.area).toBe(0);
      for (const war of h.wars) expect(war.attacker).not.toBe(war.defender);
    }
  });
});

describe('calamities & society', () => {
  it('produces calamities over many worlds without breaking invariants', () => {
    const kinds = new Set<string>();
    for (const seed of ['salt harbour', 'moth', 'amber', 'nine rivers']) {
      const w = generateWorld(seed, 240, 160);
      for (const e of w.history.events) kinds.add(e.kind);
      for (const s of w.settlements) {
        expect(s.population).toBeGreaterThanOrEqual(0);
        if (s.founded !== undefined) expect(s.founded).toBeGreaterThan(0);
      }
      for (const r of w.history.realms) expect(r.fullName.length).toBeGreaterThan(3);
      expect(new Set(w.settlements.map((s) => s.id)).size).toBe(w.settlements.length);
    }
    const seen = ['plague', 'famine', 'foundation'].filter((k) => kinds.has(k));
    expect(seen.length).toBeGreaterThanOrEqual(2);
  });
});

describe('timeline', () => {
  it('reconstructs the world at any year consistently with the final state', () => {
    for (const seed of ['salt harbour', 'moth']) {
      const w = generateWorld(seed, 240, 160);
      const h = w.history;
      const end = worldAt(w, h.years);
      expect(Array.from(end.territory)).toEqual(Array.from(h.territory));
      expect(end.settlements.length).toBe(w.settlements.length);
      const start = worldAt(w, 0);
      expect(start.settlements.every((s) => s.founded === undefined && s.ruined === undefined)).toBe(true);
      expect(start.realms.length).toBeGreaterThanOrEqual(end.realms.length);
      const mid = worldAt(w, 150);
      for (const e of mid.recent) expect(e.year).toBeLessThanOrEqual(150);
      for (const r of mid.realms) {
        expect(r.area).toBeGreaterThan(0);
        expect(mid.territory[Math.floor(r.y) * w.heightmap.width + Math.floor(r.x)]).toBe(r.id);
      }
      for (const s of mid.settlements) if (s.capital) expect(w.nations.list[s.nation].capital).toBe(s.id);
    }
  });
});

describe('annals', () => {
  it('writes deterministic, well-formed prose for every century and realm', () => {
    const w = generateWorld('salt harbour', 240, 160);
    const a = writeAnnals(w);
    const b = writeAnnals(generateWorld('salt harbour', 240, 160));
    expect(a).toEqual(b);
    expect(a.chapters.length).toBe(Math.ceil(w.history.years / 100));
    expect(a.realms.length).toBe(w.nations.list.length);
    for (const c of a.chapters) {
      expect(c.summary.length).toBeGreaterThan(10);
      for (const p of c.paragraphs) {
        expect(p.text).toMatch(/^[A-Z]/);
        expect(p.text).toMatch(/\.$/);
        expect(p.text).not.toMatch(/undefined|NaN|\.\./);
        expect(p.from).toBeGreaterThanOrEqual(c.from);
        expect(p.to).toBeLessThanOrEqual(c.to);
      }
    }
    for (const r of a.realms) expect(r).toMatch(/^The .+ was founded/);
  });
});

describe('gazetteer pages', () => {
  it('describes every settlement and realm consistently', () => {
    const w = generateWorld('moth', 240, 160);
    const h = w.history;
    expect(h.censuses.length).toBe(h.snapshots[0].length);
    for (const s of w.settlements) {
      const p = describePlace(w, s.id)!;
      expect(p.intro).toContain(s.name);
      expect(p.intro).not.toMatch(/undefined|NaN/);
      expect(p.census.length).toBe(h.censuses.length);
      if (s.founded !== undefined) expect(p.census[0]).toBe(0);
      if (p.owners.length) expect(p.owners.at(-1)!.to).toBeNull();
      expect(p.neighbours.length).toBeGreaterThan(0);
    }
    expect(describePlace(w, -5)).toBeNull();
    for (const n of w.nations.list) {
      const r = describeRealm(w, n.id)!;
      expect(r.rulers.length).toBe(h.realms[n.id].rulers.length);
      expect(r.population.length).toBe(r.snapshotYears.length);
      for (const x of r.wars) expect(x.enemy).not.toBe(n.id);
      for (const t of r.towns) expect(t.nation).toBe(n.id);
    }
  });
});

describe('religions', () => {
  it('founds, spreads and records faiths consistently', () => {
    let prophets = 0;
    for (const seed of ['salt harbour', 'moth', 'amber']) {
      const w = generateWorld(seed, 240, 160);
      const r = w.religions;
      expect(r.list.length).toBeGreaterThanOrEqual(w.cultures.list.length);
      expect(new Set(r.list.map((f) => f.name)).size).toBe(r.list.length);
      for (const f of r.list) {
        expect(f.tenets.length).toBe(3);
        expect(f.myth).toContain(f.deity);
        if (f.kind === 'schism') expect(f.parent).toBeGreaterThanOrEqual(0);
        if (f.kind === 'prophetic') prophets++;
      }
      for (const s of w.settlements) {
        const f = r.faithOf[s.id];
        if (s.ruined !== undefined) expect(f).toBe(-1);
        else expect(f).toBeLessThan(r.list.length);
      }
      const total = r.list.reduce((a, f) => a + f.places, 0);
      expect(total).toBe(w.settlements.filter((s) => r.faithOf[s.id] >= 0).length);
      expect(r.creation.text.length).toBeGreaterThan(100);
      for (let i = 1; i < w.history.events.length; i++) expect(w.history.events[i].year).toBeGreaterThanOrEqual(w.history.events[i - 1].year);
    }
    expect(prophets).toBeGreaterThan(0);
  });
});

describe('heraldry', () => {
  it('gives every realm distinct arms that respect the rule of tincture', () => {
    for (const seed of ['salt harbour', 'moth', 'amber', 'nine rivers']) {
      const w = generateWorld(seed, 240, 160);
      expect(w.arms.length).toBe(w.nations.list.length);
      expect(new Set(w.arms.map((a) => a.blazon)).size).toBe(w.arms.length);
      for (const a of w.arms) {
        expect(a.blazon).toBe(blazonOf(a));
        if (a.division !== 'plain') expect(TINCTURES[a.field[0]].metal).not.toBe(TINCTURES[a.field[1]].metal);
        else if (a.ordinary !== 'none') expect(TINCTURES[a.field[0]].metal).not.toBe(TINCTURES[a.ordinaryTincture].metal);
        else expect(TINCTURES[a.field[0]].metal).not.toBe(TINCTURES[a.chargeTincture].metal);
        const layers = armsLayers(a);
        expect(layers.length).toBeGreaterThan(1);
        for (const l of layers) expect(l.d).not.toMatch(/NaN|undefined/);
      }
    }
  });
});

describe('people pages', () => {
  it('describes every people with their words, realms and faiths', () => {
    const w = generateWorld('amber', 240, 160);
    for (const c of w.cultures.list) {
      const p = describePeople(w, c.id)!;
      expect(p.intro).toContain(c.name);
      expect(p.intro).not.toMatch(/undefined|NaN/);
      expect(p.words.length).toBe(Object.keys(c.lexicon).length);
      for (const s of p.places) expect(s.culture).toBe(c.id);
      for (const r of p.realms) expect(w.nations.list[r.id].culture).toBe(c.id);
      expect(p.faiths.reduce((a, f) => a + f.places, 0)).toBeLessThanOrEqual(p.places.length);
    }
    expect(describePeople(w, 99)).toBeNull();
  });
});

describe('music', () => {
  it('composes a deterministic, playable score from each world', () => {
    for (const seed of ['salt harbour', 'moth', 'amber']) {
      const w = generateWorld(seed, 240, 160);
      const s = composeScore(w);
      expect(composeScore(w)).toEqual(s);
      expect(MODES[s.mode]).toEqual(s.steps);
      expect(s.tempo).toBeGreaterThan(40);
      expect(s.tempo).toBeLessThan(120);
      expect(s.motif.length).toBeGreaterThanOrEqual(3);
      expect(degreeToMidi(s, s.steps.length)).toBe(s.root + 12);
      const gen = melody(s, new Rng('t'));
      let beats = 0;
      for (let i = 0; i < 200; i++) {
        const n = gen.next().value!;
        expect(n.beats).toBeGreaterThan(0);
        const midi = degreeToMidi(s, n.degree, 1);
        expect(midi).toBeGreaterThan(40);
        expect(midi).toBeLessThan(100);
        beats += n.beats;
      }
      expect(beats).toBeGreaterThan(150);
    }
  });
});

describe('generation progress', () => {
  it('reports every stage in order and finishes at 1', () => {
    const seen: { stage: string; done: number }[] = [];
    generateWorld('progress', 160, 110, (stage, _label, done) => seen.push({ stage, done }));
    expect(seen[0].stage).toBe('terrain');
    expect(seen.at(-1)).toEqual({ stage: 'done', done: 1 });
    for (let i = 1; i < seen.length; i++) expect(seen[i].done).toBeGreaterThan(seen[i - 1].done);
    expect(seen.length).toBe(11);
  });
});

describe('postcards and the world of the day', () => {
  it('sketches a world with the same name and tongue as the full world', () => {
    const card = sketchWorld('moth', 72, 48);
    const world = generateWorld('moth', 96, 64);
    expect(card.name).toBe(world.name);
    expect(card.tongue).toBe(world.names.language.name);
    expect(card.pixels.length).toBe(72 * 48 * 4);
    expect(card.land).toBeGreaterThan(0.05);
    expect(card.land).toBeLessThan(0.95);
  });

  it('picks one seed per UTC day', () => {
    const morning = new Date(Date.UTC(2026, 11, 26, 1));
    const evening = new Date(Date.UTC(2026, 11, 26, 23));
    const tomorrow = new Date(Date.UTC(2026, 11, 27, 1));
    expect(dayNumber(new Date(Date.UTC(2000, 0, 2)))).toBe(1);
    expect(seedOfTheDay(morning)).toBe(seedOfTheDay(evening));
    const week = new Set(Array.from({ length: 7 }, (_, i) => seedOfTheDay(new Date(Date.UTC(2026, 11, 26 + i)))));
    expect(week.size).toBeGreaterThan(4);
    expect(seedOfTheDay(tomorrow)).toMatch(/^[a-z]+ [a-z]+$/);
  });
});

describe('comparing worlds', () => {
  it('measures both worlds alike and says how they differ', () => {
    const a = generateWorld('moth', 96, 64);
    const b = generateWorld('salt harbour', 96, 64);
    const fa = worldFigures(a);
    const fb = worldFigures(b);
    expect(fa.map((f) => f.key)).toEqual(fb.map((f) => f.key));
    for (const f of fa) expect(f.text.length).toBeGreaterThan(0);
    const text = compareWorlds(a, b);
    expect(text).toContain(a.names.language.name);
    expect(text).toContain(b.names.language.name);
    expect(compareWorlds(a, a)).toContain('itself');
  });

  it('leans towards the greater value and calls near-ties even', () => {
    const f = (value: number) => ({ key: 'land', label: 'Land', value, text: String(value) });
    expect(leaning(f(100), f(200))).toBe(1);
    expect(leaning(f(200), f(100))).toBe(-1);
    expect(leaning(f(100), f(102))).toBe(0);
  });
});

describe('traveller mode', () => {
  it('finds the quickest way between two connected towns and tells it', () => {
    const w = generateWorld('salt harbour', 240, 160);
    const towns = connectedTowns(w);
    expect(towns.length).toBeGreaterThan(2);
    const j = suggestJourney(w)!;
    expect(j).not.toBeNull();
    expect(j.legs[0].from.id).toBe(j.from.id);
    expect(j.legs.at(-1)!.to.id).toBe(j.to.id);
    for (let k = 1; k < j.legs.length; k++) expect(j.legs[k].from.id).toBe(j.legs[k - 1].to.id);
    expect(j.km).toBeGreaterThan(0);
    expect(reachableFrom(w, j.from.id).has(j.to.id)).toBe(true);
    const story = travelogue(w, j);
    expect(story.length).toBe(j.legs.length + 2);
    expect(story[0]).toContain(j.from.name);
    expect(story.at(-1)).toContain(j.to.name);
    expect(story.join(' ')).not.toMatch(/the the /);
    const back = planJourney(w, j.to.id, j.from.id)!;
    expect(Math.round(back.days)).toBe(Math.round(j.days));
  });

  it('has no journey from a town to itself', () => {
    const w = generateWorld('moth', 96, 64);
    const t = connectedTowns(w)[0];
    if (t) expect(planJourney(w, t.id, t.id)).toBeNull();
  });
});

describe('suggested journeys', () => {
  it('finds a first journey even when the greatest towns are far apart on separate islands', () => {
    for (const seed of ['hello world', 'night ferry']) {
      const w = generateWorld(seed);
      const j = suggestJourney(w);
      expect(j).not.toBeNull();
      expect(j!.legs.length).toBeGreaterThan(0);
    }
  });
});
