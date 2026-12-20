import { Component, ElementRef, computed, effect, inject, input, viewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { WorldStore } from '../../world-store';
import { describePlace } from '../../engine/places';
import { drawLocator } from '../../engine/locator';
import { Sparkline } from '../../ui/sparkline';
import { ArmsView } from '../../ui/arms';

/** Gazetteer page for one settlement: its story, owners, people over time and surroundings. */
@Component({
  selector: 'app-place',
  imports: [RouterLink, DecimalPipe, Sparkline, ArmsView],
  templateUrl: './place.html',
})
export class PlacePage {
  readonly seed = input.required<string>();
  readonly id = input.required<string>();

  private readonly store = inject(WorldStore);
  private readonly title = inject(Title);
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('locator');

  protected readonly world = computed(() => this.store.get(this.seed()));
  protected readonly place = computed(() => describePlace(this.world(), Number(this.id())));
  protected readonly series = computed(() => {
    const p = this.place();
    return p ? [{ label: 'people', color: '#8c3b1f', values: p.census }] : [];
  });

  protected realmName(id: number): string {
    return this.world().history.realms[id]?.fullName ?? '';
  }

  constructor() {
    effect(() => {
      const p = this.place();
      const w = this.world();
      this.title.setTitle(`${p?.settlement.name ?? 'Unknown place'} · ${w.name} · The Unwritten Atlas`);
      const el = this.canvas()?.nativeElement;
      if (!p || !el) return;
      drawLocator(el, w, p.settlement.x, p.settlement.y, 90, p.settlement.id);
    });
  }
}
