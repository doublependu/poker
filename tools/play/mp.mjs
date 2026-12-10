// npm run mp -- [handsA] [handsB]: two rooms on a local p3p2 server (Docker, p3p2/p3p2:0.2.0), each player in a browser profile of its
// own, playing through the interface.
//   Room A, with no table screen: Ada opens it and deals while she plays; Bo and Cy (on a phone) join, with one robot. Cy's page goes to
//   the background for two hands and must catch up within 3 s of coming back, without replaying. Bo presses Deal from my page and deals a
//   hand; then Bo's page closes, Ada's page deals the hand after, and Bo comes back.
//   Room B: a table screen, three players and two robots. A player reloads mid-hand, a player's connection drops, and the table screen
//   (the dealer) freezes long enough for its hand to be voided.
// Checked in both, on every page:
//   - what it draws matches the room's state once its queue is empty (the board, the cards at each seat, your own cards, shown hands,
//     every chip pile);
//   - after a showdown, each player with chips sees the result card, and the next hand starts within 2 s of the last Next hand;
//   - the status line is never empty, and while Bo acts Bo's page says "Your turn" and the others "Bo to act";
//   - every page ends with the same table and no chip appears or vanishes;
//   - privacy: every frame each page receives is recorded, and no page may receive another player's hole cards outside a show.
// Screenshots of every page at hand 2's flop and at a showdown. Writes recordings/mp-<date>/report.json.
import { execFileSync } from 'node:child_process';
import { serveDist, launchBrowser, stamp, writeJson, screenshot } from './lib.mjs';

const HANDS_A = Number(process.argv[2] ?? process.env.HANDS_A ?? 20);
const HANDS_B = Number(process.argv[3] ?? process.env.HANDS_B ?? 12);
const IMAGE = 'p3p2/p3p2:0.2.0';
const PASSWORD = 'pw-local-test';
const dir = `recordings/mp-${stamp()}`;
const name = `poker-mp-${process.pid}`;
const port = 18000 + (process.pid % 1000);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// How long after the last Next hand the next hand may take to start, and how long a page that comes back may take to catch up
const NEXT_MS = 2000;
const CATCH_UP_MS = 3000;
// Polling adds up to this much to a measured time
const POLL_SLACK = 600;

function docker(...args) {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

const site = await serveDist(0);
const gameUrl = site.url;
docker('run', '-d', '--rm', '--name', name, '-p', `127.0.0.1:${port}:8080`, '-e', `P3P2_PUBLIC_URL=http://127.0.0.1:${port}`, '-e', 'P3P2_DATA_DIR=:memory:',
  '-e', `P3P2_OWNER_PASSWORD=${PASSWORD}`, '-e', 'P3P2_LOG_LEVEL=warn', IMAGE);
const server = `http://127.0.0.1:${port}`;
const browser = await launchBrowser();
const report = { hands: { A: HANDS_A, B: HANDS_B }, problems: [], events: [], rooms: {} };
const problem = (text) => { if (report.problems.includes(text)) return; report.problems.push(text); log('PROBLEM', text); };

/** A page's document.hidden, faked: the page sees itself in the background (as p3p2 does), and its frames stop until it's back */
const HIDE_SCRIPT = () => {
  const raf = window.requestAnimationFrame.bind(window);
  const queue = [];
  window.__hidden = false;
  window.requestAnimationFrame = (f) => (window.__hidden ? (queue.push(f), 0) : raf(f));
  window.__hide = (on) => {
    window.__hidden = on;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => on });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (on ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
    if (!on) for (const f of queue.splice(0)) raf(f);
  };
};

async function makeRoom(owner, roomName) {
  await owner.goto(`${server}/`);
  await owner.getByLabel('Game URL').fill(gameUrl);
  await owner.getByLabel('Room name').fill(roomName);
  await owner.getByRole('button', { name: 'Create room' }).click();
  let invite = owner.getByLabel('Invite link', { exact: true });
  await invite.or(owner.getByRole('button', { name: 'Create invite' })).first().waitFor({ timeout: 10000 });
  if (!(await invite.count())) await owner.getByRole('button', { name: 'Create invite' }).click();
  invite = await owner.getByLabel('Invite link', { exact: true }).inputValue();
  log(roomName, invite);
  return invite;
}

/** One person's browser profile, its frames recorded from the start */
async function profile(who, robots, { phone = false } = {}) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1100, height: 700 } });
  await context.addInitScript((robotsWanted) => {
    localStorage.setItem('poker-save', JSON.stringify({ v: 1, bankroll: 10000, termsAccepted: true }));
    localStorage.setItem('poker-settings', JSON.stringify({ sound: false, shuffle: 'quick', speed: 'fast', room: { bb: 10, buyIn: 1000, seconds: 20, robots: robotsWanted, rebuy: true } }));
  }, robots);
  await context.addInitScript(HIDE_SCRIPT);
  return { who, context, page: null, frames: [], errors: [], seen: {}, results: {}, here: true };
}

async function openPage(p, invite) {
  const page = await p.context.newPage();
  p.page = page;
  page.on('websocket', (ws) => {
    // The last frames each way, kept for a socket the server closes
    const last = [];
    const keep = (dir, f) => { last.push(`${Date.now() % 100000} ${dir} ${(typeof f.payload === 'string' ? f.payload : `<binary ${f.payload.length}>`).slice(0, 160)}`); if (last.length > 12) last.shift(); };
    (p.sockets ??= []).push({ at: Date.now(), open: true });
    ws.on('close', () => p.sockets.push({ at: Date.now(), open: false, last: [...last] }));
    ws.on('framesent', (f) => keep('>', f));
    ws.on('framereceived', (f) => { keep('<', f); p.frames.push(typeof f.payload === 'string' ? f.payload : Buffer.from(f.payload).toString('latin1')); });
  });
  page.on('pageerror', (e) => p.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') p.errors.push(m.text()); });
  const url = new URL(invite);
  url.searchParams.set('test', '1');
  url.searchParams.set('quality', 'low');
  await page.goto(url.toString());
  await page.getByLabel('Your name').fill(p.who);
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await page.waitForFunction(() => window.__poker?.state().game?.mode === 'room', null, { timeout: 30000 });
  log(p.who, 'in the room');
}

const st = (p) => (p.page && !p.page.isClosed() ? p.page.evaluate(() => window.__poker.state()).catch(() => null) : null);
const clickText = (p, text) => p.page.getByRole('button', { name: text }).first().click({ timeout: 3000 }).then(() => true).catch(() => false);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** What a page draws against the room's state, as it holds it: a list of differences */
function differences(s) {
  const g = s.game, d = s.drawn, h = g.hand;
  const out = [];
  const seats = g.seats;
  seats.forEach((p, k) => { if ((p?.stack ?? 0) !== d.stacks[k]) out.push(`seat ${k + 1}'s stack ${d.stacks[k]}, not ${p?.stack ?? 0}`); });
  if (!h) return out;
  const live = h.phase !== 'done';
  seats.forEach((p, k) => { const want = live ? h.bets[k] : 0; if (want !== d.bets[k]) out.push(`seat ${k + 1}'s bet ${d.bets[k]}, not ${want}`); });
  const middle = live ? h.middle : 0;
  if (middle !== d.pot) out.push(`pot ${d.pot}, not ${middle}`);
  if (h.voided) return out;
  if (!same(d.board, h.board)) out.push(`board ${d.board}, not ${h.board}`);
  h.inHand.forEach((x, k) => {
    const want = x && !h.folded[k] && !h.mucked[k] ? 2 : 0;
    if (d.seats[k] !== want) out.push(`seat ${k + 1} has ${d.seats[k]} cards, not ${want}`);
  });
  if (g.me >= 0 && h.inHand[g.me] && !h.folded[g.me] && !h.mucked[g.me] && h.mine && !same(d.mine, h.mine)) out.push(`your cards ${d.mine}, not ${h.mine}`);
  h.shown.forEach((c, k) => { if (c && k !== g.me && !h.mucked[k] && !h.folded[k] && !same(d.shown[k], c)) out.push(`seat ${k + 1} shows ${d.shown[k]}, not ${c}`); });
  return out;
}

/**
 * Plays a room to `hands`, checking as it goes. `script(pass)` runs once per pass for the room's own events (disruptions); it gets the
 * pass's states and the hand number.
 */
async function play(label, all, players, hands, script) {
  const r = { label, hands: 0, drawnChecks: 0, statusChecks: 0, nextHand: [], resultMissed: [], catchUps: [], dealers: {} };
  report.rooms[label] = r;
  const track = new Map(all.map((p) => [p, { seq: -1, since: Date.now(), bad: null, statusBad: null }]));
  let lastNo = 0;
  // After a showdown: when each page last pressed Next hand, and who was waited for
  const ends = {};
  const started = Date.now();
  while (lastNo < hands && Date.now() - started < hands * 90000) {
    const states = new Map();
    for (const p of all) states.set(p, await st(p));
    const now = Date.now();
    for (const p of all) {
      const s = states.get(p);
      const g = s?.game;
      if (!g || !p.here || p.hidden) continue;
      const h = g.hand;
      const t = track.get(p);
      if (g.seq !== t.seq) { t.seq = g.seq; t.since = now; }
      if (h) {
        if (h.mine && h.mySalts) p.seen[h.no] = { mine: h.mine, salts: h.mySalts };
        if (h.no > lastNo) {
          lastNo = h.no;
          r.hands = lastNo;
          if (h.no % 5 === 0) log(label, 'hand', h.no);
          // The hand before ended at a showdown: how long after the last Next hand this one started, by the page's own clock
          const e = ends[h.no - 1];
          if (e?.lastPress && !e.timed) {
            e.timed = true;
            const seen = [...states.values()].map((x) => x?.game?.startedAt).filter((x) => x?.no === h.no).map((x) => x.at);
            const ms = (seen.length ? Math.min(...seen) : now) - e.lastPress;
            r.nextHand.push(ms);
            if (ms > NEXT_MS + POLL_SLACK) {
              problem(`${label}: hand ${h.no} started ${ms} ms after the last Next hand`);
              (r.slow ??= []).push({ no: h.no - 1, presses: Object.fromEntries(Object.entries(e.presses).map(([k, v]) => [k, v - e.lastPress])), trace: e.trace.map((x) => ({ ...x, t: x.t - e.lastPress })) });
            }
          }
          if (e) for (const q of players) if (e.want.has(q.who) && !e.saw.has(q.who) && q.here && !q.skipResult) r.resultMissed.push(`${q.who} #${h.no - 1}`);
        }
        if (g.dealing && h.phase !== 'done') r.dealers[h.no] = p.who;
      }
      // What it draws, once its queue has been empty and nothing has changed for 1.5 s; a difference must last two looks
      if (g.queued === 0 && !g.catching && now - t.since > 1500 && s.drawn.flying === 0) {
        r.drawnChecks++;
        const diff = differences(s);
        const key = `${g.seq}:${diff.join('|')}`;
        if (diff.length && t.bad === key && now - t.badAt > 900) problem(`${label}: ${p.who}'s page draws ${diff.slice(0, 3).join('; ')} (hand ${h?.no}, ${h?.phase})`);
        if (diff.length) { if (t.bad !== key) { t.bad = key; t.badAt = now; } } else t.bad = null;
      }
      if (g.queued > 0 && now - t.since > 4000 + 7000) problem(`${label}: ${p.who}'s page still has ${g.queued} op(s) to draw ${now - t.since} ms after the last`);
      // The status line
      if (!s.statusLine) problem(`${label}: ${p.who}'s page has no status line (${h?.phase ?? 'between hands'})`);
      if (h?.phase === 'bet' && g.queued === 0 && h.toAct >= 0 && !g.catching) {
        const actor = g.seats[h.toAct];
        const human = players.find((q) => q.who === actor?.name);
        if (human && s.statusLine && !/^Waiting for your cards/.test(s.statusLine)) {
          r.statusChecks++;
          const want = h.toAct === g.me ? /^Your turn/ : new RegExp(`^${actor.name} to act`);
          const key = `${g.seq}:${s.statusLine}`;
          if (!want.test(s.statusLine)) {
            if (t.statusBad === key) {
              problem(`${label}: ${p.who}'s status line says "${s.statusLine}" while ${actor.name} acts`);
              if (/Reconnecting/.test(s.statusLine) && !p.socketsLogged) {
                p.socketsLogged = true;
                log(p.who, 'connection', g.connection, 'sockets:');
                for (const x of p.sockets.slice(-6)) { log(`  ${x.open ? 'open' : 'closed'} ${x.at - now} ms`); for (const l of x.last ?? []) log(`    ${l}`); }
              }
            }
            t.statusBad = key;
          } else t.statusBad = null;
        }
      }
      // After a showdown: who should see the result card, and who has
      if (h?.phase === 'done' && h.showdown) {
        const e = (ends[h.no] ??= { want: new Set(), saw: new Set(), presses: {}, lastPress: 0, trace: [] });
        if (g.dealer && e.trace.length < 60) e.trace.push({ t: now, who: p.who, nextAt: g.nextAt, queued: g.queued, bar: s.actionBar, waiting: s.statusLine });
        if (players.includes(p) && g.me >= 0 && g.seats[g.me]?.stack > 0 && !g.seats[g.me].out) e.want.add(p.who);
        if (s.actionBar === 'result') e.saw.add(p.who);
      }
      if (!players.includes(p)) continue;
      if (g.legal?.canAct && s.actionBar === 'turn') {
        const x = Math.random();
        const sel = x < 0.12 && !g.legal.check ? '[data-move="fold"]' : x > 0.9 && g.legal.canRaise ? '[data-move="raise"]' : g.legal.check ? '[data-move="check"]' : '[data-move="call"]';
        await p.page.locator(`.actions:not([hidden]) ${sel}`).click({ timeout: 1500 }).catch(() => {});
      } else if (s.actionBar === 'result') {
        const next = await p.page.locator('.actions:not([hidden]) [data-next]').count();
        const rebuy = await p.page.locator('.actions:not([hidden]) [data-result="rebuy"]').count();
        const sel = next ? '[data-next]' : rebuy ? '[data-result="rebuy"]' : null;
        // The moment of the press, by the page's clock
        const at = sel ? await p.page.evaluate((q) => { const b = document.querySelector(`.actions:not([hidden]) ${q}`); if (!b) return 0; b.click(); return Date.now(); }, sel).catch(() => 0) : 0;
        const e = h && ends[h.no];
        if (at && e && next) { e.presses[p.who] = at; e.lastPress = Math.max(e.lastPress, at); }
      } else if (s.actionBar === 'buttons') {
        await clickText(p, 'Rebuy 1,000') || await clickText(p, 'I’m back');
      }
    }
    // Each page at hand 2's flop once it has drawn it, and at its first showdown from hand 2 on, with its result card
    for (const p of all) {
      const s = states.get(p), g = s?.game, h = g?.hand;
      if (!g || !p.here || p.hidden || !h || g.queued) continue;
      p.shots ??= {};
      if (!p.shots.flop && h.no === 2 && s.drawn.board.length >= 3 && h.phase !== 'done') {
        p.shots.flop = true;
        await screenshot({ page: p.page }, `${dir}/${label}-flop-${p.who}.png`);
      }
      if (!p.shots.showdown && h.no >= 2 && h.phase === 'done' && h.showdown && (g.screen || s.actionBar === 'result')) {
        p.shots.showdown = true;
        await screenshot({ page: p.page }, `${dir}/${label}-showdown-${p.who}.png`);
      }
    }
    await script({ states, lastNo });
    await sleep(200);
  }
  log(label, 'played to hand', lastNo);
  if (lastNo < hands) problem(`${label}: only ${lastNo} of ${hands} hands were played`);
  if (r.resultMissed.length) problem(`${label}: no result card for ${r.resultMissed.slice(0, 6).join(', ')}`);
}

/** Every page ends with the same table; privacy over every frame */
async function finalChecks(label, all, players) {
  await sleep(6000);
  const finals = {};
  for (const p of all) if (p.here) finals[p.who] = (await st(p))?.game;
  const tables = Object.entries(finals).map(([who, g]) => [who, JSON.stringify([g?.seats?.map((x) => x && [x.name, x.stack]), g?.chips])]);
  if (new Set(tables.map(([, t]) => t)).size !== 1) problem(`${label}: pages disagree about the table: ${JSON.stringify(tables)}`);
  const seqs = Object.values(finals).map((g) => g?.seq);
  if (new Set(seqs).size !== 1) problem(`${label}: pages are at different ops: ${seqs}`);
  report.rooms[label].final = Object.values(finals)[0]?.seats;
  // A player's salts are the fingerprint of its sealed message; they may reach another page only in a show op. As a control, shown hands
  // must be found that way, or the check can't see anything.
  let shownFound = 0;
  for (const p of players) {
    for (const [no, x] of Object.entries(p.seen)) {
      for (const q of all) {
        if (q === p) continue;
        for (const salt of x.salts) {
          const frames = q.frames.filter((f) => f.includes(salt));
          const leaks = frames.filter((f) => !/"t":"show"/.test(f));
          shownFound += frames.length - leaks.length;
          if (leaks.length) problem(`${label}: ${q.who} received ${p.who}’s hand ${no} outside a show: ${leaks[0].slice(0, 160)}`);
        }
      }
    }
  }
  report.rooms[label].shownFound = shownFound;
  if (!shownFound) problem(`${label}: the privacy check found no shown hands at all, so it may not be reading the frames`);
  report.rooms[label].frames = Object.fromEntries(all.map((p) => [p.who, p.frames.length]));
  report.rooms[label].errors = Object.fromEntries(all.map((p) => [p.who, p.errors.slice(0, 5)]));
  for (const p of all) if (p.errors.length) problem(`${label}: ${p.who}: ${p.errors[0]}`);
}

async function roomA(invite) {
  const ada = await profile('Ada', 1), bo = await profile('Bo', 1), cy = await profile('Cy', 1, { phone: true });
  const players = [ada, bo, cy];
  for (const p of players) {
    await openPage(p, invite);
    await clickText(p, 'Take a seat');
    await p.page.waitForFunction(() => window.__poker.state().game?.me >= 0, null, { timeout: 10000 });
  }
  const s0 = await st(ada);
  if (!s0.game.dealer) problem('A: Ada opened the room but her page isn’t the one that deals');
  if (!/your page deals/.test(s0.statusLine ?? '')) problem(`A: Ada's status line before the deal: "${s0.statusLine}"`);
  await clickText(ada, 'Deal');
  log('A: dealing from Ada’s page');
  let hidden = null, dealAsked = null, closed = null, reopened = false;
  await play('A', players, players, HANDS_A, async ({ states, lastNo }) => {
    const sOf = (p) => states.get(p)?.game;
    // Cy's page in the background for two hands
    if (!hidden && lastNo >= 3) {
      hidden = { at: lastNo, catchUps: sOf(cy)?.catchUps ?? 0 };
      log('A: Cy’s page to the background');
      report.events.push({ room: 'A', at: lastNo, what: 'Cy hidden for two hands' });
      cy.skipResult = true;
      cy.hidden = true;
      await cy.page.evaluate(() => window.__hide(true));
    } else if (hidden && !hidden.back && lastNo >= hidden.at + 2) {
      hidden.back = true;
      log('A: Cy’s page back');
      await cy.page.evaluate(() => window.__hide(false));
      cy.hidden = false;
      const t0 = Date.now();
      let ok = false, last = null;
      while (Date.now() - t0 < CATCH_UP_MS) {
        last = await st(cy);
        if (last?.game?.queued === 0 && !last.game.catching && last.drawn.flying === 0 && !differences(last).length) { ok = true; break; }
        await sleep(100);
      }
      const ms = Date.now() - t0;
      report.rooms.A.catchUps.push({ ms, ok, skips: (last?.game?.catchUps ?? 0) - hidden.catchUps });
      if (!ok) problem(`A: Cy's page hadn't caught up ${CATCH_UP_MS} ms after coming back: ${last ? differences(last).slice(0, 3).join('; ') : 'no state'}`);
      if ((last?.game?.catchUps ?? 0) <= hidden.catchUps) problem('A: Cy’s page came back without skipping to now');
      cy.skipResult = false;
    }
    // Bo deals from his page: asked while it isn't his turn
    if (!dealAsked && hidden?.back && lastNo >= hidden.at + 3) {
      const g = sOf(bo);
      if (g?.hand && (g.hand.phase === 'done' || g.hand.toAct !== g.me) && states.get(bo)?.actionBar !== 'turn') {
        dealAsked = { at: lastNo };
        log('A: Bo presses Deal from my page');
        await bo.page.keyboard.press('Escape');
        const ok = await bo.page.locator('[data-go="deal-here"]').click({ timeout: 3000 }).then(() => true).catch(() => false);
        if (!ok) { problem('A: Bo’s pause menu has no Deal from my page'); await bo.page.keyboard.press('Escape'); }
        report.events.push({ room: 'A', at: lastNo, what: 'Bo: Deal from my page' });
      }
    }
    // The next hand but one at the latest is dealt from Bo's page (the next may have started already); once it has ended, Bo's page
    // closes, and Ada's page must deal the hand after
    if (dealAsked && !closed) {
      const g = sOf(bo), bh = g?.hand;
      if (bh && g.dealing && bh.no > dealAsked.at) report.rooms.A.boDealt = bh.no;
      else if (bh && bh.no > dealAsked.at + 1 && bh.phase !== 'done' && !report.rooms.A.boDealt) problem(`A: hand ${bh.no} wasn’t dealt from Bo’s page after Deal from my page`);
      if (report.rooms.A.boDealt && bh?.phase === 'done' && bh.no === report.rooms.A.boDealt) {
        closed = { at: bh.no };
        log('A: Bo dealt hand', bh.no, '— closing Bo’s page');
        report.events.push({ room: 'A', at: bh.no, what: 'Bo’s page closed' });
        bo.here = false;
        await bo.page.close();
      }
    }
    if (closed && !reopened) {
      const g = sOf(ada), ah = g?.hand;
      if (ah && ah.no > closed.at && ah.phase !== 'done') {
        if (!g.dealing) problem(`A: Bo’s page closed, and hand ${ah.no} wasn’t dealt from Ada’s page`);
        else report.rooms.A.adaAfterBo = ah.no;
        reopened = true;
        log('A: Bo comes back');
        await openPage(bo, invite);
        bo.here = true;
      }
    }
  });
  if (!dealAsked) problem('A: Bo never pressed Deal from my page');
  else if (!report.rooms.A.boDealt) problem('A: Bo’s page never dealt');
  if (closed && !report.rooms.A.adaAfterBo) problem('A: Ada’s page didn’t take the deal back after Bo’s page closed');
  await finalChecks('A', players, players);
  for (const p of players) await p.context.close();
}

async function roomB(invite) {
  const tv = await profile('Table', 2);
  await openPage(tv, invite);
  // This screen is the table, from the pause menu
  await tv.page.keyboard.press('Escape');
  await tv.page.locator('[data-go="screen"]').click({ timeout: 3000 });
  await tv.page.waitForFunction(() => window.__poker.state().game?.screen, null, { timeout: 10000 });
  const players = [];
  for (const who of ['Ada', 'Bo', 'Cy']) {
    const p = await profile(who, 2);
    await openPage(p, invite);
    await clickText(p, 'Take a seat');
    await p.page.waitForFunction(() => window.__poker.state().game?.me >= 0, null, { timeout: 10000 });
    players.push(p);
  }
  await clickText(players[0], 'Deal');
  log('B: dealing from the table screen');
  const all = [tv, ...players];
  let reloaded = false, cut = false, frozen = false;
  await play('B', all, players, HANDS_B, async ({ lastNo }) => {
    if (!reloaded && lastNo >= 3) {
      reloaded = true;
      const p = players[1];
      log('B: reloading', p.who);
      report.events.push({ room: 'B', at: lastNo, what: `reload ${p.who}` });
      await p.page.reload();
      await p.page.waitForFunction(() => window.__poker?.state().game?.mode === 'room' && window.__poker.state().game.me >= 0, null, { timeout: 30000 })
        .catch(() => problem(`B: ${p.who} didn’t come back to the room after a reload`));
    }
    if (!cut && lastNo >= 6) {
      cut = true;
      const p = players[2];
      log('B: cutting', p.who);
      report.events.push({ room: 'B', at: lastNo, what: `offline 6 s ${p.who}` });
      p.skipResult = true;
      await p.context.setOffline(true);
      await sleep(6000);
      await p.context.setOffline(false);
      setTimeout(() => { p.skipResult = false; }, 8000);
    }
    if (!frozen && lastNo >= 9) {
      frozen = true;
      log('B: freezing the table screen');
      report.events.push({ room: 'B', at: lastNo, what: 'table screen frozen 40 s' });
      tv.here = false;
      const cdp = await tv.context.newCDPSession(tv.page);
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
      await sleep(40000);
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
      tv.here = true;
    }
  });
  await finalChecks('B', all, players);
  for (const p of all) await p.context.close();
}

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${server}/healthz`)).ok) break; } catch { /* starting */ }
    await sleep(500);
  }
  // The rooms, made in the server's portal by its owner
  const owner = await (await browser.newContext()).newPage();
  await owner.goto(`${server}/login`);
  await owner.getByLabel('Password').fill(PASSWORD);
  await owner.getByRole('button', { name: 'Log in' }).click();
  await owner.getByLabel('Game URL').waitFor({ timeout: 10000 });
  const inviteA = HANDS_A > 0 ? await makeRoom(owner, 'Poker night A') : null;
  const inviteB = HANDS_B > 0 ? await makeRoom(owner, 'Poker night B') : null;
  if (inviteA) await roomA(inviteA);
  if (inviteB) await roomB(inviteB);
} catch (error) {
  problem(`stopped: ${error.message.split('\n')[0]}`);
} finally {
  writeJson(`${dir}/report.json`, report);
  await browser.close();
  await site.close();
  // The server's log, for connections it closed
  try { (await import('node:fs')).writeFileSync(`${dir}/server.log`, execFileSync('docker', ['logs', name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })); } catch { /* none */ }
  try { docker('rm', '-f', name); } catch { /* gone */ }
}
log(report.problems.length ? `${report.problems.length} problem(s)` : 'mp: ok', dir);
if (report.problems.length) process.exitCode = 1;
