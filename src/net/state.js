// A room's game as the log builds it. Every page applies every op through this, in the log's order, and gets the same state: there is
// no referee. An op that doesn't hold up (the wrong player, too early, a card that doesn't open its commitment) is ignored by every page
// alike. Pure, so the tests run it in Node.
//
// Ops ({ t, … }; `pid` and `ts` come from the log entry: the sender's player id and the server's time):
//   seat { seat, name }            take an empty seat with the room's buy-in. The table screen that sits stops being the table; a hand
//                                  it's dealing goes on, and the next hand has another dealer
//   leave { seat }                 your own seat
//   bot { seat, robot }            a robot in an empty seat (up to the room's number)
//   go / stop                      deal hands, or stop after this one
//   screen                         this page is the table: it deals and takes no seat
//   dealer / dealer { off: true }  a seated player's page (or the table screen) asks to deal from now on, or stops asking
//   start { no, commits }          the sender deals hand `no`: 52 commitments, one per deck place
//   act { no, seat, move, to }     a seat's owner, or the hand's dealer for a robot
//   timeout { no, seat }           anyone, once the seat's clock has run out by the server's time
//   board { no, cards, salts }     the dealer turns the next street; every card must open its commitment
//   show { no, seat, cards, salts } the dealer or the seat's owner; must open the seat's commitments
//   muck { no, seat }              the dealer or the owner
//   void { no }                    anyone, once a hand has waited on its dealer for VOID_MS
//   rebuy { seat } / back { seat } a busted owner buys in again; a sat-out owner comes back
//   ready { no, seat }             after hand `no` ended at a showdown, the seat's owner pressed Next hand
//
// After a showdown the next hand waits until every player who is here has pressed Next hand, or READY_MS from the hand's end; a hand won
// by folds waits BETWEEN_MS (nextHandAt).
//
// A turn's clock starts at its op's server time, except that the first turn of a hand starts START_GRACE later and the first turn of a
// street STREET_GRACE later: every page is drawing the shuffle and the deal, or the street's cards, until then.

import { createTable, apply as reduce, cloneState } from '../poker/table.js';
import { dealOrder } from '../poker/dealer.js';
import { opens } from './commit.js';
import { ROBOTS } from '../bots/personalities.js';

export const OP_VERSION = '4';
export const VOID_MS = 30000;
export const BETWEEN_MS = 4500;
export const READY_MS = 20000;
export const START_GRACE = 6000;
export const STREET_GRACE = 2000;
export const DEFAULTS = { sb: 5, bb: 10, buyIn: 1000, seconds: 30, robots: 2, rebuy: true };

export function createNet(settings = {}) {
  const s = { ...DEFAULTS, ...sanitize(settings) };
  return { v: 1, settings: s, table: createTable({ sb: s.sb, bb: s.bb, size: 6 }), owners: {}, bots: {}, running: false, screen: null, dealer: null, hand: null, turnTs: 0, lastTs: 0, seq: 0 };
}

export function sanitize(x = {}) {
  const n = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
  const bb = n(x.bb, 2, 10000, DEFAULTS.bb);
  return {
    bb, sb: Math.max(1, Math.floor(bb / 2)), buyIn: n(x.buyIn, bb * 20, bb * 500, Math.max(bb * 20, DEFAULTS.buyIn)),
    seconds: n(x.seconds, 10, 120, DEFAULTS.seconds), robots: n(x.robots, 0, 5, DEFAULTS.robots), rebuy: x.rebuy !== false
  };
}

const copy = (net) => ({ ...net, table: cloneState(net.table), owners: { ...net.owners }, bots: { ...net.bots }, hand: net.hand ? { ...net.hand } : null });

/** Where each seat's two cards sit in the deck, and the board's places, for a deal order */
export function places(order) {
  const n = order.length;
  const holes = {};
  order.forEach((seat, i) => { holes[seat] = [i, n + i]; });
  const b = 2 * n;
  return { holes, board: [[b + 1, b + 2, b + 3], [b + 5], [b + 7]] };
}

export const ownerOf = (net, seat) => net.owners[seat] ?? null;
export const seatOf = (net, pid) => {
  for (const [seat, p] of Object.entries(net.owners)) if (p === pid) return Number(seat);
  return -1;
};
const live = (net) => net.table.hand && net.table.hand.phase !== 'done';

/** Whether the hand is waiting on its dealer: cards to turn, hands to show, a robot to move */
export function waitingOnDealer(net) {
  const h = net.table.hand;
  if (!live(net)) return false;
  if (h.phase === 'board' || h.phase === 'reveal' || h.phase === 'showdown') return true;
  return h.phase === 'bet' && net.bots[h.toAct] !== undefined;
}

/**
 * The seats whose owners the next hand waits for after a showdown: seated with chips, not sitting out, not yet ready, and here (when
 * `present`, a set of player ids, is given).
 */
export function waitingFor(net, present = null) {
  if (!net.hand?.done || !net.hand.showdown) return [];
  const ready = new Set(net.hand.ready ?? []);
  return Object.entries(net.owners).map(([s, pid]) => [Number(s), pid])
    .filter(([s, pid]) => { const p = net.table.seats[s]; return p && p.stack > 0 && !p.out && !ready.has(s) && (!present || present.has(pid)); })
    .map(([s]) => s);
}

/** The server time from which the next hand may be dealt */
export function nextHandAt(net, present = null) {
  if (!net.hand?.done) return net.lastTs + BETWEEN_MS;
  if (!net.hand.showdown) return net.hand.endTs + BETWEEN_MS;
  if (!waitingFor(net, present).length) return Math.max(net.hand.endTs + 1500, (net.hand.readyTs ?? 0) + 600);
  return net.hand.endTs + READY_MS;
}

/** → { net, events, error }. `entry`: { pid, ts }. The net passed in is never changed. */
export function netApply(prev, op, entry) {
  const fail = (error) => ({ net: prev, events: [], error });
  if (!op || typeof op !== 'object' || typeof op.t !== 'string') return fail('bad op');
  const { pid, ts } = entry;
  const net = copy(prev);
  let events = [];
  const run = (action) => {
    const r = reduce(net.table, action);
    if (r.error) return r.error;
    net.table = r.state;
    events = events.concat(r.events);
    return null;
  };
  const h = net.table.hand;
  const mine = (seat) => Number.isInteger(seat) && net.owners[seat] === pid;
  const isDealer = () => live(net) && net.hand?.dealerPid === pid;
  const sameHand = () => live(net) && op.no === h.no;
  let error = null;

  switch (op.t) {
    case 'seat': {
      const seat = op.seat;
      if (!Number.isInteger(seat) || seat < 0 || seat > 5) return fail('no such seat');
      if (net.table.seats[seat]) return fail('taken');
      if (seatOf(net, pid) >= 0) return fail('already seated');
      const name = String(op.name ?? 'Player').replace(/[^\p{L}\p{N} .\-_']/gu, '').slice(0, 16) || 'Player';
      error = run({ type: 'sit', seat, name, stack: net.settings.buyIn, kind: 'human', id: pid });
      if (!error) net.owners[seat] = pid;
      if (!error && net.screen === pid) net.screen = null;
      break;
    }
    case 'leave':
      if (!mine(op.seat)) return fail('not yours');
      error = run({ type: 'leave', seat: op.seat });
      if (!error && !net.table.seats[op.seat]) delete net.owners[op.seat];
      if (!error && net.dealer === pid) net.dealer = null;
      break;
    case 'bot': {
      const seat = op.seat;
      const robot = ROBOTS.find((r) => r.id === op.robot);
      if (!robot || !Number.isInteger(seat) || seat < 0 || seat > 5 || net.table.seats[seat]) return fail('can’t seat that robot');
      if (Object.keys(net.bots).length >= net.settings.robots) return fail('enough robots');
      if (Object.values(net.bots).includes(robot.id)) return fail('already here');
      error = run({ type: 'sit', seat, name: robot.name, stack: net.settings.buyIn, kind: 'bot' });
      if (!error) net.bots[seat] = robot.id;
      break;
    }
    case 'go':
      if (seatOf(net, pid) < 0 && net.screen !== pid) return fail('only players start the game');
      net.running = true;
      break;
    case 'stop':
      if (seatOf(net, pid) < 0 && net.screen !== pid) return fail('only players stop the game');
      net.running = false;
      break;
    case 'screen':
      if (seatOf(net, pid) >= 0) return fail('leave your seat first');
      net.screen = pid;
      break;
    case 'dealer':
      if (op.off) {
        if (net.dealer !== pid) return fail('not dealing');
        net.dealer = null;
      } else {
        if (seatOf(net, pid) < 0 && net.screen !== pid) return fail('only players and the table deal');
        if (net.dealer === pid) return fail('already dealing');
        net.dealer = pid;
      }
      break;
    case 'start': {
      if (!net.running || live(net)) return fail('not now');
      if (op.no !== net.table.handNo + 1) return fail('wrong hand');
      if (!Array.isArray(op.commits) || op.commits.length !== 52 || !op.commits.every((c) => typeof c === 'string' && /^[0-9a-f]{32}$/.test(c))) return fail('bad commitments');
      error = run({ type: 'start' });
      if (!error) net.hand = { no: op.no, dealerPid: pid, commits: op.commits.slice(), order: dealOrder(net.table), boardStep: 0 };
      break;
    }
    case 'act': {
      if (!sameHand()) return fail('not this hand');
      const seat = op.seat;
      const allowed = mine(seat) || (net.bots[seat] !== undefined && isDealer());
      if (!allowed) return fail('not your seat');
      if (!['fold', 'check', 'call', 'bet', 'raise', 'allin'].includes(op.move)) return fail('bad move');
      error = run({ type: 'act', seat, move: op.move, to: Number.isFinite(op.to) ? op.to : undefined });
      break;
    }
    case 'timeout': {
      if (!sameHand() || h.phase !== 'bet' || h.toAct !== op.seat) return fail('not their turn');
      if (net.bots[op.seat] !== undefined) return fail('robots don’t time out');
      if (ts < net.turnTs + net.settings.seconds * 1000) return fail('too early');
      error = run({ type: 'timeout', seat: op.seat });
      break;
    }
    case 'board': {
      if (!sameHand() || !isDealer() || h.phase !== 'board') return fail('not now');
      const want = places(net.hand.order).board[h.board.length === 0 ? 0 : h.board.length - 2];
      if (!Array.isArray(op.cards) || !Array.isArray(op.salts) || op.cards.length !== want.length) return fail('wrong cards');
      if (!want.every((pos, k) => opens(net.hand.commits, pos, op.cards[k], op.salts[k]))) return fail('the cards don’t match the deal');
      error = run({ type: 'board', cards: op.cards.slice() });
      break;
    }
    case 'show': {
      if (!sameHand() || !(isDealer() || mine(op.seat))) return fail('not yours to show');
      const want = places(net.hand.order).holes[op.seat];
      if (!want || !Array.isArray(op.cards) || !Array.isArray(op.salts) || op.cards.length !== 2) return fail('wrong cards');
      if (!want.every((pos, k) => opens(net.hand.commits, pos, op.cards[k], op.salts[k]))) return fail('the cards don’t match the deal');
      error = run({ type: 'show', seat: op.seat, cards: op.cards.slice() });
      break;
    }
    case 'muck':
      if (!sameHand() || !(isDealer() || mine(op.seat))) return fail('not yours');
      error = run({ type: 'muck', seat: op.seat });
      break;
    case 'void':
      if (!sameHand() || !waitingOnDealer(net)) return fail('not waiting on the dealer');
      if (ts < net.lastTs + VOID_MS) return fail('too early');
      error = run({ type: 'void' });
      break;
    case 'rebuy': {
      if (!mine(op.seat) || !net.settings.rebuy) return fail('no rebuy');
      const p = net.table.seats[op.seat];
      if (!p || p.stack > 0 || (live(net) && h.inHand[op.seat])) return fail('not now');
      error = run({ type: 'rebuy', seat: op.seat, amount: net.settings.buyIn }) ?? run({ type: 'sitIn', seat: op.seat });
      break;
    }
    case 'back':
      if (!mine(op.seat)) return fail('not yours');
      error = run({ type: 'sitIn', seat: op.seat });
      break;
    case 'ready':
      if (!mine(op.seat)) return fail('not yours');
      if (!net.hand || live(net) || op.no !== net.hand.no) return fail('not now');
      if (net.hand.ready?.includes(op.seat)) return fail('already ready');
      net.hand = { ...net.hand, ready: [...(net.hand.ready ?? []), op.seat], readyTs: ts };
      break;
    default:
      return fail('unknown op');
  }
  if (error) return fail(error);
  // Seats freed when a hand ended lose their owners and robots
  for (const seat of Object.keys(net.owners)) if (!net.table.seats[seat]) delete net.owners[seat];
  for (const seat of Object.keys(net.bots)) if (!net.table.seats[seat]) delete net.bots[seat];
  if (net.table.hand?.phase === 'done' && net.hand && !net.hand.done) net.hand = { ...net.hand, done: true, endTs: ts, showdown: !!net.table.hand.result && !net.table.hand.result.byFolds && !net.table.hand.voided };
  net.turnTs = ts + (op.t === 'start' ? START_GRACE : op.t === 'board' ? STREET_GRACE : 0);
  net.lastTs = ts;
  net.seq++;
  return { net, events, error: null };
}
