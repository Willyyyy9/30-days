import { Component, inject } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink, RouterOutlet } from '@angular/router';
import { WorldStore } from './world-store';

@Component({
  imports: [RouterOutlet, RouterLink, DecimalPipe],
  selector: 'app-root',
  templateUrl: './app.html',
})
export class App {
  protected readonly store = inject(WorldStore);
  /** The page's address, for the printed footer. */
  protected here(): string {
    return typeof location === 'undefined' ? '' : location.href;
  }

  constructor() {
    // Folded sections would print empty: open every <details> for printing, then restore.
    if (typeof window === 'undefined') return;
    let opened: HTMLDetailsElement[] = [];
    window.addEventListener('beforeprint', () => {
      opened = [...document.querySelectorAll('.chronicle details:not([open]), .gz-page details:not([open])')] as HTMLDetailsElement[];
      for (const d of opened) d.open = true;
    });
    window.addEventListener('afterprint', () => {
      for (const d of opened) d.open = false;
      opened = [];
    });
  }
}
