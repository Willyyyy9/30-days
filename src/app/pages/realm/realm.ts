import { Component, ElementRef, computed, effect, inject, input, viewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { WorldStore } from '../../world-store';
import { describeRealm } from '../../engine/places';
import { drawRealmMap } from '../../engine/locator';
import { territoryAt } from '../../engine/history';
import { Sparkline } from '../../ui/sparkline';
import { ArmsView } from '../../ui/arms';

/** Gazetteer page for one realm: biography, map, rulers, wars, towns and fortunes. */
@Component({
  selector: 'app-realm',
  imports: [RouterLink, DecimalPipe, Sparkline, ArmsView],
  templateUrl: './realm.html',
})
export class RealmPage {
  readonly seed = input.required<string>();
  readonly id = input.required<string>();

  private readonly store = inject(WorldStore);
  private readonly title = inject(Title);
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('realmMap');

  protected readonly world = computed(() => this.store.get(this.seed()));
  protected readonly realm = computed(() => describeRealm(this.world(), Number(this.id())));
  protected readonly color = computed(() => {
    const r = this.realm();
    const c = r ? this.world().nations.list[r.id].color : [120, 100, 80];
    return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  });
  protected readonly series = computed(() => {
    const r = this.realm();
    if (!r) return [];
    return [
      { label: 'people', color: '#8c3b1f', values: r.population },
      { label: 'army', color: '#3b5a7a', values: r.army },
    ];
  });
  /** Year of the map: the realm's last year if it fell, the end of the chronicle otherwise. */
  protected readonly mapYear = computed(() => {
    const r = this.realm();
    const h = this.world().history;
    if (!r || r.state.alive) return h.years;
    const last = r.state.rulers.at(-1)?.to ?? h.years;
    return Math.max(0, last - 1);
  });

  protected realmName(id: number): string {
    return this.world().history.realms[id]?.fullName ?? '';
  }

  constructor() {
    effect(() => {
      const r = this.realm();
      const w = this.world();
      this.title.setTitle(`${r?.state.fullName ?? 'Unknown realm'} · ${w.name} · The Unwritten Atlas`);
      const el = this.canvas()?.nativeElement;
      if (!r || !el) return;
      const year = this.mapYear();
      drawRealmMap(el, w, r.id, year === w.history.years ? w.history.territory : territoryAt(w.history, year));
    });
  }
}
