// Bots playing a table with no screen: for the sims, the tests and the play scripts' quick checks. The game's own controller does the
// same with animation and a human seat.

import { createTable, apply, chipsInPlay } from '../poker/table.js';
import { LocalDealer, automaticAction, dealOrder } from '../poker/dealer.js';
import { viewFor } from './view.js';
import { decide, estimate } from './decide.js';

export function runTable({ players, hands, rng, sb = 5, bb = 10, stack = 1000, rebuy = true, reset = false, onHand = null }) {
  let state = createTable({ sb, bb, size: players.length });
  players.forEach((p, seat) => { state = must(apply(state, { type: 'sit', seat, name: p.persona?.name ?? p.name ?? `P${seat}`, stack, kind: 'bot' })); });
  const dealer = new LocalDealer(rng);
  const stats = players.map(() => ({ hands: 0, vpip: 0, pfr: 0, aggr: 0, calls: 0, net: 0, rebuys: 0, showdowns: 0, wonShowdown: 0, folds: 0, invalid: 0 }));
  const tilt = players.map(() => 0);
  let total = chipsInPlay(state);
  for (let n = 0; n < hands; n++) {
    // Every seat back to the same stack each hand, so a winner's growing stack doesn't swamp the measure (balance runs)
    if (reset) {
      state = { ...state, seats: state.seats.map((p) => p && { ...p, stack, out: false }) };
      total = chipsInPlay(state);
    } else if (rebuy) {
      state.seats.forEach((p, seat) => {
        if (p && p.stack < bb) {
          state = must(apply(state, { type: 'rebuy', seat, amount: stack - p.stack }));
          state = must(apply(state, { type: 'sitIn', seat }));
          stats[seat].rebuys++;
          total = chipsInPlay(state);
        }
      });
    }
    const before = state.seats.map((p) => p?.stack ?? 0);
    const started = apply(state, { type: 'start' });
    if (started.error) break;
    state = started.state;
    dealer.newHand(dealOrder(state));
    const vp = new Set(), pr = new Set();
    for (let guard = 0; state.hand.phase !== 'done'; guard++) {
      if (guard > 400) throw new Error(`Hand ${state.hand.no} stuck`);
      const auto = automaticAction(state, dealer);
      if (auto) { state = must(apply(state, auto)); continue; }
      const seat = state.hand.toAct;
      const view = viewFor(state, seat, dealer.hole(seat));
      const p = players[seat];
      // A player may be a strategy instead of a robot (the play scripts' people, in balance runs)
      const d = p.strategy ? p.strategy(view, rng) : decide(view, p.persona, p.level, rng, estimate(view, p.level, rng), { tilt: tilt[seat] });
      const r = apply(state, { type: 'act', seat, move: d.move, to: d.to });
      if (r.error) { stats[seat].invalid++; state = must(apply(state, { type: 'act', seat, move: view.legal.check ? 'check' : 'fold' })); continue; }
      if (view.street === 0 && (d.move === 'call' || d.move === 'raise' || d.move === 'bet')) vp.add(seat);
      if (view.street === 0 && (d.move === 'raise' || d.move === 'bet')) pr.add(seat);
      if (view.street > 0 && (d.move === 'raise' || d.move === 'bet')) stats[seat].aggr++;
      if (view.street > 0 && d.move === 'call') stats[seat].calls++;
      state = r.state;
    }
    const h = state.hand;
    for (let i = 0; i < players.length; i++) {
      if (!h.inHand[i]) continue;
      const s = stats[i];
      s.hands++;
      if (vp.has(i)) s.vpip++;
      if (pr.has(i)) s.pfr++;
      const delta = (state.seats[i]?.stack ?? 0) - before[i];
      s.net += delta;
      if (h.shown[i] && !h.result.byFolds) { s.showdowns++; if (h.result.won[i] > 0) s.wonShowdown++; }
      tilt[i] *= 0.8;
      if (delta < -30 * bb && h.shown[i]) tilt[i] = 1;
    }
    if (chipsInPlay(state) !== total) throw new Error(`Chips changed in hand ${h.no}: ${chipsInPlay(state)} vs ${total}`);
    onHand?.(state, n);
  }
  return { stats, state };
}

function must(r) {
  if (r.error) throw new Error(r.error);
  return r.state;
}
