import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { normaliseSeed } from '../../engine/seed';
import { seedOfTheDay } from '../../engine/daily';
import { PostcardView } from '../../ui/postcard';
import { Installer } from '../../ui/install';

/** Seeds whose worlds are worth a visit, shown as a gallery of postcards. */
const GALLERY = [
  'salt harbour', 'the quiet bell', 'amber', 'nine rivers', 'moth', 'cinder road',
  'glass orchard', 'winter tide', 'lantern', 'old copper', 'driftwood', 'saffron',
];

@Component({
  selector: 'app-home',
  imports: [FormsModule, PostcardView],
  templateUrl: './home.html',
})
export class HomePage {
  private readonly router = inject(Router);
  protected readonly seed = signal('');
  protected readonly installer = inject(Installer);
  protected readonly gallery = GALLERY;
  protected readonly today = seedOfTheDay();
  protected readonly todayLabel = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', timeZone: 'UTC' });

  protected readonly cmpA = signal('');
  protected readonly cmpB = signal('');

  protected compare(): void {
    const a = normaliseSeed(this.cmpA()) || this.today;
    const b = normaliseSeed(this.cmpB()) || 'moth';
    this.router.navigate(['/compare', a, b]);
  }

  protected open(): void {
    const s = normaliseSeed(this.seed());
    if (s) this.router.navigate(['/world', s]);
  }

  protected surprise(): void {
    const a = GALLERY[Math.floor(Math.random() * GALLERY.length)];
    const n = Math.floor(Math.random() * 900 + 100);
    this.router.navigate(['/world', `${a} ${n}`]);
  }
}
