// npm run play -- [strategy] [difficulty] [hands] [profile]: a person playing the kitchen table in real Chrome, through the buttons
// (mouse, or taps on a touch profile), seeing only what the screen shows (?test=1). Strategies: abc, novice, aggro, clicker (strategies.mjs).
// Reports bb/100, hands per hour, time spent waiting for the robots, showdown %, whether the buy-in busted in the first 100 hands, the
// longest losing streak, and every console error. VIDEO=1 records the page. Writes recordings/play-<date>-<strategy>-<difficulty>/.
import { serveDist, launchBrowser, openGame, press, state, stamp, writeJson } from './lib.mjs';
import { STRATEGIES } from './strategies.mjs';

const who = process.argv[2] ?? 'abc';
const difficulty = process.argv[3] ?? 'normal';
const HANDS = Number(process.argv[4] ?? 40);
const profile = process.argv[5] ?? 'laptop';
const speed = process.env.SPEED ?? 'fast';
if (!STRATEGIES[who]) throw new Error(`No strategy "${who}": ${Object.keys(STRATEGIES).join(', ')}`);
const dir = `recordings/play-${stamp()}-${who}-${difficulty}`;
const BB = 10;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const server = await serveDist();
const browser = await launchBrowser({ gpu: process.env.GPU ?? 'auto' });
const report = { who, difficulty, profile, speed, hands: [], problems: [] };
const problem = (text) => { report.problems.push(text); log('PROBLEM', text); };
try {
  const settings = JSON.stringify({ sound: false, difficulty, speed, shuffle: 'quick' });
  const game = await openGame(browser, server.url, { profile, query: 'quality=low', storage: { 'poker-settings': settings }, video: process.env.VIDEO ? dir : null });
  await press(game, '[data-go="cash"]');
  await press(game, '[data-table="low"]');
  await press(game, '[data-go="sit"]');
  const t0 = Date.now();
  const spent = { mine: 0, robots: 0, table: 0 };
  let tick = Date.now(), current = null, lastNo = 0, streak = 0, longest = 0, busted = null, stuckSince = Date.now(), lastSeen = '';
  const finish = (h, s) => {
    const me = s.game.me;
    const stack = s.game.seats[me]?.stack ?? 0;
    const delta = stack - current.start + current.rebuys;
    const showdown = !!(h.shown?.[me] && !h.result?.byFolds);
    report.hands.push({ no: current.no, delta, showdown, mine: current.mine, board: current.board });
    streak = delta < 0 ? streak + 1 : 0;
    longest = Math.max(longest, streak);
  };
  while (report.hands.length < HANDS) {
    const s = await state(game);
    const g = s.game;
    const h = g?.hand;
    if (s.screen !== 'playing' && s.screen !== 'game') { if (Date.now() - stuckSince > 20000) { problem(`left the table: screen ${s.screen}`); break; } }
    // Where the time goes: your turn, robots thinking, or the table (shuffling, dealing, chips moving, between hands)
    const now = Date.now();
    spent[s.actionBar === 'turn' ? 'mine' : h?.phase === 'bet' && h.toAct !== g.me && h.toAct >= 0 ? 'robots' : 'table'] += now - tick;
    tick = now;
    const key = JSON.stringify([h?.no, h?.phase, h?.toAct, h?.board?.length, s.actionBar]);
    if (key !== lastSeen) { lastSeen = key; stuckSince = Date.now(); }
    else if (Date.now() - stuckSince > 45000) { problem(`nothing happened for 45 s: ${key}`); break; }
    if (h && h.no !== lastNo) {
      // A new hand: close the last one from what was on screen when it ended
      if (current?.ended) finish(current.ended, current.endState);
      lastNo = h.no;
      current = { no: h.no, start: (g.seats[g.me]?.stack ?? 0) + (h.bets?.[g.me] ?? 0), rebuys: 0, mine: null, board: [] };
      if ((h.no) % 10 === 0) log('hand', h.no);
    }
    if (current && h) {
      if (h.mine) current.mine = h.mine;
      current.board = h.board;
      if (h.phase === 'done' && !current.ended) { current.ended = h; current.endState = s; }
    }
    if (s.actionBar === 'turn' && g?.legal && h?.mine) {
      const opponents = h.inHand.filter((x, i) => x && !h.folded[i] && i !== g.me).length;
      const view = { hole: h.mine, board: h.board, legal: g.legal, pot: h.pot, toCall: g.legal.toCall, bb: BB, opponents, street: h.street };
      const d = STRATEGIES[who](view);
      if (d.move === 'bet' || d.move === 'raise') {
        const slider = game.page.locator('.actions input[type="range"]');
        if (await slider.count()) await slider.fill(String(d.to));
        await press(game, '[data-move="raise"]');
      } else await press(game, `[data-move="${d.move === 'check' && !g.legal.check ? 'call' : d.move}"]`);
    } else if (s.actionBar === 'result' && await game.page.locator('.actions:not([hidden]) [data-next]').count()) {
      // After a showdown: Next hand
      await press(game, '[data-next]');
    } else if (s.actionBar === 'buttons' || s.actionBar === 'result') {
      const rebuy = game.page.getByRole('button', { name: /^Rebuy/ });
      if (await rebuy.count()) {
        if (busted === null && report.hands.length < 100) busted = report.hands.length + 1;
        if (current) current.rebuys += 400;
        await rebuy.first().click();
      }
    }
    await game.page.waitForTimeout(120);
  }
  const ms = Date.now() - t0;
  const hands = report.hands.length;
  const net = report.hands.reduce((a, x) => a + x.delta, 0);
  const per = report.hands.map((x) => x.delta / BB);
  const mean = net / BB / Math.max(1, hands), sd = Math.sqrt(per.reduce((a, x) => a + (x - mean) ** 2, 0) / Math.max(1, hands));
  report.summary = {
    hands, bb100: Math.round(mean * 100), ci: Math.round((196 * sd) / Math.sqrt(Math.max(1, hands))),
    handsPerHour: Math.round((hands / ms) * 3600000), secondsPerHand: +(ms / 1000 / Math.max(1, hands)).toFixed(1),
    secondsPerHandRobotsThinking: +(spent.robots / 1000 / Math.max(1, hands)).toFixed(1),
    secondsPerHandTable: +(spent.table / 1000 / Math.max(1, hands)).toFixed(1),
    showdowns: `${Math.round((report.hands.filter((x) => x.showdown).length / Math.max(1, hands)) * 100)}%`,
    bustedIn100: busted, longestLosingStreak: longest
  };
  report.errors = game.errors;
  for (const e of game.errors) problem(e);
  log(JSON.stringify(report.summary));
  await game.context.close();
} catch (error) {
  problem(`stopped: ${error.message.split('\n')[0]}`);
} finally {
  writeJson(`${dir}/report.json`, report);
  await browser.close();
  await server.close();
}
log(report.problems.length ? `${report.problems.length} problem(s)` : 'play: ok', dir);
if (report.problems.length) process.exitCode = 1;
