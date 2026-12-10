// npm run lessons -- [profile] [ids…]: finishes every lesson (or the ones named) through the interface, as a learner who follows Pip:
// Next on every bubble, each quiz answer in turn until it's right, the pulsing or only allowed action button, and the hint when free to
// choose. Screenshots of each lesson's end go to recordings/lessons-<date>/. Along the way:
//   - Pip never covers a card: at every step, the bubble covers none of your cards, the board, shown hands or fanned outs (less than 10%
//     of any one card where the bubble is compact);
//   - Previous in b1: after the third picture, ‹ back to the first picture (Pip's second bubble) brings back its cards and words, and ›
//     as many times brings back the newest;
//   - Previous in i1: during the first quiz, ‹ back to the first bubble and › again, and the answer still goes through.
import { serveDist, launchBrowser, openGame, screenshot, state, stamp, writeJson } from './lib.mjs';
import { parseCards } from '../../src/poker/cards.js';

const profile = process.argv[2] && !/^[bia]\d$|^drills$/.test(process.argv[2]) ? process.argv[2] : 'laptop';
const only = process.argv.slice(2).filter((a) => /^[bia]\d$|^drills$/.test(a));
const IDS = only.length ? only : ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'drills'];
const dir = `recordings/lessons-${stamp()}-${profile}`;

const SEEN = ['mine', 'board', 'shown', 'fan'];
/**
 * The card on screen that Pip's bubble covers most: { share, kind, card, pip } (share 0 when none). As in the coach (`coverage`), a
 * shown hand drawn twice, on the table and on its plate, is as covered as its least covered copy.
 */
function covering(s) {
  const b = s.lesson?.coachRect;
  let worst = { share: 0 };
  if (!b) return worst;
  const round = (r) => [r.x, r.y, r.w, r.h].map(Math.round);
  const shareOf = (r) => {
    const w = Math.min(b.x + b.w, r.x + r.w) - Math.max(b.x, r.x), h = Math.min(b.y + b.h, r.y + r.h) - Math.max(b.y, r.y);
    return w > 0 && h > 0 ? (w * h) / Math.max(1, r.w * r.h) : 0;
  };
  const hands = new Map();
  for (const t of s.lesson.cardsOnScreen ?? []) {
    if (!SEEN.includes(t.kind)) continue;
    const share = shareOf(t.rect);
    if (t.kind === 'shown' && t.seat !== undefined) {
      const copies = hands.get(t.seat) ?? hands.set(t.seat, {}).get(t.seat);
      const copy = t.copy ?? 'table';
      if (!copies[copy] || share > copies[copy].share) copies[copy] = { share, rect: t.rect };
      continue;
    }
    if (share > worst.share) worst = { share: +share.toFixed(3), kind: t.kind, card: round(t.rect), pip: round(b) };
  }
  for (const copies of hands.values()) {
    const least = Object.values(copies).reduce((a, c) => (c.share < a.share ? c : a));
    if (least.share > worst.share) worst = { share: +least.share.toFixed(3), kind: 'shown', card: round(least.rect), pip: round(b) };
  }
  return worst;
}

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
    let wrongTries = 0, steps = 0, result = 'timeout', pipSteps = 0, worstCover = 0, previous = null;
    const covers = [];
    const tried = new Map();
    while (Date.now() - started < 240000) {
      steps++;
      const s = await state(game);
      if (s.screen === 'lesson-done' || s.screen === 'learn') { result = 'done'; break; }
      if (game.errors.length) { result = 'error'; break; }
      const bubbleBtn = page.locator('[data-coach]:not([hidden]) [data-coach-btn]');
      const answers = page.locator('[data-coach]:not([hidden]) [data-answer]');
      // A Pip step: once the bubble has been placed (it's placed again within 0.7 s as cards move), it must cover no card. Only a step
      // seen here is pressed below: one whose buttons come a moment later waits for the next time round, so none goes by unchecked
      const isStep = !!s.lesson?.coachRect && ((await answers.count()) > 0 || (await bubbleBtn.count()) > 0);
      if (isStep) {
        await page.waitForTimeout(800);
        const now = await state(game);
        if (now.lesson?.coachRect) {
          pipSteps++;
          const c = covering(now);
          worstCover = Math.max(worstCover, c.share);
          if (c.share > (now.lesson.compact ? 0.1 : 0.005)) {
            covers.push({ text: (now.lesson.coach ?? '').slice(0, 60), ...c, compact: now.lesson.compact });
            if (covers.length <= 3) await screenshot(game, `${dir}/${id}-cover-${covers.length}.png`);
          }
        }
      }
      // Previous in b1, after the third picture, and in i1 during the first quiz. b1 reads the bubble's words and its Next together: once
      // Next is pressed the words stay up without buttons as the next picture is laid, and the next words can come at any moment
      const live = await page.evaluate(() => { const el = document.querySelector('[data-coach]:not([hidden])'); return el?.querySelector('[data-coach-btn]') ? el.textContent : ''; });
      if (!previous && id === 'b1' && /A full house/.test(live)) previous = await pageBack(page, click, 1, 'Ah Kh Qh Jh Th', /straight flush/);
      if (!previous && id === 'i1' && (await answers.count())) previous = await pageBack(page, click, 0, null, /Where you sit matters/);
      const acts = page.locator('.actions:not([hidden]) .act-btn:not(:disabled)');
      if (await answers.count()) {
        if (isStep) {
          const q = (await page.locator('[data-coach]').textContent()).slice(0, 80);
          const k = tried.get(q) ?? 0;
          tried.set(q, k + 1);
          if (k) wrongTries++;
          await click(`[data-coach]:not([hidden]) [data-answer="${k % (await answers.count())}"]`);
        }
      } else if (await bubbleBtn.count()) {
        if (isStep) await click('[data-coach]:not([hidden]) [data-coach-btn]');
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
    const row = { id, result, seconds: Math.round((Date.now() - started) / 1000), steps, wrongTries, pipSteps, worstCover: +worstCover.toFixed(3), covers: covers.slice(0, 5), previous, errors: game.errors.splice(0) };
    if (covers.length) row.result = row.result === 'done' ? 'covered' : row.result;
    if (previous && !previous.ok) row.result = row.result === 'done' ? 'previous' : row.result;
    if ((id === 'b1' || id === 'i1') && !previous && row.result === 'done') row.result = 'previous';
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

/**
 * Pages back to history entry `to` (0: Pip's first bubble) and checks the bubble says `earlier` (and, for a picture, that its cards are
 * on the board again), then forward as many times to now, where the live bubble and the table must be as they were. (By entry, not a
 * count of presses: the lesson may have moved on a bubble while the step was being checked.)
 */
async function pageBack(page, click, to, cards, earlier) {
  const read = () => page.evaluate(() => { const s = window.__poker.state(); return { text: s.lesson?.coach ?? '', board: s.drawn.board, page: s.lesson?.page, history: s.lesson?.history }; });
  await page.waitForTimeout(600);
  const before = await read();
  const n = before.page - to;
  const out = { ok: false, steps: [] };
  for (let k = 0; k < n; k++) {
    // A compact bubble with nothing to press but ‹ folds it away: More opens it
    if (!(await page.locator('[data-coach]:not([hidden]) [data-coach-prev]').first().isVisible())) { await click('[data-coach]:not([hidden]) [data-coach-more]'); await page.waitForTimeout(150); }
    await click('[data-coach]:not([hidden]) [data-coach-prev]');
    await page.waitForTimeout(150);
  }
  const back = await read();
  out.steps.push({ page: back.page, history: back.history, text: back.text.slice(0, 50) });
  const answersBack = await page.locator('[data-coach]:not([hidden]) [data-answer]').count();
  const okBack = earlier.test(back.text) && /Earlier/.test(back.text) && !answersBack && (!cards || JSON.stringify(back.board) === JSON.stringify(parseCards(cards)));
  for (let k = 0; k < n; k++) { await click('[data-coach]:not([hidden]) [data-coach-next]'); await page.waitForTimeout(150); }
  const now = await read();
  out.steps.push({ page: now.page, text: now.text.slice(0, 50) });
  const okNow = now.text === before.text && JSON.stringify(now.board) === JSON.stringify(before.board) && !/Earlier/.test(now.text);
  out.ok = okBack && okNow;
  if (!out.ok) out.why = { okBack, okNow, back: back.board, before: before.board };
  return out;
}
