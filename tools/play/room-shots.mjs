// node tools/play/room-shots.mjs [quality]: the room from a few places, for checking how it looks.
import { serveDist, launchBrowser, openGame, screenshot, until, stamp } from './lib.mjs';

const quality = process.argv[2] ?? 'high';
const dir = `recordings/room-${stamp()}-${quality}`;
const server = await serveDist();
const browser = await launchBrowser();
try {
  const game = await openGame(browser, server.url, { profile: 'laptop', query: `quality=${quality}` });
  await until(game, (s) => s.roomReady, { timeout: 20000 });
  await game.page.evaluate(() => document.querySelector('.panel')?.remove());
  const shots = { wide: [[0, 2.2, 3.0], [0, 0.7, -0.8]], corner: [[2.6, 1.9, 2.6], [-0.6, 0.6, -1]], fire: [[0, 1.3, 0.6], [0, 0.7, -2.6]], robot: [[0.6, 1.25, 0.1], [0, 1.0, -0.95]] };
  for (const [name, [p, t]] of Object.entries(shots)) {
    await game.page.evaluate(([p, t]) => window.__poker.look(p, t), [p, t]);
    await game.page.waitForTimeout(400);
    await screenshot(game, `${dir}/${name}.png`);
  }
  console.log('errors:', game.errors);
} finally {
  await browser.close();
  await server.close();
}
console.log(dir);
