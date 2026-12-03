// npm run viewports: the game at phone, tablet and desktop sizes in both orientations. At each it checks the menu and a hand: the canvas
// fills the screen, the action bar's buttons are all on screen and big enough to tap, nothing overflows and the page never zooms. On the
// phone it also turns the device mid-shuffle, mid-action and at showdown, and checks again. It reports how tall a board card's corner
// index is at each size, sweeps the mouse over the table (nothing may move), and checks zoom: wheel, drag and a tap on desktop sizes, a
// two-finger pinch and turning while zoomed on the phone. Screenshots go to recordings/viewports-<date>/.
import { serveDist, launchBrowser, openGame, press, until, screenshot, stamp, writeJson, state } from './lib.mjs';

const dir = `recordings/viewports-${stamp()}`;
const SIZES = ['small-phone', 'phone', 'phone-landscape', 'tablet', 'tablet-landscape', 'touch-laptop', 'laptop', 'desktop', 'ultrawide'];
const server = await serveDist();
const browser = await launchBrowser({ gpu: process.env.GPU ?? 'auto' });
const report = { sizes: {}, problems: [] };
// The index heights to reach at your seat's view
const INDEX_TARGETS = { laptop: 12, 'touch-laptop': 12, desktop: 16, 'phone-landscape': 10 };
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

/** The mouse swept over the table must move nothing: not the camera, not a card */
async function sweep(game, where) {
  const before = await state(game);
  const { width, height } = game.page.viewportSize();
  for (let k = 0; k <= 12; k++) await game.page.mouse.move(width * (0.1 + 0.8 * (k / 12)), height * (0.15 + 0.5 * ((k * 7) % 12) / 12), { steps: 3 });
  await game.page.waitForTimeout(200);
  const after = await state(game);
  if (JSON.stringify(before.camera) !== JSON.stringify(after.camera)) problem(where, `the camera moved with the mouse: ${before.camera} → ${after.camera}`);
  if (before.poseSum !== after.poseSum) problem(where, 'a card moved with the mouse');
}

/** Wheel towards the board, drag to pan, back with 0, a tap on the board to frame it, and back with a tap */
async function zoomDesktop(game, where) {
  const { width, height } = game.page.viewportSize();
  const z0 = (await state(game)).zoom.z;
  await game.page.mouse.move(width / 2, height * 0.42);
  for (let k = 0; k < 4; k++) { await game.page.mouse.wheel(0, -240); await game.page.waitForTimeout(60); }
  await game.page.waitForTimeout(600);
  const zoomed = await state(game);
  if (!(zoomed.zoom.z > z0 + 0.3)) problem(where, `the wheel didn't zoom (z ${zoomed.zoom.z})`);
  await screenshot(game, `${dir}/${where}-zoom-wheel.png`);
  await game.page.mouse.move(width / 2, height * 0.42);
  await game.page.mouse.down();
  await game.page.mouse.move(width / 2 + 120, height * 0.42 + 40, { steps: 8 });
  await game.page.mouse.up();
  await game.page.waitForTimeout(300);
  const panned = await state(game);
  if (JSON.stringify(panned.zoom.focus) === JSON.stringify(zoomed.zoom.focus)) problem(where, 'dragging didn\'t pan');
  await game.page.keyboard.press('0');
  await game.page.waitForTimeout(900);
  if ((await state(game)).zoom.z > 1.03) problem(where, '0 didn\'t go back');
  await game.page.mouse.click(width / 2, height * 0.42);
  await game.page.waitForTimeout(900);
  const framed = await state(game);
  if (!(framed.zoom.z > 1.1)) problem(where, `a tap on the board didn't frame it (z ${framed.zoom.z})`);
  await screenshot(game, `${dir}/${where}-zoom-tap.png`);
  await game.page.mouse.click(width / 2, height * 0.3);
  await game.page.waitForTimeout(900);
  if ((await state(game)).zoom.z > 1.03) problem(where, 'a tap while zoomed didn\'t go back');
}

/** Two fingers spreading over the board (CDP touch events), then turning the phone while zoomed */
async function zoomPinch(game, where) {
  const { width, height } = game.page.viewportSize();
  const cx = width / 2, cy = height * 0.4;
  const touch = (type, d) => game.cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }]
  });
  await touch('touchStart', 30);
  for (let d = 30; d <= 130; d += 10) { await touch('touchMove', d); await game.page.waitForTimeout(16); }
  await touch('touchEnd', 0);
  await game.page.waitForTimeout(400);
  const s = await state(game);
  if (!(s.zoom.z > 1.3)) problem(where, `pinching didn't zoom (z ${s.zoom.z})`);
  await screenshot(game, `${dir}/${where}-pinch.png`);
  const vp = game.page.viewportSize();
  await game.page.setViewportSize({ width: vp.height, height: vp.width });
  await game.page.waitForTimeout(800);
  const t = await state(game);
  if (!(t.zoom.z > 1.03)) problem(where, `turning lost the zoom (z ${t.zoom.z})`);
  await screenshot(game, `${dir}/${where}-pinch-turned.png`);
  await check(game, `${where} zoomed and turned`);
  await game.page.setViewportSize(vp);
  await game.page.waitForTimeout(500);
  await game.page.evaluate(() => window.__poker.zoom(1));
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
    await until(game, (s) => s.idleReady, { timeout: 20000 }).catch(() => {});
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
    const at = await state(game);
    report.sizes[name] = { indexPx: at.indexPx, flatBoard: at.smallBoard };
    console.log(name, 'board index', at.indexPx, 'px', at.smallBoard ? '(flat board shown)' : '');
    // Where the table's own cards are too small, the board is drawn again as flat cards with 19 px indices: that meets the target too
    if (INDEX_TARGETS[name] && at.indexPx < INDEX_TARGETS[name] && !at.smallBoard) problem(name, `a board card's index is ${at.indexPx} px tall, under the ${INDEX_TARGETS[name]} px target`);
    if (!game.touch) await sweep(game, `${name} mouse sweep`);
    if (['laptop', 'desktop'].includes(name)) await zoomDesktop(game, name);
    if (name === 'phone') await zoomPinch(game, name);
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
    report.sizes[name] = { ...report.sizes[name], errors: game.errors };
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
