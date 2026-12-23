import { Injectable, signal } from '@angular/core';
import type { World } from './engine/world';
import { normaliseSeed } from './engine/seed';

export interface Birth {
  seed: string;
  label: string;
  /** 0..1 */
  done: number;
}

type Reply =
  | { id: number; type: 'progress'; stage: string; label: string; done: number }
  | { id: number; type: 'done'; world: World };

/**
 * Generates worlds in a Web Worker (falling back to the main thread where
 * workers are unavailable) and keeps the last few, so moving between a world
 * and its pages is instant. `birth` describes the world being made, if any.
 */
@Injectable({ providedIn: 'root' })
export class WorldStore {
  readonly birth = signal<Birth | null>(null);
  private readonly cache = new Map<string, World>();
  private readonly pending = new Map<string, Promise<World>>();
  private worker: Worker | null | undefined;
  private nextId = 0;
  private readonly waiting = new Map<number, { seed: string; resolve: (w: World) => void; reject: (e: unknown) => void }>();

  /** The world for a seed, generated if needed. */
  load(rawSeed: string): Promise<World> {
    const seed = normaliseSeed(rawSeed);
    const hit = this.cache.get(seed);
    if (hit) return Promise.resolve(hit);
    const running = this.pending.get(seed);
    if (running) return running;
    this.birth.set({ seed, label: 'raising the land', done: 0 });
    const p = this.generate(seed)
      .then((w) => {
        this.remember(seed, w);
        return w;
      })
      .finally(() => {
        this.pending.delete(seed);
        if (this.birth()?.seed === seed) this.birth.set(null);
      });
    this.pending.set(seed, p);
    return p;
  }

  /** Synchronous access for code that already holds a loaded seed. */
  peek(rawSeed: string): World | undefined {
    return this.cache.get(normaliseSeed(rawSeed));
  }

  private remember(seed: string, w: World): void {
    this.cache.set(seed, w);
    if (this.cache.size > 3) this.cache.delete(this.cache.keys().next().value!);
  }

  private generate(seed: string): Promise<World> {
    const worker = this.getWorker();
    if (!worker) return this.generateHere(seed);
    return new Promise<World>((resolve, reject) => {
      const id = this.nextId++;
      this.waiting.set(id, { seed, resolve, reject });
      worker.postMessage({ id, seed });
    }).catch(() => this.generateHere(seed));
  }

  /** Main-thread fallback, yielding once so the progress overlay can paint. */
  private generateHere(seed: string): Promise<World> {
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        import('./engine/world').then((m) => resolve(m.generateWorld(seed)), reject);
      }, 30);
    });
  }

  private getWorker(): Worker | null {
    if (this.worker !== undefined) return this.worker;
    if (typeof Worker === 'undefined') return (this.worker = null);
    try {
      const w = new Worker(new URL('./engine/world.worker', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }: MessageEvent<Reply>) => {
        const job = this.waiting.get(data.id);
        if (!job) return;
        if (data.type === 'progress') {
          this.birth.set({ seed: job.seed, label: data.label, done: data.done });
        } else {
          this.waiting.delete(data.id);
          job.resolve(data.world);
        }
      };
      w.onerror = (e) => {
        // A broken worker hands every waiting job to the main thread and is retired.
        e.preventDefault();
        for (const job of this.waiting.values()) job.reject(e);
        this.waiting.clear();
        this.worker = null;
        w.terminate();
      };
      this.worker = w;
    } catch {
      this.worker = null;
    }
    return this.worker;
  }
}
