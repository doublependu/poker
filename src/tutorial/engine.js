// The lesson engine: a table where the deck is stacked and the robots follow a script, so a lesson can show exactly the hand it teaches.
// A lesson is a short async script using this API (see lessons.js): set the table, deal a hand, let the script play to your turn, ask for
// a move, glow some cards, have Pip say something. The rules engine plays every hand as it would anywhere else. A hand that reaches a
// showdown ends with Pip explaining why it went the way it did (explain.js), unless the lesson says it itself (`explain: false`).

import { createTable, apply, legalMoves, potTotal } from '../poker/table.js';
import { LocalDealer, automaticAction, dealOrder } from '../poker/dealer.js';
import { cryptoRng, stackedDeck } from '../poker/deck.js';
import { parseCards, cardLabel } from '../poker/cards.js';
import { Presenter } from '../game/presenter.js';
import { wait } from '../render/anim.js';
import { robotById } from '../bots/personalities.js';

export class Stopped extends Error {}

export class LessonTable {
  constructor(app) {
    this.app = app;
    this.view = app.view;
    this.coach = app.coach;
    this.mode = 'lesson';
    this.me = 0;
    this.rng = cryptoRng();
    this.dealer = new LocalDealer(this.rng);
    this.state = null;
    this.stopped = false;
    this.paused = false;
    this.waiters = [];
    this.robots = {};
    this.presenter = new Presenter({ view: this.view, sound: (n) => app.sound.play(n), me: 0, rng: this.rng });
    // Pip's Previous lays a still scene out again, at once
    this.coach.startLesson();
    this.coach.layScene = (scene) => { if (!this.stopped) this.view.layStill(scene); };
  }

  check() {
    if (this.stopped) throw new Stopped();
  }

  async gate() {
    if (this.paused) await new Promise((r) => this.waiters.push(r));
    this.check();
  }

  pause() { this.paused = true; }
  resume() { this.paused = false; for (const r of this.waiters.splice(0)) r(); }

  leave() {
    this.stopped = true;
    this.resume();
    this.app.actions.resolve?.(null);
    this.coach.hide();
  }

  /** Pip speaks; waits for Next */
  async say(text, options) {
    await this.gate();
    const i = await this.coach.say(text, options);
    this.check();
    return i;
  }

  async ask(text, options, extra) {
    await this.gate();
    const i = await this.coach.ask(text, options, extra);
    this.check();
    return i;
  }

  /**
   * players: [{ seat, robot (id) | name, stack }]; you are always seat 0 with `you` chips. The coach sits beside you as a figure.
   */
  async table({ players, you = 1000, sb = 5, bb = 10 }) {
    this.check();
    this.state = createTable({ sb, bb, size: 6 });
    this.robots = {};
    this.must({ type: 'sit', seat: 0, name: 'You', stack: you, kind: 'human' });
    for (const p of players) {
      const r = p.robot ? robotById(p.robot) : null;
      if (r) this.robots[p.seat] = r;
      this.must({ type: 'sit', seat: p.seat, name: r?.name ?? p.name, stack: p.stack ?? 1000, kind: 'bot' });
      if (r) { this.presenter.names[p.seat] = r.name; this.presenter.colors[p.seat] = r.look.body; }
    }
    this.app.view.pillows.colour(Object.fromEntries(Object.entries(this.robots).map(([seat, r]) => [seat, r.look.body])));
    this.view.tidy();
    this.coach.setScene(null);
    this.view.syncChips(this.state);
    this.presenter.refresh(this.state);
  }

  must(action) {
    const r = apply(this.state, action);
    if (r.error) throw new Error(`${action.type}: ${r.error}`);
    this.state = r.state;
    return r.events;
  }

  async present(action, extra = {}) {
    await this.gate();
    const before = this.state;
    const events = this.must(action);
    await this.presenter.present(events, { state: this.state, before, myHole: this.myHole(), ...extra });
    this.check();
    return events;
  }

  myHole() {
    const h = this.state?.hand;
    return h && h.inHand[this.me] ? this.dealer.hole(this.me) : null;
  }

  /**
   * A hand from a stacked deck. holes: { seat: 'As Kd' }; board: 'Ah 7s 2d 9c Kh' (fewer is fine); button: the dealer's seat;
   * bots: scripted moves, used in order whenever a robot must act: [{ seat, move, to }], or 'passive' (check, else call) by default.
   */
  async deal({ holes, board = '', button = null, bots = [], passive = 'call', explain = true }) {
    await this.gate();
    this.explainOn = explain;
    if (button !== null) {
      // The button moves to the next seated player after state.button
      let prev = (button - 1 + 6) % 6;
      while (!this.state.seats[prev]) prev = (prev - 1 + 6) % 6;
      this.state.button = prev;
    }
    this.script = bots.slice();
    this.passive = passive;
    // Work out the deal order the start will use, then stack the deck to match
    const probe = apply(this.state, { type: 'start' });
    if (probe.error) throw new Error(probe.error);
    const order = dealOrder(probe.state);
    const place = [];
    const parsed = Object.fromEntries(Object.entries(holes).map(([s, t]) => [s, parseCards(t)]));
    for (let round = 0; round < 2; round++) for (const s of order) place.push(parsed[s]?.[round] ?? null);
    const b = parseCards(board);
    place.push(null, b[0] ?? null, b[1] ?? null, b[2] ?? null, null, b[3] ?? null, null, b[4] ?? null);
    const deck = stackedDeck(place, this.rng);
    this.dealer.newHand(order, deck);
    this.coach.setScene(null);
    this.app.actions.clearPre();
    await this.present({ type: 'start' });
  }

  /** After a showdown: Pip says why, the facts list each player's best five, and the cards that decided it glow */
  async explainShowdown() {
    const h = this.state?.hand;
    if (!this.explainOn || !h?.result || h.result.byFolds || h.voided || this.explainedNo === h.no) return;
    this.explainedNo = h.no;
    const { why, deciding, hands } = this.presenter.outcome(this.state);
    if (!why.length) return;
    this.view.clearGlow();
    this.view.glowCards(deciding);
    this.app.stage.request(1);
    const facts = Object.entries(hands).map(([s, x]) => [this.presenter.name(Number(s)), `${x.name}: ${x.five.map(cardLabel).join(' ')}`]);
    await this.say(why, { facts });
    this.view.clearGlow();
  }

  /** Plays automatic steps and the robots' moves until it's your turn ('turn') or the hand is over ('end') */
  async play() {
    for (;;) {
      await this.gate();
      const h = this.state.hand;
      if (!h || h.phase === 'done') {
        await this.explainShowdown();
        return 'end';
      }
      const auto = automaticAction(this.state, this.dealer, { muckLosers: false });
      if (auto) {
        if (auto.type === 'board') await wait(0.3);
        await this.present(auto);
        continue;
      }
      if (h.toAct === this.me) return 'turn';
      await this.robotMove(h.toAct);
    }
  }

  async robotMove(seat) {
    this.presenter.refresh(this.state, { thinking: seat });
    await wait(0.55);
    await this.gate();
    const legal = legalMoves(this.state, seat);
    const k = this.script.findIndex((a) => a.seat === seat);
    let action;
    if (k >= 0) action = this.script.splice(k, 1)[0];
    else if (this.passive === 'fold') action = { move: legal.check ? 'check' : 'fold' };
    else action = { move: legal.check ? 'check' : 'call' };
    if (action.move === 'call' && legal.check) action = { move: 'check' };
    const test = apply(this.state, { type: 'act', seat, ...action });
    await this.present(test.error ? { type: 'act', seat, move: legal.check ? 'check' : 'call' } : { type: 'act', seat, ...action });
  }

  /** Your move. allow: the moves you may make; expect: the one the lesson wants (others get `wrong` from Pip and a retry) */
  async you({ allow = null, expect = null, wrong = null, say = null, highlight = null } = {}) {
    await this.gate();
    const legal = legalMoves(this.state, this.me);
    if (say) this.coach.say(say, { buttons: [] });
    this.coach.update(this);
    this.coach.override = expect ? { move: expect, text: wrong ?? say ?? '', facts: null } : null;
    let tries = 0;
    try {
      for (;;) {
        // After a wrong try, the move the lesson wants pulses
        const pulse = highlight ?? (tries > 0 ? expect : allow?.length === 1 ? allow[0] : null);
        const action = await this.app.actions.ask(legal, { pot: potTotal(this.state), bb: this.state.hand.bb, sb: this.state.hand.sb, allow, highlight: pulse });
        this.check();
        if (!action) throw new Stopped();
        const move = action.move === 'bet' ? 'raise' : action.move;
        if (expect && move !== expect && action.move !== expect) {
          tries++;
          await this.say(wrong ?? 'Not quite: try again.', { buttons: [['OK', true]] });
          continue;
        }
        this.coach.hideBubble();
        this.coach.hintBtn.hidden = true;
        await this.present({ type: 'act', seat: this.me, ...action });
        return action;
      }
    } finally {
      this.coach.override = null;
    }
  }

  /** Plays to the end, making the given move whenever it's your turn (for lessons that watch) */
  async playOut(myMove = 'check') {
    for (;;) {
      const r = await this.play();
      if (r === 'end') return;
      const legal = legalMoves(this.state, this.me);
      const action = myMove === 'check' ? (legal.check ? { move: 'check' } : { move: 'call' }) : { move: myMove };
      await this.present({ type: 'act', seat: this.me, ...action });
    }
  }

  /** Fans the outs above the table and shows Pip's count */
  async fan(cards, { facts = null } = {}) {
    await this.gate();
    await this.view.fanOuts(cards);
    this.check();
    if (facts) await this.say(`Your outs: ${cards.length}.`, { facts });
  }

  async unfan() {
    await this.view.unfan();
    this.check();
  }

  glow(slots) { this.view.glowSlots(slots); this.app.stage.request(1); }
  clearGlow() { this.view.clearGlow(); this.app.stage.request(1); }

  /** Lays cards face up on the board for a picture (the rankings); no hand is in play */
  async picture(cards) {
    await this.gate();
    this.view.tidy();
    this.view.order = this.view.order.slice();
    const list = parseCards(cards);
    this.coach.setScene({ board: list });
    await this.view.dealBoard(list);
    this.check();
  }

  /** Two hands face up at two seats and a board, for "which wins?" */
  async faceOff({ a, b, board, seats = [2, 4] }) {
    await this.gate();
    this.view.tidy();
    this.coach.setScene({ board: parseCards(board), seats: { [seats[0]]: parseCards(a), [seats[1]]: parseCards(b) } });
    await this.view.deal(seats, null);
    await Promise.all([this.view.reveal(seats[0], parseCards(a)), this.view.reveal(seats[1], parseCards(b))]);
    await this.view.dealBoard(parseCards(board));
    this.check();
  }

  visible() {
    const h = this.state?.hand;
    return {
      mode: 'lesson', lesson: this.lessonId,
      hand: h ? { phase: h.phase, street: h.street, toAct: h.toAct, board: h.board.slice(), mine: this.myHole(), pot: potTotal(this.state) } : null,
      legal: h && h.toAct === this.me ? legalMoves(this.state, this.me) : null,
      coach: this.coach.el.hidden ? null : this.coach.el.textContent.slice(0, 400),
      ...this.coach.boxes(),
      history: this.coach.history.length, page: this.coach.index
    };
  }
}
