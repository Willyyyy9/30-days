import { Injectable } from '@angular/core';
import { World, generateWorld, normaliseSeed } from './engine/world';

/** Keeps the last few generated worlds so moving between a world and its pages is instant. */
@Injectable({ providedIn: 'root' })
export class WorldStore {
  private readonly cache = new Map<string, World>();

  get(seed: string): World {
    const key = normaliseSeed(seed);
    let w = this.cache.get(key);
    if (!w) {
      w = generateWorld(key);
      this.cache.set(key, w);
      if (this.cache.size > 3) this.cache.delete(this.cache.keys().next().value!);
    }
    return w;
  }
}
