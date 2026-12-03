// A card is one integer, 0-51: rank * 4 + suit. Rank 0 is a deuce and 12 an ace; suits are clubs, diamonds, hearts, spades. Over the
// network a card is one byte.

export const RANKS = '23456789TJQKA';
export const SUITS = 'cdhs';
export const SUIT_SYMBOLS = ['♣', '♦', '♥', '♠'];
export const RANK_NAMES = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'];
export const RANK_PLURALS = ['Twos', 'Threes', 'Fours', 'Fives', 'Sixes', 'Sevens', 'Eights', 'Nines', 'Tens', 'Jacks', 'Queens', 'Kings', 'Aces'];
export const SUIT_NAMES = ['clubs', 'diamonds', 'hearts', 'spades'];

export const rankOf = (card) => card >> 2;
export const suitOf = (card) => card & 3;
export const makeCard = (rank, suit) => rank * 4 + suit;

/** 'As', 'Td', '7c' */
export function cardName(card) {
  return RANKS[card >> 2] + SUITS[card & 3];
}

/** 'A♠' */
export function cardLabel(card) {
  return (card >> 2 === 8 ? '10' : RANKS[card >> 2]) + SUIT_SYMBOLS[card & 3];
}

/** 'Ace of spades' */
export function cardWords(card) {
  return `${RANK_NAMES[card >> 2]} of ${SUIT_NAMES[card & 3]}`;
}

/** 'As' → 51. Throws on anything else. */
export function parseCard(text) {
  const rank = RANKS.indexOf(text[0]?.toUpperCase());
  const suit = SUITS.indexOf(text[1]?.toLowerCase());
  if (rank < 0 || suit < 0 || text.length !== 2) throw new Error(`Not a card: ${text}`);
  return rank * 4 + suit;
}

/** 'As Kd 7c' → [51, 46, 20] */
export function parseCards(text) {
  return text.trim() ? text.trim().split(/\s+/).map(parseCard) : [];
}

export const isCard = (card) => Number.isInteger(card) && card >= 0 && card < 52;

/** The 169 starting hands, as 'AA', 'AKs', 'AKo': index = the hand's place in a 13 × 13 grid (pairs on the diagonal). */
export function startingHand(a, b) {
  let hi = a >> 2, lo = b >> 2;
  if (lo > hi) [hi, lo] = [lo, hi];
  if (hi === lo) return RANKS[hi] + RANKS[lo];
  return RANKS[hi] + RANKS[lo] + ((a & 3) === (b & 3) ? 's' : 'o');
}

/** 0-168: pairs 0-12 (deuces first), then suited, then offsuit, each ordered by high card then low card. */
export function startingIndex(a, b) {
  let hi = a >> 2, lo = b >> 2;
  if (lo > hi) [hi, lo] = [lo, hi];
  if (hi === lo) return hi;
  const pair = (hi * (hi - 1)) / 2 + lo; // 0-77
  return 13 + ((a & 3) === (b & 3) ? 0 : 78) + pair;
}

/** Every starting hand's two example cards, by index: for baking tables. */
export function startingExample(index) {
  if (index < 13) return [index * 4, index * 4 + 1];
  const suited = index < 91;
  let k = index - 13 - (suited ? 0 : 78);
  let hi = 1;
  while ((hi * (hi + 1)) / 2 <= k) hi++;
  const lo = k - (hi * (hi - 1)) / 2;
  return suited ? [hi * 4 + 3, lo * 4 + 3] : [hi * 4 + 3, lo * 4 + 2];
}
