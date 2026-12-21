import { riverThreshold } from './hydrology';
import { drawRivers, drawRoads, drawSettlements, paintBiomes, paintNations } from './render';
import { World } from './world';

/** Full-resolution atlas raster per world, painted once and reused by every locator map. */
const atlasCache = new WeakMap<World, HTMLCanvasElement>();

function atlasRaster(w: World): HTMLCanvasElement | null {
  const hit = atlasCache.get(w);
  if (hit) return hit;
  const { width, height } = w.heightmap;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(width, height);
  paintBiomes(w.heightmap, w.biomes, img.data, w.hydrology.lake);
  ctx.putImageData(img, 0, 0);
  atlasCache.set(w, c);
  return c;
}

/**
 * A close-up atlas map centred on (cx, cy), `span` cells wide, with rivers,
 * roads, settlements and names of the larger places; the focus settlement is ringed.
 */
export function drawLocator(canvas: HTMLCanvasElement, w: World, cx: number, cy: number, span: number, focus: number): void {
  const ctx = canvas.getContext('2d');
  const raster = atlasRaster(w);
  if (!ctx || !raster) return;
  const { width, height } = w.heightmap;
  const S = canvas.width / span;
  const spanY = canvas.height / S;
  const x0 = Math.max(0, Math.min(width - span, cx - span / 2));
  const y0 = Math.max(0, Math.min(height - spanY, cy - spanY / 2));

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(raster, x0, y0, span, spanY, 0, 0, canvas.width, canvas.height);
  ctx.translate(-x0 * S, -y0 * S);
  const unit = S / 3;
  drawRivers(ctx, w.hydrology, riverThreshold(w.heightmap), S, 1, unit * 2.2);
  drawRoads(ctx, w.roads, S, unit * 2.2);
  drawSettlements(ctx, w.settlements, S, unit * 2.6);

  const target = w.settlements.find((s) => s.id === focus);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (const s of w.settlements) {
    if (s.id !== focus && (s.rank === 'village' || s.ruined !== undefined)) continue;
    if (s.x < x0 || s.x > x0 + span || s.y < y0 || s.y > y0 + spanY) continue;
    const big = s.id === focus;
    ctx.font = `${big ? 700 : 500} ${big ? 22 : 15}px "Cormorant Garamond", Georgia, serif`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(243, 234, 215, 0.9)';
    ctx.fillStyle = '#2e2419';
    const ty = s.y * S - unit * 9;
    ctx.strokeText(s.name, s.x * S, ty);
    ctx.fillText(s.name, s.x * S, ty);
  }
  if (target) {
    ctx.strokeStyle = '#8c3b1f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(target.x * S, target.y * S, unit * 13, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** The whole map with one realm in its colours and every other land in parchment. */
export function drawRealmMap(
  canvas: HTMLCanvasElement,
  w: World,
  realm: number,
  territory: Int16Array,
  owners: readonly { id: number; color: readonly [number, number, number] }[] = w.nations.list,
  markers: (s: { nation: number; culture: number }) => boolean = (s) => s.nation === realm,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = w.heightmap;
  const base = document.createElement('canvas');
  base.width = width;
  base.height = height;
  const bctx = base.getContext('2d');
  if (!bctx) return;
  const img = bctx.createImageData(width, height);
  const list = owners.map((n) => (n.id === realm ? n : { ...n, color: [224, 214, 192] as [number, number, number] }));
  paintNations(w.heightmap, { list, map: territory }, img.data, w.hydrology.lake);
  bctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(base, 0, 0, canvas.width, canvas.height);
  const S = canvas.width / width;
  drawSettlements(
    ctx,
    w.settlements.filter((s) => markers(s) && s.rank !== 'village' && s.ruined === undefined),
    S,
    S * 0.9,
  );
}
