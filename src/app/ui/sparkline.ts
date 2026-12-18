import { Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';

export interface Series {
  label: string;
  color: string;
  values: number[];
}

/** A small line chart over the years of the chronicle: one or more series, each on its own scale. */
@Component({
  selector: 'app-sparkline',
  imports: [DecimalPipe],
  template: `
    <figure class="spark">
      <svg [attr.viewBox]="'0 0 ' + W + ' ' + H" preserveAspectRatio="none" role="img" [attr.aria-label]="aria()">
        <line class="spark-axis" [attr.x1]="0" [attr.x2]="W" [attr.y1]="H - 0.5" [attr.y2]="H - 0.5" />
        @for (p of paths(); track p.label) {
          <path [attr.d]="p.area" [attr.fill]="p.color" opacity="0.12" />
          <path [attr.d]="p.line" [attr.stroke]="p.color" fill="none" stroke-width="2" vector-effect="non-scaling-stroke" />
        }
      </svg>
      <figcaption>
        <span class="spark-years">{{ years()[0] }}</span>
        @for (p of paths(); track p.label) {
          <span class="spark-key"><i [style.background]="p.color"></i>{{ p.label }}: peak {{ p.max | number: '1.0-0' }}</span>
        }
        <span class="spark-years">{{ years().at(-1) }}</span>
      </figcaption>
    </figure>
  `,
})
export class Sparkline {
  readonly series = input.required<Series[]>();
  readonly years = input.required<number[]>();
  protected readonly W = 300;
  protected readonly H = 70;

  protected readonly paths = computed(() =>
    this.series().map((s) => {
      const max = Math.max(1, ...s.values);
      const n = s.values.length;
      const pts = s.values.map((v, i) => [(i / Math.max(1, n - 1)) * this.W, this.H - 4 - (v / max) * (this.H - 10)] as const);
      const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
      return { label: s.label, color: s.color, max, line, area: `${line}L${this.W},${this.H}L0,${this.H}Z` };
    }),
  );

  protected readonly aria = computed(() =>
    this.series()
      .map((s) => `${s.label} from ${Math.round(s.values[0] ?? 0)} to ${Math.round(s.values.at(-1) ?? 0)}`)
      .join('; '),
  );
}
