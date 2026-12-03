// Playing alone against the robots: a cash table (you buy in from your bankroll) or a six-player sit & go with rising blinds. The rules
// engine is the same as everywhere; this decides when things happen, asks the robots and you, and keeps the bankroll.

import { createTable, apply, legalMoves, potTotal } from '../poker/table.js';
import { LocalDealer, automaticAction, dealOrder, couldWin } from '../poker/dealer.js';
import { cryptoRng, seededRng, randomInt } from '../poker/deck.js';
import { startRecord, noteEvents, KEEP } from '../poker/history.js';
import { viewFor } from '../bots/view.js';
import { ROBOTS, DIFFICULTIES } from '../bots/personalities.js';
import { createBrain } from '../bots/brain.js';
import { Presenter } from './presenter.js';
import { loadSave, storeSave, loadSettings, speedScale, SNG } from '../save.js';
import { wait } from '../render/anim.js';
import { toast } from '../ui/dom.js';
import { chipsText } from '../ui/labels.js';

const HISTORY_KEY = 'poker-history';

export function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function storeHistory(list) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(-KEEP)));
  } catch { /* full or disabled */ }
}

export class OfflineGame {
  /**
   * mode: 'cash' | 'sng'; table: { sb, bb, min, max, name } for cash; buyIn: your chips; difficulty: easy | normal | hard
   * hooks: { onTurn(legal, ctx) → Promise<{move,to}>, onEnd(result), onHand() }
   */
  constructor(app, { mode, table = null, buyIn = 0, difficulty = 'normal', seed = null, robots = null, practice = null }) {
    // practice: { hands } — a lesson's free play: no bankroll, no stats, ends after that many hands
    this.practice = practice;
    this.app = app;
    this.view = app.view;
    this.mode = mode;
    this.tableInfo = table;
    this.difficulty = DIFFICULTIES[difficulty] ? difficulty : 'normal';
    this.seed = seed;
    this.rng = seed ? seededRng(seed) : cryptoRng();
    this.showRng = seed ? seededRng(`show-${seed}`) : cryptoRng();
    this.dealer = new LocalDealer(this.rng);
    this.brain = createBrain({ seed });
    this.me = 0;
    this.save = loadSave();
    this.history = loadHistory();
    this.record = null;
    this.stopped = false;
    this.paused = false;
    this.pauseWaiters = [];
    this.tilt = {};
    this.handsPlayed = 0;
    this.level = 0;
    this.finish = []; // sit & go: seats in the order they went out
    const sb = mode === 'sng' ? SNG.levels[0][0] : table.sb;
    const bb = mode === 'sng' ? SNG.levels[0][1] : table.bb;
    this.state = createTable({ sb, bb, size: 6 });
    // Robots: five of the six, in a random order
    const pool = robots ?? shuffle(ROBOTS.slice(), this.rng).slice(0, 5);
    this.robots = {};
    this.sit(0, { name: 'You', stack: mode === 'sng' ? SNG.chips : buyIn, kind: 'human' });
    pool.forEach((r, k) => {
      const seat = k + 1;
      this.robots[seat] = r;
      this.sit(seat, { name: r.name, stack: mode === 'sng' ? SNG.chips : this.robotBuyIn(), kind: 'bot' });
    });
    this.presenter = new Presenter({ view: this.view, sound: (n) => app.sound.play(n), me: this.me, rng: this.showRng });
    for (const [seat, r] of Object.entries(this.robots)) {
      this.presenter.names[seat] = r.name;
      this.presenter.colors[seat] = r.look.body;
      this.presenter.tags[seat] = '';
    }
    this.view.syncChips(this.state);
    this.presenter.refresh(this.state);
    this.app.view.pillows.colour(Object.fromEntries(Object.entries(this.robots).map(([seat, r]) => [seat, r.look.body])));
  }

  robotBuyIn() {
    const t = this.tableInfo;
    const steps = Math.round((t.max - t.min) / t.bb);
    return t.min + randomInt(this.rng, steps + 1) * t.bb;
  }

  sit(seat, { name, stack, kind }) {
    this.state = must(apply(this.state, { type: 'sit', seat, name, stack, kind }));
  }

  async apply(action, ctx = {}) {
    const before = this.state;
    const r = apply(this.state, action);
    if (r.error) throw new Error(`${action.type}: ${r.error}`);
    this.state = r.state;
    noteEvents(this.record, r.events, this.state);
    await this.presenter.present(r.events, { state: this.state, before, myHole: this.myHole(), ...ctx });
    return r.events;
  }

  myHole() {
    const h = this.state.hand;
    return h && h.inHand[this.me] ? this.dealer.hole(this.me) : null;
  }

  // --- the loop ---
  async run() {
    try {
      while (!this.stopped) {
        await this.gate();
        if (this.stopped) break;
        const h = this.state.hand;
        if (!h || h.phase === 'done') {
          const go = await this.betweenHands();
          if (!go) break;
          await this.startHand();
          continue;
        }
        const auto = automaticAction(this.state, this.dealer, { muckLosers: true, alwaysShow: (s) => s === this.me && loadSettings().showLosing });
        if (auto) {
          if (auto.type === 'board') await wait(0.25);
          await this.apply(auto);
          continue;
        }
        const seat = h.toAct;
        if (seat === this.me) await this.humanTurn();
        else await this.robotTurn(seat);
      }
    } catch (error) {
      if (!this.stopped) {
        console.error(error);
        toast(`Something went wrong: ${error.message}`);
      }
    } finally {
      this.app.actions.hide();
    }
  }

  async startHand() {
    const holes = {};
    const r = apply(this.state, { type: 'start' });
    if (r.error) throw new Error(r.error);
    // Deal before presenting, so the presenter can show your cards as they land
    const order = dealOrder(r.state);
    const dealt = this.dealer.newHand(order);
    for (const s of order) holes[s] = dealt[s];
    this.record = startRecord(r.state, { [this.me]: holes[this.me] });
    const before = this.state;
    this.state = r.state;
    noteEvents(this.record, r.events, this.state);
    this.app.actions.clearPre();
    await this.presenter.present(r.events, { state: this.state, before, myHole: this.myHole() });
    this.app.onHandStart?.(this);
  }

  async humanTurn() {
    const legal = legalMoves(this.state, this.me);
    this.presenter.refresh(this.state);
    this.app.sound.play('turn');
    const ctx = { pot: potTotal(this.state), bb: this.state.hand.bb, sb: this.state.hand.sb };
    this.app.coach?.update(this);
    const action = await (this.hooks?.turn?.(legal, ctx) ?? this.app.actions.ask(legal, ctx));
    if (this.stopped || !action) return;
    this.app.coach?.hide();
    const r = apply(this.state, { type: 'act', seat: this.me, ...action });
    if (r.error) {
      toast(r.error);
      return;
    }
    await this.apply({ type: 'act', seat: this.me, ...action });
  }

  async robotTurn(seat) {
    const persona = this.robots[seat];
    const view = viewFor(this.state, seat, this.dealer.hole(seat));
    this.presenter.refresh(this.state, { thinking: seat });
    // Pre-actions for you while robots think
    const h = this.state.hand;
    if (h.inHand[this.me] && !h.folded[this.me] && !h.allIn[this.me]) this.app.actions.showPre(h.bets[this.me] >= h.currentBet);
    const started = performance.now();
    const est = await this.brain.estimate(view, this.difficulty);
    const d = this.brain.decide(view, persona, this.difficulty, est, { tilt: this.tilt[seat] ?? 0 });
    const spent = (performance.now() - started) / 1000;
    await sleep(Math.max(0, d.think * speedScale() * (this.fast ? 0.15 : 1) - spent));
    await this.gate();
    if (this.stopped) return;
    const action = { type: 'act', seat, move: d.move, to: d.to };
    const check = apply(this.state, action);
    await this.apply(check.error ? { type: 'act', seat, move: view.legal.check ? 'check' : 'fold' } : action);
  }

  /** After a hand: bankroll, history, robots reloading, the sit & go's blinds and eliminations. False ends the session. */
  async betweenHands() {
    const h = this.state.hand;
    if (h && h.phase === 'done') {
      this.afterHand(h);
      // After a showdown the camera holds its frame and the result card waits for Next hand; a hand won by folds carries on
      this.outcomeShown = this.waitsForNext(h);
      if (this.outcomeShown) await this.resultCard(h);
      else await wait(this.fast ? 0.1 : 1.1);
      await this.presenter.endHandCamera();
    }
    if (this.stopped) return false;
    if (this.mode === 'cash') return this.cashBetween();
    return this.sngBetween();
  }

  waitsForNext(h) {
    if (!h.result || h.result.byFolds || h.voided || this.stopped || this.fast) return false;
    if (!this.practice && loadSettings().afterShowdown === 'carry') return false;
    // Busted at a cash table (Rebuy and Leave come next) or out of a sit & go (the results screen): no Next hand
    const me = this.state.seats[this.me];
    return !!this.practice || (me && me.stack > 0);
  }

  /** The result card: the outcome, your result, Next hand; Why? with hints on, and the explanation by itself in practice hands */
  async resultCard(h) {
    const { lines, why } = this.presenter.outcome(this.state, this.myHole());
    const delta = h.inHand[this.me] ? (this.state.seats[this.me]?.stack ?? 0) - h.start[this.me] : null;
    let note = null;
    if (this.mode === 'sng') {
      const level = Math.min(SNG.levels.length - 1, Math.floor(this.handsPlayed / SNG.handsPerLevel));
      if (level !== this.level) note = `Blinds go up next hand: ${SNG.levels[level].map(chipsText).join(' / ')}`;
    }
    const explain = this.practice || loadSettings().hints;
    await this.app.actions.showResult({ lines, delta, why: explain ? why : null, whyOpen: !!this.practice, note });
  }

  afterHand(h) {
    this.handsPlayed++;
    if (this.practice) {
      this.record = null;
      this.app.onHandEnd?.(this, h);
      return;
    }
    if (this.record) {
      this.history.push(this.record);
      if (this.history.length > KEEP) this.history.splice(0, this.history.length - KEEP);
      storeHistory(this.history);
      this.record = null;
    }
    const me = this.state.seats[this.me];
    const stats = this.save.stats;
    if (h.inHand[this.me]) {
      stats.hands++;
      const delta = (me?.stack ?? 0) - h.start[this.me];
      if (this.mode === 'cash') stats.net += delta;
      if (h.result?.won?.[this.me] > 0) {
        stats.won++;
        stats.biggestPot = Math.max(stats.biggestPot, h.result.pots.reduce((a, p) => a + p.amount, 0));
      }
      if (h.shown[this.me]) stats.showdowns++;
    }
    if (this.mode === 'cash') this.save.atTable = me?.stack ?? 0;
    storeSave();
    // Robots who lost a big pot at showdown tilt for a while
    for (const seat of Object.keys(this.robots)) {
      const s = Number(seat);
      this.tilt[s] = (this.tilt[s] ?? 0) * 0.8;
      if (h.inHand[s] && h.shown[s] && (this.state.seats[s]?.stack ?? 0) - h.start[s] < -30 * h.bb) this.tilt[s] = 1;
    }
    this.app.onHandEnd?.(this, h);
  }

  async cashBetween() {
    if (this.practice && this.handsPlayed >= this.practice.hands) {
      this.stopped = true;
      return false;
    }
    // Robots who run low reload
    for (const [seat] of Object.entries(this.robots)) {
      const s = Number(seat);
      const p = this.state.seats[s];
      if (p && p.stack < this.state.bb * 2) {
        const amount = this.robotBuyIn() - p.stack;
        this.state = must(apply(this.state, { type: 'rebuy', seat: s, amount }));
        this.state = must(apply(this.state, { type: 'sitIn', seat: s }));
      }
    }
    const me = this.state.seats[this.me];
    this.view.syncChips(this.state);
    this.presenter.refresh(this.state);
    if (!me || me.stack <= 0) return this.busted();
    if (me.out) this.state = must(apply(this.state, { type: 'sitIn', seat: this.me }));
    return true;
  }

  async busted() {
    const t = this.tableInfo;
    if (this.practice) {
      this.state = must(apply(this.state, { type: 'rebuy', seat: this.me, amount: t.min }));
      this.state = must(apply(this.state, { type: 'sitIn', seat: this.me }));
      this.view.syncChips(this.state);
      return true;
    }
    const canRebuy = this.save.bankroll >= t.min;
    // Busted at a showdown: the result card, with Rebuy and Leave in place of Next hand
    const h = this.state.hand;
    const out = !this.outcomeShown && h?.result && !h.result.byFolds ? this.presenter.outcome(this.state, this.myHole()) : null;
    const choice = out?.lines.length
      ? await this.app.actions.showResult({
        lines: out.lines, delta: (this.state.seats[this.me]?.stack ?? 0) - h.start[this.me],
        why: loadSettings().hints ? out.why : null,
        buttons: [...(canRebuy ? [[`Rebuy ${chipsText(t.min)}`, 'rebuy', true]] : []), ['Leave table', 'leave', !canRebuy]]
      })
      : await new Promise((resolve) => {
        this.app.actions.showButtons([
          ...(canRebuy ? [[`Rebuy ${chipsText(t.min)}`, () => resolve('rebuy'), true]] : []),
          ['Leave table', () => resolve('leave'), !canRebuy]
        ]);
      });
    this.app.actions.hide();
    if (choice === 'rebuy' && !this.stopped) {
      this.save.bankroll -= t.min;
      this.save.atTable = t.min;
      storeSave();
      this.state = must(apply(this.state, { type: 'rebuy', seat: this.me, amount: t.min }));
      this.state = must(apply(this.state, { type: 'sitIn', seat: this.me }));
      this.view.syncChips(this.state);
      this.presenter.refresh(this.state);
      return true;
    }
    this.leave();
    return false;
  }

  async sngBetween() {
    // Who went out this hand: everyone at 0, the smaller starting stack placed lower
    const h = this.state.hand;
    const out = [];
    for (let s = 0; s < 6; s++) {
      const p = this.state.seats[s];
      if (p && p.stack === 0 && !this.finish.includes(s)) out.push(s);
    }
    out.sort((a, b) => (h ? h.start[a] - h.start[b] : 0));
    for (const s of out) this.finish.push(s);
    for (const s of out) if (s !== this.me) this.state = must(apply(this.state, { type: 'leave', seat: s }));
    const left = this.state.seats.map((p, s) => (p && p.stack > 0 ? s : -1)).filter((s) => s >= 0);
    this.presenter.refresh(this.state);
    if (this.finish.includes(this.me)) {
      const place = 6 - this.finish.indexOf(this.me);
      this.endSng(place);
      return false;
    }
    if (left.length === 1) {
      this.endSng(1);
      return false;
    }
    // Blinds go up every few hands
    const level = Math.min(SNG.levels.length - 1, Math.floor(this.handsPlayed / SNG.handsPerLevel));
    if (level !== this.level) {
      this.level = level;
      const [sb, bb] = SNG.levels[level];
      this.state = must(apply(this.state, { type: 'blinds', sb, bb }));
      toast(`Blinds up: ${chipsText(sb)} / ${chipsText(bb)}`);
      this.app.sound.play('chime');
    }
    return true;
  }

  endSng(place) {
    const prize = SNG.payouts[place - 1] ?? 0;
    const stats = this.save.stats;
    stats.sngPlayed++;
    if (prize) stats.sngCashes++;
    if (place === 1) stats.sngWins++;
    stats.net += prize - SNG.entry;
    this.save.bankroll += prize;
    storeSave();
    this.stopped = true;
    this.app.onSngEnd?.({ place, prize });
  }

  /** You leave: the stack goes back to the bankroll. A sit & go forfeits. */
  leave() {
    if (this.left) return;
    this.left = true;
    this.stopped = true;
    this.resume();
    if (this.mode === 'cash' && !this.practice) {
      const me = this.state.seats[this.me];
      this.save.bankroll += me?.stack ?? 0;
      this.save.atTable = 0;
      storeSave();
    }
    this.app.actions.resolve?.(null);
    this.brain.dispose();
  }

  pause() {
    this.paused = true;
  }

  resume() {
    this.paused = false;
    for (const fn of this.pauseWaiters.splice(0)) fn();
  }

  gate() {
    if (!this.paused) return Promise.resolve();
    return new Promise((r) => this.pauseWaiters.push(r));
  }

  /** What the coach and the test hook may see: the public table and your own cards */
  visible() {
    const s = this.state, h = s.hand;
    return {
      mode: this.mode, me: this.me,
      seats: s.seats.map((p) => (p ? { name: p.name, stack: p.stack, out: p.out } : null)),
      hand: h ? {
        no: h.no, phase: h.phase, street: h.street, toAct: h.toAct, button: h.button, board: h.board.slice(), bets: h.bets.slice(),
        folded: h.folded.slice(), inHand: h.inHand.slice(), pot: potTotal(s), mine: this.myHole(), shown: h.shown.map((x) => x?.slice() ?? null),
        result: h.result ? { won: h.result.won.slice(), byFolds: h.result.byFolds } : null
      } : null,
      legal: h && h.toAct === this.me ? legalMoves(s, this.me) : null,
      bankroll: this.save.bankroll, atTable: this.save.atTable, level: this.level, finish: this.finish.slice()
    };
  }

  couldWin() {
    const h = this.state.hand;
    return couldWin(h, this.me, this.myHole());
  }
}

function must(r) {
  if (r.error) throw new Error(r.error);
  return r.state;
}

function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(rng, i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
