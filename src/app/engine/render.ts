import { Heightmap } from './terrain';

type Stop = readonly [number, number, number, number];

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
export function paintTerrain(map: Heightmap, out: Uint8ClampedArray): void {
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
