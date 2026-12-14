import { FeatureKind, NamedFeature } from './naming';
import { Settlement } from './settlements';
import { Heightmap } from './terrain';

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const LABEL_STYLE: Record<
  FeatureKind,
  { size: number; italic: boolean; color: string; caps: boolean; weight: number }
> = {
  sea: { size: 15, italic: true, color: 'rgba(225, 236, 240, 0.85)', caps: true, weight: 600 },
  landmass: { size: 14, italic: false, color: '#2e2419', caps: true, weight: 700 },
  island: { size: 10, italic: false, color: '#2e2419', caps: false, weight: 600 },
  peak: { size: 9.5, italic: false, color: '#3b2a1c', caps: false, weight: 600 },
  river: { size: 9, italic: true, color: '#1f4766', caps: false, weight: 600 },
  lake: { size: 9, italic: true, color: '#1f4766', caps: false, weight: 600 },
  city: { size: 10.5, italic: false, color: '#5a1d0c', caps: false, weight: 700 },
  town: { size: 8, italic: false, color: '#3b2a1c', caps: false, weight: 600 },
  nation: { size: 11, italic: true, color: 'rgba(70, 30, 20, 0.85)', caps: true, weight: 600 },
};

const ORDER: FeatureKind[] = ['nation', 'landmass', 'sea', 'city', 'peak', 'river', 'lake', 'town', 'island'];
const HALO = 'rgba(243, 234, 215, 0.75)';

export function overlaps(a: Box, list: Box[]): boolean {
  return list.some((p) => p.x0 < a.x1 && p.x1 > a.x0 && p.y0 < a.y1 && p.y1 > a.y0);
}

/** Boxes around settlement and peak markers, so labels never sit on top of a symbol. */
export function markerBoxes(settlements: Settlement[], features: NamedFeature[], scale: number): Box[] {
  const out: Box[] = [];
  for (const s of settlements) {
    if (s.rank === 'village') continue;
    const r = (s.rank === 'city' ? 3 : 2.2) * scale;
    out.push({ x0: s.x * scale - r, y0: s.y * scale - r, x1: s.x * scale + r, y1: s.y * scale + r });
  }
  for (const f of features) {
    if (f.kind !== 'peak') continue;
    const r = 3.4 * scale;
    out.push({ x0: f.x * scale - r, y0: f.y * scale - r, x1: f.x * scale + r, y1: f.y * scale + r });
  }
  return out;
}

/**
 * Engraved-style map labels with simple cartographic placement:
 * - features are placed in order of importance;
 * - settlements try right, left, above and below their marker; area labels try a few
 *   nudges around their anchor before giving up;
 * - river names follow the river's course, letter by letter, at the first stretch of the
 *   river where they fit without collisions.
 * `reserved` boxes (markers, cartouche, compass) are never covered.
 */
export function drawLabels(
  ctx: CanvasRenderingContext2D,
  features: NamedFeature[],
  scale: number,
  reserved: Box[] = [],
): void {
  const placed: Box[] = [...reserved];
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.save();
  for (const f of features) {
    if (f.kind !== 'peak') continue;
    const mx = f.x * scale;
    const my = f.y * scale;
    const s = 3.2 * scale;
    ctx.fillStyle = '#3b2a1c';
    ctx.beginPath();
    ctx.moveTo(mx, my - s);
    ctx.lineTo(mx + s, my + s * 0.7);
    ctx.lineTo(mx - s, my + s * 0.7);
    ctx.closePath();
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  for (const kind of ORDER) {
    const st = LABEL_STYLE[kind];
    for (const f of features) {
      if (f.kind !== kind) continue;
      const text = st.caps ? f.name.toUpperCase().split('').join(' ') : f.name;
      const grow =
        kind === 'nation'
          ? Math.min(1.5, 0.75 + f.size / 9000)
          : kind === 'landmass'
            ? Math.min(1.4, 0.8 + f.size / 20000)
            : 1;
      const px = st.size * scale * grow;
      ctx.font = `${st.italic ? 'italic ' : ''}${st.weight} ${px}px 'Cormorant Garamond', Georgia, serif`;
      ctx.letterSpacing = st.caps ? `${px * 0.12}px` : '0px';
      const w = ctx.measureText(text).width;

      if (kind === 'river' && f.path && f.path.length > 4) {
        if (placeAlongPath(ctx, text, f.path, scale, px, st.color, placed)) continue;
      }

      const ax = f.x * scale;
      const ay = f.y * scale;
      const gap = 4.5 * scale;
      let candidates: [number, number][];
      if (kind === 'city' || kind === 'town') {
        candidates = [
          [ax + gap + w / 2, ay],
          [ax - gap - w / 2, ay],
          [ax, ay - gap - px / 2],
          [ax, ay + gap + px / 2],
        ];
      } else if (kind === 'peak') {
        candidates = [
          [ax, ay + 5 * scale],
          [ax + gap + w / 2, ay],
          [ax - gap - w / 2, ay],
          [ax, ay - 5 * scale],
        ];
      } else {
        const d = px * 0.9;
        candidates = [
          [ax, ay],
          [ax, ay - d],
          [ax, ay + d],
          [ax - d * 2, ay],
          [ax + d * 2, ay],
        ];
        if (kind === 'nation' || kind === 'landmass') {
          // Big area names can drift further before giving up.
          for (const k of [2, 3]) {
            candidates.push([ax, ay - d * k], [ax, ay + d * k], [ax - d * 2 * k, ay - d], [ax + d * 2 * k, ay + d]);
          }
        }
      }
      for (const [x, y] of candidates) {
        const box = { x0: x - w / 2 - 3, y0: y - px / 2 - 1, x1: x + w / 2 + 3, y1: y + px / 2 + 1 };
        if (box.x0 < 0 || box.x1 > W || box.y0 < 0 || box.y1 > H) continue;
        if (overlaps(box, placed)) continue;
        placed.push(box);
        if (kind !== 'sea') {
          ctx.lineWidth = (kind === 'city' || kind === 'town' ? 2 : 2.5) * scale;
          ctx.strokeStyle = HALO;
          ctx.strokeText(text, x, y);
        }
        ctx.fillStyle = st.color;
        ctx.fillText(text, x, y);
        break;
      }
    }
  }
  ctx.restore();
}

/** Lays text letter by letter along a polyline (map cells). Returns false if it can't fit. */
function placeAlongPath(
  ctx: CanvasRenderingContext2D,
  text: string,
  path: [number, number][],
  scale: number,
  px: number,
  color: string,
  placed: Box[],
): boolean {
  let pts = path.map(([x, y]) => [x * scale, y * scale] as [number, number]);
  // Read left to right.
  if (pts[0][0] > pts[pts.length - 1][0]) pts = pts.slice().reverse();
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const total = cum[cum.length - 1];
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const textLen = widths.reduce((a, b) => a + b, 0);
  if (textLen > total * 0.9) return false;

  const at = (s: number): [number, number, number] => {
    let k = 1;
    while (k < cum.length - 1 && cum[k] < s) k++;
    const t = (s - cum[k - 1]) / Math.max(1e-6, cum[k] - cum[k - 1]);
    const x = pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t;
    const y = pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t;
    return [x, y, 0];
  };
  const angleAt = (s: number): number => {
    const span = px * 0.9;
    const a = at(Math.max(0, s - span));
    const b = at(Math.min(total, s + span));
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  };

  for (const centre of [0.5, 0.35, 0.65, 0.22, 0.78]) {
    const start = total * centre - textLen / 2;
    if (start < 0 || start + textLen > total) continue;
    // Offset the text slightly off the water line so it doesn't sit on the river.
    const glyphs: { x: number; y: number; a: number; ch: string }[] = [];
    const boxes: Box[] = [];
    let s = start;
    let maxTurn = 0;
    let prevA: number | null = null;
    [...text].forEach((ch, i) => {
      const mid = s + widths[i] / 2;
      const [x, y] = at(mid);
      const a = angleAt(mid);
      if (prevA !== null) maxTurn = Math.max(maxTurn, Math.abs(normAngle(a - prevA)));
      prevA = a;
      const ox = Math.sin(a) * px * 0.7;
      const oy = -Math.cos(a) * px * 0.7;
      glyphs.push({ x: x + ox, y: y + oy, a, ch });
      const r = px * 0.55;
      boxes.push({ x0: x + ox - r, y0: y + oy - r, x1: x + ox + r, y1: y + oy + r });
      s += widths[i];
    });
    // Reject tight hairpins and upside-down stretches.
    if (maxTurn > 0.7) continue;
    if (glyphs.some((g) => Math.abs(g.a) > Math.PI * 0.55)) continue;
    if (boxes.some((b) => overlaps(b, placed))) continue;
    if (boxes.some((b) => b.x0 < 0 || b.y0 < 0 || b.x1 > ctx.canvas.width || b.y1 > ctx.canvas.height)) continue;
    placed.push(...boxes);
    for (const g of glyphs) {
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.a);
      ctx.lineWidth = 2.2 * scale;
      ctx.strokeStyle = HALO;
      ctx.strokeText(g.ch, 0, 0);
      ctx.fillStyle = color;
      ctx.fillText(g.ch, 0, 0);
      ctx.restore();
    }
    return true;
  }
  return false;
}

function normAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

type Corner = 'tl' | 'bl' | 'br' | 'tr';

/** Fraction of land in a corner window of the map (in cells). */
function cornerLand(map: Heightmap, c: Corner, fw: number, fh: number): number {
  const { width, height, data, seaLevel } = map;
  const w = Math.floor(width * fw);
  const h = Math.floor(height * fh);
  const x0 = c === 'tl' || c === 'bl' ? 0 : width - w;
  const y0 = c === 'tl' || c === 'tr' ? 0 : height - h;
  let land = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (data[y * width + x] > seaLevel) land++;
  return land / (w * h);
}

/** Chooses corners for the cartouche and compass: the two seaward-most (top-right is kept for the wind arrow). */
export function decorationCorners(map: Heightmap): { cartouche: Corner; compass: Corner } {
  const options: Corner[] = ['bl', 'br', 'tl'];
  const ranked = options
    .map((c) => ({ c, land: cornerLand(map, c, 0.3, 0.25) }))
    .sort((a, b) => a.land - b.land);
  return { cartouche: ranked[0].c, compass: ranked[1].c };
}

function cornerOrigin(c: Corner, w: number, h: number, W: number, H: number, inset: number): [number, number] {
  const x = c === 'tl' || c === 'bl' ? inset : W - w - inset;
  const y = c === 'tl' || c === 'tr' ? inset : H - h - inset;
  return [x, y];
}

/**
 * An antique cartouche: double-ruled frame on parchment with the world's name, a
 * subtitle and a scale bar. Returns its box so labels keep clear of it.
 */
export function drawCartouche(
  ctx: CanvasRenderingContext2D,
  corner: Corner,
  title: string,
  subtitle: string,
  kmPerPixel: number,
  scale: number,
): Box {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.save();
  const titlePx = 15 * scale;
  const subPx = 6.5 * scale;
  ctx.font = `700 ${titlePx}px 'Cormorant Garamond', Georgia, serif`;
  ctx.letterSpacing = `${titlePx * 0.14}px`;
  const tw = ctx.measureText(title.toUpperCase()).width;
  ctx.font = `italic 500 ${subPx}px 'Cormorant Garamond', Georgia, serif`;
  ctx.letterSpacing = '0px';
  const sw = ctx.measureText(subtitle).width;
  const pad = 9 * scale;
  const w = Math.max(tw, sw, 70 * scale) + pad * 2;
  const h = titlePx + subPx + 22 * scale + pad * 1.4;
  const [x, y] = cornerOrigin(corner, w, h, W, H, 22 * scale);

  ctx.fillStyle = 'rgba(243, 234, 215, 0.93)';
  ctx.shadowColor = 'rgba(40, 25, 10, 0.35)';
  ctx.shadowBlur = 6 * scale;
  ctx.fillRect(x, y, w, h);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#2e2419';
  ctx.lineWidth = 1 * scale;
  ctx.strokeRect(x + 2 * scale, y + 2 * scale, w - 4 * scale, h - 4 * scale);
  ctx.lineWidth = 0.4 * scale;
  ctx.strokeRect(x + 4 * scale, y + 4 * scale, w - 8 * scale, h - 8 * scale);
  // Corner flourishes.
  for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 3 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#8c3b1f';
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#2e2419';
  ctx.font = `700 ${titlePx}px 'Cormorant Garamond', Georgia, serif`;
  ctx.letterSpacing = `${titlePx * 0.14}px`;
  ctx.fillText(title.toUpperCase(), x + w / 2 + titlePx * 0.07, y + pad + titlePx * 0.85);
  ctx.letterSpacing = '0px';
  ctx.font = `italic 500 ${subPx}px 'Cormorant Garamond', Georgia, serif`;
  ctx.fillStyle = '#6b5a45';
  ctx.fillText(subtitle, x + w / 2, y + pad + titlePx + subPx * 1.1);

  // Scale bar: pick a round distance that is ~45% of the cartouche width.
  const targetKm = (w * 0.45) * kmPerPixel;
  const nice = [50, 100, 200, 250, 500, 1000, 2000].reduce((a, b) => (Math.abs(b - targetKm) < Math.abs(a - targetKm) ? b : a));
  const barW = nice / kmPerPixel;
  const bx = x + (w - barW) / 2;
  const by = y + h - pad - 4 * scale;
  const seg = barW / 4;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? '#f3ead7' : '#2e2419';
    ctx.fillRect(bx + seg * i, by, seg, 2.2 * scale);
  }
  ctx.strokeStyle = '#2e2419';
  ctx.lineWidth = 0.4 * scale;
  ctx.strokeRect(bx, by, barW, 2.2 * scale);
  ctx.font = `500 ${5 * scale}px 'Cormorant Garamond', Georgia, serif`;
  ctx.fillStyle = '#2e2419';
  ctx.fillText('0', bx, by - 1.5 * scale);
  ctx.fillText(`${nice} km`, bx + barW, by - 1.5 * scale);
  ctx.restore();
  return { x0: x, y0: y, x1: x + w, y1: y + h };
}

/** An eight-point compass rose. Returns its box. */
export function drawCompass(ctx: CanvasRenderingContext2D, corner: Corner, scale: number): Box {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const r = 22 * scale;
  const [x0, y0] = cornerOrigin(corner, r * 2, r * 2 + 8 * scale, W, H, 26 * scale);
  const cx = x0 + r;
  const cy = y0 + r + 8 * scale;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(46, 36, 25, 0.85)';
  ctx.lineWidth = 0.5 * scale;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
  ctx.stroke();
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4 - Math.PI / 2;
    const len = k % 2 ? r * 0.6 : r;
    const wid = k % 2 ? r * 0.1 : r * 0.16;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.lineTo(Math.cos(a + side * Math.PI / 2) * wid, Math.sin(a + side * Math.PI / 2) * wid);
      ctx.closePath();
      ctx.fillStyle = side < 0 ? '#2e2419' : k === 0 ? '#8c3b1f' : '#f3ead7';
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.font = `700 ${7.5 * scale}px 'Cormorant Garamond', Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 2 * scale;
  ctx.strokeStyle = HALO;
  ctx.strokeText('N', 0, -r - 5 * scale);
  ctx.fillStyle = '#2e2419';
  ctx.fillText('N', 0, -r - 5 * scale);
  ctx.restore();
  return { x0: cx - r, y0: cy - r - 10 * scale, x1: cx + r, y1: cy + r };
}
