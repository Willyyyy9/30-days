/// <reference lib="webworker" />
import { generateWorld } from './world';

/** Generates worlds off the main thread, reporting each stage as it begins. */
addEventListener('message', ({ data }: MessageEvent<{ id: number; seed: string }>) => {
  const world = generateWorld(data.seed, undefined, undefined, (stage, label, done) => {
    postMessage({ id: data.id, type: 'progress', stage, label, done });
  });
  postMessage({ id: data.id, type: 'done', world });
});
