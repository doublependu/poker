// npm run look -- [profile] [quality]: opens the build, takes screenshots of the menu and a few moments of a hand into recordings/look/.
import { serveDist, launchBrowser, openGame, screenshot, press, until, state, stamp } from './lib.mjs';

const profile = process.argv[2] ?? 'laptop';
const quality = process.argv[3] ?? 'high';
const dir = `recordings/look-${stamp()}-${profile}-${quality}`;
const server = await serveDist();
const browser = await launchBrowser({ gpu: process.env.GPU ?? 'auto' });
try {
  const game = await openGame(browser, server.url, { profile, query: `quality=${quality}&seed=look` });
  console.log('interactive in', game.wallMs, 'ms', (await state(game)).interactiveMs?.toFixed(0), 'ms in page');
  await until(game, (s) => s.roomReady, { timeout: 20000 });
  await game.page.waitForTimeout(500);
  await screenshot(game, `${dir}/1-menu.png`);
  await press(game, '[data-go="cash"]');
  await press(game, '[data-table="low"]');
  await press(game, '[data-go="sit"]');
  await game.page.waitForTimeout(900);
  await screenshot(game, `${dir}/2-shuffle.png`);
  await until(game, (s) => s.game?.hand?.mine?.length === 2, { timeout: 20000 });
  await game.page.waitForTimeout(1200);
  await screenshot(game, `${dir}/3-dealt.png`);
  await until(game, (s) => s.actionBar === 'turn', { timeout: 30000 });
  await screenshot(game, `${dir}/4-turn.png`);
  await press(game, '[data-move="call"], [data-move="check"]');
  await until(game, (s) => (s.game?.hand?.board?.length ?? 0) >= 3 || s.game?.hand?.phase === 'done', { timeout: 30000 });
  await game.page.waitForTimeout(1500);
  await screenshot(game, `${dir}/5-flop.png`);
  console.log(JSON.stringify((await state(game)).game?.hand));
  console.log('errors:', game.errors);
} finally {
  await browser.close();
  await server.close();
}
console.log(dir);
