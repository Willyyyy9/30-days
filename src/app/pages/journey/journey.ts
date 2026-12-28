import { Component, ElementRef, computed, effect, inject, input, viewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { World } from '../../engine/world';
import { Journey, connectedTowns, reachableFrom, planJourney, suggestJourney, travelogue } from '../../engine/travel';
import { renderMap } from '../../engine/mapview';

const SCALE = 2;

/** Traveller mode: the quickest way between two towns, drawn on the map and told as a travelogue. */
@Component({
  selector: 'app-journey',
  imports: [RouterLink, FormsModule, DecimalPipe],
  templateUrl: './journey.html',
})
export class JourneyPage {
  /** Resolved by the router once the worker has made it. */
  readonly world = input.required<World>();
  /** Bound from `?from=` and `?to=` (settlement ids). */
  readonly from = input<string>();
  readonly to = input<string>();

  private readonly router = inject(Router);
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('map');

  protected readonly towns = computed(() => [...connectedTowns(this.world())].sort((a, b) => a.name.localeCompare(b.name)));
  protected readonly journey = computed<Journey | null>(() => {
    const w = this.world();
    const a = Number(this.from());
    const b = Number(this.to());
    if (this.from() === undefined || this.to() === undefined) return suggestJourney(w);
    return planJourney(w, a, b);
  });
  protected readonly fromId = computed(() => this.journey()?.from.id ?? Number(this.from() ?? -1));
  protected readonly toId = computed(() => this.journey()?.to.id ?? Number(this.to() ?? -1));
  /** Destinations on offer: only towns the road and sea network can reach from the start. */
  protected readonly destinations = computed(() => {
    const ok = reachableFrom(this.world(), this.fromId());
    return this.towns().filter((t) => ok.has(t.id) && t.id !== this.fromId());
  });
  protected readonly story = computed(() => {
    const j = this.journey();
    return j ? travelogue(this.world(), j) : [];
  });

  constructor() {
    const title = inject(Title);
    effect(() => {
      const j = this.journey();
      const w = this.world();
      title.setTitle(`${j ? `${j.from.name} to ${j.to.name}` : 'A journey'} · ${w.name} · The Unwritten Atlas`);
    });
    effect(() => {
      const el = this.canvas()?.nativeElement;
      const w = this.world();
      const j = this.journey();
      if (!el) return;
      renderMap(el, w, { mode: 'atlas', scale: SCALE, labels: true, at: null, faithMap: null });
      if (j) drawJourney(el, j);
    });
  }

  protected choose(which: 'from' | 'to', id: string): void {
    const from = which === 'from' ? id : String(this.fromId());
    const to = which === 'to' ? id : String(this.toId());
    this.router.navigate(['/world', this.world().seed, 'journey'], { queryParams: { from, to }, replaceUrl: true });
  }

  protected reverse(): void {
    this.router.navigate(['/world', this.world().seed, 'journey'], {
      queryParams: { from: this.toId(), to: this.fromId() },
      replaceUrl: true,
    });
  }

  protected days(d: number): string {
    const n = Math.max(1, Math.round(d));
    return n === 1 ? '1 day' : `${n} days`;
  }
}

/** Inks the journey over a rendered map: a red line (dashed at sea) with a ring at each stop. */
function drawJourney(el: HTMLCanvasElement, j: Journey): void {
  const ctx = el.getContext('2d');
  if (!ctx) return;
  const s = SCALE;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const leg of j.legs) {
    ctx.beginPath();
    leg.points.forEach(([x, y], k) => (k ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s)));
    ctx.setLineDash(leg.kind === 'sea' ? [6, 5] : []);
    ctx.strokeStyle = 'rgba(255, 248, 230, 0.85)';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = '#a3261b';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const stops = [j.from, ...j.legs.map((l) => l.to)];
  stops.forEach((t, k) => {
    const end = k === 0 || k === stops.length - 1;
    ctx.beginPath();
    ctx.arc(t.x * s, t.y * s, end ? 7 : 4.5, 0, Math.PI * 2);
    ctx.fillStyle = end ? '#a3261b' : '#fff8e6';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = end ? '#fff8e6' : '#a3261b';
    ctx.stroke();
  });
  ctx.restore();
}
