import { Rng } from './rng';

const ADJECTIVES = [
  'amber', 'ashen', 'blue', 'bitter', 'broken', 'copper', 'drowned', 'distant', 'ember', 'fallow',
  'gilded', 'glass', 'green', 'hollow', 'iron', 'ivory', 'last', 'lantern', 'little', 'lost',
  'moss', 'night', 'old', 'pale', 'quiet', 'red', 'salt', 'silver', 'slow', 'smoke',
  'stone', 'sunken', 'thistle', 'velvet', 'white', 'wild', 'winter', 'wren',
];
const NOUNS = [
  'harbour', 'bell', 'orchard', 'tide', 'road', 'crown', 'river', 'garden', 'lantern', 'mill',
  'island', 'hymn', 'kettle', 'meadow', 'mirror', 'moth', 'needle', 'archive', 'reef', 'rookery',
  'saddle', 'shore', 'spindle', 'steppe', 'thorn', 'vale', 'weir', 'wolf', 'lighthouse', 'compass',
  'ferry', 'chapel', 'quarry', 'heron', 'cairn', 'harvest', 'ember', 'fjord',
];

/** Days since 1 January 2000 (UTC) for a date. */
export function dayNumber(date: Date): number {
  return Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(2000, 0, 1)) / 86_400_000);
}

/** The seed of the world of the day: the same for everyone on the same UTC day. */
export function seedOfTheDay(date = new Date()): string {
  const rng = new Rng(`day ${dayNumber(date)}`);
  const a = rng.pick(ADJECTIVES);
  let b = rng.pick(NOUNS);
  if (a === b) b = NOUNS[(NOUNS.indexOf(b) + 1) % NOUNS.length];
  return `${a} ${b}`;
}
