// npm run sim: robots against robots with no screen, in worker threads. Checks every chip is kept and no hand sticks, that each
// personality plays in its band (VPIP, PFR, aggression), and that Hard beats Normal beats Easy. HANDS=… sets hands per setup.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';
import { ROBOTS } from '../src/bots/personalities.js';
import { runTable } from '../src/bots/table-runner.js';
import { seededRng } from '../src/poker/deck.js';

const HANDS = Number(process.env.HANDS ?? 20000);

// Each personality's band: VPIP and PFR in %, aggression factor (postflop bets+raises per call)
const BANDS = {
  rivet: { vpip: [14, 32], pfr: [9, 26], af: [1, 6] },
  sprocket: { vpip: [26, 55], pfr: [15, 42], af: [1.3, 8] },
  dialup: { vpip: [35, 80], pfr: [0, 14], af: [0, 1] },
  gasket: { vpip: [6, 22], pfr: [4, 18], af: [0.6, 5] },
  widget: { vpip: [18, 45], pfr: [8, 32], af: [0.6, 5] },
  volt: { vpip: [40, 90], pfr: [25, 80], af: [2, 20] }
};

if (!isMainThread) {
  const { setup, seed, hands } = workerData;
  const rng = seededRng(seed);
  const players = setup.map(([id, level]) => ({ persona: ROBOTS.find((r) => r.id === id), level }));
  const { stats } = runTable({ players, hands, rng, sb: 5, bb: 10, stack: 1000 });
  parentPort.postMessage(stats);
} else {
  const jobs = [];
  // 1. The six personalities at Normal, for their bands
  const ids = ROBOTS.map((r) => r.id);
  for (let k = 0; k < 4; k++) jobs.push({ name: 'bands', setup: ids.map((id) => [id, 'normal']), seed: `bands-${k}`, hands: HANDS / 4 });
  // 2. Difficulty: each personality rotates through Easy, Normal and Hard seats so style cancels out
  for (let k = 0; k < 6; k++) {
    const setup = ids.map((id, i) => [id, ['easy', 'normal', 'hard'][(i + k) % 3]]);
    jobs.push({ name: 'levels', setup, seed: `levels-${k}`, hands: HANDS / 6 });
  }
  const pool = Math.max(1, Math.min(cpus().length - 1, jobs.length));
  const results = [];
  let next = 0;
  const t0 = Date.now();
  await new Promise((done, fail) => {
    let running = 0;
    const launch = () => {
      if (next >= jobs.length) { if (running === 0) done(); return; }
      const job = jobs[next++];
      running++;
      const w = new Worker(new URL(import.meta.url), { workerData: job });
      w.once('message', (stats) => { results.push({ job, stats }); });
      w.once('error', fail);
      w.once('exit', () => { running--; launch(); });
    };
    for (let i = 0; i < pool; i++) launch();
  });
  let failed = false;
  const byId = {};
  for (const { job, stats } of results.filter((r) => r.job.name === 'bands')) {
    job.setup.forEach(([id], seat) => {
      const s = (byId[id] ??= { hands: 0, vpip: 0, pfr: 0, aggr: 0, calls: 0, net: 0, invalid: 0 });
      for (const k of Object.keys(s)) s[k] += stats[seat][k];
    });
  }
  console.log(`Personalities at Normal (${HANDS} hands):`);
  console.log('robot      VPIP   PFR    AF    bb/100  invalid');
  for (const [id, s] of Object.entries(byId)) {
    const vpip = (100 * s.vpip) / s.hands, pfr = (100 * s.pfr) / s.hands, af = s.aggr / Math.max(1, s.calls);
    const bb100 = (s.net / 10 / s.hands) * 100;
    const b = BANDS[id];
    const inBand = vpip >= b.vpip[0] && vpip <= b.vpip[1] && pfr >= b.pfr[0] && pfr <= b.pfr[1] && af >= b.af[0] && af <= b.af[1];
    if (!inBand || s.invalid) failed = true;
    console.log(`${id.padEnd(9)} ${vpip.toFixed(1).padStart(5)} ${pfr.toFixed(1).padStart(5)} ${af.toFixed(2).padStart(5)} ${bb100.toFixed(1).padStart(8)} ${String(s.invalid).padStart(7)} ${inBand ? '' : ' ← out of band ' + JSON.stringify(b)}`);
  }
  const levels = { easy: [], normal: [], hard: [] };
  for (const { job, stats } of results.filter((r) => r.job.name === 'levels')) {
    job.setup.forEach(([, level], seat) => levels[level].push({ net: stats[seat].net, hands: stats[seat].hands }));
  }
  console.log('\nDifficulty (each robot in turn at each level):');
  const rates = {};
  for (const [level, rows] of Object.entries(levels)) {
    const per = rows.map((r) => (r.net / 10 / r.hands) * 100);
    const mean = per.reduce((a, b) => a + b, 0) / per.length;
    const sd = Math.sqrt(per.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, per.length - 1));
    const ci = (1.96 * sd) / Math.sqrt(per.length);
    rates[level] = mean;
    console.log(`${level.padEnd(7)} ${mean.toFixed(1).padStart(7)} bb/100 ± ${ci.toFixed(1)}`);
  }
  if (!(rates.hard > rates.normal && rates.normal > rates.easy)) { failed = true; console.log('Expected Hard > Normal > Easy'); }
  console.log(`\n${results.length} tables, every chip kept, no hand stuck, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  process.exitCode = failed ? 1 : 0;
}
