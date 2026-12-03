// Each hand as a small record, for the "Last hands" drawer and the play scripts' logs. Built from the reducer's events.

import { cardName } from './cards.js';
import { STREETS } from './table.js';

export const KEEP = 50;

export function startRecord(state, holes = {}) {
  const h = state.hand;
  return {
    no: h.no, at: Date.now(), blinds: [h.sb, h.bb], button: h.button,
    players: state.seats.map((p, i) => (p && h.inHand[i] ? { seat: i, name: p.name, stack: h.start[i], hole: holes[i] ? holes[i].map(cardName) : null } : null)).filter(Boolean),
    actions: [], board: [], result: null
  };
}

export function noteEvents(record, events, state) {
  if (!record) return;
  for (const e of events) {
    if (e.type === 'blind') record.actions.push([0, e.seat, e.blind, e.amount]);
    else if (e.type === 'act') record.actions.push([e.street, e.seat, e.move, e.move === 'bet' || e.move === 'raise' ? e.bet : e.amount]);
    else if (e.type === 'street') record.board = e.board.map(cardName);
    else if (e.type === 'show') {
      const p = record.players.find((q) => q.seat === e.seat);
      if (p) p.shown = e.cards.map(cardName);
    } else if (e.type === 'win') {
      record.result = { won: Object.fromEntries(e.won.map((w, i) => [i, w]).filter(([, w]) => w > 0)), byFolds: !!e.byFolds };
    } else if (e.type === 'void') record.result = { voided: true };
  }
  if (state?.hand && record.result) {
    for (const p of record.players) p.end = state.seats[p.seat]?.stack ?? 0;
  }
}

/** A line of text per action, for the drawer */
export function describeRecord(record) {
  const name = (seat) => record.players.find((p) => p.seat === seat)?.name ?? `Seat ${seat + 1}`;
  const lines = [];
  let street = -1;
  for (const [s, seat, move, amount] of record.actions) {
    if (s !== street) { street = s; if (s > 0) lines.push(`— ${STREETS[s]}: ${record.board.slice(0, s + 2).join(' ')}`); }
    if (move === 'sb' || move === 'bb') lines.push(`${name(seat)} posts ${move === 'sb' ? 'the small' : 'the big'} blind ${amount}`);
    else if (move === 'fold' || move === 'check') lines.push(`${name(seat)} ${move}s`);
    else if (move === 'call') lines.push(`${name(seat)} calls ${amount}`);
    else lines.push(`${name(seat)} ${move === 'bet' ? 'bets' : 'raises to'} ${amount}`);
  }
  for (const p of record.players) if (p.shown) lines.push(`${p.name} shows ${p.shown.join(' ')}`);
  if (record.result?.won) for (const [seat, w] of Object.entries(record.result.won)) lines.push(`${name(Number(seat))} wins ${w}`);
  if (record.result?.voided) lines.push('Hand cancelled: every bet returned');
  return lines;
}
