import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Postcard } from '../engine/postcard';
import { Postcards } from './postcards';

/** A linked thumbnail of a world: its sketched map and its name. */
@Component({
  selector: 'app-postcard',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="postcard" [class.large]="large()" [routerLink]="['/world', seed()]">
      <canvas #canvas [class.ready]="card()" aria-hidden="true"></canvas>
      <span class="pc-name">{{ card()?.name ?? '…' }}</span>
      <span class="pc-seed">{{ seed() }}@if (card(); as c) { · {{ c.tongue }} tongue}</span>
    </a>
  `,
})
export class PostcardView {
  readonly seed = input.required<string>();
  readonly large = input(false);
  private readonly postcards = inject(Postcards);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  protected readonly card = signal<Postcard | null>(null);

  constructor() {
    effect((onCleanup) => {
      const seed = this.seed();
      let live = true;
      onCleanup(() => (live = false));
      this.card.set(null);
      this.postcards.sketch(seed, this.large() ? 3 : 1).then((c) => {
        if (!live) return;
        const el = this.canvas().nativeElement;
        el.width = c.width;
        el.height = c.height;
        el.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(c.pixels), c.width, c.height), 0, 0);
        this.card.set(c);
      });
    });
  }
}
