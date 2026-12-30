import { Component, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { DecimalPipe } from '@angular/common';
import { RouterLink, RouterOutlet } from '@angular/router';
import { WorldStore } from './world-store';
import { Installer } from './ui/install';

@Component({
  imports: [RouterOutlet, RouterLink, DecimalPipe],
  selector: 'app-root',
  templateUrl: './app.html',
})
export class App {
  protected readonly store = inject(WorldStore);
  /** Created at start-up so the browser's install offer is not missed. */
  private readonly installer = inject(Installer);
  /** The page's address, for the printed footer. */
  protected here(): string {
    return typeof location === 'undefined' ? '' : location.href;
  }

  /** Moves focus past the masthead to the page's heading. */
  protected skip(ev: Event): void {
    ev.preventDefault();
    focusHeading();
  }

  constructor() {
    // After moving between pages, put focus on the new page's heading so screen
    // readers announce it, as a full page load would (not on the first load).
    let first = true;
    inject(Router)
      .events.pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => {
        if (first) {
          first = false;
          return;
        }
        setTimeout(focusHeading, 60);
      });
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

function focusHeading(): void {
  const h = document.querySelector<HTMLElement>('main h1') ?? document.querySelector<HTMLElement>('main');
  if (!h) return;
  if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
  h.focus({ preventScroll: false });
}
