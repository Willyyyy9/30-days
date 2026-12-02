import { Simplex2 } from './noise';
import { Rng } from './rng';

export interface Heightmap {
  width: number;
  height: number;
  /** Elevation per cell in [0, 1]; sea level is `seaLevel`. */
  data: Float32Array;
  seaLevel: number;
}

export interface TerrainStats {
  landRatio: number;
  peak: number;
  islandCount: number;
}

/**
 * Builds the elevation field of a world. Land is shaped by domain-warped fBm
 * noise, pulled down toward the map edges so every world reads as an
 * archipelago or continent surrounded by sea.
 */
export function generateHeightmap(rng: Rng, width: number, height: number): Heightmap {
  const base = new Simplex2(rng.fork('terrain:base'));
  const warp = new Simplex2(rng.fork('terrain:warp'));
  const shapeRng = rng.fork('terrain:shape');

  const scale = shapeRng.range(2.2, 3.6);
  const warpStrength = shapeRng.range(0.25, 0.7);
  const edgeFalloff = shapeRng.range(1.6, 2.6);
  const seaLevel = shapeRng.range(0.44, 0.52);
  const ox = shapeRng.range(-1000, 1000);
  const oy = shapeRng.range(-1000, 1000);

  const data = new Float32Array(width * height);
  const aspect = width / height;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const nx = u * scale * aspect + ox;
      const ny = v * scale + oy;
      const wx = warp.fbm(nx * 0.8, ny * 0.8, 3) * warpStrength;
      const wy = warp.fbm(nx * 0.8 + 31.7, ny * 0.8 - 12.3, 3) * warpStrength;
      let e = base.fbm(nx + wx, ny + wy, 6) * 0.5 + 0.5;

      // Edge falloff: squared distance from centre in normalised coords.
      const dx = (u - 0.5) * 2;
      const dy = (v - 0.5) * 2;
      const d = Math.min(1, Math.sqrt(dx * dx + dy * dy) / Math.SQRT2);
      e = e * (1 - Math.pow(d, edgeFalloff)) + 0.12 * (1 - d);

      data[y * width + x] = Math.max(0, Math.min(1, e));
    }
  }

  return { width, height, data, seaLevel };
}

export function terrainStats(map: Heightmap): TerrainStats {
  const { width, height, data, seaLevel } = map;
  let land = 0;
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i] > seaLevel) land++;
    if (data[i] > peak) peak = data[i];
  }

  // Count connected landmasses (4-neighbour flood fill), ignoring specks.
  const seen = new Uint8Array(data.length);
  const stack: number[] = [];
  let islandCount = 0;
  for (let i = 0; i < data.length; i++) {
    if (seen[i] || data[i] <= seaLevel) continue;
    let size = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      size++;
      const cx = c % width;
      const cy = (c - cx) / width;
      const n = [
        cx > 0 ? c - 1 : -1,
        cx < width - 1 ? c + 1 : -1,
        cy > 0 ? c - width : -1,
        cy < height - 1 ? c + width : -1,
      ];
      for (const k of n) {
        if (k >= 0 && !seen[k] && data[k] > seaLevel) {
          seen[k] = 1;
          stack.push(k);
        }
      }
    }
    if (size >= 12) islandCount++;
  }

  return { landRatio: land / data.length, peak, islandCount };
}
