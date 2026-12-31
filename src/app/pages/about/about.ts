import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';

/** How a world is made, and what to do with one. */
@Component({
  selector: 'app-about',
  imports: [RouterLink],
  templateUrl: './about.html',
})
export class AboutPage {
  constructor() {
    inject(Title).setTitle('How a world is made · The Unwritten Atlas');
  }
}
