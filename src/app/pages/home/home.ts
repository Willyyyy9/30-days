import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { normaliseSeed } from '../../engine/world';

const SUGGESTIONS = [
  'salt harbour', 'the quiet bell', 'amber', 'nine rivers', 'moth', 'cinder road',
  'glass orchard', 'winter tide', 'lantern', 'old copper', 'driftwood', 'saffron',
];

@Component({
  selector: 'app-home',
  imports: [FormsModule, RouterLink],
  templateUrl: './home.html',
})
export class HomePage {
  private readonly router = inject(Router);
  protected readonly seed = signal('');
  protected readonly suggestions = SUGGESTIONS;

  protected open(): void {
    const s = normaliseSeed(this.seed());
    if (s) this.router.navigate(['/world', s]);
  }

  protected surprise(): void {
    const a = SUGGESTIONS[Math.floor(Math.random() * SUGGESTIONS.length)];
    const n = Math.floor(Math.random() * 900 + 100);
    this.router.navigate(['/world', `${a} ${n}`]);
  }
}
