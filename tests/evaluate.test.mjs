import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, describe, bestFive, categoryOf, STRAIGHT_FLUSH, FLUSH, STRAIGHT, FULL_HOUSE, TWO_PAIR } from '../src/poker/evaluate.js';
import { parseCards, startingIndex, startingExample, startingHand } from '../src/poker/cards.js';
import { seededRng, shuffledDeck, randomInt } from '../src/poker/deck.js';

// An independent five-card evaluator, slow and obvious: sort by (count, rank) and compare
function slow5(cards) {
  const ranks = cards.map((c) => c >> 2);
  const suits = cards.map((c) => c & 3);
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = suits.every((s) => s === suits[0]);
  const uniq = [...new Set(ranks)].sort((a, b) => b - a);
  let straightTop = -1;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) straightTop = uniq[0];
    else if (uniq.join() === '12,3,2,1,0') straightTop = 3;
  }
  const pattern = groups.map((g) => g[1]).join('');
  let cat;
  if (straightTop >= 0 && flush) cat = 8;
  else if (pattern === '41') cat = 7;
  else if (pattern === '32') cat = 6;
  else if (flush) cat = 5;
  else if (straightTop >= 0) cat = 4;
  else if (pattern === '311') cat = 3;
  else if (pattern === '221') cat = 2;
  else if (pattern === '2111') cat = 1;
  else cat = 0;
  const order = straightTop >= 0 ? [straightTop] : groups.map((g) => g[0]);
  return [cat, ...order];
}
const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? -1) - (b[i] ?? -1); if (d) return d; } return 0; };
function slow7(cards) {
  let best = null;
  for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) {
    const five = cards.filter((_, i) => i !== a && i !== b);
    const s = slow5(five);
    if (!best || cmp(s, best) > 0) best = s;
  }
  return best;
}

test('agrees with a brute-force best-of-21 on random hands', () => {
  const rng = seededRng('eval');
  const hands = Number(process.env.EVAL_HANDS ?? 60000);
  let prev = null;
  for (let i = 0; i < hands; i++) {
    const deck = shuffledDeck(rng);
    const a = deck.slice(0, 7), b = deck.slice(7, 14);
    const fast = Math.sign(evaluate(a) - evaluate(b));
    const slow = Math.sign(cmp(slow7(a), slow7(b)));
    if (fast !== slow) assert.fail(`${a} vs ${b}: fast ${fast}, slow ${slow}`);
    assert.equal(categoryOf(evaluate(a)), slow7(a)[0]);
    prev = a;
  }
  assert.ok(prev);
});

test('edge cases', () => {
  const ev = (t) => evaluate(parseCards(t));
  // The wheel, and the steel wheel
  assert.equal(describe(ev('Ah 2c 3d 4s 5h Kd Qc')), 'Straight, Five high');
  assert.equal(describe(ev('Ah 2h 3h 4h 5h Kd Qc')), 'Straight flush, Five high');
  assert.ok(ev('2c 3d 4s 5h 6h Kd Ac') > ev('Ah 2c 3d 4s 5h Kd Qc'));
  // Two sets of trips make a full house of the higher over the lower
  assert.equal(describe(ev('Kh Kd Ks 7c 7d 7h 2s')), 'Full house, Kings full of Sevens');
  // Three pairs: the best two, and the third pair's rank can kick
  assert.equal(describe(ev('Kh Kd 7c 7d 5h 5s Ac')), 'Two pair, Kings and Sevens');
  assert.ok(ev('Kh Kd 7c 7d 5h 5s Qc') > ev('Kh Kd 7c 7d 2h 3s 4c'));
  assert.equal(ev('Kh Kd 7c 7d 5h 5s 2c') >> 8, ev('Kh Kd 7c 7d 5h 2s 3c') >> 8);
  // A flush beats a straight on the same board
  const board = '9h Th Jc Qh 2h';
  assert.equal(categoryOf(evaluate(parseCards(`3h 4d ${board}`))), FLUSH);
  assert.equal(categoryOf(evaluate(parseCards(`Kc 4d ${board}`))), STRAIGHT);
  assert.ok(evaluate(parseCards(`3h 4d ${board}`)) > evaluate(parseCards(`Kc 4d ${board}`)));
  assert.equal(describe(ev('Ah Kh Qh Jh Th 2c 3c')), 'Royal flush');
  assert.equal(categoryOf(ev('Ah Kh Qh Jh Th 9h 8h')), STRAIGHT_FLUSH);
  assert.equal(categoryOf(ev('Ah Ad Ac Kh Kd Kc 2s')), FULL_HOUSE);
  assert.equal(categoryOf(ev('Ah Ad 2c 2h 3d 3c 9s')), TWO_PAIR);
  // Quads with the best kicker from a board pair
  assert.ok(ev('7h 7d 7c 7s Kd Kc 2s') > ev('7h 7d 7c 7s Qd Qc Js'));
  assert.deepEqual(bestFive(parseCards('Ah 2c 3d 4s 5h Kd Qc')).sort(), parseCards('Ah 2c 3d 4s 5h').sort());
});

test('starting hands index all 169 and round-trip', () => {
  const seen = new Set();
  for (let a = 0; a < 52; a++) for (let b = 0; b < 52; b++) if (a !== b) seen.add(startingIndex(a, b));
  assert.equal(seen.size, 169);
  for (let i = 0; i < 169; i++) {
    const [a, b] = startingExample(i);
    assert.equal(startingIndex(a, b), i, `${i} ${startingHand(a, b)}`);
  }
  assert.equal(startingHand(...parseCards('As Ks')), 'AKs');
  assert.equal(startingHand(...parseCards('2d Ac')), 'A2o');
});

test('random integers are unbiased enough and in range', () => {
  const rng = seededRng(7);
  const counts = new Array(6).fill(0);
  for (let i = 0; i < 60000; i++) counts[randomInt(rng, 6)]++;
  for (const c of counts) assert.ok(Math.abs(c - 10000) < 400, String(counts));
});

test('speed: at least 3 M hands a second', () => {
  const rng = seededRng('speed');
  const hands = [];
  for (let i = 0; i < 2000; i++) hands.push(Int8Array.from(shuffledDeck(rng).slice(0, 7)));
  let sink = 0;
  const t0 = performance.now();
  let n = 0;
  while (performance.now() - t0 < 300) { for (const h of hands) sink ^= evaluate(h, 7); n += hands.length; }
  const perSecond = n / ((performance.now() - t0) / 1000);
  console.log(`evaluate: ${(perSecond / 1e6).toFixed(1)} M hands/s`);
  assert.ok(sink !== undefined);
  if (!process.env.CI) assert.ok(perSecond > 3e6, `${perSecond}`);
});
