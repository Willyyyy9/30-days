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
import { MapMode, paintClimate, paintTerrain } from '../../engine/render';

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
  protected readonly mode = signal<MapMode>('relief');
  protected readonly modes: { id: MapMode; label: string }[] = [
    { id: 'relief', label: 'Relief' },
    { id: 'temperature', label: 'Temperature' },
    { id: 'moisture', label: 'Rainfall' },
  ];
  /** Rotation (deg) for the wind arrow, pointing the way the wind travels. */
  protected readonly windAngle = computed(() => {
    const { x, y } = this.world().climate.wind;
    return (Math.atan2(y, x) * 180) / Math.PI;
  });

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
      el.width = width;
      el.height = height;
      const ctx = el.getContext('2d');
      if (!ctx) return;
      const img = ctx.createImageData(width, height);
      if (mode === 'relief') paintTerrain(w.heightmap, img.data);
      else paintClimate(w.heightmap, w.climate, mode, img.data);
      ctx.putImageData(img, 0, 0);
    });
  }
}
