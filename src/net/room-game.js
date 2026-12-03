// Poker in a p3p2 room. The room's log is the game: every page applies every op through state.js and draws what happened. One page deals
// each hand: the table screen if there is one, else the p3p2 host. It shuffles, logs a commitment for every card, seals each player's two
// cards to that player alone (sendEach, AES-GCM), turns the board, shows hands at showdown, and runs the robots. Anyone may log a timeout
// once a player's clock has run out by the server's time, or void a hand whose dealer has gone quiet.

import { netApply, createNet, sanitize, places, seatOf, waitingOnDealer, VOID_MS } from './state.js';
import { commitDeck, opens } from './commit.js';
import { myKeys, sharedKey, seal, unseal } from './seal.js';
import { legalMoves, potTotal, canMuck } from '../poker/table.js';
import { couldWin } from '../poker/dealer.js';
import { shuffledDeck, cryptoRng } from '../poker/deck.js';
import { viewFor } from '../bots/view.js';
import { robotById, ROBOTS } from '../bots/personalities.js';
import { createBrain } from '../bots/brain.js';
import { Presenter } from '../game/presenter.js';
import { setViewSeat } from '../table/layout.js';
import { toast, announce } from '../ui/dom.js';
import { chipsText } from '../ui/labels.js';
import { loadSettings } from '../save.js';

const DEAL_STORE = 'poker-net-deal';
const BETWEEN_MS = 4500;

/** A colour for a person, from their player id */
export function colorFor(pid) {
  let x = 0;
  for (const c of String(pid)) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${x % 360} 45% 55%)`;
}

export class RoomGame {
  constructor(app, room, { settings = {} } = {}) {
    this.app = app;
    this.room = room;
    this.view = app.view;
    this.mode = 'room';
    this.online = true;
    this.wanted = sanitize(settings);
    this.net = createNet(this.wanted);
    this.ready = false;
    this.mySeat = -1;
    this.holes = {}; // hand no → your two cards
    this.salts = {}; // hand no → your two salts
    this.dealing = null; // { no, deck, salts } on the dealer's page
    this.sent = new Set(); // what this page has already submitted, by state seq
    this.chain = Promise.resolve();
    this.queued = 0;
    this.brain = createBrain();
    this.rng = cryptoRng();
    this.offs = [];
    this.stopped = false;
    this.presenter = new Presenter({ view: this.view, sound: (n) => app.sound.play(n), me: -1, rng: this.rng });
    this.frames = 0;
  }

  get pid() { return this.room.self.pid; }

  async open() {
    const room = this.room;
    const keys = await myKeys();
    room.send('key', keys.pub, { retain: 'player' });
    // The first page in an empty room sets the table; everyone else takes what's there
    const table = await room.offer('table', this.wanted);
    this.net = createNet(table ?? this.wanted);
    try {
      const saved = JSON.parse(sessionStorage.getItem(DEAL_STORE));
      if (saved?.server === room.server && saved?.room === room.name) this.dealing = saved;
    } catch { /* none */ }
    this.offs.push(
      room.on('hole', (data, from) => this.onHole(data, from)),
      room.on('hole?', (data, from) => this.onHoleAsked(data, from)),
      room.on('member-state', () => this.changed()),
      room.on('member-join', () => this.changed()),
      room.on('member-leave', () => this.changed()),
      room.on('host-change', () => this.changed()),
      room.on('close', (reason) => this.closed(reason))
    );
    await room.log.open({
      load: (state) => { if (state?.v === 1 && state.table) this.net = state; },
      apply: (op, entry) => this.onOp(op, entry),
      save: () => this.net
    });
    this.ready = true;
    this.relayout();
    this.timer = setInterval(() => this.tick(), 400);
    this.tick();
  }

  // --- the log ---
  onOp(op, entry) {
    const r = netApply(this.net, op, { pid: entry.pid, ts: entry.ts });
    if (r.error) return;
    const before = this.net;
    this.net = r.net;
    if (!this.ready || entry.replayed) return;
    const seat = seatOf(this.net, this.pid);
    if (seat !== this.mySeat || (op.t === 'screen' && entry.pid === this.pid)) { this.relayout(); return; }
    // Someone else sat down or left, or a robot joined: the figures in the chairs
    if (op.t === 'seat' || op.t === 'leave' || op.t === 'bot') this.names();
    this.present(r.events, before.table, this.net.table);
    this.changed();
  }

  /** Plays one op's events, after any still playing */
  present(events, before, state) {
    if (!events.length) return;
    this.queued++;
    this.chain = this.chain.then(async () => {
      if (this.stopped) return;
      const no = state.hand?.no;
      await this.presenter.present(events, { state, before, myHole: no ? this.holes[no] ?? null : null, noShuffle: loadSettings().shuffle === 'off' });
      if (events.some((e) => e.type === 'handStart') && this.holes[no]) await this.view.receiveMine(this.holes[no]);
    }).catch((error) => console.warn('present', error)).finally(() => { this.queued--; this.tick(); });
  }

  /** Everything drawn again from the state, at once: on opening, and whenever your seat changes */
  relayout() {
    this.mySeat = seatOf(this.net, this.pid);
    const screen = this.net.screen === this.pid;
    const me = screen ? -1 : this.mySeat;
    setViewSeat(me);
    this.view.me = me;
    this.presenter.me = me;
    this.view.labels.me = me;
    this.presenter.labels.me = me;
    this.view.tidy();
    const t = this.net.table;
    this.view.syncChips(t);
    if (t.button >= 0) this.view.moveButton(t.button, false);
    const h = t.hand;
    if (h && h.phase !== 'done' && this.net.hand) this.view.layHand(t, this.holes[h.no] ?? null, this.net.hand.order);
    this.names();
    this.presenter.refresh(t);
    this.app.stage.setView(screen ? 'top' : 'table');
    this.view.labels.place();
    this.changed();
  }

  names() {
    const robots = {}, people = {};
    for (const [seat, id] of Object.entries(this.net.bots)) {
      const r = robotById(id);
      if (r) { robots[seat] = r; this.presenter.colors[seat] = r.look.body; }
    }
    for (const [seat, pid] of Object.entries(this.net.owners)) {
      people[seat] = { color: colorFor(pid) };
      this.presenter.tags[seat] = this.away(pid) ? 'away' : '';
    }
    this.app.figures?.seat(robots, people);
  }

  away(pid) {
    const members = this.room.members.filter((m) => m.pid === pid);
    return !members.length || members.every((m) => m.state !== 'here');
  }

  changed() {
    if (!this.ready || this.stopped) return;
    const h = this.net.table.hand;
    const away = new Set(Object.entries(this.net.owners).filter(([, pid]) => this.away(pid)).map(([s]) => Number(s)));
    if (!this.queued) this.presenter.refresh(this.net.table, { away });
    // The clock on whoever is to act
    const key = `${h?.no}:${this.net.seq}`;
    if (key !== this.clockKey) {
      this.clockKey = key;
      const live = h && h.phase === 'bet' && this.net.bots[h.toAct] === undefined;
      const left = live ? (this.net.turnTs + this.net.settings.seconds * 1000 - this.room.now()) / 1000 : 0;
      this.view.labels.setClock(live ? h.toAct : -1, Math.max(0, left));
    }
    this.controls();
    this.tick();
  }

  submit(op, once) {
    if (once) {
      const k = `${once}@${this.net.seq}`;
      if (this.sent.has(k)) return false;
      this.sent.add(k);
      if (this.sent.size > 200) this.sent = new Set([...this.sent].slice(-100));
    }
    return this.room.log.submit(op);
  }

  // --- who deals ---
  designated() {
    const screen = this.net.screen && this.room.members.find((m) => m.pid === this.net.screen && m.state === 'here');
    return screen ?? this.room.host;
  }

  amDesignated() {
    return this.designated()?.id === this.room.self.id;
  }

  /** Runs often: your turn, the dealer's jobs, clocks that ran out */
  tick() {
    if (!this.ready || this.stopped) return;
    const t = this.net.table, h = t.hand;
    const live = h && h.phase !== 'done';
    const now = this.room.now();
    // Your turn
    if (live && h.phase === 'bet' && h.toAct === this.mySeat && this.mySeat >= 0 && !this.queued) this.myTurn();
    else if (this.asking && (!live || h.toAct !== this.mySeat || h.no !== this.asking.no)) this.cancelAsk();
    else if (live && this.mySeat >= 0 && h.inHand[this.mySeat] && !h.folded[this.mySeat] && !h.allIn[this.mySeat] && h.phase === 'bet' && !this.asking) {
      this.app.actions.showPre(h.bets[this.mySeat] >= h.currentBet);
    }
    // Cards you haven't got: ask the dealer again
    if (live && this.mySeat >= 0 && h.inHand[this.mySeat] && !this.holes[h.no] && now - this.net.lastTs > 2500) {
      const dealer = this.room.members.filter((m) => m.pid === this.net.hand?.dealerPid);
      if (dealer.length && !this.sent.has(`ask:${h.no}:${Math.floor(now / 4000)}`)) {
        this.sent.add(`ask:${h.no}:${Math.floor(now / 4000)}`);
        this.room.send('hole?', { no: h.no }, { to: dealer.map((m) => m.id) });
      }
    }
    // A clock that ran out, or a dealer gone quiet
    if (live && h.phase === 'bet' && this.net.bots[h.toAct] === undefined && now >= this.net.turnTs + this.net.settings.seconds * 1000 + 300) {
      this.submit({ t: 'timeout', no: h.no, seat: h.toAct }, 'timeout');
    }
    if (live && waitingOnDealer(this.net) && now >= this.net.lastTs + VOID_MS + 300 && this.net.hand?.dealerPid !== this.pid) {
      this.submit({ t: 'void', no: h.no }, 'void');
    }
    this.dealerJobs(now);
  }

  dealerJobs(now) {
    const t = this.net.table, h = t.hand;
    const live = h && h.phase !== 'done';
    if (!live) {
      if (!this.amDesignated() || !this.net.running || this.queued) return;
      // Robots into empty seats, up to the room's number
      const bots = Object.keys(this.net.bots).length;
      if (bots < this.net.settings.robots) {
        const empty = t.seats.findIndex((p) => !p);
        const robot = ROBOTS.find((r) => !Object.values(this.net.bots).includes(r.id));
        if (empty >= 0 && robot) { this.submit({ t: 'bot', seat: empty, robot: robot.id }, `bot${empty}`); return; }
      }
      const ready = t.seats.filter((p) => p && p.stack > 0 && !p.out).length;
      if (ready < 2 || now < this.net.lastTs + BETWEEN_MS) return;
      const no = t.handNo + 1;
      if (this.dealing?.no !== no) {
        const deck = shuffledDeck(this.rng);
        const { salts, commits } = commitDeck(deck);
        this.dealing = { no, deck, salts, commits, server: this.room.server, room: this.room.name, sentTo: [] };
        try { sessionStorage.setItem(DEAL_STORE, JSON.stringify(this.dealing)); } catch { /* fine */ }
      }
      this.submit({ t: 'start', no, commits: this.dealing.commits }, `start${no}`);
      return;
    }
    if (this.net.hand?.dealerPid !== this.pid || this.dealing?.no !== h.no) return;
    const d = this.dealing;
    const pl = places(this.net.hand.order);
    if (!d.holesSent) { d.holesSent = true; this.sendHoles(); }
    if (h.phase === 'board') {
      const want = pl.board[h.board.length === 0 ? 0 : h.board.length - 2];
      this.submit({ t: 'board', no: h.no, cards: want.map((p) => d.deck[p]), salts: want.map((p) => d.salts[p]) }, 'board');
    } else if (h.phase === 'reveal' || h.phase === 'showdown') {
      const seat = h.phase === 'reveal' ? h.inHand.findIndex((x, i) => x && !h.folded[i] && !h.shown[i]) : h.showOrder[0];
      if (seat < 0) return;
      const pos = pl.holes[seat];
      const cards = pos.map((p) => d.deck[p]);
      if (h.phase === 'showdown' && canMuck(h, seat) && !couldWin(h, seat, cards)) this.submit({ t: 'muck', no: h.no, seat }, 'muck');
      else this.submit({ t: 'show', no: h.no, seat, cards, salts: pos.map((p) => d.salts[p]) }, 'show');
    } else if (h.phase === 'bet' && this.net.bots[h.toAct] !== undefined && !this.queued) {
      this.robotMove(h.toAct);
    }
  }

  async robotMove(seat) {
    const key = `robot@${this.net.seq}`;
    if (this.sent.has(key)) return;
    this.sent.add(key);
    const h = this.net.table.hand;
    const persona = robotById(this.net.bots[seat]);
    const cards = places(this.net.hand.order).holes[seat].map((p) => this.dealing.deck[p]);
    const view = viewFor(this.net.table, seat, cards);
    this.presenter.refresh(this.net.table, { thinking: seat });
    this.app.figures?.thinking(seat, true);
    const est = await this.brain.estimate(view, 'normal');
    const d = this.brain.decide(view, persona, 'normal', est, {});
    await new Promise((r) => setTimeout(r, Math.min(2500, d.think * 1000)));
    this.app.figures?.thinking(seat, false);
    if (this.stopped || this.net.table.hand?.no !== h.no || this.net.table.hand.toAct !== seat) return;
    this.room.log.submit({ t: 'act', no: h.no, seat, move: d.move, to: d.to });
  }

  // --- hole cards, sealed ---
  async sendHoles(only = null) {
    const d = this.dealing, h = this.net.table.hand;
    if (!d || !h) return;
    const pl = places(this.net.hand.order);
    const parts = [];
    for (const [seat, pid] of Object.entries(this.net.owners)) {
      const s = Number(seat);
      if (!h.inHand[s]) continue;
      const pos = pl.holes[s];
      const msg = { no: h.no, seat: s, cards: pos.map((p) => d.deck[p]), salts: pos.map((p) => d.salts[p]) };
      if (pid === this.pid) { this.takeHole(msg); continue; }
      const pub = this.room.retained('key', { player: pid });
      if (typeof pub !== 'string') continue;
      const members = this.room.members.filter((m) => m.pid === pid && (!only || only.includes(m.id)));
      if (!members.length) continue;
      const bytes = await seal(await sharedKey(pub), msg);
      for (const m of members) parts.push([m, bytes]);
    }
    if (parts.length) this.room.sendEach('hole', parts);
  }

  async onHole(data, from) {
    if (!(data instanceof Uint8Array) || !from) return;
    const pub = this.room.retained('key', { player: from.pid });
    if (typeof pub !== 'string') return;
    const msg = await unseal(await sharedKey(pub), data);
    if (!msg) return;
    const h = this.net.table.hand;
    if (!h || msg.no !== h.no || msg.seat !== this.mySeat || this.net.hand?.dealerPid !== from.pid) return;
    const pos = places(this.net.hand.order).holes[msg.seat];
    if (!pos.every((p, k) => opens(this.net.hand.commits, p, msg.cards[k], msg.salts[k]))) {
      toast('The dealer’s cards didn’t match what was promised.');
      return;
    }
    this.takeHole(msg);
  }

  takeHole(msg) {
    if (this.holes[msg.no]) return;
    this.holes[msg.no] = msg.cards;
    this.salts[msg.no] = msg.salts;
    for (const k of Object.keys(this.holes)) if (Number(k) < msg.no - 3) { delete this.holes[k]; delete this.salts[k]; }
    // The deal may have been drawn already: turn them up
    if (!this.queued) this.view.receiveMine(msg.cards);
    else this.chain = this.chain.then(() => this.view.receiveMine(msg.cards));
    this.tick();
  }

  onHoleAsked(data, from) {
    if (!from || this.dealing?.no !== data?.no || this.net.hand?.dealerPid !== this.pid) return;
    this.sendHoles([from.id]);
  }

  // --- you ---
  async myTurn() {
    const h = this.net.table.hand;
    if (this.asking?.no === h.no && this.asking.seq === this.net.seq) return;
    if (!this.holes[h.no]) return;
    const ask = { no: h.no, seq: this.net.seq };
    this.asking = ask;
    const legal = legalMoves(this.net.table, this.mySeat);
    this.app.sound.play('turn');
    this.app.coach?.update(this);
    const action = await this.app.actions.ask(legal, { pot: potTotal(this.net.table), bb: h.bb, sb: h.sb });
    if (this.asking !== ask) return;
    this.asking = null;
    this.app.coach?.hide();
    if (!action || this.stopped) return;
    this.room.log.submit({ t: 'act', no: h.no, seat: this.mySeat, ...action });
  }

  cancelAsk() {
    this.asking = null;
    const r = this.app.actions.resolve;
    this.app.actions.resolve = null;
    this.app.actions.hide();
    r?.(null);
  }

  myHole() {
    const h = this.net.table.hand;
    return h ? this.holes[h.no] ?? null : null;
  }

  get state() { return this.net.table; }
  get me() { return this.mySeat; }

  /** The buttons between hands: a seat, the table screen, deal, rebuy, back */
  controls() {
    const a = this.app.actions;
    const t = this.net.table, h = t.hand, live = h && h.phase !== 'done';
    const inHand = live && this.mySeat >= 0 && h.inHand[this.mySeat] && !h.folded[this.mySeat];
    if (a.mode === 'pre' && !inHand) a.clearPre();
    if (a.mode === 'turn' || a.mode === 'pre') return;
    const me = this.mySeat >= 0 ? t.seats[this.mySeat] : null;
    const buttons = [];
    if (this.net.screen === this.pid) {
      if (!this.net.running) buttons.push(['Deal', () => this.room.log.submit({ t: 'go' }), true]);
    } else if (this.mySeat < 0) {
      const empty = t.seats.findIndex((p) => !p);
      if (empty >= 0) buttons.push(['Take a seat', () => this.room.log.submit({ t: 'seat', seat: empty, name: this.room.self.name }), true]);
      if (!this.net.screen) buttons.push(['Use this screen as the table', () => this.room.log.submit({ t: 'screen' }), false]);
    } else if (me && me.stack === 0 && !(live && h.inHand[this.mySeat])) {
      if (this.net.settings.rebuy) buttons.push([`Rebuy ${chipsText(this.net.settings.buyIn)}`, () => this.room.log.submit({ t: 'rebuy', seat: this.mySeat }), true]);
    } else if (me?.out) {
      buttons.push(['I’m back', () => this.room.log.submit({ t: 'back', seat: this.mySeat }), true]);
    } else if (!this.net.running) {
      const seated = t.seats.filter(Boolean).length;
      buttons.push([seated + Math.max(0, this.net.settings.robots - Object.keys(this.net.bots).length) >= 2 ? 'Deal' : 'Waiting for players…', () => this.room.log.submit({ t: 'go' }), true]);
      buttons.push(['Leave seat', () => this.room.log.submit({ t: 'leave', seat: this.mySeat }), false]);
    }
    const key = buttons.map((b) => b[0]).join('|');
    if (key === this.controlsKey && !a.el.hidden === buttons.length > 0) return;
    this.controlsKey = key;
    if (buttons.length) a.showButtons(buttons);
    else if (a.mode === 'buttons') a.hide();
  }

  closed(reason) {
    if (this.stopped) return;
    toast(reason === 'kicked' ? 'You were removed from the room.' : reason === 'ended' ? 'The room was closed.' : 'You left the room.');
    this.app.leaveTable();
  }

  pause() {}
  resume() {}

  /** Leaving the table: your seat goes back, and the room is left */
  leave() {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.timer);
    if (this.mySeat >= 0) this.room.log.submit({ t: 'leave', seat: this.mySeat });
    for (const off of this.offs) off?.();
    this.cancelAsk();
    this.brain.dispose();
    setViewSeat(0);
    this.view.me = 0;
    this.view.labels.me = 0;
    try { this.room.leave(); } catch { /* already gone */ }
  }

  /** For the play scripts: the public table, your cards, and nothing of anyone else's */
  visible() {
    const t = this.net.table, h = t.hand;
    return {
      mode: 'room', me: this.mySeat, screen: this.net.screen === this.pid, running: this.net.running, dealer: this.amDesignated(),
      seats: t.seats.map((p) => (p ? { name: p.name, stack: p.stack, out: p.out } : null)),
      hand: h ? { no: h.no, phase: h.phase, street: h.street, toAct: h.toAct, board: h.board.slice(), pot: potTotal(t), mine: this.myHole(), mySalts: h ? this.salts[h.no] ?? null : null, shown: h.shown.map((x) => x?.slice() ?? null), inHand: h.inHand.slice(), folded: h.folded.slice(), result: h.result ? { won: h.result.won.slice() } : null } : null,
      legal: h && h.toAct === this.mySeat ? legalMoves(t, this.mySeat) : null,
      chips: t.seats.reduce((a, p) => a + (p?.stack ?? 0), 0) + (h && h.phase !== 'done' ? potTotal(t) : 0),
      seq: this.net.seq
    };
  }
}

export { announce };
