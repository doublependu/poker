// What a bot (or the coach, or a play script) may know: the public table and its own two cards. A bot never gets the table state
// itself, so it can't cheat by accident.

import { legalMoves, potTotal, contenders } from '../poker/table.js';

export function viewFor(state, seat, hole) {
  const h = state.hand;
  const legal = legalMoves(state, seat);
  const others = contenders(h).filter((i) => i !== seat);
  // Position: the share of players still in who act before this seat after the flop (1 = the button, acting last)
  const order = [];
  for (let k = 1; k <= state.size; k++) { const i = (h.button + k) % state.size; if (h.inHand[i] && !h.folded[i]) order.push(i); }
  const position = order.length > 1 ? order.indexOf(seat) / (order.length - 1) : 1;
  // What each opponent has done before the flop: 'raise', 'call' or 'none', for narrowing their range
  const preflop = {};
  for (const a of h.actions) {
    if (a.street !== 0 || a.seat === seat) continue;
    if (a.move === 'raise' || a.move === 'bet') preflop[a.seat] = 'raise';
    else if (a.move === 'call' && preflop[a.seat] !== 'raise') preflop[a.seat] = 'call';
  }
  const raises = h.actions.filter((a) => a.street === h.street && (a.move === 'raise' || a.move === 'bet')).length;
  const iAmAggressor = h.aggressor === seat;
  const limpers = h.street === 0 ? h.actions.filter((a) => a.street === 0 && a.move === 'call').length : 0;
  return {
    seat, hole: hole.slice(), board: h.board.slice(), street: h.street, pot: potTotal(state), toCall: legal.toCall, legal,
    stack: state.seats[seat].stack, bet: h.bets[seat], bb: h.bb, sb: h.sb, currentBet: h.currentBet,
    opponents: others.length, activeOpponents: others.filter((i) => !h.allIn[i]).length,
    opponentRanges: others.map((i) => preflop[i] ?? 'none'),
    position, raises, limpers, iAmAggressor,
    checkedThisStreet: h.actions.some((a) => a.street === h.street && a.seat === seat && a.move === 'check'),
    effectiveStack: Math.min(state.seats[seat].stack + h.bets[seat], Math.max(0, ...others.map((i) => state.seats[i].stack + h.bets[i])))
  };
}
