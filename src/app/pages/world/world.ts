import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { DecimalPipe, PercentPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { generateWorld } from '../../engine/world';
import { paintTerrain } from '../../engine/render';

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

  constructor() {
    effect(() => {
      const w = this.world();
      this.title.setTitle(`${w.name} · The Unwritten Atlas`);
      const el = this.canvas().nativeElement;
      const { width, height } = w.heightmap;
      el.width = width;
      el.height = height;
      const ctx = el.getContext('2d');
      if (!ctx) return;
      const img = ctx.createImageData(width, height);
      paintTerrain(w.heightmap, img.data);
      ctx.putImageData(img, 0, 0);
    });
  }
}
