import { Box, decorationCorners, drawCartouche, drawCompass, drawLabels, markerBoxes } from './labels';
import { drawArmsCanvas } from './heraldry';
import { riverThreshold } from './hydrology';
import { MapMode, drawRivers, drawRoads, drawSettlements, paintBiomes, paintClimate, paintCultures, paintNations, paintTerrain } from './render';
import { settlementLabels } from './settlements';
import { WorldAt } from './timeline';
import { World } from './world';

const KM_PER_CELL = 5;

export interface MapOptions {
  mode: MapMode;
  /** Canvas pixels per map cell. */
  scale: number;
  labels: boolean;
  /** The world as it stood in a scrubbed year, if any. */
  at: WorldAt | null;
  /** Faith per cell, for the Faiths mode. */
  faithMap: Int16Array | null;
}

/** Draws a full map (raster, rivers, roads, towns, arms, labels, cartouche) onto a canvas at any scale. */
export function renderMap(el: HTMLCanvasElement, w: World, opts: MapOptions): void {
  const { mode, scale, at } = opts;
  const settlements = at ? at.settlements : w.settlements;
  const { width, height } = w.heightmap;
  el.width = width * scale;
  el.height = height * scale;
  const ctx = el.getContext('2d');
  if (!ctx) return;

  // Paint the raster layer at map resolution, then upscale it smoothly.
  const base = document.createElement('canvas');
  base.width = width;
  base.height = height;
  const bctx = base.getContext('2d');
  if (!bctx) return;
  const img = bctx.createImageData(width, height);
  const lake = w.hydrology.lake;
  if (mode === 'atlas') paintBiomes(w.heightmap, w.biomes, img.data, lake);
  else if (mode === 'relief') paintTerrain(w.heightmap, img.data, lake);
  else if (mode === 'political') paintNations(w.heightmap, { list: w.nations.list, map: at ? at.territory : w.history.territory }, img.data, lake);
  else if (mode === 'peoples') paintCultures(w.heightmap, w.cultures, img.data, lake);
  else if (mode === 'faiths') paintNations(w.heightmap, { list: w.religions.list, map: opts.faithMap ?? new Int16Array(w.heightmap.data.length).fill(-1) }, img.data, lake);
  else paintClimate(w.heightmap, w.climate, mode as 'temperature' | 'moisture', img.data);
  bctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(base, 0, 0, el.width, el.height);

  // Vector layers.
  const alpha = mode === 'temperature' ? 0 : mode === 'moisture' ? 0.7 : 1;
  if (alpha > 0) drawRivers(ctx, w.hydrology, riverThreshold(w.heightmap), scale, alpha);
  if (mode === 'atlas' || mode === 'relief' || mode === 'peoples' || mode === 'political' || mode === 'faiths') drawRoads(ctx, w.roads, scale);
  if (mode === 'atlas' || mode === 'relief' || mode === 'peoples' || mode === 'political' || mode === 'faiths') drawSettlements(ctx, settlements, scale);
  if (opts.labels) {
    const political = mode === 'political';
    const settled =
      mode === 'atlas' || mode === 'relief' || mode === 'peoples' || mode === 'faiths' || political
        ? settlementLabels(settlements)
        : [];
    const realms = at
      ? at.realms
          .filter((r) => r.area > 60)
          .map((r) => ({ kind: 'nation' as const, name: w.nations.list[r.id].name, x: r.x, y: r.y, size: r.area }))
      : political
      ? w.history.realms
          .filter((r) => r.alive && r.area > 60)
          .map((r) => ({ kind: 'nation' as const, name: w.nations.list[r.id].name, x: r.x, y: r.y, size: r.area }))
      : [];
    // Great realms fly their arms above their names.
    const shields: Box[] = [];
    if (political) {
      const sw = 9 * scale;
      for (const r of realms) {
        if (r.size < 400) continue;
        const id = w.nations.list.findIndex((n) => n.name === r.name);
        if (id < 0) continue;
        const cx = r.x * scale;
        const cy = (r.y - 7) * scale;
        drawArmsCanvas(ctx, w.arms[id], cx, cy, sw);
        shields.push({ x0: cx - sw / 2, y0: cy - sw * 0.6, x1: cx + sw / 2, y1: cy + sw * 0.6 });
      }
    }
    const natural = political
      ? w.names.features.filter((f) => f.kind !== 'landmass' && f.kind !== 'island')
      : w.names.features;
    const reserved: Box[] = [];
    if (mode !== 'temperature' && mode !== 'moisture') {
      const corners = decorationCorners(w.heightmap);
      reserved.push(
        drawCartouche(
          ctx,
          corners.cartouche,
          w.name,
          `being a true map of the lands of the ${w.names.language.name} tongue`,
          KM_PER_CELL / scale,
          scale,
        ),
        drawCompass(ctx, corners.compass, scale),
      );
    }
    const markers = settled.length ? markerBoxes(settlements, w.names.features, scale) : markerBoxes([], w.names.features, scale);
    drawLabels(ctx, [...realms, ...natural, ...settled], scale, [...reserved, ...markers, ...shields]);
  }
}

/**
 * Frames a rendered map as a keepsake print: parchment margin, an inked border
 * and a footer with the world's name and a caption.
 */
export function framePoster(map: HTMLCanvasElement, title: string, caption: string): HTMLCanvasElement {
  const m = Math.round(map.width * 0.03);
  const foot = Math.round(map.height * 0.075);
  const out = document.createElement('canvas');
  out.width = map.width + m * 2;
  out.height = map.height + m * 2 + foot;
  const ctx = out.getContext('2d');
  if (!ctx) return map;
  ctx.fillStyle = '#efe6d2';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(map, m, m);
  ctx.strokeStyle = '#2e2419';
  ctx.lineWidth = Math.max(2, map.width / 900);
  ctx.strokeRect(m, m, map.width, map.height);
  ctx.lineWidth = Math.max(1, map.width / 2400);
  ctx.strokeRect(m * 0.55, m * 0.55, out.width - m * 1.1, out.height - m * 1.1);
  const baseline = m + map.height + foot * 0.62;
  ctx.fillStyle = '#2e2419';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = `700 ${Math.round(foot * 0.5)}px 'Cormorant Garamond', Georgia, serif`;
  const spaced = title.toUpperCase().split('').join(String.fromCharCode(8202));
  ctx.fillText(spaced, m, baseline);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#5a4a3a';
  ctx.font = `italic 500 ${Math.round(foot * 0.3)}px 'Cormorant Garamond', Georgia, serif`;
  ctx.fillText(caption, out.width - m, baseline);
  return out;
}
