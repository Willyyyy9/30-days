/// <reference lib="webworker" />
import { sketchWorld } from './postcard';

/** Sketches postcards off the main thread, one request at a time. */
addEventListener('message', ({ data }: MessageEvent<{ id: number; seed: string; width: number; height: number }>) => {
  const card = sketchWorld(data.seed, data.width, data.height);
  postMessage({ id: data.id, card }, [card.pixels.buffer]);
});
