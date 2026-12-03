// npm run mp -- [hands]: a room on a local p3p2 server (Docker, p3p2/p3p2:0.2.0), with a table screen, three players and two robots,
// each player in a browser profile of its own, playing through the interface. Along the way: a player reloads mid-hand, a player's
// connection drops, and the table screen (the dealer) freezes long enough for its hand to be voided. Checks that every page ends with the
// same table, that no chip appears or vanishes, and the privacy check: every frame each page receives is recorded, and no page may ever
// receive another player's hole cards, except for hands that were shown. Writes recordings/mp-<date>/report.json.
import { execFileSync } from 'node:child_process';
import { serveDist, launchBrowser, stamp, writeJson, screenshot } from './lib.mjs';

const HANDS = Number(process.argv[2] ?? process.env.HANDS ?? 50);
const IMAGE = 'p3p2/p3p2:0.2.0';
const PASSWORD = 'pw-local-test';
const dir = `recordings/mp-${stamp()}`;
const name = `poker-mp-${process.pid}`;
const port = 18000 + (process.pid % 1000);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function docker(...args) {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

const site = await serveDist(0);
const gameUrl = site.url.replace('127.0.0.1', '127.0.0.1');
docker('run', '-d', '--rm', '--name', name, '-p', `127.0.0.1:${port}:8080`, '-e', `P3P2_PUBLIC_URL=http://127.0.0.1:${port}`, '-e', 'P3P2_DATA_DIR=:memory:',
  '-e', `P3P2_OWNER_PASSWORD=${PASSWORD}`, '-e', 'P3P2_LOG_LEVEL=warn', IMAGE);
const server = `http://127.0.0.1:${port}`;
const browser = await launchBrowser();
const report = { hands: HANDS, problems: [], events: [] };
const problem = (text) => { report.problems.push(text); log('PROBLEM', text); };

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${server}/healthz`)).ok) break; } catch { /* starting */ }
    await sleep(500);
  }
  // The room, made in the server's portal by its owner
  const owner = await (await browser.newContext()).newPage();
  await owner.goto(`${server}/login`);
  await owner.getByLabel('Password').fill(PASSWORD);
  await owner.getByRole('button', { name: 'Log in' }).click();
  await owner.getByLabel('Game URL').fill(gameUrl);
  await owner.getByLabel('Room name').fill('Poker night');
  await owner.getByRole('button', { name: 'Create room' }).click();
  let invite = owner.getByLabel('Invite link', { exact: true });
  if (!(await invite.count())) await owner.getByRole('button', { name: 'Create invite' }).click();
  invite = await owner.getByLabel('Invite link', { exact: true }).inputValue();
  log('invite', invite);

  // Players, each a browser profile of its own; frames recorded from the start
  const pages = {};
  async function join(who) {
    const context = await browser.newContext({ viewport: { width: 1100, height: 700 } });
    await context.addInitScript(() => {
      localStorage.setItem('poker-save', JSON.stringify({ v: 1, bankroll: 10000, termsAccepted: true }));
      localStorage.setItem('poker-settings', JSON.stringify({ sound: false, shuffle: 'quick', speed: 'fast', room: { bb: 10, buyIn: 1000, seconds: 20, robots: 2, rebuy: true } }));
    });
    const page = await context.newPage();
    const p = { who, context, page, frames: [], errors: [], seen: {} };
    page.on('websocket', (ws) => ws.on('framereceived', (f) => p.frames.push(typeof f.payload === 'string' ? f.payload : Buffer.from(f.payload).toString('latin1'))));
    page.on('pageerror', (e) => p.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') p.errors.push(m.text()); });
    const url = new URL(invite);
    url.searchParams.set('test', '1');
    url.searchParams.set('quality', 'low');
    await page.goto(url.toString());
    await page.getByLabel('Your name').fill(who);
    await page.getByRole('button', { name: 'Join', exact: true }).click();
    await page.waitForFunction(() => window.__poker?.state().game?.mode === 'room', null, { timeout: 30000 });
    pages[who] = p;
    log(who, 'in the room');
    return p;
  }
  const st = (p) => p.page.evaluate(() => window.__poker.state()).catch(() => null);
  const clickText = (p, text) => p.page.getByRole('button', { name: text }).first().click({ timeout: 3000 }).then(() => true).catch(() => false);

  const tv = await join('Table');
  await clickText(tv, 'Use this screen as the table');
  await tv.page.waitForFunction(() => window.__poker.state().game?.screen, null, { timeout: 10000 });
  const players = [];
  for (const who of ['Ada', 'Bo', 'Cy']) {
    const p = await join(who);
    await clickText(p, 'Take a seat');
    await p.page.waitForFunction(() => window.__poker.state().game?.me >= 0, null, { timeout: 10000 });
    players.push(p);
  }
  await clickText(players[0], 'Deal');
  log('dealing');

  // Each player plays as a person: check or call mostly, sometimes raise or fold; rebuys and comes back
  const all = [tv, ...players];
  let lastNo = 0, reloaded = false, cut = false, frozen = false, shot = false;
  const started = Date.now();
  while (lastNo < HANDS && Date.now() - started < HANDS * 90000) {
    for (const p of all) {
      const s = await st(p);
      const g = s?.game;
      if (!g) continue;
      const h = g.hand;
      if (h) {
        // What this page held of its own cards, by hand, for the privacy check
        if (h.mine && h.mySalts) p.seen[h.no] = { mine: h.mine, salts: h.mySalts };
        if (h.no > lastNo) { lastNo = h.no; if (h.no % 5 === 0) log('hand', h.no); }
        if (h.shown) for (const q of all) if (q !== p) for (const [no, x] of Object.entries(q.seen)) if (Number(no) === h.no && x.shown === undefined) x.shown = null;
      }
      if (p === tv) continue;
      if (g.legal?.canAct && s.actionBar === 'turn') {
        const r = Math.random();
        const sel = r < 0.12 && !g.legal.check ? '[data-move="fold"]' : r > 0.9 && g.legal.canRaise ? '[data-move="raise"]' : g.legal.check ? '[data-move="check"]' : '[data-move="call"]';
        await p.page.locator(`.actions:not([hidden]) ${sel}`).click({ timeout: 1500 }).catch(() => {});
      } else if (s.actionBar === 'result') {
        // After a showdown: Next hand, or Rebuy if busted
        const sel = (await p.page.locator('.actions:not([hidden]) [data-next]').count()) ? '[data-next]' : '[data-result="rebuy"]';
        await p.page.locator(`.actions:not([hidden]) ${sel}`).first().click({ timeout: 1500 }).catch(() => {});
      } else if (s.actionBar === 'buttons') {
        await clickText(p, 'Rebuy 1,000') || await clickText(p, 'I’m back');
      }
    }
    // What each page shows, once, on the second hand's flop
    if (!shot) {
      const s = await st(tv);
      if (s?.game?.hand?.no >= 2 && s.game.hand.board.length >= 3) {
        shot = true;
        for (const p of all) await screenshot({ page: p.page }, `${dir}/${p.who}.png`);
      }
    }
    // Disruptions, once each
    if (!reloaded && lastNo >= 3) {
      reloaded = true;
      const p = players[1];
      log('reloading', p.who);
      report.events.push({ at: lastNo, what: `reload ${p.who}` });
      await p.page.reload();
      await p.page.waitForFunction(() => window.__poker?.state().game?.mode === 'room' && window.__poker.state().game.me >= 0, null, { timeout: 30000 })
        .catch(() => problem(`${p.who} didn’t come back to the room after a reload`));
    }
    if (!cut && lastNo >= 6) {
      cut = true;
      const p = players[2];
      log('cutting', p.who);
      report.events.push({ at: lastNo, what: `offline 6 s ${p.who}` });
      await p.context.setOffline(true);
      await sleep(6000);
      await p.context.setOffline(false);
    }
    if (!frozen && lastNo >= 9) {
      frozen = true;
      log('freezing the table screen');
      report.events.push({ at: lastNo, what: 'table screen frozen 40 s' });
      const cdp = await tv.context.newCDPSession(tv.page);
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
      await sleep(40000);
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    }
    await sleep(250);
  }
  log('played to hand', lastNo);
  if (lastNo < HANDS) problem(`only ${lastNo} of ${HANDS} hands were played`);

  // Let everything settle, then compare the pages
  await sleep(6000);
  const finals = {};
  for (const p of all) finals[p.who] = (await st(p))?.game;
  const tables = Object.entries(finals).map(([who, g]) => [who, JSON.stringify([g?.seats?.map((x) => x && [x.name, x.stack]), g?.chips])]);
  if (new Set(tables.map(([, t]) => t)).size !== 1) problem(`pages disagree about the table: ${JSON.stringify(tables)}`);
  const seqs = Object.values(finals).map((g) => g?.seq);
  if (new Set(seqs).size !== 1) problem(`pages are at different ops: ${seqs}`);
  report.final = finals.Table?.seats;

  // Privacy: a player's salts are the fingerprint of its sealed message; they may reach another page only in a show op. As a control,
  // shown hands must be found that way, or the check can't see anything.
  let shownFound = 0;
  for (const p of players) {
    for (const [no, x] of Object.entries(p.seen)) {
      for (const q of all) {
        if (q === p) continue;
        for (const salt of x.salts) {
          const frames = q.frames.filter((f) => f.includes(salt));
          const leaks = frames.filter((f) => !/"t":"show"/.test(f));
          shownFound += frames.length - leaks.length;
          if (leaks.length) problem(`${q.who} received ${p.who}’s hand ${no} outside a show: ${leaks[0].slice(0, 160)}`);
        }
      }
    }
  }
  report.shownFound = shownFound;
  if (!shownFound) problem('the privacy check found no shown hands at all, so it may not be reading the frames');
  report.frames = Object.fromEntries(all.map((p) => [p.who, p.frames.length]));
  report.handsSeen = Object.fromEntries(players.map((p) => [p.who, Object.keys(p.seen).length]));
  report.errors = Object.fromEntries(all.map((p) => [p.who, p.errors.slice(0, 5)]));
  for (const p of all) if (p.errors.length) problem(`${p.who}: ${p.errors[0]}`);
} catch (error) {
  problem(`stopped: ${error.message.split('\n')[0]}`);
} finally {
  writeJson(`${dir}/report.json`, report);
  await browser.close();
  await site.close();
  try { docker('rm', '-f', name); } catch { /* gone */ }
}
log(report.problems.length ? `${report.problems.length} problem(s)` : 'mp: ok', dir);
if (report.problems.length) process.exitCode = 1;
