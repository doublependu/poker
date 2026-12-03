// npm run reel -- [profile] [levels]: a reel for reviewing the table's motion. At each level (low,medium,high by default) it records, in
// one video: every shuffle show in turn (the new pack, the air riffle, the wash, the strip and spring, the helix), then a hand played
// all in preflop until one runs out with the turn and river squeezed, to the showdown. Also a still of the showdown's result card.
// Writes recordings/reel-<date>-<profile>/<level>.webm and <level>-showdown.png. recordings/ isn't committed.
import { renameSync, rmSync, mkdirSync } from 'node:fs';
import { serveDist, launchBrowser, openGame, press, state, stamp, screenshot } from './lib.mjs';

const profile = process.argv[2] ?? 'laptop';
const levels = (process.argv[3] ?? 'low,medium,high').split(',');
const dir = `recordings/reel-${stamp()}-${profile}`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const server = await serveDist();
const browser = await launchBrowser({ gpu: process.env.GPU ?? 'auto' });
const problems = [];

try {
  for (const level of levels) {
    const raw = `${dir}/raw-${level}`;
    mkdirSync(raw, { recursive: true });
    const settings = JSON.stringify({ sound: false, speed: 'normal', shuffle: 'full' });
    const game = await openGame(browser, server.url, { profile, query: `quality=${level}`, storage: { 'poker-settings': settings }, video: raw });
    const page = game.page;
    // The shows, at the menu with its panel out of the way
    const hide = await page.addStyleTag({ content: '.panel, .screen, #version { visibility: hidden !important; }' });
    for (const show of ['pack', 'riffle', 'wash', 'strip', 'helix']) {
      log(level, show);
      await page.evaluate((name) => window.__poker.show(name), show);
      await page.waitForTimeout(700);
    }
    await hide.evaluate((el) => el.remove());
    // A hand: all in before the flop until someone calls, so the turn and river are squeezed
    await press(game, '[data-go="cash"]');
    await press(game, '[data-table="low"]');
    await press(game, '[data-go="sit"]');
    let runout = false;
    const end = Date.now() + 240000;
    while (Date.now() < end) {
      const s = await state(game);
      const h = s.game?.hand;
      if (s.actionBar === 'result') {
        const board = h?.board?.length ?? 0;
        if (board === 5 && h?.shown?.filter(Boolean).length >= 2) { runout = true; break; }
        if (await page.locator('.actions [data-next]').count()) await press(game, '[data-next]');
        else await page.getByRole('button', { name: /^Rebuy/ }).first().click().catch(() => {});
      } else if (s.actionBar === 'turn') {
        if (await page.locator('[data-preset="All in"]').count()) {
          await press(game, '[data-preset="All in"]');
          await press(game, '[data-move="raise"]');
        } else await press(game, s.game.legal.check ? '[data-move="check"]' : '[data-move="call"]');
      } else if (s.actionBar === 'buttons' || s.actionBar === 'result') {
        const rebuy = page.getByRole('button', { name: /^Rebuy/ });
        if (await rebuy.count()) await rebuy.first().click();
      }
      await page.waitForTimeout(120);
    }
    if (!runout) problems.push(`${level}: no all-in runout in 4 minutes`);
    await page.waitForTimeout(1500);
    await screenshot(game, `${dir}/${level}-showdown.png`);
    for (const e of game.errors) problems.push(`${level}: ${e}`);
    // The game page's own video: the first context also records the browser's short warm-up page
    const video = await page.video()?.path();
    await game.context.close();
    if (video) renameSync(video, `${dir}/${level}.webm`);
    else problems.push(`${level}: no video`);
    rmSync(raw, { recursive: true, force: true });
    log(level, 'done', runout ? 'with a squeezed runout' : 'without a runout');
  }
} finally {
  await browser.close();
  await server.close();
}
log('problems:', problems.length ? problems : 'none');
log(dir);
