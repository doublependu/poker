// No-Limit Hold'em as a pure reducer: apply(state, action) → { state, events, error }. The same code runs offline, in lessons (with a
// stacked deck), in multiplayer (each op from the room's log) and in the headless sims. It never shuffles and never needs to know hole
// cards until they are shown: whoever deals hands it board cards and shown hands. All chip arithmetic is in integers.
//
// Actions:
//   { type: 'sit', seat, name, stack, kind?, id? }       take an empty seat; plays from the next hand
//   { type: 'leave', seat }                               folds any live hand and frees the seat when the hand ends
//   { type: 'sitOut', seat } / { type: 'sitIn', seat }    skip hands / come back
//   { type: 'rebuy', seat, amount }                       adds chips, between hands or while not in the hand
//   { type: 'blinds', sb, bb }                            new blinds from the next hand (sit & go levels)
//   { type: 'start' }                                     moves the button, posts the blinds, opens the betting
//   { type: 'act', seat, move, to? }                      move: fold | check | call | bet | raise | allin; `to`: the bet's total
//   { type: 'timeout', seat }                             checks if free, else folds; at showdown mucks. Two in a row sit out.
//   { type: 'board', cards }                              the next street's cards (3, 1, 1)
//   { type: 'show', seat, cards }                         a hand turned face up: at showdown in order, at an all-in in any order
//   { type: 'muck', seat }                                gives up a showdown, only once each pot it is in has a shown hand
//   { type: 'void' }                                      cancels the hand: every chip goes back to where it was at the start
//
// Phases of a hand: bet → board → bet … → showdown → done, with 'reveal' (everybody shows) before the board runs out when no more
// betting is possible.

import { evaluate } from './evaluate.js';
import { isCard } from './cards.js';

export const STREETS = ['preflop', 'flop', 'turn', 'river'];
const BOARD_SIZES = [3, 1, 1];

export function createTable({ sb = 5, bb = 10, size = 6 } = {}) {
  return { sb, bb, size, seats: new Array(size).fill(null), button: -1, handNo: 0, hand: null };
}

function cloneHand(h) {
  if (!h) return null;
  return {
    ...h,
    inHand: h.inHand.slice(), start: h.start.slice(), bets: h.bets.slice(), committed: h.committed.slice(), folded: h.folded.slice(),
    allIn: h.allIn.slice(), needs: h.needs.slice(), lastLevel: h.lastLevel.slice(), board: h.board.slice(),
    shown: h.shown.map((s) => (s ? s.slice() : null)), mucked: h.mucked.slice(), showOrder: h.showOrder.slice(),
    actions: h.actions.slice(), result: h.result
  };
}

export function cloneState(s) {
  return { ...s, seats: s.seats.map((p) => (p ? { ...p } : null)), hand: cloneHand(s.hand) };
}

const ok = (state, events) => ({ state, events, error: null });
const refuse = (state, error) => ({ state, events: [], error });

export function apply(previous, action) {
  if (!action || typeof action !== 'object') return refuse(previous, 'No action');
  const state = cloneState(previous);
  const events = [];
  let error = null;
  try {
    error = HANDLERS[action.type]?.(state, action, events) ?? (HANDLERS[action.type] ? null : `Unknown action: ${action.type}`);
  } catch (e) {
    error = `Bad action: ${e.message}`;
  }
  return error ? refuse(previous, error) : ok(state, events);
}

const validSeat = (state, seat) => Number.isInteger(seat) && seat >= 0 && seat < state.size;
const live = (h) => h && h.phase !== 'done';
const chips = (n) => Number.isInteger(n) && n >= 0 && n <= 1e12;

const HANDLERS = {
  sit(state, { seat, name, stack, kind = 'human', id = null }) {
    if (!validSeat(state, seat)) return 'No such seat';
    if (state.seats[seat]) return 'Seat taken';
    if (!chips(stack) || stack <= 0) return 'Bad stack';
    state.seats[seat] = { name: String(name ?? `Seat ${seat + 1}`).slice(0, 24), stack, kind, id, out: false, timeouts: 0, leaving: false };
    return null;
  },

  leave(state, { seat }, events) {
    if (!validSeat(state, seat) || !state.seats[seat]) return 'Nobody there';
    const h = state.hand;
    if (live(h) && h.inHand[seat] && !h.folded[seat]) {
      state.seats[seat].leaving = true;
      foldOutOfTurn(state, seat, events);
    } else if (live(h) && h.inHand[seat]) {
      state.seats[seat].leaving = true;
    } else {
      state.seats[seat] = null;
    }
    events.push({ type: 'leave', seat });
    return null;
  },

  sitOut(state, { seat }, events) {
    if (!validSeat(state, seat) || !state.seats[seat]) return 'Nobody there';
    state.seats[seat].out = true;
    events.push({ type: 'sitOut', seat });
    return null;
  },

  sitIn(state, { seat }, events) {
    const p = validSeat(state, seat) && state.seats[seat];
    if (!p) return 'Nobody there';
    if (p.stack <= 0) return 'No chips';
    p.out = false;
    p.timeouts = 0;
    events.push({ type: 'sitIn', seat });
    return null;
  },

  rebuy(state, { seat, amount }, events) {
    const p = validSeat(state, seat) && state.seats[seat];
    if (!p) return 'Nobody there';
    if (!chips(amount) || amount <= 0) return 'Bad amount';
    if (live(state.hand) && state.hand.inHand[seat]) return 'Wait for the hand to end';
    p.stack += amount;
    events.push({ type: 'rebuy', seat, amount });
    return null;
  },

  blinds(state, { sb, bb }) {
    if (!chips(sb) || !chips(bb) || sb <= 0 || bb < sb) return 'Bad blinds';
    state.sb = sb;
    state.bb = bb;
    return null;
  },

  start(state, action, events) {
    if (live(state.hand)) return 'A hand is running';
    const eligible = (i) => { const p = state.seats[i]; return p && !p.out && !p.leaving && p.stack > 0; };
    const players = [];
    for (let i = 0; i < state.size; i++) if (eligible(i)) players.push(i);
    if (players.length < 2) return 'Need two players';
    const after = (from) => { for (let k = 1; k <= state.size; k++) { const i = (from + k) % state.size; if (eligible(i)) return i; } return -1; };
    const button = after(state.button < 0 ? state.size - 1 : state.button);
    const headsUp = players.length === 2;
    const sbSeat = headsUp ? button : after(button);
    const bbSeat = after(sbSeat);
    const n = state.size;
    const h = {
      no: state.handNo + 1, button, sbSeat, bbSeat, sb: state.sb, bb: state.bb,
      inHand: new Array(n).fill(false), start: state.seats.map((p) => (p ? p.stack : 0)),
      bets: new Array(n).fill(0), committed: new Array(n).fill(0), folded: new Array(n).fill(false), allIn: new Array(n).fill(false),
      needs: new Array(n).fill(false), lastLevel: new Array(n).fill(-1),
      currentBet: 0, minRaise: state.bb, aggressor: -1, streetAggressor: -1,
      street: 0, phase: 'bet', toAct: -1, board: [], boardNeeded: 0, runout: false,
      shown: new Array(n).fill(null), mucked: new Array(n).fill(false), showOrder: [], actions: [], result: null, voided: false
    };
    for (const i of players) { h.inHand[i] = true; h.needs[i] = true; }
    state.hand = h;
    state.handNo = h.no;
    state.button = button;
    events.push({ type: 'handStart', no: h.no, button, sbSeat, bbSeat, players });
    post(state, sbSeat, state.sb, 'sb', events);
    post(state, bbSeat, state.bb, 'bb', events);
    h.currentBet = state.bb;
    h.toAct = nextToAct(state, bbSeat);
    if (h.toAct < 0) closeRound(state, events);
    else events.push({ type: 'turn', seat: h.toAct });
    return null;
  },

  act(state, { seat, move, to }, events) {
    const h = state.hand;
    if (!live(h) || h.phase !== 'bet') return 'No betting now';
    if (seat !== h.toAct) return 'Not your turn';
    const p = state.seats[seat];
    const toCall = h.currentBet - h.bets[seat];
    const maxTo = h.bets[seat] + p.stack;
    if (move === 'allin') {
      if (maxTo <= h.currentBet) move = 'call';
      else { move = h.currentBet === 0 ? 'bet' : 'raise'; to = maxTo; }
    }
    switch (move) {
      case 'fold':
        h.folded[seat] = true;
        h.needs[seat] = false;
        record(h, seat, 'fold', 0, events);
        break;
      case 'check':
        if (toCall > 0) return 'Cannot check: there is a bet';
        h.needs[seat] = false;
        h.lastLevel[seat] = h.currentBet;
        record(h, seat, 'check', 0, events);
        break;
      case 'call': {
        if (toCall <= 0) return 'Nothing to call';
        const put = Math.min(toCall, p.stack);
        putIn(state, seat, put);
        h.needs[seat] = false;
        h.lastLevel[seat] = h.currentBet;
        record(h, seat, 'call', put, events, put);
        break;
      }
      case 'bet':
      case 'raise': {
        if (!Number.isInteger(to)) return 'Bet needs an amount';
        const legal = legalMoves(state, seat);
        if (!legal.canRaise) return 'Cannot raise now';
        if (to > maxTo) return 'Not enough chips';
        if (to < legal.minTo && to !== maxTo) return `Minimum is ${legal.minTo}`;
        if (to <= h.currentBet) return 'Raise must be more than the bet';
        const size = to - h.currentBet;
        const full = size >= h.minRaise;
        const kind = h.currentBet === 0 ? 'bet' : 'raise';
        const put = to - h.bets[seat];
        putIn(state, seat, put);
        if (full) h.minRaise = size;
        h.currentBet = to;
        h.lastLevel[seat] = to;
        h.aggressor = seat;
        h.streetAggressor = seat;
        for (let i = 0; i < state.size; i++) if (i !== seat && h.inHand[i] && !h.folded[i] && !h.allIn[i]) h.needs[i] = true;
        h.needs[seat] = false;
        record(h, seat, kind, to, events, put);
        break;
      }
      default:
        return `Unknown move: ${move}`;
    }
    p.timeouts = 0;
    afterAction(state, seat, events);
    return null;
  },

  timeout(state, { seat }, events) {
    const h = state.hand;
    if (!live(h)) return 'No hand';
    const p = state.seats[seat];
    if (h.phase === 'showdown') {
      if (h.showOrder[0] !== seat) return 'Not their turn to show';
      if (!canMuck(h, seat)) return 'Must show';
      events.push({ type: 'timeout', seat });
      return HANDLERS.muck(state, { seat }, events);
    }
    if (h.phase !== 'bet' || h.toAct !== seat) return 'Not their turn';
    events.push({ type: 'timeout', seat });
    const free = h.currentBet === h.bets[seat];
    const before = p.timeouts;
    const error = HANDLERS.act(state, { seat, move: free ? 'check' : 'fold' }, events);
    if (error) return error;
    p.timeouts = before + 1;
    if (p.timeouts >= 2 && !p.out) { p.out = true; events.push({ type: 'sitOut', seat, auto: true }); }
    return null;
  },

  board(state, { cards }, events) {
    const h = state.hand;
    if (!live(h) || h.phase !== 'board') return 'No board cards wanted';
    if (!Array.isArray(cards) || cards.length !== h.boardNeeded || !cards.every(isCard)) return `Need ${h.boardNeeded} cards`;
    const seen = new Set(h.board);
    for (const s of h.shown) if (s) for (const c of s) seen.add(c);
    for (const c of cards) { if (seen.has(c)) return 'Card already out'; seen.add(c); }
    h.board.push(...cards);
    h.street += 1;
    events.push({ type: 'street', street: h.street, cards: cards.slice(), board: h.board.slice() });
    if (h.runout) {
      if (h.street < 3) needBoard(h, events);
      else enterShowdown(state, events);
      return null;
    }
    // A new betting round
    h.phase = 'bet';
    h.currentBet = 0;
    h.minRaise = h.bb;
    h.streetAggressor = -1;
    for (let i = 0; i < state.size; i++) {
      h.bets[i] = 0;
      h.lastLevel[i] = -1;
      h.needs[i] = h.inHand[i] && !h.folded[i] && !h.allIn[i];
    }
    h.toAct = nextToAct(state, h.button);
    if (h.toAct < 0) closeRound(state, events);
    else events.push({ type: 'turn', seat: h.toAct });
    return null;
  },

  show(state, { seat, cards }, events) {
    const h = state.hand;
    if (!live(h) || (h.phase !== 'showdown' && h.phase !== 'reveal')) return 'Nothing to show now';
    if (!validSeat(state, seat) || !h.inHand[seat] || h.folded[seat] || h.mucked[seat]) return 'Not in the hand';
    if (h.shown[seat]) return 'Already shown';
    if (h.phase === 'showdown' && h.showOrder[0] !== seat) return 'Not their turn to show';
    if (!Array.isArray(cards) || cards.length !== 2 || !cards.every(isCard) || cards[0] === cards[1]) return 'Need two cards';
    const out = new Set(h.board);
    for (const s of h.shown) if (s) for (const c of s) out.add(c);
    if (cards.some((c) => out.has(c))) return 'Card already out';
    h.shown[seat] = cards.slice();
    events.push({ type: 'show', seat, cards: cards.slice() });
    if (h.phase === 'reveal') {
      if (contenders(h).every((i) => h.shown[i])) {
        if (h.board.length < 5) needBoard(h, events);
        else enterShowdown(state, events);
      }
    } else {
      h.showOrder.shift();
      nextShow(state, events);
    }
    return null;
  },

  muck(state, { seat }, events) {
    const h = state.hand;
    if (!live(h) || h.phase !== 'showdown') return 'Nothing to muck now';
    if (h.showOrder[0] !== seat) return 'Not their turn to show';
    if (!canMuck(h, seat)) return 'Must show: nobody else has shown for a pot this hand is in';
    h.mucked[seat] = true;
    h.showOrder.shift();
    events.push({ type: 'muck', seat });
    nextShow(state, events);
    return null;
  },

  void(state, action, events) {
    const h = state.hand;
    if (!live(h)) return 'No hand to cancel';
    for (let i = 0; i < state.size; i++) if (state.seats[i] && h.inHand[i]) state.seats[i].stack = h.start[i];
    h.voided = true;
    h.toAct = -1;
    finishHand(state, events);
    events.push({ type: 'void', no: h.no });
    return null;
  }
};

function post(state, seat, amount, blind, events) {
  const h = state.hand;
  const put = Math.min(amount, state.seats[seat].stack);
  putIn(state, seat, put);
  h.actions.push({ street: 0, seat, move: blind, amount: put });
  events.push({ type: 'blind', seat, blind, amount: put, allIn: h.allIn[seat] });
}

function putIn(state, seat, amount) {
  const h = state.hand;
  const p = state.seats[seat];
  p.stack -= amount;
  h.bets[seat] += amount;
  h.committed[seat] += amount;
  if (p.stack === 0) h.allIn[seat] = true;
}

function record(h, seat, move, amount, events, put = 0) {
  h.actions.push({ street: h.street, seat, move, amount, allIn: h.allIn[seat] });
  events.push({ type: 'act', seat, move, amount, put, allIn: h.allIn[seat], bet: h.bets[seat], street: h.street });
}

const contenders = (h) => h.inHand.map((x, i) => (x && !h.folded[i] ? i : -1)).filter((i) => i >= 0);
const activeCount = (state) => { const h = state.hand; let n = 0; for (let i = 0; i < state.size; i++) if (h.inHand[i] && !h.folded[i] && !h.allIn[i]) n++; return n; };

function mustAct(state, i) {
  const h = state.hand;
  if (!h.inHand[i] || h.folded[i] || h.allIn[i]) return false;
  if (h.bets[i] < h.currentBet) return true;
  return h.needs[i] && activeCount(state) > 1;
}

function nextToAct(state, from) {
  for (let k = 1; k <= state.size; k++) {
    const i = (from + k) % state.size;
    if (mustAct(state, i)) return i;
  }
  return -1;
}

function afterAction(state, seat, events) {
  const h = state.hand;
  const left = contenders(h);
  if (left.length === 1) { winByFolds(state, left[0], events); return; }
  h.toAct = nextToAct(state, seat);
  if (h.toAct < 0) closeRound(state, events);
  else events.push({ type: 'turn', seat: h.toAct });
}

function foldOutOfTurn(state, seat, events) {
  const h = state.hand;
  if (h.phase === 'bet' && h.toAct === seat) { HANDLERS.act(state, { seat, move: 'fold' }, events); return; }
  h.folded[seat] = true;
  h.needs[seat] = false;
  h.actions.push({ street: h.street, seat, move: 'fold', amount: 0 });
  events.push({ type: 'act', seat, move: 'fold', amount: 0, street: h.street });
  h.showOrder = h.showOrder.filter((i) => i !== seat);
  const left = contenders(h);
  if (left.length === 1) { winByFolds(state, left[0], events); return; }
  if (h.phase === 'bet' && h.toAct >= 0 && !mustAct(state, h.toAct)) {
    h.toAct = nextToAct(state, h.toAct);
    if (h.toAct < 0) closeRound(state, events);
  } else if (h.phase === 'reveal' && contenders(h).every((i) => h.shown[i])) {
    if (h.board.length < 5) needBoard(h, events); else enterShowdown(state, events);
  } else if (h.phase === 'showdown') {
    nextShow(state, events);
  }
}

/** The part of the biggest bet that nobody matched goes back to whoever made it */
function returnUncalled(state, events) {
  const h = state.hand;
  let top = -1, first = 0, second = 0;
  for (let i = 0; i < state.size; i++) {
    const b = h.bets[i];
    if (b > first) { second = first; first = b; top = i; } else if (b > second) second = b;
  }
  if (top >= 0 && first > second) {
    const back = first - second;
    h.bets[top] -= back;
    h.committed[top] -= back;
    state.seats[top].stack += back;
    if (back > 0) h.allIn[top] = state.seats[top].stack === 0;
    events.push({ type: 'return', seat: top, amount: back });
  }
}

function closeRound(state, events) {
  const h = state.hand;
  h.toAct = -1;
  returnUncalled(state, events);
  events.push({ type: 'collect', bets: h.bets.slice(), pot: h.committed.reduce((a, b) => a + b, 0) });
  for (let i = 0; i < state.size; i++) h.bets[i] = 0;
  h.currentBet = 0;
  if (h.street === 3) { enterShowdown(state, events); return; }
  if (activeCount(state) < 2) {
    h.runout = true;
    h.phase = 'reveal';
    events.push({ type: 'reveal', seats: contenders(h) });
    return;
  }
  needBoard(h, events);
}

function needBoard(h, events) {
  h.phase = 'board';
  h.boardNeeded = BOARD_SIZES[h.street];
  events.push({ type: 'needBoard', count: h.boardNeeded, street: h.street + 1 });
}

function enterShowdown(state, events) {
  const h = state.hand;
  h.phase = 'showdown';
  // The last to bet or raise on the river shows first; with no river bet, the first player left of the button
  const first = h.streetAggressor >= 0 && h.street === 3 && !h.runout ? h.streetAggressor : nextContender(state, h.button);
  const order = [];
  for (let k = 0; k < state.size; k++) {
    const i = (first + k) % state.size;
    if (h.inHand[i] && !h.folded[i] && !h.shown[i] && !h.mucked[i]) order.push(i);
  }
  h.showOrder = order;
  events.push({ type: 'showdown', order: order.slice() });
  nextShow(state, events);
}

function nextContender(state, from) {
  const h = state.hand;
  for (let k = 1; k <= state.size; k++) { const i = (from + k) % state.size; if (h.inHand[i] && !h.folded[i]) return i; }
  return from;
}

function nextShow(state, events) {
  const h = state.hand;
  if (h.showOrder.length === 0) { award(state, events); return; }
  events.push({ type: 'showTurn', seat: h.showOrder[0], canMuck: canMuck(h, h.showOrder[0]) });
}

/** Pots from what each player put in: a main pot and side pots, each with the players who can win it */
export function computePots(h) {
  const n = h.committed.length;
  const levels = new Set();
  for (let i = 0; i < n; i++) if (h.inHand[i] && !h.folded[i] && h.committed[i] > 0) levels.add(h.committed[i]);
  const sorted = [...levels].sort((a, b) => a - b);
  const pots = [];
  let previous = 0;
  for (const level of sorted) {
    let amount = 0;
    for (let i = 0; i < n; i++) amount += Math.max(0, Math.min(h.committed[i], level) - previous);
    const eligible = [];
    for (let i = 0; i < n; i++) if (h.inHand[i] && !h.folded[i] && h.committed[i] >= level) eligible.push(i);
    const last = pots[pots.length - 1];
    if (last && last.eligible.join() === eligible.join()) last.amount += amount;
    else if (amount > 0) pots.push({ amount, eligible });
    previous = level;
  }
  // Chips from folded players above every live player's level (can't happen after uncalled bets return, but keep every chip)
  let extra = 0;
  for (let i = 0; i < n; i++) extra += Math.max(0, h.committed[i] - previous);
  if (extra > 0 && pots.length) pots[pots.length - 1].amount += extra;
  return pots;
}

function canMuck(h, seat) {
  const pots = computePots(h);
  return pots.every((pot) => !pot.eligible.includes(seat) || pot.eligible.some((i) => i !== seat && h.shown[i]));
}

function award(state, events) {
  const h = state.hand;
  const pots = computePots(h);
  const scores = {};
  for (let i = 0; i < state.size; i++) if (h.shown[i] && !h.folded[i] && !h.mucked[i]) scores[i] = evaluate([...h.shown[i], ...h.board]);
  const won = new Array(state.size).fill(0);
  const results = [];
  for (const pot of pots) {
    const claim = pot.eligible.filter((i) => scores[i] !== undefined);
    // Everybody in this pot mucked (not reachable through canMuck): it goes to the first eligible left of the button
    const best = claim.length ? Math.max(...claim.map((i) => scores[i])) : null;
    const winners = claim.length ? claim.filter((i) => scores[i] === best) : [nextContender(state, h.button)];
    splitPot(state, pot.amount, winners, won);
    results.push({ amount: pot.amount, eligible: pot.eligible, winners, score: best });
  }
  for (let i = 0; i < state.size; i++) if (won[i]) state.seats[i].stack += won[i];
  h.result = { pots: results, won, scores, byFolds: false };
  events.push({ type: 'win', pots: results, won: won.slice(), scores: { ...scores } });
  finishHand(state, events);
}

/** Equal shares; the odd chips one each to the winners nearest the button's left */
function splitPot(state, amount, winners, won) {
  const h = state.hand;
  const share = Math.floor(amount / winners.length);
  let odd = amount - share * winners.length;
  for (const i of winners) won[i] += share;
  for (let k = 1; odd > 0 && k <= state.size; k++) {
    const i = (h.button + k) % state.size;
    if (winners.includes(i)) { won[i] += 1; odd--; }
  }
}

function winByFolds(state, seat, events) {
  const h = state.hand;
  h.toAct = -1;
  returnUncalled(state, events);
  events.push({ type: 'collect', bets: h.bets.slice(), pot: h.committed.reduce((a, b) => a + b, 0) });
  for (let i = 0; i < state.size; i++) h.bets[i] = 0;
  const amount = h.committed.reduce((a, b) => a + b, 0);
  const won = new Array(state.size).fill(0);
  won[seat] = amount;
  state.seats[seat].stack += amount;
  const pots = [{ amount, eligible: [seat], winners: [seat], score: null }];
  h.result = { pots, won, scores: {}, byFolds: true };
  events.push({ type: 'win', pots, won: won.slice(), scores: {}, byFolds: true });
  finishHand(state, events);
}

function finishHand(state, events) {
  const h = state.hand;
  h.phase = 'done';
  h.toAct = -1;
  h.showOrder = [];
  const busted = [];
  for (let i = 0; i < state.size; i++) {
    const p = state.seats[i];
    if (!p) continue;
    if (p.leaving) { state.seats[i] = null; continue; }
    if (h.inHand[i] && p.stack === 0) { busted.push(i); p.out = true; }
  }
  events.push({ type: 'handEnd', no: h.no, busted, voided: h.voided });
}

/** What the player in `seat` may do now */
export function legalMoves(state, seat) {
  const h = state.hand;
  const none = { canAct: false, fold: false, check: false, call: 0, canRaise: false, minTo: 0, maxTo: 0, toCall: 0 };
  if (!live(h) || h.phase !== 'bet' || h.toAct !== seat) return none;
  const p = state.seats[seat];
  const toCall = Math.max(0, h.currentBet - h.bets[seat]);
  const maxTo = h.bets[seat] + p.stack;
  // Raising is open to a player who hasn't acted on this street, or who has since faced at least a full raise
  const reopened = h.lastLevel[seat] < 0 || h.currentBet - h.lastLevel[seat] >= h.minRaise;
  const others = contenders(h).some((i) => i !== seat && !h.allIn[i]);
  const canRaise = reopened && others && maxTo > h.currentBet;
  const minTo = Math.min(maxTo, h.currentBet === 0 ? Math.max(h.bb, 1) : h.currentBet + h.minRaise);
  return {
    canAct: true, fold: true, check: toCall === 0, call: Math.min(toCall, p.stack), toCall, canRaise, minTo, maxTo,
    bet: h.currentBet === 0, currentBet: h.currentBet, myBet: h.bets[seat]
  };
}

/** Every chip in the middle: collected pots plus this street's bets */
export const potTotal = (state) => (state.hand ? state.hand.committed.reduce((a, b) => a + b, 0) : 0);
/** The pots already collected, without this street's bets */
export const collectedPot = (state) => (state.hand ? potTotal(state) - state.hand.bets.reduce((a, b) => a + b, 0) : 0);

/** Every chip at the table, stacks and pot: the sims check it never changes except through rebuys */
export function chipsInPlay(state) {
  let total = 0;
  for (const p of state.seats) if (p) total += p.stack;
  if (live(state.hand)) total += potTotal(state);
  return total;
}

export { canMuck, contenders };
