// Bakes src/bots/preflop.json: each of the 169 starting hands' equity against 1-5 random hands, in thousandths, by Monte Carlo. The
// bots look it up before the flop instead of simulating. Deterministic (seeded), so a re-bake changes nothing unless the trials do.
import { writeFileSync } from 'node:fs';
import { equity } from '../src/poker/odds.js';
import { startingExample, startingHand } from '../src/poker/cards.js';
import { seededRng } from '../src/poker/deck.js';

const TRIALS = Number(process.env.TRIALS ?? 12000);
const rng = seededRng('preflop');
const rows = [];
const t0 = Date.now();
for (let i = 0; i < 169; i++) {
  const hole = startingExample(i);
  const row = [];
  for (let n = 1; n <= 5; n++) row.push(Math.round(equity({ hole, opponents: n, trials: TRIALS, rng }).equity * 1000));
  rows.push(row);
  if (i % 20 === 0) process.stdout.write(`${startingHand(...hole)} ${row.join(' ')}\n`);
}
const out = new URL('../src/bots/preflop.json', import.meta.url);
writeFileSync(out, JSON.stringify({ trials: TRIALS, note: 'equity x1000 vs 1-5 random hands, by startingIndex', eq: rows }) + '\n');
console.log(`baked ${rows.length} hands in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
