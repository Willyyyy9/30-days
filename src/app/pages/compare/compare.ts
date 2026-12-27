import { Component, ElementRef, computed, effect, inject, input, signal, viewChildren } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { World } from '../../engine/world';
import { normaliseSeed } from '../../engine/seed';
import { compareWorlds, leaning, worldFigures } from '../../engine/compare';
import { renderMap } from '../../engine/mapview';

/** Two worlds side by side: maps, figures and a paragraph on how they differ. */
@Component({
  selector: 'app-compare',
  imports: [RouterLink, FormsModule],
  templateUrl: './compare.html',
})
export class ComparePage {
  /** Resolved by the router: the two worlds, left and right. */
  readonly pair = input.required<[World, World]>();
  private readonly router = inject(Router);
  private readonly canvases = viewChildren<ElementRef<HTMLCanvasElement>>('map');

  protected readonly left = computed(() => this.pair()[0]);
  protected readonly right = computed(() => this.pair()[1]);
  protected readonly summary = computed(() => compareWorlds(this.left(), this.right()));
  protected readonly rows = computed(() => {
    const a = worldFigures(this.left());
    const b = worldFigures(this.right());
    return a.map((f, i) => ({ label: f.label, a: f.text, b: b[i].text, lean: leaning(f, b[i]) }));
  });

  protected readonly seedA = signal('');
  protected readonly seedB = signal('');

  constructor() {
    const title = inject(Title);
    effect(() => {
      const [a, b] = this.pair();
      title.setTitle(`${a.name} and ${b.name} · The Unwritten Atlas`);
      this.seedA.set(a.seed);
      this.seedB.set(b.seed);
    });
    effect(() => {
      const worlds = this.pair();
      this.canvases().forEach((c, i) =>
        renderMap(c.nativeElement, worlds[i], { mode: 'atlas', scale: 2, labels: true, at: null, faithMap: null }),
      );
    });
  }

  protected go(): void {
    const a = normaliseSeed(this.seedA());
    const b = normaliseSeed(this.seedB());
    if (a && b) this.router.navigate(['/compare', a, b]);
  }

  protected swap(): void {
    this.router.navigate(['/compare', this.right().seed, this.left().seed]);
  }
}
