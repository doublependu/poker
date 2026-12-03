// npm run lessons -- [profile] [ids…]: finishes every lesson (or the ones named) through the interface, as a learner who follows Pip:
// Next on every bubble, each quiz answer in turn until it's right, the pulsing or only allowed action button, and the hint when free to
// choose. Screenshots of each lesson's end go to recordings/lessons-<date>/.
import { serveDist, launchBrowser, openGame, screenshot, state, stamp, writeJson } from './lib.mjs';

const profile = process.argv[2] && !/^[bia]\d$|^drills$/.test(process.argv[2]) ? process.argv[2] : 'laptop';
const only = process.argv.slice(2).filter((a) => /^[bia]\d$|^drills$/.test(a));
const IDS = only.length ? only : ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'drills'];
const dir = `recordings/lessons-${stamp()}-${profile}`;

const server = await serveDist();
const browser = await launchBrowser();
const report = [];
try {
  const game = await openGame(browser, server.url, { profile, query: 'quality=medium', storage: { 'poker-settings': JSON.stringify({ sound: false, shuffle: 'off', speed: 'fast' }) } });
  const page = game.page;
  // Bubbles and bars are rebuilt as the lesson moves on; a click that misses is retried on the next pass
  const click = async (sel) => {
    const el = page.locator(sel).first();
    try {
      if (game.touch) await el.tap({ timeout: 2000 }); else await el.click({ timeout: 2000 });
      return true;
    } catch { return false; }
  };
  for (const id of IDS) {
    const started = Date.now();
    await page.evaluate(() => window.__poker.state());
    if (!(await page.locator('[data-lesson]').count())) {
      if (await page.locator('[data-go="learn"]').count()) await click('[data-go="learn"]');
      await page.waitForSelector('[data-lesson]', { timeout: 10000 });
    }
    await click(`[data-lesson="${id}"]`);
    await page.waitForFunction(() => !['learn', 'learn-loading'].includes(window.__poker.state().screen), null, { timeout: 10000 });
    let wrongTries = 0, steps = 0, result = 'timeout';
    const tried = new Map();
    while (Date.now() - started < 240000) {
      steps++;
      const s = await state(game);
      if (s.screen === 'lesson-done' || s.screen === 'learn') { result = 'done'; break; }
      if (game.errors.length) { result = 'error'; break; }
      const bubbleBtn = page.locator('[data-coach]:not([hidden]) [data-coach-btn]');
      const answers = page.locator('[data-coach]:not([hidden]) [data-answer]');
      const acts = page.locator('.actions:not([hidden]) .act-btn:not(:disabled)');
      if (await answers.count()) {
        const q = (await page.locator('[data-coach]').textContent()).slice(0, 80);
        const k = tried.get(q) ?? 0;
        tried.set(q, k + 1);
        if (k) wrongTries++;
        await click(`[data-coach]:not([hidden]) [data-answer="${k % (await answers.count())}"]`);
      } else if (await bubbleBtn.count()) {
        await click('[data-coach]:not([hidden]) [data-coach-btn]');
      } else if (await acts.count()) {
        const pulse = page.locator('.actions:not([hidden]) .act-btn.pulse:not(:disabled)');
        if (await pulse.count()) await click('.actions:not([hidden]) .act-btn.pulse:not(:disabled)');
        else if ((await acts.count()) === 1) await click('.actions:not([hidden]) .act-btn:not(:disabled)');
        else if (await page.locator('[data-hint]:not([hidden])').count()) {
          await click('[data-hint]');
          await page.waitForTimeout(150);
          if (await page.locator('.act-btn.pulse').count()) {
            await click('[data-coach]:not([hidden]) [data-coach-btn]').catch(() => {});
            await click('.actions:not([hidden]) .act-btn.pulse:not(:disabled)');
          }
        } else {
          // A lesson's "expect": try fold, then call/check, then raise, as a learner might
          const moves = ['fold', 'call', 'check', 'raise'];
          const k = tried.get('expect') ?? 0;
          tried.set('expect', k + 1);
          const m = page.locator(`.actions:not([hidden]) [data-move="${moves[k % 4]}"]:not(:disabled)`);
          if (await m.count()) await click(`.actions:not([hidden]) [data-move="${moves[k % 4]}"]:not(:disabled)`);
        }
      }
      await page.waitForTimeout(120);
    }
    await screenshot(game, `${dir}/${id}.png`);
    const row = { id, result, seconds: Math.round((Date.now() - started) / 1000), steps, wrongTries, errors: game.errors.splice(0) };
    report.push(row);
    console.log(JSON.stringify(row));
    if (await page.locator('[data-lesson-done]').count()) await click('[data-lesson-done] .chip-btn');
    else if (result !== 'done') {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      if (await page.locator('[data-go="leave"]').count()) await click('[data-go="leave"]');
    }
    await page.waitForTimeout(300);
  }
} finally {
  writeJson(`${dir}/report.json`, report);
  await browser.close();
  await server.close();
}
const failed = report.filter((r) => r.result !== 'done');
console.log(`${report.length - failed.length}/${report.length} lessons finished. ${dir}`);
if (failed.length) process.exitCode = 1;
