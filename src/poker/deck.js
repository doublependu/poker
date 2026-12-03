// Shuffling. Fisher-Yates over 52 cards, 51 swaps, with each index drawn by rejection sampling so no card is more likely than another
// (a plain `% n` favours small numbers). The random numbers come from crypto.getRandomValues, or from a seeded generator for tests and
// recordings (?seed=).

/** A source of 32-bit unsigned integers from the platform's cryptographic generator, read 256 at a time */
export function cryptoRng() {
  const buffer = new Uint32Array(256);
  let i = buffer.length;
  return () => {
    if (i === buffer.length) { globalThis.crypto.getRandomValues(buffer); i = 0; }
    return buffer[i++];
  };
}

/** sfc32 from a string or number seed: deterministic, fast, and good enough for games (not for secrets) */
export function seededRng(seed) {
  let h = 1779033703 ^ String(seed).length;
  const text = String(seed);
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  const next = () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
  let a = next(), b = next(), c = next(), d = next();
  return () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const out = (t + d) | 0;
    c = (c + out) | 0;
    return out >>> 0;
  };
}

/** A uniform integer in [0, n), n ≤ 2^32 */
export function randomInt(rng, n) {
  const limit = 4294967296 - (4294967296 % n);
  for (;;) {
    const x = rng();
    if (x < limit) return x % n;
  }
}

/** A uniform float in [0, 1) */
export const randomFloat = (rng) => rng() / 4294967296;

/** A freshly shuffled deck: an array of the 52 card integers */
export function shuffledDeck(rng) {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const j = randomInt(rng, i + 1);
    const t = deck[i]; deck[i] = deck[j]; deck[j] = t;
  }
  return deck;
}

/**
 * A deck stacked for a lesson: the given cards first, in dealing order, then the rest shuffled. `order` holds card integers or null for
 * "any card" places.
 */
export function stackedDeck(order, rng) {
  const fixed = new Set(order.filter((c) => c !== null));
  const rest = shuffledDeck(rng).filter((c) => !fixed.has(c));
  return order.map((c) => (c === null ? rest.shift() : c)).concat(rest);
}
