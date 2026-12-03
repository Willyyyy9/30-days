import { Simplex2 } from './noise';
import { Rng } from './rng';
import { Heightmap } from './terrain';

export interface Climate {
  /** Mean annual temperature per cell, °C. */
  temperature: Float32Array;
  /** Relative moisture per cell in [0, 1] (land only; sea cells are 1). */
  moisture: Float32Array;
  /** Latitude (degrees, + north) of the top and bottom map edges. */
  latNorth: number;
  latSouth: number;
  /** Prevailing wind as a unit vector in map space (x right, y down). */
  wind: { x: number; y: number };
  /** Compass name of where the wind blows *from*, e.g. "west". */
  windFrom: string;
}

export interface ClimateStats {
  meanLandTemp: number;
  minTemp: number;
  maxTemp: number;
  meanLandMoisture: number;
}

const LAPSE_PER_UNIT = 58; // °C drop from sea level to the highest possible peak (~9000 m).

/**
 * Simulates a simple climate:
 * - Temperature from latitude (cosine profile) minus an altitude lapse rate, plus noise.
 * - Moisture by advecting humid air along the prevailing wind: air picks up water over sea,
 *   drops it as rain over land (much more where it is forced uphill), leaving rain shadows
 *   in the lee of mountain ranges.
 */
export function generateClimate(rng: Rng, map: Heightmap): Climate {
  const { width, height, data, seaLevel } = map;
  const n = width * height;
  const shape = rng.fork('climate:shape');
  const tNoise = new Simplex2(rng.fork('climate:tnoise'));

  // Each world is a slice of a planet: choose its latitude band.
  const span = shape.range(22, 48);
  const centre = shape.range(-55, 55);
  const latNorth = Math.min(80, centre + span / 2);
  const latSouth = Math.max(-80, centre - span / 2);

  // Prevailing winds follow Earth-like bands: trade winds (from the east) in the tropics,
  // westerlies at mid latitudes, polar easterlies beyond. Add a little seeded veer.
  const absLat = Math.abs(centre);
  const fromEast = absLat < 30 || absLat > 60;
  const veer = shape.range(-0.45, 0.45);
  const poleward = centre >= 0 ? -1 : 1; // map y is down; north is up
  // Trade winds blow toward the equator, westerlies slightly poleward.
  const yBias = (absLat < 30 ? -poleward : poleward) * 0.25 + veer;
  const wx0 = fromEast ? -1 : 1;
  const len = Math.hypot(wx0, yBias);
  const wind = { x: wx0 / len, y: yBias / len };
  const windFrom = compassFrom(wind.x, wind.y);

  // --- Temperature ---------------------------------------------------------
  const temperature = new Float32Array(n);
  for (let y = 0; y < height; y++) {
    const lat = latNorth + (latSouth - latNorth) * (y / (height - 1));
    const base = -12 + 40 * Math.cos((lat * Math.PI) / 180) ** 1.6;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const above = Math.max(0, data[i] - seaLevel);
      const jitter = tNoise.fbm(x / 90, y / 90, 3) * 3;
      // The sea moderates: water stays closer to 4–28 °C.
      let t = base - above * LAPSE_PER_UNIT + jitter;
      if (data[i] <= seaLevel) t = Math.max(-2, Math.min(29, t * 0.85 + 2));
      temperature[i] = t;
    }
  }

  // --- Moisture ------------------------------------------------------------
  // Process cells upwind → downwind so each cell's upwind sample is already computed.
  const order = new Uint32Array(n);
  const proj = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i % width;
    const y = (i - x) / width;
    order[i] = i;
    proj[i] = x * wind.x + y * wind.y;
  }
  order.sort((a, b) => proj[a] - proj[b]);

  // Lift is measured on a smoothed surface so small ridges don't wring the air dry.
  const smooth = boxBlur(data, width, height, 4);
  const STEP = 2; // sample 2 cells upwind; guarantees bilinear corners are processed
  const air = new Float32Array(n);
  const rain = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const i = order[k];
    const x = i % width;
    const y = (i - x) / width;
    const ux = x - wind.x * STEP;
    const uy = y - wind.y * STEP;
    let incoming: number;
    let upE: number;
    if (ux < 0 || uy < 0 || ux > width - 1 || uy > height - 1) {
      incoming = 1; // air arrives from the open ocean beyond the map
      upE = seaLevel;
    } else {
      incoming = bilinear(air, width, ux, uy);
      upE = bilinear(smooth, width, ux, uy);
    }

    const e = data[i];
    if (e <= seaLevel) {
      air[i] = Math.min(1, incoming + 0.06);
      rain[i] = 1;
    } else {
      const lift = Math.max(0, smooth[i] - upE) * 9; // orographic uplift
      const r = incoming * Math.min(0.5, 0.0045 + lift);
      air[i] = Math.max(0, incoming - r) + 0.002; // a little evapotranspiration
      rain[i] = r;
    }
  }

  // Normalise land rainfall, then soften with a blur and blend in coastal humidity.
  // Normalise against the 92nd percentile so a few drenched windward slopes don't wash out
  // everything else.
  const landRain: number[] = [];
  for (let i = 0; i < n; i++) if (data[i] > seaLevel) landRain.push(rain[i]);
  landRain.sort((a, b) => a - b);
  const maxRain = landRain.length ? landRain[Math.floor(landRain.length * 0.92)] : 1;
  const moisture = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    moisture[i] = data[i] <= seaLevel ? 1 : Math.min(1, Math.sqrt(rain[i] / (maxRain || 1)));
  }
  const blurred = boxBlur(moisture, width, height, 3);
  const mNoise = new Simplex2(rng.fork('climate:mnoise'));
  for (let i = 0; i < n; i++) {
    if (data[i] <= seaLevel) {
      moisture[i] = 1;
      continue;
    }
    const x = i % width;
    const y = (i - x) / width;
    // Regional weather variety (storm tracks, monsoon pockets) on top of advection.
    const regional = mNoise.fbm(x / 70, y / 70, 3) * 0.5 + 0.5;
    const m = (blurred[i] * 0.85 + moisture[i] * 0.15) * 0.78 + regional * 0.22;
    moisture[i] = Math.max(0, Math.min(1, m));
  }

  return { temperature, moisture, latNorth, latSouth, wind, windFrom };
}

export function climateStats(map: Heightmap, c: Climate): ClimateStats {
  let sumT = 0;
  let sumM = 0;
  let count = 0;
  let minTemp = Infinity;
  let maxTemp = -Infinity;
  for (let i = 0; i < map.data.length; i++) {
    if (map.data[i] <= map.seaLevel) continue;
    const t = c.temperature[i];
    sumT += t;
    sumM += c.moisture[i];
    count++;
    if (t < minTemp) minTemp = t;
    if (t > maxTemp) maxTemp = t;
  }
  return {
    meanLandTemp: count ? sumT / count : 0,
    minTemp: count ? minTemp : 0,
    maxTemp: count ? maxTemp : 0,
    meanLandMoisture: count ? sumM / count : 0,
  };
}

function bilinear(f: Float32Array, width: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, width - 1);
  const rows = f.length / width;
  const y1 = Math.min(y0 + 1, rows - 1);
  const fx = x - x0;
  const fy = y - y0;
  const a = f[y0 * width + x0] * (1 - fx) + f[y0 * width + x1] * fx;
  const b = f[y1 * width + x0] * (1 - fx) + f[y1 * width + x1] * fx;
  return a * (1 - fy) + b * fy;
}

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      let c = 0;
      for (let k = -r; k <= r; k++) {
        const xx = x + k;
        if (xx >= 0 && xx < w) {
          s += src[y * w + xx];
          c++;
        }
      }
      tmp[y * w + x] = s / c;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      let c = 0;
      for (let k = -r; k <= r; k++) {
        const yy = y + k;
        if (yy >= 0 && yy < h) {
          s += tmp[yy * w + x];
          c++;
        }
      }
      out[y * w + x] = s / c;
    }
  }
  return out;
}

const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];

/** Name of the direction the wind comes FROM, given its travel vector (map y down). */
export function compassFrom(wx: number, wy: number): string {
  // Direction it comes from is the opposite of travel.
  const ang = Math.atan2(-wy, -wx); // map space, y down → angle measured clockwise from east
  const idx = Math.round(((ang / (Math.PI * 2)) * 8 + 8)) % 8;
  return COMPASS[idx];
}
