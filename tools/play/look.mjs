// npm run look -- [profile] [quality | all]: opens the build and takes screenshots of the menu and a hand, from the shuffle to the
// showdown's result card, at each level (all by default), into recordings/look-<date>-<profile>/. Also contrast crops at 1:1: your name
// plate, a robot's plate, the pot and bet tags, and the result card, each on the cream carpet, for checking the text stays readable.
import { serveDist, launchBrowser, openGame, screenshot, press, until, state, stamp } from './lib.mjs';

const profile = process.argv[2] ?? 'laptop';
const which = process.argv[3] ?? 'all';
const levels = which === 'all' ? ['low', 'medium', 'high'] : [which];
const dir = `recordings/look-${stamp()}-${profile}`;
const server = await serveDist();
const browser = await launchBrowser({ gpu: process.env.GPU ?? 'auto' });
const problems = [];

/** A 1:1 crop of an element and a margin of what's around it */
async function crop(game, selector, path, pad = 14) {
  const el = game.page.locator(selector).first();
  if (!(await el.count()) || !(await el.isVisible())) return false;
  const box = await el.boundingBox();
  if (!box) return false;
  const view = game.page.viewportSize();
  const x = Math.max(0, box.x - pad), y = Math.max(0, box.y - pad);
  await game.page.screenshot({ path, clip: { x, y, width: Math.min(view.width - x, box.width + pad * 2), height: Math.min(view.height - y, box.height + pad * 2) } });
  return true;
}

try {
  for (const quality of levels) {
    const at = (name) => `${dir}/${quality}-${name}.png`;
    const settings = JSON.stringify({ sound: false, hints: true, speed: 'normal', shuffle: 'full' });
    const game = await openGame(browser, server.url, { profile, query: `quality=${quality}&seed=look`, storage: { 'poker-settings': settings } });
    console.log(quality, 'interactive in', game.wallMs, 'ms', (await state(game)).interactiveMs?.toFixed(0), 'ms in page');
    await until(game, (s) => s.idleReady, { timeout: 20000 });
    await game.page.waitForTimeout(500);
    await screenshot(game, at('1-menu'));
    await press(game, '[data-go="cash"]');
    await press(game, '[data-table="low"]');
    await press(game, '[data-go="sit"]');
    await game.page.waitForTimeout(1500);
    await screenshot(game, at('2-shuffle'));
    await until(game, (s) => s.game?.hand?.mine?.length === 2, { timeout: 30000 });
    await game.page.waitForTimeout(1600);
    await screenshot(game, at('3-dealt'));
    await until(game, (s) => s.actionBar === 'turn', { timeout: 30000 });
    await screenshot(game, at('4-turn'));
    await crop(game, '.plate.mine', at('crop-your-plate'));
    await crop(game, '.plate:not(.mine)', at('crop-robot-plate'));
    await crop(game, '.bet-tag:not([hidden])', at('crop-bet'));
    // Check or call to the end, for the board and a showdown
    let flopShot = false;
    const end = Date.now() + 120000;
    for (;;) {
      const s = await state(game);
      const h = s.game?.hand;
      if (!flopShot && (h?.board?.length ?? 0) >= 3) {
        await game.page.waitForTimeout(1500);
        await screenshot(game, at('5-flop'));
        await crop(game, '.pot-tag:not([hidden])', at('crop-pot'));
        flopShot = true;
      }
      if (s.actionBar === 'result') break;
      if (Date.now() > end) { problems.push(`${quality}: no showdown in 2 minutes`); break; }
      if (s.actionBar === 'turn') await press(game, s.game.legal.check ? '[data-move="check"]' : '[data-move="call"]');
      await game.page.waitForTimeout(120);
    }
    if ((await state(game)).actionBar === 'result') {
      await game.page.waitForTimeout(800);
      await screenshot(game, at('6-showdown'));
      if (await game.page.locator('[data-why]').count()) await press(game, '[data-why]');
      await game.page.waitForTimeout(200);
      await crop(game, '.actions .result', at('crop-result'));
    }
    for (const e of game.errors) problems.push(`${quality}: ${e}`);
    await game.context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log('problems:', problems.length ? problems : 'none');
console.log(dir);
