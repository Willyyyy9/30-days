import { Rng } from './rng';
import { World } from './world';

/** Heraldic tinctures: metals and colours, with the rule that colour never lies on colour. */
export const TINCTURES = {
  Or: { hex: '#d6aa3c', metal: true },
  Argent: { hex: '#eee8da', metal: true },
  Gules: { hex: '#ad2b24', metal: false },
  Azure: { hex: '#2c5291', metal: false },
  Vert: { hex: '#2f6b3d', metal: false },
  Sable: { hex: '#24201c', metal: false },
  Purpure: { hex: '#6c3a7c', metal: false },
} as const;
export type Tincture = keyof typeof TINCTURES;

const METALS: Tincture[] = ['Or', 'Argent'];
const COLOURS: Tincture[] = ['Gules', 'Azure', 'Vert', 'Sable', 'Purpure'];

export type Charge = 'mullet' | 'sun' | 'crescent' | 'mount' | 'tree' | 'tower' | 'bars' | 'fish' | 'lymphad' | 'garb' | 'crown' | 'horseshoe';
export type Division = 'plain' | 'pale' | 'fess' | 'bend' | 'quarterly';
export type Ordinary = 'none' | 'chevron' | 'fess' | 'cross' | 'saltire' | 'bend' | 'pale';

export interface Arms {
  division: Division;
  /** Field tinctures: one for a plain field, two for a divided one. */
  field: [Tincture, Tincture];
  ordinary: Ordinary;
  ordinaryTincture: Tincture;
  charge: Charge | null;
  /** Charge tincture; on divided fields the charge is counterchanged. */
  chargeTincture: Tincture;
  /** Three small charges around an ordinary instead of one large one. */
  three: boolean;
  blazon: string;
}

/** One painted layer of a coat of arms, in a 100×120 shield box. */
export interface ArmsLayer {
  d: string;
  fill: string;
  /** Optional clipping path (same box). */
  clip?: string;
}

export const SHIELD = 'M6,6 H94 V58 C94,92 72,108 50,116 C28,108 6,92 6,58 Z';

const CHARGE_BY_WAY: Record<string, Charge[]> = {
  seafarers: ['lymphad', 'fish', 'bars'],
  'river farmers': ['bars', 'fish', 'garb'],
  'highland folk': ['mount', 'tower', 'mullet'],
  herders: ['horseshoe', 'sun', 'crescent'],
  'forest people': ['tree', 'mullet', 'crescent'],
  'desert nomads': ['sun', 'crescent', 'mullet'],
  farmers: ['garb', 'tower', 'sun'],
};

const CHARGE_NAME: Record<Charge, [string, string]> = {
  mullet: ['a mullet', 'three mullets'],
  sun: ['a sun in splendour', 'three suns'],
  crescent: ['a crescent', 'three crescents'],
  mount: ['a mount', 'three mounts'],
  tree: ['a tree eradicated', 'three trees'],
  tower: ['a tower', 'three towers'],
  bars: ['two bars wavy', 'three bars wavy'],
  fish: ['a fish naiant', 'three fish naiant'],
  lymphad: ['a lymphad', 'three lymphads'],
  garb: ['a garb', 'three garbs'],
  crown: ['a crown', 'three crowns'],
  horseshoe: ['a horseshoe', 'three horseshoes'],
};

/** Designs a realm's arms from its people's way of life, its government and its seed. */
export function armsFor(w: World, realm: number, attempt = 0): Arms {
  const n = w.nations.list[realm];
  const r = new Rng(`arms:${w.seed}:${realm}:${attempt}`);
  const way = n.culture >= 0 ? w.cultures.list[n.culture].way : 'farmers';
  const regal = /Kingdom|Empire|Principality|Duchy/.test(n.government);
  const pool = [...(CHARGE_BY_WAY[way] ?? CHARGE_BY_WAY['farmers'])];
  if (regal) pool.push('crown');
  const charge = r.pick(pool);
  const metal = r.pick(METALS);
  const colour = r.pick(COLOURS);
  const metalFirst = r.chance(0.5);
  const roll = r.next();

  let arms: Omit<Arms, 'blazon'>;
  if (roll < 0.4) {
    // A single charge on a plain field.
    const [field, ch] = metalFirst ? [metal, colour] : [colour, metal];
    arms = { division: 'plain', field: [field, field], ordinary: 'none', ordinaryTincture: field, charge, chargeTincture: ch, three: false };
  } else if (roll < 0.72) {
    // A divided field with the charge counterchanged.
    const division = r.pick<Division>(['pale', 'fess', 'bend', 'quarterly']);
    const field: [Tincture, Tincture] = metalFirst ? [metal, colour] : [colour, metal];
    arms = { division, field, ordinary: 'none', ordinaryTincture: field[0], charge, chargeTincture: field[1], three: false };
  } else {
    // An ordinary, sometimes between three small charges.
    const ordinary = r.pick<Ordinary>(['chevron', 'fess', 'cross', 'saltire', 'bend', 'pale']);
    const [field, ord] = metalFirst ? [metal, colour] : [colour, metal];
    const three = (ordinary === 'chevron' || ordinary === 'fess') && r.chance(0.7);
    arms = { division: 'plain', field: [field, field], ordinary, ordinaryTincture: ord, charge: three ? charge : null, chargeTincture: ord, three };
  }
  return { ...arms, blazon: blazonOf(arms) };
}

/** The arms in heraldic language, e.g. "Per pale Azure and Or, a tower counterchanged". */
export function blazonOf(a: Omit<Arms, 'blazon'>): string {
  const field = a.division === 'plain' ? a.field[0] : `${a.division === 'quarterly' ? 'Quarterly' : `Per ${a.division}`} ${a.field[0]} and ${a.field[1]}`;
  const parts = [field];
  if (a.ordinary !== 'none') {
    const ord = `a ${a.ordinary} ${a.ordinaryTincture}`;
    parts.push(a.three && a.charge ? `${ord} between ${CHARGE_NAME[a.charge][1]} of the same` : ord);
  } else if (a.charge) {
    parts.push(`${CHARGE_NAME[a.charge][0]} ${a.division === 'plain' ? a.chargeTincture : 'counterchanged'}`);
  }
  return parts.join(', ');
}

/** Paint order for any renderer (SVG or canvas): field, ordinary, charges. */
export function armsLayers(a: Arms): ArmsLayer[] {
  const t = (x: Tincture): string => TINCTURES[x].hex;
  const layers: ArmsLayer[] = [{ d: 'M0,0 H100 V120 H0 Z', fill: t(a.field[0]) }];
  const half = HALVES[a.division];
  if (half) layers.push({ d: half, fill: t(a.field[1]) });
  if (a.ordinary !== 'none') layers.push({ d: ORDINARIES[a.ordinary], fill: t(a.ordinaryTincture) });
  if (a.charge) {
    const spots: [number, number, number][] = a.three
      ? a.ordinary === 'chevron'
        ? [[27, 30, 0.42], [73, 30, 0.42], [50, 88, 0.42]]
        : [[27, 28, 0.42], [73, 28, 0.42], [50, 86, 0.42]]
      : [[50, 58, 1]];
    for (const [cx, cy, k] of spots) {
      for (const d of chargePaths(a.charge)) {
        const placed = transformPath(d, cx, cy, k);
        if (half && !a.three) {
          layers.push({ d: placed, fill: t(a.field[1]), clip: complement(half) });
          layers.push({ d: placed, fill: t(a.field[0]), clip: half });
        } else layers.push({ d: placed, fill: t(a.chargeTincture) });
      }
    }
  }
  return layers;
}

const HALVES: Record<Division, string | null> = {
  plain: null,
  pale: 'M50,0 H100 V120 H50 Z',
  fess: 'M0,58 H100 V120 H0 Z',
  bend: 'M0,0 L100,120 H0 Z',
  quarterly: 'M50,0 H100 V58 H50 Z M0,58 H50 V120 H0 Z',
};

/** The other part of the field, for counterchanging. */
function complement(d: string): string {
  switch (d) {
    case HALVES.pale:
      return 'M0,0 H50 V120 H0 Z';
    case HALVES.fess:
      return 'M0,0 H100 V58 H0 Z';
    case HALVES.bend:
      return 'M0,0 H100 V120 Z';
    default:
      return 'M0,0 H50 V58 H0 Z M50,58 H100 V120 H50 Z';
  }
}

const ORDINARIES: Record<Exclude<Ordinary, 'none'>, string> = {
  chevron: 'M0,82 L50,40 L100,82 V104 L50,62 L0,104 Z',
  fess: 'M0,44 H100 V70 H0 Z',
  cross: 'M40,0 H60 V46 H100 V66 H60 V120 H40 V66 H0 V46 H40 Z',
  saltire: 'M0,0 H14 L50,46 L86,0 H100 V12 L60,58 L100,104 V120 H86 L50,72 L14,120 H0 V104 L40,58 L0,12 Z',
  bend: 'M0,0 H18 L100,98 V120 H82 L0,22 Z',
  pale: 'M38,0 H62 V120 H38 Z',
};

/** Charge outlines drawn around (50, 58) at full size. */
function chargePaths(c: Charge): string[] {
  switch (c) {
    case 'mullet':
      return [star(50, 58, 24, 10, 5)];
    case 'sun':
      return [star(50, 58, 28, 17, 16), circle(50, 58, 15)];
    case 'crescent':
      return ['M58,34 A25,25 0 1,0 58,82 A19,19 0 1,1 58,34 Z'];
    case 'mount':
      return ['M20,84 L42,40 L52,56 L62,44 L82,84 Z'];
    case 'tree':
      return ['M46,86 H54 V66 H46 Z', 'M50,28 C68,28 76,48 68,60 C62,70 38,70 32,60 C24,48 32,28 50,28 Z'];
    case 'tower':
      return ['M34,86 V50 H30 V36 H38 V42 H44 V36 H56 V42 H62 V36 H70 V50 H66 V86 H56 V72 A6,6 0 0,0 44,72 V86 Z'];
    case 'bars':
      return [wave(46), wave(64)];
    case 'fish':
      return ['M24,58 C38,40 62,42 72,58 C62,74 38,76 24,58 Z', 'M70,58 L84,46 L82,58 L84,70 Z'];
    case 'lymphad':
      return ['M22,66 H78 L70,80 H30 Z', 'M48,30 H52 V66 H48 Z', 'M54,32 L74,60 H54 Z', 'M46,36 L30,60 H46 Z'];
    case 'garb':
      return ['M47,86 L44,58 H56 L53,86 Z', ellipse(50, 42, 6, 16), ellipse(38, 46, 5, 14, -25), ellipse(62, 46, 5, 14, 25), 'M38,62 H62 V67 H38 Z'];
    case 'crown':
      return ['M26,76 L28,44 L40,58 L50,38 L60,58 L72,44 L74,76 Z', 'M26,80 H74 V86 H26 Z'];
    case 'horseshoe':
      return ['M32,38 A18,22 0 1,0 68,38 L68,32 H58 V40 A8,12 0 1,1 42,40 V32 H32 Z'];
  }
}

function star(cx: number, cy: number, ro: number, ri: number, points: number): string {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const rad = i % 2 ? ri : ro;
    pts.push(`${(cx + Math.cos(a) * rad).toFixed(1)},${(cy + Math.sin(a) * rad).toFixed(1)}`);
  }
  return `M${pts.join(' L')} Z`;
}

function circle(cx: number, cy: number, r: number): string {
  return `M${cx - r},${cy} A${r},${r} 0 1,0 ${cx + r},${cy} A${r},${r} 0 1,0 ${cx - r},${cy} Z`;
}

function ellipse(cx: number, cy: number, rx: number, ry: number, deg = 0): string {
  const pts: string[] = [];
  const a = (deg * Math.PI) / 180;
  for (let i = 0; i < 20; i++) {
    const t = (i / 20) * Math.PI * 2;
    const x = Math.cos(t) * rx;
    const y = Math.sin(t) * ry;
    pts.push(`${(cx + x * Math.cos(a) - y * Math.sin(a)).toFixed(1)},${(cy + x * Math.sin(a) + y * Math.cos(a)).toFixed(1)}`);
  }
  return `M${pts.join(' L')} Z`;
}

function wave(y: number): string {
  return `M14,${y} q9,-7 18,0 t18,0 t18,0 t18,0 t18,0 v9 q-9,-7 -18,0 t-18,0 t-18,0 t-18,0 t-18,0 Z`;
}

/**
 * Re-centres an absolute path drawn around (50, 58) onto (cx, cy) at scale k.
 * Handles the commands used above (M L H V C A Q Z and relative q t v).
 */
function transformPath(d: string, cx: number, cy: number, k: number): string {
  if (k === 1 && cx === 50 && cy === 58) return d;
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+/g) ?? [];
  let out = '';
  let cmd = '';
  let idx = 0;
  const X = (v: number): string => (cx + (v - 50) * k).toFixed(1);
  const Y = (v: number): string => (cy + (v - 58) * k).toFixed(1);
  const S = (v: number): string => (v * k).toFixed(1);
  for (const tok of tokens) {
    if (/[a-zA-Z]/.test(tok)) {
      cmd = tok;
      idx = 0;
      out += ` ${tok}`;
      continue;
    }
    const v = Number(tok);
    let s: string;
    switch (cmd) {
      case 'M':
      case 'L':
      case 'C':
      case 'Q':
        s = idx % 2 ? Y(v) : X(v);
        break;
      case 'H':
        s = X(v);
        break;
      case 'V':
        s = Y(v);
        break;
      case 'A': {
        const p = idx % 7;
        s = p < 2 ? S(v) : p < 5 ? String(v) : p === 5 ? X(v) : Y(v);
        break;
      }
      default:
        s = S(v);
    }
    out += ` ${s}`;
    idx++;
  }
  return out.trim();
}

/** Arms for every realm, re-rolling any that would repeat another realm's blazon. */
export function allArms(w: World): Arms[] {
  const seen = new Set<string>();
  return w.nations.list.map((n) => {
    let a = armsFor(w, n.id);
    for (let k = 1; k < 12 && seen.has(a.blazon); k++) a = armsFor(w, n.id, k);
    seen.add(a.blazon);
    return a;
  });
}

/** Paints arms onto a canvas, centred on (x, y), `width` pixels wide. */
export function drawArmsCanvas(ctx: CanvasRenderingContext2D, a: Arms, x: number, y: number, width: number): void {
  const k = width / 100;
  ctx.save();
  ctx.translate(x - width / 2, y - width * 0.6);
  ctx.scale(k, k);
  ctx.shadowColor = 'rgba(40, 25, 10, 0.35)';
  ctx.shadowBlur = 4;
  ctx.fillStyle = '#2e2419';
  ctx.fill(new Path2D(SHIELD));
  ctx.shadowColor = 'transparent';
  ctx.save();
  ctx.clip(new Path2D(SHIELD));
  for (const l of armsLayers(a)) {
    ctx.save();
    if (l.clip) ctx.clip(new Path2D(l.clip));
    ctx.fillStyle = l.fill;
    ctx.fill(new Path2D(l.d));
    ctx.restore();
  }
  ctx.restore();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#2e2419';
  ctx.stroke(new Path2D(SHIELD));
  ctx.restore();
}
