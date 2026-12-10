// Count drills: ten quick spots with a draw on the flop or turn. Count the outs, then see them fanned out above the table. Scored, with
// the best score kept.

import { shuffledDeck, cryptoRng } from '../poker/deck.js';
import { countOuts, ruleOf2And4, hitChance } from '../poker/odds.js';
import { evaluate, categoryOf, describe, STRAIGHT } from '../poker/evaluate.js';
import { cardLabel } from '../poker/cards.js';
import { loadSave, storeSave } from '../save.js';
import { Stopped } from './engine.js';

const ROUNDS = 10;

/** A spot with between 4 and 17 outs, on the flop or turn, where you don't already have a straight or better */
export function drillSpot(rng) {
  for (;;) {
    const deck = shuffledDeck(rng);
    const hole = deck.slice(0, 2);
    const boardSize = rng() % 3 === 0 ? 4 : 3;
    const board = deck.slice(2, 2 + boardSize);
    if (categoryOf(evaluate([...hole, ...board])) >= STRAIGHT) continue;
    const outs = countOuts(hole, board);
    if (outs.length < 4 || outs.length > 17) continue;
    return { hole, board, outs };
  }
}

function choices(right, rng) {
  const set = new Set([right]);
  const near = [right - 4, right - 3, right - 2, right + 2, right + 3, right + 4, right - 1, right + 1].filter((x) => x > 0 && x < 22);
  while (set.size < 4 && near.length) set.add(near.splice(rng() % near.length, 1)[0]);
  return [...set].sort((a, b) => a - b);
}

export async function runDrills(L) {
  const rng = cryptoRng();
  await L.table({ players: [] });
  await L.say(['Ten spots. Count the cards that would give you a straight, a flush, or better, or a pair above the board, or two pair with both your cards.', 'Answer fast: there’s no clock, but speed comes with practice.']);
  let score = 0;
  for (let r = 0; r < ROUNDS; r++) {
    const spot = drillSpot(rng);
    await L.gate();
    L.view.tidy();
    await L.view.deal([0], spot.hole);
    await L.view.dealBoard(spot.board);
    L.check();
    const right = spot.outs.length;
    const opts = choices(right, rng);
    const cards = spot.board.length === 3 ? 2 : 1;
    const i = await L.ask([`Spot ${r + 1} of ${ROUNDS}: you have ${describe(evaluate([...spot.hole, ...spot.board])).toLowerCase()}. How many outs?`], opts.map(String), { right: opts.indexOf(right) });
    const ok = opts[i] === right;
    if (ok) score++;
    const by = {};
    for (const o of spot.outs) (by[o.makes] ??= []).push(cardLabel(o.card));
    await L.view.fanOuts(spot.outs.map((o) => o.card));
    L.check();
    await L.say(ok ? `Yes: ${right} outs.` : `It’s ${right}.`, {
      facts: [...Object.entries(by).map(([k, list]) => [k, list.join(' ')]),
        ['Chance by the river', `≈ ${ruleOf2And4(right, cards)}% (exactly ${Math.round(hitChance(right, cards, 52 - 2 - spot.board.length) * 100)}%)`]],
      buttons: [[r + 1 < ROUNDS ? 'Next spot' : 'Finish', true]]
    });
    await L.view.unfan();
  }
  const save = loadSave();
  save.drills.played++;
  const best = score > save.drills.best;
  save.drills.best = Math.max(save.drills.best, score);
  storeSave();
  await L.say([`You scored ${score} out of ${ROUNDS}.${best ? ' A new best!' : ` Your best is ${save.drills.best}.`}`], { buttons: [['Done', true]] });
  return score;
}

export { Stopped };
