// npm run balance: each play-script person against five robots at each difficulty, headless, in worker threads, with the targets from
// plan 0: bb/100 with a 95% interval, and how many hands a Novice's 1,000 buy-in lasts on Easy. HANDS=… per setup (default 24000).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';
import { runTable } from '../../src/bots/table-runner.js';
import { ROBOTS } from '../../src/bots/personalities.js';
import { seededRng } from '../../src/poker/deck.js';
import { STRATEGIES } from './strategies.mjs';

const HANDS = Number(process.env.HANDS ?? 24000);
const SPLIT = 8;
const LEVELS = (process.env.LEVELS ?? 'easy,normal,hard').split(',');
const TARGETS = { 'abc/easy': [15, 40], 'abc/normal': [-5, 15], 'abc/hard': [-20, 0], 'novice/easy': [-15, 10] };

if (!isMainThread) {
  const { who, level, k, hands, bust } = workerData;
  const robots = ROBOTS.slice(k % 6).concat(ROBOTS.slice(0, k % 6)).slice(0, 5);
  const players = [{ name: who, strategy: STRATEGIES[who] }, ...robots.map((persona) => ({ persona, level }))];
  if (bust) {
    let busted = null;
    runTable({ players, hands: 300, rng: seededRng(`bust-${k}`), stack: 1000, onHand: (state, n) => { if (busted === null && (state.seats[0]?.stack ?? 0) < 10) busted = n + 1; } });
    parentPort.postMessage({ busted: busted ?? 300 });
  } else {
    const per = [];
    runTable({ players, hands, rng: seededRng(`${who}-${level}-${k}`), stack: 1000, reset: true, onHand: (state) => {
      const h = state.hand;
      if (h.inHand[0]) per.push(((state.seats[0]?.stack ?? 0) - h.start[0]) / 10);
    } });
    let sum = 0, sq = 0;
    for (const x of per) { sum += x; sq += x * x; }
    parentPort.postMessage({ n: per.length, sum, sq });
  }
} else {
  const jobs = [];
  for (const who of ['abc', 'novice', 'aggro']) for (const level of LEVELS) for (let k = 0; k < SPLIT; k++) jobs.push({ who, level, k, hands: HANDS / SPLIT });
  if (LEVELS.includes('easy')) for (let k = 0; k < 36; k++) jobs.push({ who: 'novice', level: 'easy', k, bust: true });
  const results = [];
  let next = 0;
  const t0 = Date.now();
  await new Promise((done, fail) => {
    let running = 0;
    const launch = () => {
      if (next >= jobs.length) { if (!running) done(); return; }
      const job = jobs[next++];
      running++;
      const w = new Worker(new URL(import.meta.url), { workerData: job });
      w.once('message', (r) => results.push({ job, r }));
      w.once('error', fail);
      w.once('exit', () => { running--; launch(); });
    };
    for (let i = 0; i < Math.max(1, cpus().length - 1); i++) launch();
  });
  let failed = 0;
  for (const who of ['abc', 'novice', 'aggro']) {
    for (const level of LEVELS) {
      const rs = results.filter((x) => !x.job.bust && x.job.who === who && x.job.level === level).map((x) => x.r);
      const n = rs.reduce((a, r) => a + r.n, 0), sum = rs.reduce((a, r) => a + r.sum, 0), sq = rs.reduce((a, r) => a + r.sq, 0);
      const mean = sum / n, sd = Math.sqrt(sq / n - mean * mean);
      const bb100 = mean * 100, ci = (196 * sd) / Math.sqrt(n);
      const target = TARGETS[`${who}/${level}`];
      const ok = !target || (bb100 + ci >= target[0] && bb100 - ci <= target[1]);
      if (!ok) failed++;
      console.log(`${who.padEnd(7)} ${level.padEnd(7)} ${String(Math.round(bb100)).padStart(5)} ± ${String(Math.round(ci)).padStart(3)} bb/100 (${n} hands)  ${target ? `target ${target[0]} to ${target[1]}: ${ok ? 'ok' : 'OUT'}` : ''}`);
    }
  }
  const lasts = results.filter((x) => x.job.bust).map((x) => x.r.busted).sort((a, b) => a - b);
  if (lasts.length) {
    const mean = Math.round(lasts.reduce((a, b) => a + b, 0) / lasts.length);
    console.log(`novice on easy: a 1,000 buy-in lasts ${mean} hands on average (median ${lasts[lasts.length >> 1]}; 300 = never busted). Target: 30 or more. ${mean >= 30 ? 'ok' : 'OUT'}`);
    if (mean < 30) failed++;
  }
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (failed) { console.log(`${failed} outside target`); process.exitCode = 1; }
}
