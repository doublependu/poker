// npm run perf: frame times while the cards move (shuffle, deal, a showdown) at each graphics level, with the CPU slowed 4× and 6×, and
// drawn in software (SwiftShader, a stand-in for the weakest GPUs). A frame is "long" over 50 ms; cards sliding under 30 frames a second
// look broken, so p95 should stay under 33 ms where the level is meant to run. Also what the GPU holds: textures (estimated MB), draw
// calls and triangles. Writes recordings/perf-<date>.json.
import { serveDist, launchBrowser, openGame, press, until, stamp, writeJson } from './play/lib.mjs';

const LEVELS = (process.env.LEVELS ?? 'low,medium,high').split(',');
// CONDITIONS=gpu:1,software:1 picks some
const CONDITIONS = (process.env.CONDITIONS ?? 'gpu:1,gpu:4,gpu:6,software:1').split(',').map((c) => { const [g, x] = c.split(':'); return [g, Number(x)]; });
const server = await serveDist();
const rows = [];

async function measure(game, ms) {
  return game.page.evaluate((ms) => new Promise((done) => {
    const gaps = [];
    const f0 = window.__poker.state().frames;
    let last = performance.now();
    const end = last + ms;
    const step = (t) => {
      gaps.push(t - last);
      last = t;
      if (t < end) requestAnimationFrame(step);
      else done({ gaps, drawn: window.__poker.state().frames - f0 });
    };
    requestAnimationFrame(step);
  }), ms);
}

const summary = ({ gaps, drawn }) => {
  const s = gaps.slice(1).sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0;
  return { fps: Math.round(1000 / (s.reduce((a, b) => a + b, 0) / Math.max(1, s.length))), p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), long: s.filter((x) => x > 50).length, drawn };
};

for (const [gpu, cpu] of CONDITIONS) {
  const browser = await launchBrowser({ gpu });
  for (const level of LEVELS) {
    const game = await openGame(browser, server.url, { profile: 'laptop', query: `quality=${level}`, storage: { 'poker-settings': JSON.stringify({ sound: false, speed: 'normal', shuffle: 'full' }) } });
    try {
      await until(game, (s) => s.idleReady, { timeout: 30000 }).catch(() => {});
      if (cpu > 1) await game.cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
      await press(game, '[data-go="cash"]');
      await press(game, '[data-table="low"]');
      await press(game, '[data-go="sit"]');
      const shuffle = summary(await measure(game, 2500));
      const deal = summary(await measure(game, 2500));
      await until(game, (s) => s.actionBar === 'turn', { timeout: 90000 });
      await press(game, '[data-move="call"], [data-move="check"]');
      const play = summary(await measure(game, 4000));
      const memory = await game.page.evaluate(() => window.__poker.memory());
      const row = { gpu, cpu, level, shuffle, deal, play, renderMs: +(await game.page.evaluate(() => window.__poker.state().lastFrameMs)).toFixed(2), memory, errors: game.errors.slice(0, 3) };
      rows.push(row);
      console.log(`${gpu.padEnd(8)} cpu×${cpu} ${level.padEnd(6)} shuffle p95 ${String(shuffle.p95).padStart(5)} ms ${String(shuffle.fps).padStart(3)} fps · deal p95 ${String(deal.p95).padStart(5)} ms · play p95 ${String(play.p95).padStart(5)} ms · long ${shuffle.long + deal.long + play.long} · textures ${memory.textureMB} MB, ${memory.calls} draws, ${memory.triangles} tris`);
    } catch (error) {
      console.log(gpu, cpu, level, 'failed:', error.message.split('\n')[0]);
      rows.push({ gpu, cpu, level, failed: error.message.split('\n')[0] });
    }
    await game.context.close();
  }
  await browser.close();
}
await server.close();
writeJson(`recordings/perf-${stamp()}.json`, rows);
