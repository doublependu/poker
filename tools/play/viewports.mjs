// npm run viewports: the game at phone, tablet and desktop sizes in both orientations. At each it checks the menu and a hand: the canvas
// fills the screen, the action bar's buttons are all on screen and big enough to tap, nothing overflows and the page never zooms. On the
// phone it also turns the device mid-shuffle, mid-action and at showdown, and checks again. Screenshots go to recordings/viewports-<date>/.
import { serveDist, launchBrowser, openGame, press, until, screenshot, stamp, writeJson } from './lib.mjs';

const dir = `recordings/viewports-${stamp()}`;
const SIZES = ['small-phone', 'phone', 'phone-landscape', 'tablet', 'tablet-landscape', 'touch-laptop', 'laptop', 'desktop', 'ultrawide'];
const server = await serveDist();
const browser = await launchBrowser({ gpu: process.env.GPU ?? 'auto' });
const report = { sizes: {}, problems: [] };
const problem = (where, text) => { report.problems.push(`${where}: ${text}`); console.log('PROBLEM', where, text); };

/** Layout checks, run in the page */
async function check(game, where) {
  const r = await game.page.evaluate(() => {
    const w = innerWidth, h = innerHeight;
    const canvas = document.querySelector('canvas')?.getBoundingClientRect();
    const out = [];
    if (!canvas || Math.abs(canvas.width - w) > 1 || Math.abs(canvas.height - h) > 1) out.push(`canvas ${canvas?.width}×${canvas?.height} on a ${w}×${h} screen`);
    if (document.documentElement.scrollWidth > w + 1) out.push(`page ${document.documentElement.scrollWidth}px wide on a ${w}px screen`);
    if (document.documentElement.scrollHeight > h + 1) out.push(`page ${document.documentElement.scrollHeight}px tall on a ${h}px screen`);
    if (visualViewport && Math.abs(visualViewport.scale - 1) > 0.01) out.push(`zoomed to ${visualViewport.scale}`);
    for (const b of document.querySelectorAll('.actions:not([hidden]) button, .panel:not([hidden]) .box button')) {
      const r = b.getBoundingClientRect();
      if (!r.width) continue;
      const panel = b.closest('.panel');
      // Panels may scroll; the action bar may not
      if (!panel && (r.left < -1 || r.top < -1 || r.right > w + 1 || r.bottom > h + 1)) out.push(`button "${b.textContent.trim().slice(0, 20)}" off screen at ${Math.round(r.left)},${Math.round(r.top)}`);
      if (!panel && b.closest('.actions') && matchMedia('(pointer: coarse)').matches && r.height < 32) out.push(`button "${b.textContent.trim().slice(0, 20)}" only ${Math.round(r.height)}px tall to tap`);
      if (panel && (r.right > w + 1 || r.left < -1)) out.push(`menu button "${b.textContent.trim().slice(0, 20)}" cut off at the side`);
    }
    return out;
  });
  for (const x of r) problem(where, x);
  return r;
}

async function turn(game, where) {
  const vp = game.page.viewportSize();
  await game.page.setViewportSize({ width: vp.height, height: vp.width });
  await game.page.waitForTimeout(700);
  await screenshot(game, `${dir}/${where}.png`);
  await check(game, where);
}

try {
  for (const profile of SIZES) {
    const game = await openGame(browser, server.url, { profile, query: 'quality=low', storage: { 'poker-settings': JSON.stringify({ sound: false, speed: 'normal' }) } });
    const name = profile;
    await until(game, (s) => s.roomReady, { timeout: 20000 }).catch(() => {});
    await screenshot(game, `${dir}/${name}-1-menu.png`);
    await check(game, `${name} menu`);
    await press(game, '[data-go="cash"]');
    await press(game, '[data-table="low"]');
    await screenshot(game, `${dir}/${name}-2-buyin.png`);
    await check(game, `${name} buy-in`);
    await press(game, '[data-go="sit"]');
    const rotate = profile === 'phone';
    if (rotate) { await game.page.waitForTimeout(800); await turn(game, `${name}-turned-shuffling`); }
    await until(game, (s) => s.actionBar === 'turn', { timeout: 60000 });
    await game.page.waitForTimeout(300);
    await screenshot(game, `${dir}/${name}-3-turn.png`);
    await check(game, `${name} your turn`);
    if (rotate) await turn(game, `${name}-turned-your-turn`);
    // Call down to a showdown (or the end of the hand)
    for (let k = 0; k < 40; k++) {
      const s = await game.page.evaluate(() => window.__poker.state());
      if (s.game?.hand?.phase === 'done' || s.game?.hand?.phase === 'showdown') break;
      if (s.actionBar === 'turn') await press(game, '[data-move="check"], [data-move="call"]');
      await game.page.waitForTimeout(250);
    }
    await screenshot(game, `${dir}/${name}-4-end.png`);
    if (rotate) await turn(game, `${name}-turned-showdown`);
    report.sizes[name] = { errors: game.errors };
    for (const e of game.errors) problem(name, e);
    await game.context.close();
    console.log(name, 'done');
  }
} catch (error) {
  problem('run', error.message.split('\n')[0]);
} finally {
  writeJson(`${dir}/report.json`, report);
  await browser.close();
  await server.close();
}
console.log(report.problems.length ? `${report.problems.length} problem(s)` : 'viewports: ok', dir);
if (report.problems.length) process.exitCode = 1;
