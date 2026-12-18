/** Small English helpers shared by the history and annals writers. */

const SMALL = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** "a single year", "3 years". */
export function years(n: number): string {
  const v = Math.max(1, Math.round(n));
  return v === 1 ? 'a single year' : `${v} years`;
}

/** Spelled-out small numbers ("seven"), digits beyond twelve. */
export function count(n: number): string {
  return SMALL[n] ?? String(n);
}

/** "one war", "three wars". */
export function plural(n: number, noun: string, many = `${noun}s`): string {
  return `${count(n)} ${n === 1 ? noun : many}`;
}

/** "A, B and C". */
export function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

export function capitalise(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Words that open event lines but are not names, so they can drop to lower case mid-sentence. */
const COMMON = new Set(['The', 'A', 'An', 'Unrest', 'Revolution', 'Famine', 'Peace', 'Enmity', 'Settlers', 'Fleeing']);

/** Lower-cases an event line's first word when it is an ordinary word rather than a name. */
export function midSentence(text: string): string {
  const first = text.split(' ', 1)[0];
  return COMMON.has(first) ? first.toLowerCase() + text.slice(first.length) : text;
}

/** A realm title as it reads mid-sentence: "the Kingdom of X", "the Kailiish Thalassocracy". */
export function theName(fullName: string): string {
  return fullName.startsWith('The ') ? `the ${fullName.slice(4)}` : `the ${fullName}`;
}

/** Compass direction of a vector in map space (y grows southwards). */
export function compass(dx: number, dy: number): string {
  const names = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  return names[Math.round((Math.atan2(dy, dx) / (Math.PI * 2)) * 8 + 8) % 8];
}
