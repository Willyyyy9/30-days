/** Normalises user input into a canonical seed (case- and whitespace-insensitive). */
export function normaliseSeed(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 64);
}
