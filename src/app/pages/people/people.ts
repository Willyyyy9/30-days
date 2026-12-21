import { Component, ElementRef, computed, effect, inject, input, viewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { WorldStore } from '../../world-store';
import { describePeople } from '../../engine/places';
import { drawRealmMap } from '../../engine/locator';
import { ArmsView } from '../../ui/arms';

/** Gazetteer page for one people: their tongue, lands, realms, faiths and places. */
@Component({
  selector: 'app-people',
  imports: [RouterLink, DecimalPipe, ArmsView],
  templateUrl: './people.html',
})
export class PeoplePage {
  readonly seed = input.required<string>();
  readonly id = input.required<string>();

  private readonly store = inject(WorldStore);
  private readonly title = inject(Title);
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('peopleMap');

  protected readonly world = computed(() => this.store.get(this.seed()));
  protected readonly people = computed(() => describePeople(this.world(), Number(this.id())));
  protected readonly color = computed(() => {
    const c = this.people()?.color ?? [120, 100, 80];
    return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  });

  constructor() {
    effect(() => {
      const p = this.people();
      const w = this.world();
      this.title.setTitle(`The ${p?.name ?? 'unknown people'} · ${w.name} · The Unwritten Atlas`);
      const el = this.canvas()?.nativeElement;
      if (!p || !el) return;
      drawRealmMap(el, w, p.id, w.cultures.map, w.cultures.list, (s) => s.culture === p.id);
    });
  }
}
