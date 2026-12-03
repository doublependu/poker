// Why a hand won: every case in plan 1's table, from real hands through the evaluator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explainShowdown } from '../src/poker/explain.js';
import { parseCards } from '../src/poker/cards.js';

const NAMES = ['You', 'Rivet', 'Volt', 'Gasket', 'Widget', 'Sprocket'];
const name = (s) => NAMES[s];

/** A heads-up showdown: you (seat 0) against Rivet (seat 1), one pot, the winner given */
function headsUp(board, mine, rivet, winners, amount = 100) {
  return explainShowdown({
    board: parseCards(board), shown: { 0: parseCards(mine), 1: parseCards(rivet) }, mucked: [],
    pots: [{ amount, eligible: [0, 1], winners }], button: 0, size: 6
  }, { name, me: 0 });
}

test('different kinds of hand rank by kind', () => {
  const r = headsUp('2h 5h 9h Td Js', 'Qc 8d', 'Ah 3h', [1]);
  assert.deepEqual(r.lines, ["Rivet's flush beats your straight: a flush ranks above a straight."]);
  assert.equal(r.hands[1].name, 'Flush, Ace high');
});

test('two straights: the top card decides', () => {
  const r = headsUp('9c Td Jh 2s 3c', '8c 7d', 'Kd Qs', [1]);
  assert.deepEqual(r.lines, ["Rivet and you both have a straight; Rivet's runs to the king, yours to the jack."]);
});

test('the same pair: the kicker decides', () => {
  const r = headsUp('Kc Kd 7h 4s 2c', 'Qs 9d', 'As 3d', [1]);
  assert.deepEqual(r.lines, ["Rivet and you both have a pair of kings. Next comes the best other card: Rivet's ace beats your queen."]);
  // The deciding card glows: Rivet's ace
  assert.ok(r.deciding.includes(parseCards('As')[0]));
});

test('two pair: the fifth card decides', () => {
  const r = headsUp('Kc Kd 7h 7s 2c', 'Js 3d', 'As 4d', [1]);
  assert.deepEqual(r.lines, ["Rivet and you both have kings and sevens; the fifth card decides: Rivet's ace beats your jack."]);
});

test('full houses: the three of a kind counts first', () => {
  const r = headsUp('Qc Qd 9h 9s 2c', 'Qh 4d', '9c 3d', [0]);
  assert.deepEqual(r.lines, ['You and Rivet both have a full house; the three of a kind counts first: queens beat nines.']);
});

test('the board plays: a split pot', () => {
  const r = headsUp('Ac Kd Qh Js Tc', '2c 3d', '4s 5d', [0, 1]);
  assert.deepEqual(r.lines, ['The best five for both of you are the five on the board: the pot is split.']);
});

test('a tie: suits never break it, and the odd chip is explained', () => {
  const r = headsUp('Ac Kd 7h 4s 2c', 'Qs Jd', 'Qd Js', [0, 1], 101);
  assert.deepEqual(r.lines, [
    'You and Rivet have the same five ranks (ace high), and suits never break a tie: split pot.',
    'The odd chip goes to Rivet, first to the left of the button.'
  ]);
});

test('side pots name who could win each, and why', () => {
  const r = explainShowdown({
    board: parseCards('Kc 8d 5h 3s 2c'),
    shown: { 0: parseCards('Qs Qd'), 1: parseCards('Ks Jd'), 2: parseCards('As Ad'), 3: parseCards('Kh Qc') },
    mucked: [],
    pots: [{ amount: 400, eligible: [0, 1, 2, 3], winners: [2] }, { amount: 200, eligible: [0, 1, 3], winners: [3] }],
    button: 0, size: 6
  }, { name, me: 0 });
  assert.equal(r.lines[0], 'Main pot (all four players): Volt.');
  assert.deepEqual(r.lines, [
    'Main pot (all four players): Volt.',
    "Volt and Gasket both have a pair; Volt's aces beat Gasket's kings.",
    "Volt and you both have a pair; Volt's aces beat your queens.",
    'Side pot (you, Rivet and Gasket, because Volt was all in for less): Gasket.',
    "Gasket and Rivet both have a pair of kings. Next comes the best other card: Gasket's queen beats Rivet's jack."
  ]);
});

test('a hand that was not shown could not win', () => {
  const r = explainShowdown({
    board: parseCards('Kc 8d 5h 3s 2c'), shown: { 0: parseCards('Ks Qd') }, mucked: [false, false, false, true],
    pots: [{ amount: 100, eligible: [0, 3], winners: [0] }], button: 0, size: 6
  }, { name, me: 0 });
  assert.deepEqual(r.lines, ['Gasket didn’t show, so their cards couldn’t win.']);
});

test('your own mucked hand is still compared, from your cards', () => {
  const r = explainShowdown({
    board: parseCards('Kd 9c 9s Jc 3d'), shown: { 3: parseCards('Qd Qs') }, mucked: [true, false, false, false],
    pots: [{ amount: 455, eligible: [0, 3], winners: [3] }], button: 0, size: 6
  }, { name, me: 0, mine: parseCards('Ah Jh') });
  assert.deepEqual(r.lines, ["Gasket and you both have two pair; the top pair counts first: Gasket's queens beat your jacks. You mucked, so nobody else saw your cards."]);
});

test('high card, decided further down', () => {
  const r = headsUp('Ac 9d 7h 4s 2c', 'Ks 3d', 'Kd 5s', [1]);
  assert.deepEqual(r.lines, ["Neither hand has a pair, and both are ace high; the fifth card decides: Rivet's five beats your four."]);
});
