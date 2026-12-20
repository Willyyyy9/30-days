import { Component, computed, input } from '@angular/core';
import { Arms, SHIELD, armsLayers } from '../engine/heraldry';

let nextId = 0;

/** A realm's coat of arms as inline SVG. */
@Component({
  selector: 'app-arms',
  template: `
    <svg
      class="arms"
      viewBox="0 0 100 120"
      [attr.width]="size()"
      [attr.height]="size() * 1.2"
      role="img"
      [attr.aria-label]="arms().blazon"
    >
      <title>{{ arms().blazon }}</title>
      <defs>
        <clipPath [attr.id]="uid + '-s'"><path [attr.d]="shield" /></clipPath>
        @for (l of layers(); track $index) {
          @if (l.clip) {
            <clipPath [attr.id]="uid + '-c' + $index"><path [attr.d]="l.clip" /></clipPath>
          }
        }
        <linearGradient [attr.id]="uid + '-g'" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity="0.35" />
          <stop offset="0.5" stop-color="#fff" stop-opacity="0" />
          <stop offset="1" stop-color="#000" stop-opacity="0.18" />
        </linearGradient>
      </defs>
      <g [attr.clip-path]="'url(#' + uid + '-s)'">
        @for (l of layers(); track $index) {
          <path
            [attr.d]="l.d"
            [attr.fill]="l.fill"
            [attr.clip-path]="l.clip ? 'url(#' + uid + '-c' + $index + ')' : null"
          />
        }
        <path [attr.d]="shield" [attr.fill]="'url(#' + uid + '-g)'" />
      </g>
      <path [attr.d]="shield" fill="none" stroke="#2e2419" stroke-width="2.5" />
    </svg>
  `,
})
export class ArmsView {
  readonly arms = input.required<Arms>();
  readonly size = input(40);
  protected readonly uid = `arms${nextId++}`;
  protected readonly shield = SHIELD;
  protected readonly layers = computed(() => armsLayers(this.arms()));
}
