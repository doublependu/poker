// Seven-card hand evaluation. One integer per hand, bigger is better: the category (0 high card … 8 straight flush) in bits 20-23, then
// up to five ranks of 4 bits each, most significant first. Per-suit rank bitmasks find flushes, a table of the 8192 rank masks finds
// straights, and rank counts give pairs, trips and quads. Works for 5, 6 or 7 cards (and gives a partial answer for fewer).

import { RANK_NAMES, RANK_PLURALS } from './cards.js';

export const CATEGORIES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];
export const HIGH_CARD = 0, PAIR = 1, TWO_PAIR = 2, TRIPS = 3, STRAIGHT = 4, FLUSH = 5, FULL_HOUSE = 6, QUADS = 7, STRAIGHT_FLUSH = 8;

// The top rank of the best straight in a 13-bit rank mask, or -1. The wheel (A-2-3-4-5) tops at the five (rank 3).
const STRAIGHT_TOP = new Int8Array(8192);
// The highest five ranks of a mask, already packed as kickers
const TOP_FIVE = new Int32Array(8192);
const WHEEL = (1 << 12) | 0b1111;
for (let mask = 0; mask < 8192; mask++) {
  let top = -1;
  for (let r = 12; r >= 4; r--) {
    const run = 0b11111 << (r - 4);
    if ((mask & run) === run) { top = r; break; }
  }
  if (top < 0 && (mask & WHEEL) === WHEEL) top = 3;
  STRAIGHT_TOP[mask] = top;
  let packed = 0, n = 0;
  for (let r = 12; r >= 0 && n < 5; r--) {
    if (mask & (1 << r)) { packed |= r << (16 - 4 * n); n++; }
  }
  TOP_FIVE[mask] = packed;
}

const counts = new Uint8Array(13);

/** cards: an array (or typed array) of card integers; n: how many to read from the start (default all) */
export function evaluate(cards, n = cards.length) {
  counts.fill(0);
  let m0 = 0, m1 = 0, m2 = 0, m3 = 0;
  for (let i = 0; i < n; i++) {
    const c = cards[i];
    const r = c >> 2;
    counts[r]++;
    switch (c & 3) {
      case 0: m0 |= 1 << r; break;
      case 1: m1 |= 1 << r; break;
      case 2: m2 |= 1 << r; break;
      default: m3 |= 1 << r;
    }
  }
  let flush = 0;
  if (popcount(m0) >= 5) flush = m0;
  else if (popcount(m1) >= 5) flush = m1;
  else if (popcount(m2) >= 5) flush = m2;
  else if (popcount(m3) >= 5) flush = m3;
  if (flush) {
    const top = STRAIGHT_TOP[flush];
    if (top >= 0) return (STRAIGHT_FLUSH << 20) | (top << 16);
  }
  let quad = -1, trip1 = -1, trip2 = -1, pair1 = -1, pair2 = -1, pair3 = -1, singles = 0;
  for (let r = 12; r >= 0; r--) {
    const c = counts[r];
    if (c === 0) continue;
    if (c === 4) quad = r;
    else if (c === 3) { if (trip1 < 0) trip1 = r; else if (trip2 < 0) trip2 = r; }
    else if (c === 2) { if (pair1 < 0) pair1 = r; else if (pair2 < 0) pair2 = r; else if (pair3 < 0) pair3 = r; }
    else singles |= 1 << r;
  }
  if (quad >= 0) {
    let kicker = -1;
    for (let r = 12; r >= 0; r--) if (r !== quad && counts[r]) { kicker = r; break; }
    return (QUADS << 20) | (quad << 16) | (Math.max(kicker, 0) << 12);
  }
  if (trip1 >= 0 && (trip2 >= 0 || pair1 >= 0)) {
    return (FULL_HOUSE << 20) | (trip1 << 16) | (Math.max(trip2, pair1) << 12);
  }
  if (flush) return (FLUSH << 20) | TOP_FIVE[flush];
  const all = m0 | m1 | m2 | m3;
  const top = STRAIGHT_TOP[all];
  if (top >= 0) return (STRAIGHT << 20) | (top << 16);
  if (trip1 >= 0) return (TRIPS << 20) | (trip1 << 16) | (TOP_FIVE[singles] >> 4 & 0xff00);
  if (pair2 >= 0) {
    // A third pair's rank can be the kicker
    let kickers = singles;
    if (pair3 >= 0) kickers |= 1 << pair3;
    return (TWO_PAIR << 20) | (pair1 << 16) | (pair2 << 12) | (TOP_FIVE[kickers] >> 8 & 0xf00);
  }
  if (pair1 >= 0) return (PAIR << 20) | (pair1 << 16) | (TOP_FIVE[singles] >> 4 & 0xfff0);
  return TOP_FIVE[singles];
}

function popcount(x) {
  x -= (x >> 1) & 0x5555;
  x = (x & 0x3333) + ((x >> 2) & 0x3333);
  x = (x + (x >> 4)) & 0x0f0f;
  return (x + (x >> 8)) & 0x1f;
}

export const categoryOf = (score) => score >> 20;

/** 'Full house, Kings full of Sevens' */
export function describe(score) {
  const cat = score >> 20;
  const r = (i) => (score >> (16 - 4 * i)) & 15;
  switch (cat) {
    case STRAIGHT_FLUSH: return r(0) === 12 ? 'Royal flush' : `Straight flush, ${RANK_NAMES[r(0)]} high`;
    case QUADS: return `Four of a kind, ${RANK_PLURALS[r(0)]}`;
    case FULL_HOUSE: return `Full house, ${RANK_PLURALS[r(0)]} full of ${RANK_PLURALS[r(1)]}`;
    case FLUSH: return `Flush, ${RANK_NAMES[r(0)]} high`;
    case STRAIGHT: return `Straight, ${RANK_NAMES[r(0)]} high`;
    case TRIPS: return `Three of a kind, ${RANK_PLURALS[r(0)]}`;
    case TWO_PAIR: return `Two pair, ${RANK_PLURALS[r(0)]} and ${RANK_PLURALS[r(1)]}`;
    case PAIR: return `Pair of ${RANK_PLURALS[r(0)]}`;
    default: return `${RANK_NAMES[r(0)]} high`;
  }
}

/** The five cards that make the best hand, for highlighting at showdown */
export function bestFive(cards) {
  if (cards.length <= 5) return cards.slice();
  const target = evaluate(cards);
  const n = cards.length;
  const pick = new Array(5);
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
    pick[0] = cards[a]; pick[1] = cards[b]; pick[2] = cards[c]; pick[3] = cards[d]; pick[4] = cards[e];
    if (evaluate(pick) === target) return pick.slice();
  }
  return cards.slice(0, 5);
}
