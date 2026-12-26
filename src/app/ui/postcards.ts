import { Injectable } from '@angular/core';
import type { Postcard } from '../engine/postcard';

/** Sketches world postcards in a worker (or on the main thread without one), remembering each. */
@Injectable({ providedIn: 'root' })
export class Postcards {
  private readonly cache = new Map<string, Promise<Postcard>>();
  private readonly waiting = new Map<number, (card: Postcard) => void>();
  private worker: Worker | null | undefined;
  private next = 1;

  /** A postcard of the seed's world; `detail` multiplies its resolution. */
  sketch(seed: string, detail = 1): Promise<Postcard> {
    const key = `${detail}|${seed}`;
    let card = this.cache.get(key);
    if (!card) {
      card = this.request(seed, 144 * detail, 96 * detail);
      this.cache.set(key, card);
    }
    return card;
  }

  private request(seed: string, width: number, height: number): Promise<Postcard> {
    const worker = this.getWorker();
    if (!worker) return import('../engine/postcard').then((m) => m.sketchWorld(seed, width, height));
    const id = this.next++;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      worker.postMessage({ id, seed, width, height });
    });
  }

  private getWorker(): Worker | null {
    if (this.worker !== undefined) return this.worker;
    if (typeof Worker === 'undefined') return (this.worker = null);
    try {
      const w = new Worker(new URL('../engine/postcard.worker', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }: MessageEvent<{ id: number; card: Postcard }>) => {
        this.waiting.get(data.id)?.(data.card);
        this.waiting.delete(data.id);
      };
      return (this.worker = w);
    } catch {
      return (this.worker = null);
    }
  }
}
