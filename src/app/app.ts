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
}
