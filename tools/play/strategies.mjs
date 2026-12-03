// How the play scripts' people play. Each sees only what a player sees: its two cards, the board, the pot, what it costs to call and
// what's legal ({ hole, board, legal, pot, toCall, bb, opponents, street }), and returns { move, to? }. The same functions drive the
// browser (run.mjs) and the quick headless balance runs (balance.mjs).
import { preflopEquity } from '../../src/bots/decide.js';
import { evaluate, categoryOf, PAIR, TWO_PAIR, STRAIGHT } from '../../src/poker/evaluate.js';
import { countOuts } from '../../src/poker/odds.js';
import { rankOf } from '../../src/poker/cards.js';

const rand = (rng) => (rng ? rng() / 4294967296 : Math.random());
const potBet = (s, f) => {
  const { legal } = s;
  const to = legal.bet ? Math.round(s.pot * f) : legal.currentBet + Math.round((s.pot + s.toCall) * f);
  return Math.min(legal.maxTo, Math.max(legal.minTo, to));
};
const betOrRaise = (s, f) => (s.legal.canRaise ? { move: s.legal.bet ? 'bet' : 'raise', to: potBet(s, f) } : passive(s));
const passive = (s) => (s.legal.check ? { move: 'check' } : { move: 'call' });
const giveUp = (s) => (s.legal.check ? { move: 'check' } : { move: 'fold' });

/** How the hand stands: what it makes with your cards, top pair or better, draws */
export function read(s) {
  const n = Math.max(1, s.opponents ?? 1);
  if (!s.board.length) return { pre: preflopEquity(s.hole[0], s.hole[1], n) * (n + 1) };
  const all = [...s.hole, ...s.board];
  const cat = categoryOf(evaluate(all));
  const boardCat = s.board.length >= 2 ? categoryOf(evaluate(s.board)) : 0;
  const mine = cat > boardCat;
  const top = Math.max(...s.board.map(rankOf));
  const topPair = cat === PAIR && mine && s.hole.some((c) => rankOf(c) === top || rankOf(c) > top && s.hole.every((d) => rankOf(d) === rankOf(c)));
  const outs = s.board.length < 5 ? countOuts(s.hole, s.board).filter((o) => o.category >= STRAIGHT && !o.tainted).length : 0;
  return { cat, mine, topPair, strong: mine && cat >= TWO_PAIR, pair: mine && cat >= PAIR, outs };
}

export const STRATEGIES = {
  /** Tight and solid: good starting hands, bets made hands, calls with top pair and good draws */
  abc(s, rng) {
    const r = read(s);
    if (s.street === 0) {
      if (r.pre >= 1.45) return betOrRaise(s, 0.9);
      if (r.pre >= 1.18 && s.toCall <= 4 * s.bb) return passive(s);
      return giveUp(s);
    }
    if (r.strong) return betOrRaise(s, 0.66);
    if (r.topPair) return s.toCall === 0 ? betOrRaise(s, 0.5) : s.toCall <= s.pot * 0.75 ? { move: 'call' } : { move: 'fold' };
    if (r.outs >= 8 && s.toCall <= s.pot * 0.4) return passive(s);
    void rng;
    return giveUp(s);
  },
  /** A beginner: plays too many hands, calls too much, rarely raises */
  novice(s, rng) {
    const r = read(s);
    if (s.street === 0) {
      if (r.pre >= 1.6 && rand(rng) < 0.3) return betOrRaise(s, 0.6);
      if (s.toCall <= 10 * s.bb && (r.pre >= 0.85 || rand(rng) < 0.5)) return passive(s);
      return giveUp(s);
    }
    if (r.strong && rand(rng) < 0.5) return betOrRaise(s, 0.5);
    if (r.pair || r.outs >= 4) return s.toCall <= s.pot ? passive(s) : giveUp(s);
    return s.toCall <= s.pot * 0.5 && rand(rng) < 0.3 ? passive(s) : giveUp(s);
  },
  /** Bets and raises a lot */
  aggro(s, rng) {
    const r = read(s);
    if (s.street === 0) {
      if (r.pre >= 1.1 || rand(rng) < 0.15) return betOrRaise(s, 1);
      return s.toCall <= 3 * s.bb ? passive(s) : giveUp(s);
    }
    if (r.pair || r.outs >= 8 || rand(rng) < 0.35) return betOrRaise(s, 0.75);
    return giveUp(s);
  },
  /** Random legal clicks, to shake out the interface */
  clicker(s, rng) {
    const x = rand(rng);
    if (x < 0.15) return { move: 'fold' };
    if (x < 0.65) return passive(s);
    if (s.legal.canRaise) return { move: s.legal.bet ? 'bet' : 'raise', to: Math.round(s.legal.minTo + (s.legal.maxTo - s.legal.minTo) * rand(rng) ** 3) };
    return passive(s);
  }
};
