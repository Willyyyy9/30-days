import { Heightmap } from './terrain';
import { Climate } from './climate';

import { BIOMES, Biomes } from './biomes';
import { Hydrology } from './hydrology';
import { FeatureKind, NamedFeature } from './naming';
import { Settlement } from './settlements';
import { Roads } from './roads';
import { Cultures } from './cultures';
import { Nations } from './nations';

export type MapMode = 'atlas' | 'relief' | 'temperature' | 'moisture' | 'peoples' | 'political';

type Stop = readonly [number, number, number, number];

/** Inland water colour, shared by lakes and rivers. */
export const LAKE = [74, 118, 148] as const;
export const RIVER_COLOR = 'rgb(60, 104, 136)';

// Parchment-toned elevation ramp: deep sea → shallows → lowland → highland → snow.
const SEA: Stop[] = [
  [0.0, 22, 44, 72],
  [0.7, 41, 82, 116],
  [1.0, 92, 138, 156],
];
const LAND: Stop[] = [
  [0.0, 214, 199, 148],
  [0.08, 150, 168, 104],
  [0.35, 104, 136, 82],
  [0.6, 138, 120, 88],
  [0.82, 120, 106, 96],
  [1.0, 244, 240, 232],
];

function ramp(stops: Stop[], t: number): [number, number, number] {
  if (t <= stops[0][0]) return [stops[0][1], stops[0][2], stops[0][3]];
  for (let i = 1; i < stops.length; i++) {
    const b = stops[i];
    if (t <= b[0]) {
      const a = stops[i - 1];
      const k = (t - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
    }
  }
  const last = stops[stops.length - 1];
  return [last[1], last[2], last[3]];
}

/** Paints a shaded-relief map of the heightmap into an RGBA buffer. */
export function paintTerrain(map: Heightmap, out: Uint8ClampedArray, lake?: Uint8Array): void {
  const { width, height, data, seaLevel } = map;
  // Light from the north-west, as on classic atlases.
  const lx = -0.7;
  const ly = -0.7;
  const relief = 9;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const e = data[i];
      let rgb: [number, number, number];

      if (e <= seaLevel) {
        rgb = ramp(SEA, e / seaLevel);
      } else if (lake?.[i]) {
        rgb = [LAKE[0], LAKE[1], LAKE[2]];
      } else {
        rgb = ramp(LAND, (e - seaLevel) / (1 - seaLevel));
        const ex = data[i + (x < width - 1 ? 1 : 0)] - data[i - (x > 0 ? 1 : 0)];
        const ey = data[i + (y < height - 1 ? width : 0)] - data[i - (y > 0 ? width : 0)];
        const shade = Math.max(-0.45, Math.min(0.45, -(ex * lx + ey * ly) * relief * 5.5));
        const f = 1 + shade;
        rgb = [rgb[0] * f, rgb[1] * f, rgb[2] * f];
      }

      // Thin dark coastline for an inked look.
      const coast =
        e > seaLevel &&
        ((x > 0 && data[i - 1] <= seaLevel) ||
          (x < width - 1 && data[i + 1] <= seaLevel) ||
          (y > 0 && data[i - width] <= seaLevel) ||
          (y < height - 1 && data[i + width] <= seaLevel));

      const o = i * 4;
      if (coast) {
        out[o] = 58;
        out[o + 1] = 46;
        out[o + 2] = 34;
      } else {
        out[o] = rgb[0];
        out[o + 1] = rgb[1];
        out[o + 2] = rgb[2];
      }
      out[o + 3] = 255;
    }
  }
}

const TEMP: Stop[] = [
  [-25, 70, 60, 140],
  [-10, 90, 140, 210],
  [0, 210, 232, 240],
  [10, 236, 224, 150],
  [20, 232, 150, 70],
  [30, 180, 50, 40],
];
const WET: Stop[] = [
  [0.0, 196, 160, 96],
  [0.3, 222, 206, 140],
  [0.55, 132, 178, 96],
  [0.8, 52, 128, 104],
  [1.0, 36, 84, 132],
];

function hillshade(map: Heightmap, x: number, y: number): number {
  const { width, height, data } = map;
  const i = y * width + x;
  const ex = data[i + (x < width - 1 ? 1 : 0)] - data[i - (x > 0 ? 1 : 0)];
  const ey = data[i + (y < height - 1 ? width : 0)] - data[i - (y > 0 ? width : 0)];
  return Math.max(-0.35, Math.min(0.35, (ex + ey) * 0.7 * 9 * 2.2));
}

/** Paints a thematic climate map (temperature or moisture) with light relief shading. */
export function paintClimate(
  map: Heightmap,
  climate: Climate,
  mode: 'temperature' | 'moisture',
  out: Uint8ClampedArray,
): void {
  const { width, height, data, seaLevel } = map;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const o = i * 4;
      const sea = data[i] <= seaLevel;
      let rgb: [number, number, number];
      if (mode === 'temperature') {
        rgb = ramp(TEMP, climate.temperature[i]);
        if (sea) {
          const s = ramp(SEA, data[i] / seaLevel);
          rgb = [s[0] * 0.7 + rgb[0] * 0.3, s[1] * 0.7 + rgb[1] * 0.3, s[2] * 0.7 + rgb[2] * 0.3];
        }
      } else {
        rgb = sea ? ramp(SEA, data[i] / seaLevel) : ramp(WET, climate.moisture[i]);
      }
      if (!sea) {
        const f = 1 + hillshade(map, x, y);
        rgb = [rgb[0] * f, rgb[1] * f, rgb[2] * f];
      }
      out[o] = rgb[0];
      out[o + 1] = rgb[1];
      out[o + 2] = rgb[2];
      out[o + 3] = 255;
    }
  }
}

/**
 * The default "atlas" look: biome colours, relief shading, depth-tinted sea and an
 * inked coastline with a faint offshore halo, like a hand-coloured engraved map.
 */
export function paintBiomes(
  map: Heightmap,
  biomes: Biomes,
  out: Uint8ClampedArray,
  lake?: Uint8Array,
): void {
  const { width, height, data, seaLevel } = map;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const o = i * 4;
      const e = data[i];
      let rgb: [number, number, number];
      if (e <= seaLevel) {
        const d = e / seaLevel;
        rgb = ramp(SEA, d);
        // Pale shallows ring around coasts.
        if (d > 0.93) rgb = [rgb[0] + 18, rgb[1] + 20, rgb[2] + 14];
      } else if (lake?.[i]) {
        rgb = [LAKE[0], LAKE[1], LAKE[2]];
      } else {
        const c = BIOMES[biomes.map[i]].color;
        const f = 1 + hillshade(map, x, y) * 0.9;
        rgb = [c[0] * f, c[1] * f, c[2] * f];
      }
      const coast =
        e > seaLevel &&
        ((x > 0 && data[i - 1] <= seaLevel) ||
          (x < width - 1 && data[i + 1] <= seaLevel) ||
          (y > 0 && data[i - width] <= seaLevel) ||
          (y < height - 1 && data[i + width] <= seaLevel));
      if (coast) rgb = [58, 46, 34];
      out[o] = rgb[0];
      out[o + 1] = rgb[1];
      out[o + 2] = rgb[2];
      out[o + 3] = 255;
    }
  }
}

/**
 * Draws rivers as tapering inked lines over an already-painted map.
 * `scale` is canvas pixels per map cell.
 */
export function drawRivers(
  ctx: CanvasRenderingContext2D,
  hydro: Hydrology,
  threshold: number,
  scale: number,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = RIVER_COLOR;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const r of hydro.rivers) {
    const p = r.points;
    for (let i = 1; i < p.length; i++) {
      const q = r.flow[i] / threshold;
      ctx.lineWidth = scale * Math.min(2.6, 0.32 + 0.38 * Math.log2(q + 1));
      ctx.beginPath();
      ctx.moveTo(p[i - 1][0] * scale, p[i - 1][1] * scale);
      ctx.lineTo(p[i][0] * scale, p[i][1] * scale);
      ctx.stroke();
    }
  }
  ctx.restore();
}

const LABEL_STYLE: Record<FeatureKind, { size: number; italic: boolean; color: string; caps: boolean }> = {
  sea: { size: 15, italic: true, color: 'rgba(225, 236, 240, 0.85)', caps: true },
  landmass: { size: 14, italic: false, color: '#2e2419', caps: true },
  island: { size: 10, italic: false, color: '#2e2419', caps: false },
  peak: { size: 9.5, italic: false, color: '#3b2a1c', caps: false },
  river: { size: 9, italic: true, color: '#1f4766', caps: false },
  lake: { size: 9, italic: true, color: '#1f4766', caps: false },
  city: { size: 10.5, italic: false, color: '#5a1d0c', caps: false },
  town: { size: 8, italic: false, color: '#3b2a1c', caps: false },
  nation: { size: 11, italic: true, color: 'rgba(70, 30, 20, 0.85)', caps: true },
};

/**
 * Simple engraved-style labels. Draw order is by importance and a label that would
 * overlap one already placed is skipped (proper placement arrives with M3 labels).
 */
export function drawLabels(ctx: CanvasRenderingContext2D, features: NamedFeature[], scale: number): void {
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const order: FeatureKind[] = ['nation', 'landmass', 'sea', 'city', 'peak', 'river', 'lake', 'town', 'island'];
  ctx.save();
  // Peak markers are always drawn, even when their name doesn't fit.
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
  for (const kind of order) {
    const st = LABEL_STYLE[kind];
    for (const f of features.filter((g) => g.kind === kind)) {
      const text = st.caps ? f.name.toUpperCase().split('').join(' ') : f.name;
      const px = st.size * scale * (kind === 'nation' ? Math.min(1.5, 0.75 + f.size / 9000) : kind === 'landmass' ? Math.min(1.4, 0.8 + f.size / 20000) : 1);
      ctx.font = `${st.italic ? 'italic ' : ''}${kind === 'landmass' ? 700 : 600} ${px}px 'Cormorant Garamond', Georgia, serif`;
      const w = ctx.measureText(text).width;
      // Peaks get their name below the marker; settlements to the right of theirs.
      const settlement = kind === 'city' || kind === 'town';
      const x = settlement ? f.x * scale + w / 2 + 4 * scale : f.x * scale;
      const y = (kind === 'peak' ? f.y + 5 : f.y) * scale;
      const box = { x0: x - w / 2 - 4, y0: y - px / 2 - 2, x1: x + w / 2 + 4, y1: y + px / 2 + 2 };
      if (box.x0 < 0 || box.x1 > ctx.canvas.width || box.y0 < 0 || box.y1 > ctx.canvas.height) continue;
      if (placed.some((p) => p.x0 < box.x1 && p.x1 > box.x0 && p.y0 < box.y1 && p.y1 > box.y0)) continue;
      placed.push(box);
      if (kind !== 'sea') {
        ctx.lineWidth = (settlement ? 2 : 2.5) * scale;
        ctx.strokeStyle = 'rgba(243, 234, 215, 0.75)';
        ctx.lineJoin = 'round';
        ctx.strokeText(text, x, y);
      }
      ctx.fillStyle = st.color;
      ctx.fillText(text, x, y);
    }
  }
  ctx.restore();
}

/** Settlement markers: walled square for cities, ringed dot for towns, dot for villages. */
export function drawSettlements(ctx: CanvasRenderingContext2D, settlements: Settlement[], scale: number): void {
  ctx.save();
  for (const s of [...settlements].reverse()) {
    const x = s.x * scale;
    const y = s.y * scale;
    ctx.lineWidth = 0.6 * scale;
    ctx.strokeStyle = '#2e2419';
    if (s.rank === 'city') {
      const r = 2.6 * scale;
      ctx.fillStyle = '#f3ead7';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.strokeRect(x - r, y - r, r * 2, r * 2);
      ctx.fillStyle = s.capital ? '#8c3b1f' : '#2e2419';
      ctx.fillRect(x - r * 0.45, y - r * 0.45, r * 0.9, r * 0.9);
    } else if (s.rank === 'town') {
      ctx.fillStyle = '#f3ead7';
      ctx.beginPath();
      ctx.arc(x, y, 1.9 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#2e2419';
      ctx.beginPath();
      ctx.arc(x, y, 0.8 * scale, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(46, 36, 25, 0.8)';
      ctx.beginPath();
      ctx.arc(x, y, 0.75 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Roads as fine red-brown lines, tracks dotted, sea lanes as pale dashes. */
export function drawRoads(ctx: CanvasRenderingContext2D, roads: Roads, scale: number): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const style = {
    sea: { color: 'rgba(236, 228, 206, 0.75)', width: 0.55, dash: [2.2, 1.8] },
    track: { color: 'rgba(110, 60, 35, 0.75)', width: 0.4, dash: [0.6, 1.2] },
    road: { color: 'rgba(130, 45, 25, 0.95)', width: 0.65, dash: [] as number[] },
  };
  for (const kind of ['sea', 'track', 'road'] as const) {
    const st = style[kind];
    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.width * scale;
    ctx.setLineDash(st.dash.map((d) => d * scale));
    for (const r of roads.routes) {
      if (r.kind !== kind) continue;
      ctx.beginPath();
      r.points.forEach(([x, y], k) => (k ? ctx.lineTo(x * scale, y * scale) : ctx.moveTo(x * scale, y * scale)));
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Peoples map: each culture's lands in its colour over relief, with dotted frontiers. */
export function paintCultures(map: Heightmap, cultures: Cultures, out: Uint8ClampedArray, lake?: Uint8Array): void {
  const { width, height, data, seaLevel } = map;
  const cm = cultures.map;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const o = i * 4;
      let rgb: [number, number, number];
      if (data[i] <= seaLevel) {
        const s = ramp(SEA, data[i] / seaLevel);
        rgb = [s[0] * 0.8 + 40, s[1] * 0.8 + 40, s[2] * 0.8 + 40];
      } else if (lake?.[i]) {
        rgb = [LAKE[0], LAKE[1], LAKE[2]];
      } else {
        const c = cm[i] >= 0 ? cultures.list[cm[i]].color : ([200, 190, 170] as const);
        const f = 1 + hillshade(map, x, y) * 0.8;
        rgb = [(c[0] * 0.75 + 243 * 0.25) * f, (c[1] * 0.75 + 234 * 0.25) * f, (c[2] * 0.75 + 215 * 0.25) * f];
        const frontier =
          cm[i] >= 0 &&
          ((x < width - 1 && cm[i + 1] >= 0 && cm[i + 1] !== cm[i]) ||
            (y < height - 1 && cm[i + width] >= 0 && cm[i + width] !== cm[i]));
        if (frontier && (x + y) % 3 !== 0) rgb = [60, 40, 30];
      }
      out[o] = rgb[0];
      out[o + 1] = rgb[1];
      out[o + 2] = rgb[2];
      out[o + 3] = 255;
    }
  }
}

/** Political map: flat realm colours, a thick dashed border between realms, inked coast. */
export function paintNations(map: Heightmap, nations: Nations, out: Uint8ClampedArray, lake?: Uint8Array): void {
  const { width, height, data, seaLevel } = map;
  const nm = nations.map;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const o = i * 4;
      let rgb: [number, number, number];
      if (data[i] <= seaLevel) {
        const d = data[i] / seaLevel;
        rgb = [190 + d * 20, 206 + d * 14, 210 + d * 8];
      } else if (lake?.[i]) {
        rgb = [170, 196, 210];
      } else {
        const c = nm[i] >= 0 ? nations.list[nm[i]].color : ([226, 218, 198] as const);
        const f = 1 + hillshade(map, x, y) * 0.35;
        rgb = [c[0] * f, c[1] * f, c[2] * f];
        let border = false;
        for (const j of [x < width - 1 ? i + 1 : -1, y < height - 1 ? i + width : -1, x > 0 ? i - 1 : -1, y > 0 ? i - width : -1]) {
          if (j >= 0 && data[j] > seaLevel && !lake?.[j] && nm[j] !== nm[i]) border = true;
        }
        if (border && (x + y) % 4 !== 0) rgb = [120, 40, 30];
        const coast =
          (x > 0 && data[i - 1] <= seaLevel) ||
          (x < width - 1 && data[i + 1] <= seaLevel) ||
          (y > 0 && data[i - width] <= seaLevel) ||
          (y < height - 1 && data[i + width] <= seaLevel);
        if (coast) rgb = [70, 60, 50];
      }
      out[o] = rgb[0];
      out[o + 1] = rgb[1];
      out[o + 2] = rgb[2];
      out[o + 3] = 255;
    }
  }
}
