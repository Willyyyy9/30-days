import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { DecimalPipe, PercentPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { generateWorld } from '../../engine/world';
import { riverThreshold } from '../../engine/hydrology';

/** Canvas pixels per map cell, so vector overlays (rivers, later labels) stay crisp. */
const RENDER_SCALE = 2;
/** Rough real-world size of one map cell, for display. */
export const KM_PER_CELL = 5;
import { MapMode, drawRivers, paintBiomes, paintClimate, paintTerrain } from '../../engine/render';

@Component({
  selector: 'app-world',
  imports: [RouterLink, PercentPipe, DecimalPipe],
  templateUrl: './world.html',
})
export class WorldPage {
  /** Bound from the `:seed` route param. */
  readonly seed = input.required<string>();

  private readonly title = inject(Title);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('map');

  protected readonly world = computed(() => generateWorld(this.seed()));
  protected readonly mode = signal<MapMode>('atlas');
  protected readonly modes: { id: MapMode; label: string }[] = [
    { id: 'atlas', label: 'Atlas' },
    { id: 'relief', label: 'Relief' },
    { id: 'temperature', label: 'Temperature' },
    { id: 'moisture', label: 'Rainfall' },
  ];
  /** Rotation (deg) for the wind arrow, pointing the way the wind travels. */
  protected readonly windAngle = computed(() => {
    const { x, y } = this.world().climate.wind;
    return (Math.atan2(y, x) * 180) / Math.PI;
  });

  protected readonly kmPerCell = KM_PER_CELL;
  protected readonly riverMouths = computed(
    () => this.world().hydrology.rivers.filter((r) => r.toSea).length,
  );

  protected rgb(c: readonly [number, number, number]): string {
    return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  }

  protected formatLat(lat: number): string {
    return `${Math.abs(Math.round(lat))}°${lat >= 0 ? 'N' : 'S'}`;
  }

  constructor() {
    effect(() => {
      const w = this.world();
      const mode = this.mode();
      this.title.setTitle(`${w.name} · The Unwritten Atlas`);
      const el = this.canvas().nativeElement;
      const { width, height } = w.heightmap;
      el.width = width * RENDER_SCALE;
      el.height = height * RENDER_SCALE;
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
      else paintClimate(w.heightmap, w.climate, mode, img.data);
      bctx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(base, 0, 0, el.width, el.height);

      // Vector layers.
      const alpha = mode === 'temperature' ? 0 : mode === 'moisture' ? 0.7 : 1;
      if (alpha > 0) drawRivers(ctx, w.hydrology, riverThreshold(w.heightmap), RENDER_SCALE, alpha);
    });
  }
}
