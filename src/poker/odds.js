// Equity by Monte Carlo, outs, and pot odds: for the bots, the coach's hints and the lessons.

import { evaluate, categoryOf, PAIR, TWO_PAIR, STRAIGHT, FLUSH, CATEGORIES } from './evaluate.js';
import { randomInt } from './deck.js';
import { rankOf, suitOf } from './cards.js';

/**
 * Your share of the pot against `opponents` random hands (or hands drawn with `ranges[k](a, b)` as weights 0-1), over `trials` random
 * deals of the unseen cards. `dead`: cards known to be out of play (folded hands shown in a lesson). Returns { equity, win, tie }.
 */
export function equity({ hole, board = [], opponents = 1, trials = 2000, rng, dead = [], ranges = null }) {
  const seen = new Uint8Array(52);
  for (const c of hole) seen[c] = 1;
  for (const c of board) seen[c] = 1;
  for (const c of dead) seen[c] = 1;
  const deck = [];
  for (let c = 0; c < 52; c++) if (!seen[c]) deck.push(c);
  const n = deck.length;
  const need = 5 - board.length;
  const mine = new Array(7);
  const theirs = new Array(7);
  mine[0] = hole[0]; mine[1] = hole[1];
  for (let i = 0; i < board.length; i++) { mine[2 + i] = board[i]; theirs[2 + i] = board[i]; }
  const work = deck.slice();
  let share = 0, wins = 0, ties = 0;
  for (let t = 0; t < trials; t++) {
    // A partial Fisher-Yates: the front of `work` is this deal's cards
    let used = 0;
    const draw = () => {
      const j = used + randomInt(rng, n - used);
      const c = work[j]; work[j] = work[used]; work[used] = c;
      used++;
      return c;
    };
    for (let i = 0; i < need; i++) { const c = draw(); mine[2 + board.length + i] = c; theirs[2 + board.length + i] = c; }
    const myScore = evaluate(mine, 7);
    let best = -1, tied = 0, beaten = false;
    for (let k = 0; k < opponents; k++) {
      let a, b;
      const weight = ranges?.[k];
      for (let tries = 0; ; tries++) {
        a = draw(); b = draw();
        if (!weight || tries >= 12 || (rng() / 4294967296) < weight(a, b)) break;
        // Put them back and draw again
        used -= 2;
      }
      theirs[0] = a; theirs[1] = b;
      const s = evaluate(theirs, 7);
      if (s > myScore) { beaten = true; break; }
      if (s === myScore) tied++;
      if (s > best) best = s;
    }
    if (!beaten) {
      if (tied === 0) { share += 1; wins++; } else { share += 1 / (tied + 1); ties++; }
    }
  }
  return { equity: share / trials, win: wins / trials, tie: ties / trials };
}

/** The share of the final pot a call must win to pay: call / (pot after calling) */
export const potOdds = (toCall, pot) => (toCall <= 0 ? 0 : toCall / (pot + toCall));

/** The chance of hitting one of `outs` with `cards` (1 or 2) to come, `unseen` cards left (47 on the flop, 46 on the turn) */
export function hitChance(outs, cards, unseen) {
  if (cards <= 1) return outs / unseen;
  return 1 - ((unseen - outs) / unseen) * ((unseen - 1 - outs) / (unseen - 1));
}

/** The rule of 2 and 4: outs × 4 with two cards to come (less a bit past 8 outs), × 2 with one. A percentage. */
export function ruleOf2And4(outs, cards) {
  if (cards <= 1) return outs * 2;
  return outs > 8 ? outs * 4 - (outs - 8) : outs * 4;
}

/**
 * The cards that would improve your hand to something worth drawing to: a straight or better, two pair or better made with your own
 * cards, or a pair above every board card. Each out says what it makes, and whether it is tainted: it also helps a likely better hand
 * (it pairs the board under your straight or flush, or puts a third card of a suit on board under your straight).
 */
export function countOuts(hole, board, dead = []) {
  if (board.length < 3 || board.length > 4) return [];
  const seen = new Set([...hole, ...board, ...dead]);
  const now = evaluate([...hole, ...board]);
  const nowCat = categoryOf(now);
  const topBoard = Math.max(...board.map(rankOf));
  const outs = [];
  for (let c = 0; c < 52; c++) {
    if (seen.has(c)) continue;
    const after = evaluate([...hole, ...board, c]);
    const cat = categoryOf(after);
    if (cat <= nowCat) continue;
    const boardOnly = categoryOf(evaluate([...board, c]));
    if (boardOnly >= cat) continue;
    if (cat === PAIR && ((after >> 16) & 15) <= topBoard) continue;
    if (cat === TWO_PAIR && boardOnly === PAIR) continue;
    if (cat < PAIR) continue;
    const newBoard = [...board, c];
    const pairsBoard = board.some((b) => rankOf(b) === rankOf(c));
    const suitCount = newBoard.filter((b) => suitOf(b) === suitOf(c)).length;
    const tainted = (cat >= STRAIGHT && cat !== FLUSH && suitCount >= 3) || (cat >= STRAIGHT && cat <= FLUSH && pairsBoard);
    outs.push({ card: c, makes: CATEGORIES[cat], category: cat, tainted });
  }
  return outs;
}
