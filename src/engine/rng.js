// All randomness goes through here, so it can be swapped for a seeded RNG later
// (useful for testing or replayable runs).

export function random() {
  return Math.random();
}

/** Pick one entry from a list, weighted by entry.weight (default 1). */
export function weightedPick(entries, weightOf = (e) => e.weight ?? 1) {
  const total = entries.reduce((sum, e) => sum + Math.max(0, weightOf(e)), 0);
  if (total <= 0) return null;
  let roll = random() * total;
  for (const entry of entries) {
    roll -= Math.max(0, weightOf(entry));
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1];
}

/**
 * A repeatable random number generator: the same seed always gives the same sequence.
 * Used so a creature's random level gains look the same each time you view it.
 */
export function createRng(seed) {
  const str = String(seed);
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
