import { BIOMES } from './biomes';
import { NamedFeature } from './naming';
import { World } from './world';

/** Metres of elevation represented by the full 0..1 range above sea level. */
export const ELEVATION_SCALE_M = 9000;

export interface CellInfo {
  x: number;
  y: number;
  /** Metres above sea level (negative for sea depth). */
  elevation: number;
  water: 'sea' | 'lake' | null;
  temperature: number;
  /** Rainfall as 0..1 (land only). */
  moisture: number;
  biome: string;
  /** True when a river runs through this cell. */
  river: boolean;
  /** True when a road or track passes through this cell. */
  road: boolean;
  /** Realm that rules this cell, if any. */
  realm: string | null;
  nearest: { feature: NamedFeature; distance: number } | null;
}

/** Everything worth saying about one map cell, for the hover inspector. */
export function inspectCell(w: World, x: number, y: number, riverThreshold: number): CellInfo | null {
  const { width, height, data, seaLevel } = w.heightmap;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (cx < 0 || cy < 0 || cx >= width || cy >= height) return null;
  const i = cy * width + cx;
  const sea = data[i] <= seaLevel;
  const lake = !sea && w.hydrology.lake[i] === 1;
  const elevation = sea
    ? -Math.round(((seaLevel - data[i]) / seaLevel) * 6000)
    : Math.round((data[i] - seaLevel) * ELEVATION_SCALE_M);

  let nearest: CellInfo['nearest'] = null;
  for (const f of w.names.features) {
    const d = Math.hypot(f.x - (cx + 0.5), f.y - (cy + 0.5));
    if (!nearest || d < nearest.distance) nearest = { feature: f, distance: d };
  }

  return {
    x: cx,
    y: cy,
    elevation,
    water: sea ? 'sea' : lake ? 'lake' : null,
    temperature: w.climate.temperature[i],
    moisture: sea ? 1 : w.climate.moisture[i],
    biome: sea ? BIOMES[0].name : lake ? 'Lake' : BIOMES[w.biomes.map[i]].name,
    river: !sea && !lake && w.hydrology.flow[i] >= riverThreshold,
    road: w.roads.onRoad[i] === 1,
    realm: w.history.territory[i] >= 0 ? w.history.realms[w.history.territory[i]].fullName : null,
    nearest,
  };
}

/** Clamps a pan offset so the zoomed content always covers the viewport. */
export function clampPan(offset: number, zoom: number, viewport: number): number {
  const min = viewport - viewport * zoom;
  return Math.max(min, Math.min(0, offset));
}
