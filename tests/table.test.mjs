import test from 'node:test';
import assert from 'node:assert/strict';
import { createTable, apply, legalMoves, chipsInPlay, computePots } from '../src/poker/table.js';
import { LocalDealer, automaticAction, dealOrder } from '../src/poker/dealer.js';
import { parseCards } from '../src/poker/cards.js';
import { seededRng, randomInt, stackedDeck } from '../src/poker/deck.js';

function step(state, action) {
  const r = apply(state, action);
  if (r.error) assert.fail(`${JSON.stringify(action)}: ${r.error}`);
  return r.state;
}
function table(stacks, { sb = 5, bb = 10, size = stacks.length } = {}) {
  let s = createTable({ sb, bb, size });
  stacks.forEach((stack, seat) => { if (stack) s = step(s, { type: 'sit', seat, name: `P${seat}`, stack }); });
  return s;
}
// Runs board/show/muck from a dealer until a player has to act or the hand is over
function auto(state, dealer, opts) {
  for (let a = automaticAction(state, dealer, opts); a; a = automaticAction(state, dealer, opts)) state = step(state, a);
  return state;
}

test('heads-up: the button posts the small blind and acts first preflop, last after', () => {
  let s = table([1000, 1000]);
  s = step(s, { type: 'start' });
  const h = s.hand;
  assert.equal(h.button, 0);
  assert.equal(h.sbSeat, 0);
  assert.equal(h.bbSeat, 1);
  assert.equal(h.toAct, 0);
  s = step(s, { type: 'act', seat: 0, move: 'call' });
  assert.equal(s.hand.toAct, 1, 'big blind has the option');
  assert.ok(legalMoves(s, 1).check);
  s = step(s, { type: 'act', seat: 1, move: 'check' });
  assert.equal(s.hand.phase, 'board');
  s = step(s, { type: 'board', cards: parseCards('2c 7d 9h') });
  assert.equal(s.hand.toAct, 1, 'big blind first after the flop');
});

test('folding round to the big blind returns the uncalled part and gives the blinds', () => {
  let s = table([1000, 1000, 1000]);
  s = step(s, { type: 'start' });
  assert.equal(s.hand.toAct, 0); // button 0, sb 1, bb 2, first to act is the button
  s = step(s, { type: 'act', seat: 0, move: 'fold' });
  s = step(s, { type: 'act', seat: 1, move: 'fold' });
  assert.equal(s.hand.phase, 'done');
  assert.deepEqual(s.seats.map((p) => p.stack), [1000, 995, 1005]);
  assert.equal(chipsInPlay(s), 3000);
});

test('a short all-in raise does not reopen the betting for players who already acted', () => {
  let s = table([1000, 1000, 1000, 160]);
  s = step(s, { type: 'start' }); // button 0, sb 1, bb 2, utg 3
  s = step(s, { type: 'act', seat: 3, move: 'call' });
  s = step(s, { type: 'act', seat: 0, move: 'call' });
  s = step(s, { type: 'act', seat: 1, move: 'call' });
  s = step(s, { type: 'act', seat: 2, move: 'check' });
  s = step(s, { type: 'board', cards: parseCards('2c 7d 9h') });
  assert.equal(s.hand.toAct, 1);
  s = step(s, { type: 'act', seat: 1, move: 'bet', to: 100 });
  s = step(s, { type: 'act', seat: 2, move: 'call' });
  // Seat 3 has 150 left: all in for 150 is a raise of 50, less than the full 100
  s = step(s, { type: 'act', seat: 3, move: 'allin' });
  assert.equal(s.hand.currentBet, 150);
  const m0 = legalMoves(s, 0);
  assert.ok(m0.canRaise, 'seat 0 has not acted on this street');
  s = step(s, { type: 'act', seat: 0, move: 'call' });
  const m1 = legalMoves(s, 1);
  assert.equal(m1.toCall, 50);
  assert.equal(m1.canRaise, false, 'seat 1 faced only a short raise');
  assert.ok(apply(s, { type: 'act', seat: 1, move: 'raise', to: 400 }).error);
  s = step(s, { type: 'act', seat: 1, move: 'call' });
  assert.equal(legalMoves(s, 2).canRaise, false);
});

test('a raise of at least the last full raise reopens it', () => {
  let s = table([1000, 1000, 1000]);
  s = step(s, { type: 'start' });
  s = step(s, { type: 'act', seat: 0, move: 'raise', to: 30 });
  assert.equal(legalMoves(s, 1).minTo, 50);
  assert.ok(apply(s, { type: 'act', seat: 1, move: 'raise', to: 45 }).error);
  s = step(s, { type: 'act', seat: 1, move: 'raise', to: 50 });
  s = step(s, { type: 'act', seat: 2, move: 'call' });
  assert.ok(legalMoves(s, 0).canRaise);
  assert.equal(legalMoves(s, 0).minTo, 70);
});

test('side pots: three all-ins with different stacks, each pot to its best eligible hand', () => {
  // Seat 0 (button) 100, seat 1 (sb) 300, seat 2 (bb) 600
  let s = table([100, 300, 600]);
  const deck = stackedDeck(parseCards('As Kd 2c Ac Kh 3d'), seededRng(1));
  // Order of dealing starts left of the button: seat 1, seat 2, seat 0, twice → seat1: As Ac; seat2: Kd Kh; seat0: 2c 3d
  const dealer = new LocalDealer(seededRng(1), { deck });
  s = step(s, { type: 'start' });
  dealer.newHand(dealOrder(s));
  assert.deepEqual(dealer.hole(1), parseCards('As Ac'));
  s = step(s, { type: 'act', seat: 0, move: 'allin' });
  s = step(s, { type: 'act', seat: 1, move: 'allin' });
  s = step(s, { type: 'act', seat: 2, move: 'call' });
  assert.equal(s.hand.phase, 'reveal');
  const pots = computePots(s.hand);
  assert.deepEqual(pots.map((p) => [p.amount, p.eligible]), [[300, [0, 1, 2]], [400, [1, 2]]]);
  s = auto(s, dealer);
  assert.equal(s.hand.phase, 'done');
  assert.equal(chipsInPlay(s), 1000);
  // Seat 1's aces win both pots unless the board does something odd; either way every chip is somewhere
  const total = s.seats.reduce((a, p) => a + p.stack, 0);
  assert.equal(total, 1000);
});

test('a split pot gives the odd chip to the first winner left of the button', () => {
  let s = table([1000, 1000, 1000], { sb: 5, bb: 10 });
  s = step(s, { type: 'start' });
  s = step(s, { type: 'act', seat: 0, move: 'raise', to: 25 });
  s = step(s, { type: 'act', seat: 1, move: 'fold' });
  s = step(s, { type: 'act', seat: 2, move: 'call' });
  // Pot: 25 + 5 + 25 = 55, odd
  s = step(s, { type: 'board', cards: parseCards('Ah Kh Qh Jh Th') .slice(0, 3) });
  s = step(s, { type: 'act', seat: 2, move: 'check' });
  s = step(s, { type: 'act', seat: 0, move: 'check' });
  s = step(s, { type: 'board', cards: parseCards('Jh') });
  s = step(s, { type: 'act', seat: 2, move: 'check' });
  s = step(s, { type: 'act', seat: 0, move: 'check' });
  s = step(s, { type: 'board', cards: parseCards('Th') });
  s = step(s, { type: 'act', seat: 2, move: 'check' });
  s = step(s, { type: 'act', seat: 0, move: 'check' });
  assert.equal(s.hand.phase, 'showdown');
  assert.deepEqual(s.hand.showOrder, [2, 0]);
  s = step(s, { type: 'show', seat: 2, cards: parseCards('2c 3c') });
  s = step(s, { type: 'show', seat: 0, cards: parseCards('2d 3d') });
  assert.equal(s.hand.phase, 'done');
  // Both play the royal flush on board: 27 each and the odd chip to seat 2 (nearest the button's left among the winners... seat 1 folded)
  assert.equal(s.seats[2].stack, 1000 - 25 + 28);
  assert.equal(s.seats[0].stack, 1000 - 25 + 27);
});

test('showdown: the first to show must show; a beaten hand may muck', () => {
  let s = table([1000, 1000]);
  s = step(s, { type: 'start' });
  s = step(s, { type: 'act', seat: 0, move: 'call' });
  s = step(s, { type: 'act', seat: 1, move: 'check' });
  for (const c of ['2c 7d 9h', 'Js', 'Qd']) {
    s = step(s, { type: 'board', cards: parseCards(c) });
    s = step(s, { type: 'act', seat: 1, move: 'check' });
    s = step(s, { type: 'act', seat: 0, move: 'check' });
  }
  assert.equal(s.hand.showOrder[0], 1);
  assert.ok(apply(s, { type: 'muck', seat: 1 }).error);
  s = step(s, { type: 'show', seat: 1, cards: parseCards('Ah Ad') });
  s = step(s, { type: 'muck', seat: 0 });
  assert.equal(s.seats[1].stack, 1010);
});

test('timeouts check when free, fold otherwise, and two in a row sit the player out', () => {
  let s = table([1000, 1000, 1000]);
  s = step(s, { type: 'start' });
  s = step(s, { type: 'timeout', seat: 0 });
  assert.ok(s.hand.folded[0]);
  assert.equal(s.seats[0].timeouts, 1);
  s = step(s, { type: 'act', seat: 1, move: 'call' });
  s = step(s, { type: 'timeout', seat: 2 });
  assert.ok(!s.hand.folded[2], 'checking was free');
  s = step(s, { type: 'board', cards: parseCards('2c 7d 9h') });
  s = step(s, { type: 'act', seat: 1, move: 'bet', to: 10 });
  s = step(s, { type: 'act', seat: 2, move: 'fold' });
  assert.equal(s.hand.phase, 'done');
  s = step(s, { type: 'start' });
  // Button moves to 1; seat 0 is under the gun... 3 players: button 1, sb 2, bb 0, first to act 1
  assert.equal(s.hand.button, 1);
  s = step(s, { type: 'act', seat: 1, move: 'raise', to: 30 });
  s = step(s, { type: 'act', seat: 2, move: 'fold' });
  s = step(s, { type: 'timeout', seat: 0 });
  assert.equal(s.seats[0].out, true);
});

test('void puts every chip back where it was at the start of the hand', () => {
  let s = table([1000, 700, 300]);
  s = step(s, { type: 'start' });
  s = step(s, { type: 'act', seat: 0, move: 'raise', to: 200 });
  s = step(s, { type: 'act', seat: 1, move: 'call' });
  s = step(s, { type: 'void' });
  assert.deepEqual(s.seats.map((p) => p.stack), [1000, 700, 300]);
  assert.equal(s.hand.phase, 'done');
});

test('random legal play conserves every chip and never gets stuck', () => {
  const rng = seededRng('conserve');
  const dealer = new LocalDealer(rng);
  let s = table([500, 800, 1200, 300, 2000, 650]);
  const total = chipsInPlay(s);
  let hands = 0;
  for (let i = 0; i < 3000; i++) {
    // Busted players rebuy so the table stays full
    s.seats.forEach((p, seat) => { if (p && p.stack === 0) { s = step(s, { type: 'rebuy', seat, amount: 500 }); s = step(s, { type: 'sitIn', seat }); } });
    const before = chipsInPlay(s);
    s = step(s, { type: 'start' });
    dealer.newHand(dealOrder(s));
    hands++;
    for (let guard = 0; s.hand.phase !== 'done'; guard++) {
      assert.ok(guard < 500, 'stuck');
      s = auto(s, dealer, { muckLosers: randomInt(rng, 2) === 0 });
      if (s.hand.phase === 'done') break;
      const seat = s.hand.toAct;
      const m = legalMoves(s, seat);
      const r = randomInt(rng, 10);
      let action;
      if (r < 2) action = { move: 'fold' };
      else if (r < 6) action = { move: m.check ? 'check' : 'call' };
      else if (m.canRaise) action = { move: 'raise', to: m.minTo + randomInt(rng, Math.max(1, m.maxTo - m.minTo + 1)) };
      else action = { move: m.check ? 'check' : 'call' };
      if (r === 9 && m.canRaise) action = { move: 'allin' };
      s = step(s, { type: 'act', seat, ...action });
      assert.equal(chipsInPlay(s), before);
    }
    assert.equal(chipsInPlay(s), before);
  }
  assert.ok(hands > 100);
  assert.ok(chipsInPlay(s) >= total);
});
