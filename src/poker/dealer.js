// The Dealer: whoever holds the deck. Offline, lessons and the sims use this local one; multiplayer's dealer page (src/net/dealer.js)
// does the same over the room, with commitments. The rules engine reaches the deal only through these few calls, so a dealer with no
// single owner (mental poker) can replace it later without touching the rules.

import { shuffledDeck } from './deck.js';
import { evaluate } from './evaluate.js';
import { canMuck, computePots } from './table.js';

export class LocalDealer {
  /** `deck`: a fixed order for a lesson (from stackedDeck); else each hand is shuffled from `rng` */
  constructor(rng, { deck = null } = {}) {
    this.rng = rng;
    this.fixed = deck;
    this.deck = [];
    this.holes = {};
    this.burns = [];
  }

  /** Deals two cards to each seat in `order` (the seats from the small blind round to the button), one at a time, as at a table */
  newHand(order, deck = null) {
    this.deck = (deck ?? this.fixed ?? shuffledDeck(this.rng)).slice();
    this.fixed = null;
    this.holes = {};
    this.burns = [];
    this.next = 0;
    for (let round = 0; round < 2; round++) {
      for (const seat of order) (this.holes[seat] ??= []).push(this.deck[this.next++]);
    }
    return this.holes;
  }

  hole(seat) {
    return this.holes[seat] ?? null;
  }

  /** The next street: a burn card, then `count` cards */
  board(count) {
    this.burns.push(this.deck[this.next++]);
    return this.deck.slice(this.next, (this.next += count));
  }
}

/** The order cards go round: the first seat in the hand left of the button, all the way round to the button */
export function dealOrder(state) {
  const h = state.hand;
  const order = [];
  for (let k = 1; k <= state.size; k++) {
    const i = (h.button + k) % state.size;
    if (h.inHand[i]) order.push(i);
  }
  return order;
}

/**
 * The next action that needs no decision from a player: the board cards, the hands shown at an all-in, and showdown shows and mucks
 * (`muckLosers`: a hand that can't win any pot it's in is mucked when the rules allow, as online rooms do). Null when a player has to
 * act, or the hand is over.
 */
export function automaticAction(state, dealer, { muckLosers = true, alwaysShow = () => false } = {}) {
  const h = state.hand;
  if (!h || h.phase === 'done') return null;
  if (h.phase === 'board') return { type: 'board', cards: dealer.board(h.boardNeeded) };
  if (h.phase === 'reveal') {
    const seat = h.inHand.findIndex((x, i) => x && !h.folded[i] && !h.shown[i]);
    return { type: 'show', seat, cards: dealer.hole(seat) };
  }
  if (h.phase === 'showdown') {
    const seat = h.showOrder[0];
    if (muckLosers && !alwaysShow(seat) && canMuck(h, seat) && !couldWin(h, seat, dealer.hole(seat))) return { type: 'muck', seat };
    return { type: 'show', seat, cards: dealer.hole(seat) };
  }
  return null;
}

/** Whether a hand would win or tie at least one pot it's in, against the hands shown so far */
export function couldWin(h, seat, cards) {
  const mine = evaluate([...cards, ...h.board]);
  for (const pot of computePots(h)) {
    if (!pot.eligible.includes(seat)) continue;
    let best = -1;
    for (const i of pot.eligible) if (i !== seat && h.shown[i]) best = Math.max(best, evaluate([...h.shown[i], ...h.board]));
    if (mine >= best) return true;
  }
  return false;
}
