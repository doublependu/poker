// A robot's decision, from what it can see (view.js), its personality and the difficulty. Before the flop it looks its hand up in the
// baked table; after, it estimates its equity by Monte Carlo against ranges narrowed by what each opponent did, then weighs that
// against the price, coloured by its personality.

import PREFLOP from './preflop.json' with { type: 'json' };
import { equity, countOuts } from '../poker/odds.js';
import { startingIndex } from '../poker/cards.js';
import { DIFFICULTIES } from './personalities.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const uniform = (rng) => rng() / 4294967296;
function gauss(rng) {
  const u = Math.max(1e-9, uniform(rng)), v = uniform(rng);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Preflop equity from the table: against n random hands (n capped at 5) */
export function preflopEquity(a, b, n) {
  return PREFLOP.eq[startingIndex(a, b)][clamp(n, 1, 5) - 1] / 1000;
}

// A range as weights: raisers hold stronger hands, callers somewhat stronger, the rest anything
const RANGE_POWER = { raise: 4, call: 1.6, none: 0 };
function rangeWeight(kind) {
  const power = RANGE_POWER[kind] ?? 0;
  if (!power) return null;
  return (a, b) => {
    const e = PREFLOP.eq[startingIndex(a, b)][0] / 1000; // 0.3-0.85
    return clamp(((e - 0.3) / 0.55) ** power * 1.6 + 0.03, 0, 1);
  };
}

/**
 * The numbers a decision needs: equity, and outs after the flop. Runs in the bots' worker in the browser, directly in Node.
 * { hole, board, opponents, opponentRanges, street }
 */
export function estimate(view, level, rng) {
  const d = DIFFICULTIES[level] ?? DIFFICULTIES.normal;
  const n = Math.max(1, view.opponents);
  if (view.street === 0) return { equity: preflopEquity(view.hole[0], view.hole[1], n), outs: 0 };
  // More than four opponents' ranges add little and cost time
  const kinds = d.ranges ? view.opponentRanges.slice(0, 4) : [];
  const ranges = kinds.length ? kinds.map(rangeWeight) : null;
  const eq = equity({ hole: view.hole, board: view.board, opponents: Math.min(n, 4), trials: d.trials, rng, ranges }).equity;
  const outs = view.street < 3 ? countOuts(view.hole, view.board).filter((o) => o.category >= 4).length : 0;
  return { equity: eq, outs };
}

/** Rounds a bet to the small blind, and inside what's legal; a bet that leaves little behind becomes all-in */
function sized(view, to) {
  const unit = Math.max(1, view.sb);
  let amount = Math.round(to / unit) * unit;
  amount = clamp(amount, view.legal.minTo, view.legal.maxTo);
  if (view.legal.maxTo - amount < view.pot * 0.25 || amount > view.legal.maxTo * 0.7) amount = view.legal.maxTo;
  return amount;
}

/**
 * → { move, to?, think } where think is seconds of "thinking" to show (scaled later by the animation speed). `state.tilt` (0-1) is kept
 * by the caller: a bad beat raises it, and it fades over a few hands.
 */
export function decide(view, persona, level, rng, est, { tilt = 0 } = {}) {
  const d = DIFFICULTIES[level] ?? DIFFICULTIES.normal;
  const { legal } = view;
  const n = Math.max(1, view.opponents);
  const fair = 1 / (n + 1);
  const eq = clamp(est.equity + gauss(rng) * d.noise, 0, 1);
  const strength = eq / fair;
  const tilted = tilt * persona.tilt;
  const loose = clamp(1 - persona.tight + tilted * 0.35 + d.loosen, 0, 1);
  const aggr = clamp(persona.aggression + tilted * 0.3, 0, 1);
  const pos = d.position ? view.position - 0.5 : 0;
  const pot = view.pot;
  const toCall = view.toCall;
  const odds = toCall > 0 ? toCall / (pot + toCall) : 0;
  const r = () => uniform(rng);
  const sizeNoise = () => 1 + (r() * 2 - 1) * d.sizingNoise;
  let think = 0.6;
  const closeness = (x, line) => 1 - Math.min(1, Math.abs(x - line) * 6);

  const check = () => ({ move: legal.check ? 'check' : 'fold' });
  const call = () => (legal.check ? { move: 'check' } : { move: 'call' });
  const fold = () => (legal.check ? { move: 'check' } : { move: 'fold' });
  const raiseTo = (to) => {
    if (!legal.canRaise) return call();
    return { move: legal.bet ? 'bet' : 'raise', to: sized(view, to) };
  };

  let decision;
  if (view.street === 0) {
    const raised = view.currentBet > view.bb;
    const openLine = 1.5 - loose * 0.62 - pos * 0.3;
    if (!raised) {
      if (strength >= openLine) {
        const raiseIt = r() < 0.3 + aggr * 0.7 || strength > 1.9;
        decision = raiseIt ? raiseTo(view.bb * (2.5 + view.limpers) * sizeNoise() + view.bet * 0) : call();
      } else if (toCall === 0) decision = check();
      else if (strength >= openLine - 0.22 * loose && toCall <= view.bb) decision = call();
      else decision = fold();
      think += closeness(strength, openLine) * 1.6;
    } else {
      // Each raise in front means a stronger range to beat
      const faced = strength * 0.86 ** view.raises;
      const threeBetLine = 1.85 - aggr * 0.35 - pos * 0.1;
      const callLine = 1.25 - loose * 0.4 - persona.sticky * 0.15;
      const priceOk = eq >= odds * (0.8 - persona.sticky * 0.25);
      if (faced >= threeBetLine && r() < 0.35 + aggr * 0.65) decision = raiseTo(view.currentBet * (3 + (r() < 0.3 ? 0.5 : 0)) * sizeNoise());
      else if (faced >= callLine && priceOk) decision = call();
      else if (toCall <= view.bb && strength >= callLine - 0.3) decision = call();
      else if (persona.bluff > 0.4 && r() < persona.bluff * 0.08 && legal.canRaise) decision = raiseTo(view.currentBet * 3);
      else decision = fold();
      think += closeness(faced, callLine) * 2;
    }
  } else {
    const valueLine = fair * (1.45 - aggr * 0.25) + (n === 1 ? 0.06 : 0);
    const draw = d.semiBluff && est.outs >= 8 && view.street < 3;
    const wetBluffs = persona.bluff * (n === 1 ? 1 : 0.35) * (view.iAmAggressor ? 1.4 : 1) * (d.bluffs ?? 1);
    // Heads-up and checked to (or first in after raising before the flop): a stab takes the pot from a player who missed
    const stab = n === 1 && view.street < 3 && (view.iAmAggressor || pos > 0) ? (d.stab ?? 0) * (0.5 + aggr) * (view.iAmAggressor ? 1.5 : 1) : 0;
    if (toCall === 0) {
      if (eq >= valueLine) {
        const trap = eq > 0.82 && r() < persona.slowplay && view.street < 3;
        const checkRaise = d.checkRaise && !trap && pos < 0 && eq > 0.7 && r() < 0.25;
        const potControl = d.potControl && eq < valueLine + 0.12 && view.street >= 2 && pos > 0 && r() < 0.5;
        if (trap || checkRaise || potControl) decision = check();
        else if (r() < 0.55 + aggr * 0.45) decision = raiseTo(pot * persona.sizing * sizeNoise());
        else decision = check();
      } else if (draw && r() < 0.4 + aggr * 0.5) decision = raiseTo(pot * 0.6 * sizeNoise());
      else if (r() < stab) decision = raiseTo(pot * (0.45 + r() * 0.2) * sizeNoise());
      else if (r() < wetBluffs * (view.street === 3 ? 0.6 : 0.45)) decision = raiseTo(pot * (0.5 + r() * 0.3) * sizeNoise());
      else decision = check();
      think += closeness(eq, valueLine) * 1.2;
    } else {
      const raiseLine = Math.max(0.66, fair * 2.1) - aggr * 0.08;
      const margin = 0.04 - persona.sticky * 0.17;
      const drawPrice = draw && est.outs * (view.street === 1 ? 0.04 : 0.02) * 1.3 >= odds;
      // A bet says something: the bigger it is, and the more raises there are, the stronger the bettor's range. Equity against random
      // hands is bent down by the difficulty's respect for bets (on Hard a read; on Easy, too much of it, so Easy gives up to pressure);
      // a sticky player listens less.
      const size = Math.min(1.5, toCall / Math.max(view.bb, pot - toCall));
      const read = (d.respect ?? 0) * (0.8 + size) * (1 + 0.5 * Math.max(0, view.raises - 1)) * (1 - persona.sticky * 0.6);
      const eqRead = eq ** (1 + read);
      if (eqRead >= raiseLine && r() < 0.35 + aggr * 0.6) decision = raiseTo((view.currentBet * 2.6 + (pot - view.currentBet) * 0.4) * sizeNoise());
      else if (eqRead >= odds + margin) decision = call();
      else if (drawPrice) decision = call();
      else if (persona.bluff > 0.3 && r() < persona.bluff * 0.06 && legal.canRaise && view.raises < 2) decision = raiseTo(view.currentBet * 3);
      else decision = fold();
      think += closeness(eqRead, odds + margin) * 2.2 + (view.street === 3 ? 0.4 : 0);
    }
  }
  // Junk is folded fast; big decisions take longer
  if (decision.move === 'fold' && strength < 0.75) think = 0.5 + r() * 0.3;
  const big = (decision.to ?? 0) + toCall > view.stack * 0.4;
  if (big) think += 0.6;
  decision.think = clamp(think + r() * 0.4, 0.5, 3);
  decision.equity = eq;
  return decision;
}
