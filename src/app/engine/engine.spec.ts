import { Rng, hashString } from './rng';
import { Simplex2 } from './noise';
import { generateWorld, normaliseSeed } from './world';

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
